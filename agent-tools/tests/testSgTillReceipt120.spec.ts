/**
 * #120 SG6b-1: the till receipt of a GST-registered Singapore company
 * (agent-tools/print/sgReceipt.ts, receipt.ts) and the till close's items
 * sold with no GST code (tillWrites.ts previewOf), on a synthetic Singapore
 * company on its own chart.
 *
 * - Unregistered first (a UEN, no GST number): the receipt has no `sg`
 *   part and draws as before; the close preview has no `sgUncoded`.
 * - Registered: an all-SR sale (no marks, "GST 9%", the sentence directly
 *   under the total); a mixed sale with a line with no code (marks,
 *   "GST 9% on 12.50", no sentence); a mixed sale with every line coded
 *   (marks, the base, the sentence); no SR line (no sentence, no GST row);
 *   a line on the owner's own template (no code: no sentence); a refund
 *   (no sentence); each in en, vi and pl where the words differ.
 * - The close preview names the items sold with no GST code, with their
 *   number of sales; returns and coded lines aren't counted.
 * - #120 SG9a: SRLVG counts as standard-rated (no marks on an SR and SRLVG
 *   sale; "9% SRLVG" beside ZR); SRCA-S has its mark and never the
 *   sentence; the close preview lists SRCA-S items apart (code SRCA-S),
 *   SRLVG in neither list.
 * - Other countries: Vietnamese, United States and unregistered Singapore
 *   receipt models draw the texts and page height master 73aa3ff0 drew
 *   (captured there), except the default unit, now in words; and a model
 *   with "Unit" draws byte for byte what one storing the word draws.
 * - Sweep-3a (the SG6b-1 verdict's notes): a failed read of the items sold
 *   with no GST code leaves the close preview answering, with no list; an
 *   owner's template at 8.5% prints its rate in the paper's number style,
 *   as its amounts ("8.5" beside "12.50" in every language for a Singapore
 *   company; "8,5" beside "12,50" in a comma style); two rates whose
 *   rounded GST is a cent short of the stored tax (the cent on 9%); the
 *   refund of a mixed sale through the till’s return.
 * - #120 L17 (the lead's decision): the till refuses customer-accounting
 *   (SRCA-S) lines, on a registered Singapore company of its own with
 *   stock at the till's place: a sale or a price with one, alone or beside
 *   SR, and the return of a posted sale's SRCA-S line, each refused with
 *   nothing stored (a sale's same key refused again); an SR sale, price and
 *   return as before; and a United States company (no Singapore pack)
 *   pricing, selling and returning on a template it named "SRCA-S", as
 *   before.
 * - Issue 120 (sweep 3, A): the GST line's base is the one the sale or
 *   refund was taxed on, on a registered Singapore company of its own
 *   whose sessions post through the approver's batch: a mixed sale after
 *   tax refunded in full reads, as a draft, the base its posted copy
 *   reads (-180.00, -181.65, not -200.00); a till sale made with 10% off
 *   each line while discounting is off reads 200.00 (not 180.00), as a
 *   draft, posted, and reprinted with discounting on; the posted refunds
 *   read as their drafts with discounting off and on.
 *
 * The PDF's text is read as the receipt specs read it: the strings the
 * renderer drew, in order (`renderReceipt(…).texts`). The expected words are
 * written out here, from the brief's table. All names, numbers and figures
 * are made up (shared rule 9).
 */
import { Fyo } from 'fyo';
import type { DocValueMap } from 'fyo/core/types';
import { Doc } from 'fyo/model/doc';
import { companyToday } from 'models/companyTimeZone';
import { openTillSession } from 'models/inventory/Point of Sale/tillSessionCore';
import { ModelNameEnum } from 'models/types';
import {
  decodePDFRawStream,
  PDFArray,
  PDFDocument,
  PDFRawStream,
} from 'pdf-lib';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { closeTestFyo, getTestFyo, withReturnReason } from 'tests/helpers';
import { parseCalendarDate } from 'utils/dates';
import { postUiBatch } from '../approverPost';
import { decideBatch } from '../batches';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { amountStyle } from '../print/numberFormat';
import { ReceiptModel, renderReceipt } from '../print/receipt';
import type { SgReceipt } from '../print/sgReceipt';
import { tillReceiptModel } from '../print/tillReceiptModel';
import {
  closeSession,
  previewClose,
  priceSale,
  recordReturn,
  recordSale,
  tillError,
} from '../till/tillWrites';
import { submitAsBeforeGstn } from './sgBeforeGstn';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
type Lang = 'en' | 'vi' | 'pl';
const LANGS: Lang[] = ['en', 'vi', 'pl'];

/* ------------------------------------------------------------------ */
/* The words (the brief's table)                                       */
/* ------------------------------------------------------------------ */

const W = {
  gstRegNo: 'GST Reg. No.: M91234567X',
  sentence: 'Price Payable includes GST',
  gstAlone: 'GST 9%',
  gstWithBase: {
    en: 'GST 9% on 12.50',
    vi: 'GST 9% trên 12.50',
    pl: 'GST 9% od 12.50',
  },
  sr: '· 9% SR',
  zr: '· 0% ZR',
  es33: { en: '· Exempt ES33', vi: '· Miễn thuế ES33', pl: '· Zwolnione ES33' },
  esn33: {
    en: '· Exempt ESN33',
    vi: '· Miễn thuế ESN33',
    pl: '· Zwolnione ESN33',
  },
  os: {
    en: '· Out of scope OS',
    vi: '· Ngoài phạm vi OS',
    pl: '· Poza zakresem OS',
  },
  none: {
    en: '· no GST code',
    vi: '· chưa có mã GST',
    pl: '· bez kodu GST',
  },
  unit: { en: 'pcs', vi: 'cái', pl: 'szt.' },
  total: { en: 'Total (SGD)', vi: 'Tổng cộng (SGD)', pl: 'Razem (SGD)' },
  tax: { en: 'Tax', vi: 'Thuế', pl: 'Podatek' },
  /**
   * A line's discount row: before tax, and (print sweep 2, S3-1) after,
   * on a GST-registered company's receipt "GST", as its other GST words.
   */
  discount: { en: 'Discount', vi: 'Chiết khấu', pl: 'Rabat' },
  discountInclGst: {
    en: 'Discount incl. GST',
    vi: 'Chiết khấu đã gồm GST',
    pl: 'Rabat z GST',
  },
  /** An unregistered company's tax ID line, as before. */
  uen: {
    en: 'UEN: 202612345K',
    vi: 'UEN: 202612345K',
    pl: 'UEN: 202612345K',
  },
  /** A registered company's: "UEN" in every language (S3-1). */
  uenRegistered: 'UEN: 202612345K',
};

/** The marks a receipt draws (a mark starts with "· "). */
const marks = (texts: string[]) => texts.filter((x) => x.startsWith('· '));
/** The string drawn right after `label`. */
const after = (texts: string[], label: string) => {
  const i = texts.indexOf(label);
  return i < 0 ? `(no "${label}")` : texts[i + 1];
};

/** A content stream's text objects (BT … ET), each with its colour. */
const textBlocks = (content: string) =>
  content.match(/\bBT\b[\s\S]*?\bET\b/g) ?? [];

/** The page's drawing (its decoded content stream) and its height. */
async function drawing(bytes: Uint8Array) {
  const pdf = await PDFDocument.load(bytes);
  const page = pdf.getPage(0);
  const contents = page.node.Contents();
  const streams =
    contents instanceof PDFArray
      ? contents.asArray().map((x) => pdf.context.lookup(x))
      : [contents];
  const content = Buffer.concat(
    streams.map((s) =>
      Buffer.from(decodePDFRawStream(s as PDFRawStream).decode())
    )
  ).toString('latin1');
  return { content, height: page.getSize().height };
}

/* ------------------------------------------------------------------ */
/* Other countries: the receipt as master drew it                      */
/* ------------------------------------------------------------------ */

const vnSale: ReceiptModel = {
  language: 'vi',
  company: {
    name: 'Công ty TNHH Cửa hàng Thử nghiệm',
    address: ['12 Đường Thử, Phường Một', 'TP. Hồ Chí Minh'],
    taxId: '0300000001',
  },
  number: 'SINV-1042',
  session: 'TS-0007',
  till: 'Quầy 1',
  at: '2026-07-15T14:32:05',
  customer: 'Khách lẻ',
  currency: 'VND',
  lines: [
    {
      itemName: 'Cà phê rang xay 500g',
      quantity: '2',
      unit: 'Gói',
      rate: '150000',
      discount: '30000',
      amount: '270000',
    },
    {
      itemName: 'Bình giữ nhiệt',
      quantity: '1',
      unit: 'Cái',
      rate: '320000',
      discount: '0',
      amount: '320000',
    },
  ],
  netTotal: '590000',
  discountTotal: '59000',
  taxTotal: '42480',
  grandTotal: '563480',
  payments: [{ method: 'Tiền mặt', amount: '600000' }],
  change: '16520',
  coupon: { code: 'KHAIRUONG10' },
  loyaltyRedeemed: { points: '100', amount: '10000' },
  isReturn: false,
  vatInvoiceFollows: true,
  numberStyle: amountStyle('vi-VN', 'VND'),
};

const usSale: ReceiptModel = {
  language: 'en',
  company: {
    name: 'Synthetic Corner Store LLC',
    address: ['100 Test Avenue', 'Springfield, OR 97477'],
    taxId: null,
  },
  number: 'SINV-2001',
  session: 'TS-0003',
  till: 'Front counter',
  at: '2026-07-15T09:05:00',
  customer: 'Walk-in Customer',
  currency: 'USD',
  lines: [
    {
      itemName: 'Ground coffee, 1 lb',
      quantity: '3',
      unit: 'Unit',
      rate: '12.50',
      discount: '3.75',
      amount: '33.75',
    },
    {
      itemName: 'Mug',
      quantity: '1',
      unit: 'Box',
      rate: '1250.00',
      discount: '0',
      amount: '1250.00',
    },
  ],
  netTotal: '1283.75',
  discountTotal: '128.38',
  taxTotal: '95.27',
  grandTotal: '1240.64',
  payments: [
    { method: 'Card', amount: '1000.00' },
    { method: 'Cash', amount: '250.00' },
  ],
  change: '9.36',
  coupon: { code: 'SPRING10' },
  loyaltyRedeemed: { points: '50', amount: '10.00' },
  isReturn: false,
  vatInvoiceFollows: false,
  numberStyle: amountStyle('en-US', 'USD'),
};

/** A Singapore company with no GST registration number: no `sg` part. */
const sgUnregistered: ReceiptModel = {
  language: 'en',
  taxIdLabel: 'UEN',
  company: {
    name: 'Example Pte Ltd (synthetic)',
    address: ['1 Sample Road #01-01', 'Singapore 000001'],
    taxId: '202612345K',
  },
  number: 'SINV-1016',
  session: 'TILL-0001',
  till: '',
  at: '2026-12-12T23:15:00.000Z',
  timeZone: 'Asia/Singapore',
  customer: 'Sample Walk-in (synthetic)',
  currency: 'SGD',
  lines: [
    {
      itemName: 'Sample Export Service (synthetic)',
      quantity: '1',
      unit: 'Unit',
      rate: '8.00',
      discount: '0',
      amount: '8.00',
    },
    {
      itemName: 'Sample Uncoded Extra (synthetic)',
      quantity: '2',
      unit: 'Hour',
      rate: '3.00',
      discount: '0',
      amount: '6.00',
    },
  ],
  netTotal: '14.00',
  discountTotal: '0',
  taxTotal: '0',
  grandTotal: '14.00',
  payments: [{ method: 'Cash', amount: '20.00' }],
  change: '6.00',
  coupon: null,
  loyaltyRedeemed: null,
  isReturn: false,
  vatInvoiceFollows: false,
  numberStyle: amountStyle('en-SG', 'SGD'),
};

const MODELS: Record<string, ReceiptModel> = {
  vn: vnSale,
  us: usSale,
  usVi: { ...usSale, language: 'vi' },
  sgUnregistered,
  sgUnregisteredVi: {
    ...sgUnregistered,
    language: 'vi',
    taxIdLabel: 'UEN',
  },
};

/**
 * What master 73aa3ff0 drew for MODELS, each with its default unit stored
 * as the receipt language's word (the one change: "Unit" now prints so).
 */
const MASTER: Record<string, { texts: string[]; height: number }> = {
  vn: {
    height: 313,
    texts: [
      'Công ty TNHH Cửa hàng Thử nghiệm',
      '12 Đường Thử, Phường Một',
      'TP. Hồ Chí Minh',
      'MST: 0300000001',
      'Biên nhận bán hàng',
      'Số SINV-1042',
      '2026-07-15 14:32',
      'ca TS-0007, Quầy 1',
      'Khách hàng: Khách lẻ',
      'Cà phê rang xay 500g',
      '2 Gói × 150.000',
      '270.000',
      'Chiết khấu',
      '-30.000',
      'Bình giữ nhiệt',
      '1 Cái × 320.000',
      '320.000',
      'Trước thuế',
      '590.000',
      'Chiết khấu',
      '-59.000',
      'Mã giảm giá KHAIRUONG10',
      '',
      'Thuế',
      '42.480',
      'Điểm thưởng (100)',
      '-10.000',
      'Tổng cộng (VND)',
      '563.480',
      'Tiền mặt',
      '600.000',
      'Tiền thối',
      '16.520',
      'Biên nhận này không phải là hóa đơn.',
      'Hóa đơn GTGT (hóa đơn điện tử) được xuất riêng.',
      'Cảm ơn quý khách.',
    ],
  },
  us: {
    height: 303,
    texts: [
      'Synthetic Corner Store LLC',
      '100 Test Avenue',
      'Springfield, OR 97477',
      'Receipt',
      'No. SINV-2001',
      '2026-07-15 09:05',
      'session TS-0003, Front counter',
      'Customer: Walk-in Customer',
      'Ground coffee, 1 lb',
      '3 pcs × 12.50',
      '33.75',
      'Discount',
      '-3.75',
      'Mug',
      '1 Box × 1,250.00',
      '1,250.00',
      'Before tax',
      '1,283.75',
      'Discount',
      '-128.38',
      'Coupon SPRING10',
      '',
      'Tax',
      '95.27',
      'Loyalty points (50)',
      '-10.00',
      'Total (USD)',
      '1,240.64',
      'Card',
      '1,000.00',
      'Cash',
      '250.00',
      'Change',
      '9.36',
      'This receipt is not a tax invoice.',
      'Thank you.',
    ],
  },
  sgUnregistered: {
    height: 253,
    texts: [
      'Example Pte Ltd (synthetic)',
      '1 Sample Road #01-01',
      'Singapore 000001',
      'UEN: 202612345K',
      'Receipt',
      'No. SINV-1016',
      '2026-12-13 07:15 (Singapore)',
      'session TILL-0001',
      'Customer: Sample Walk-in (synthetic)',
      'Sample Export Service (synthetic)',
      '1 pcs × 8.00',
      '8.00',
      'Sample Uncoded Extra (synthetic)',
      '2 Hour × 3.00',
      '6.00',
      'Before tax',
      '14.00',
      'Total (SGD)',
      '14.00',
      'Cash',
      '20.00',
      'Change',
      '6.00',
      'This receipt is not a tax invoice.',
      'Thank you.',
    ],
  },
  sgUnregisteredVi: {
    height: 253,
    texts: [
      'Example Pte Ltd (synthetic)',
      '1 Sample Road #01-01',
      'Singapore 000001',
      'UEN: 202612345K',
      'Biên nhận bán hàng',
      'Số SINV-1016',
      '2026-12-13 07:15 (Singapore)',
      'ca TILL-0001',
      'Khách hàng: Sample Walk-in (synthetic)',
      'Sample Export Service (synthetic)',
      '1 cái × 8.00',
      '8.00',
      'Sample Uncoded Extra (synthetic)',
      '2 Hour × 3.00',
      '6.00',
      'Trước thuế',
      '14.00',
      'Tổng cộng (SGD)',
      '14.00',
      'Cash',
      '20.00',
      'Tiền thối',
      '6.00',
      'Biên nhận này không phải là hóa đơn.',
      'Cảm ơn quý khách.',
    ],
  },
};

/** The model with its default unit stored as the receipt language's word. */
const asWord = (m: ReceiptModel): ReceiptModel => ({
  ...m,
  lines: m.lines.map((l) =>
    l.unit === 'Unit' ? { ...l, unit: W.unit[m.language] } : l
  ),
});

test('VN, US (en, vi) and unregistered Singapore (en, vi): drawn as master drew them, the default unit in words', async (t) => {
  for (const [name, m] of Object.entries(MODELS)) {
    const out = await renderReceipt(m);
    const page = await drawing(out.bytes);
    if (MASTER[name])
      t.deepEqual(
        [out.texts, page.height],
        [MASTER[name].texts, MASTER[name].height],
        `${name}: master's texts and height, "Unit" in words`
      );
    t.notOk('sg' in m, `${name}: no sg part`);
    const stored = await drawing((await renderReceipt(asWord(m))).bytes);
    t.ok(
      page.content === stored.content,
      `${name}: byte for byte what a stored "${
        W.unit[m.language]
      }" draws (the unit word is the only change)`
    );
  }
  t.end();
});

test('the unit word: the default unit only, in each language; other units as stored', async (t) => {
  for (const language of LANGS) {
    const out = await renderReceipt({ ...usSale, language });
    t.ok(
      out.texts.includes(`3 ${W.unit[language]} × 12.50`),
      `${language}: "Unit" prints "${W.unit[language]}"`
    );
    t.ok(out.texts.includes('1 Box × 1,250.00'), `${language}: Box as stored`);
    t.notOk(
      out.texts.some((x) => / Unit × /.test(x)),
      `${language}: no "Unit"`
    );
  }
  t.end();
});

/** A registered Singapore receipt, as a model (for the layout). */
const sgRegistered = (sg: SgReceipt, more: Partial<ReceiptModel> = {}) =>
  ({
    ...sgUnregistered,
    lines: [
      {
        itemName: 'Sample Consulting (synthetic)',
        quantity: '1',
        unit: 'Unit',
        rate: '12.50',
        discount: '0',
        amount: '12.50',
      },
      {
        itemName: 'Sample Uncoded Extra (synthetic)',
        quantity: '1000',
        unit: 'Sample unit with a long name, for testing the wrap (synthetic)',
        rate: '3.00',
        discount: '0',
        amount: '3000.00',
      },
    ],
    netTotal: '3012.50',
    taxTotal: '1.13',
    grandTotal: '3013.63',
    payments: [{ method: 'Cash', amount: '3013.63' }],
    change: '0',
    sg,
    ...more,
  } as ReceiptModel);
const SG_MIXED: SgReceipt = {
  gstRegistrationNumber: 'M91234567X',
  uen: '202612345K',
  lines: [
    { code: 'SR', rate: '9', kind: 'standard' },
    { code: null, rate: null, kind: 'none' },
  ],
  gst: [{ rate: '9', base: '12.50', amount: '1.13' }],
  mixed: true,
  allStandardRated: false,
  anyUncoded: true,
  priceIncludesGst: false,
};

test('the layout: the mark after "qty × price", small and in black; under it when it does not fit; the amounts in one column', async (t) => {
  const out = await renderReceipt(sgRegistered(SG_MIXED));
  t.deepEqual(
    out.texts.slice(out.texts.indexOf('Sample Consulting (synthetic)') + 1, -1),
    [
      '1 pcs × 12.50',
      W.sr,
      '12.50',
      'Sample Uncoded Extra (synthetic)',
      '1,000 Sample unit with a long name, for',
      'testing the wrap (synthetic) × 3.00',
      '3,000.00',
      W.none.en,
      'Before tax',
      '3,012.50',
      W.gstWithBase.en,
      '1.13',
      'Total (SGD)',
      '3,013.63',
      'Cash',
      '3,013.63',
      'This receipt is not a tax invoice.',
    ],
    'the mark between "qty × price" and the amount; a long one wraps and its mark goes under it, after the amount'
  );
  const page = await drawing(out.bytes);
  const small = textBlocks(page.content).filter((b) => / 7 Tf/.test(b));
  t.deepEqual(
    small.map((b) => /\b0 0 0 rg\b/.test(b)),
    [true, true],
    'the two marks: size 7 (the row is 8), in black (S4-2: an 80 mm printer may dither grey)'
  );
  t.notOk(/0\.4 0\.4 0\.4 rg/.test(page.content), 'no 0.4 grey on the page');
  const allSr = await renderReceipt(
    sgRegistered(
      {
        ...SG_MIXED,
        lines: [
          { code: 'SR', rate: '9', kind: 'standard' },
          { code: 'SR', rate: '9', kind: 'standard' },
        ],
        gst: [{ rate: '9', base: null, amount: '1.13' }],
        mixed: false,
        allStandardRated: true,
        anyUncoded: false,
        priceIncludesGst: true,
      },
      {}
    )
  );
  const plain = await drawing(allSr.bytes);
  t.notOk(/ 7 Tf/.test(plain.content), 'an all-SR sale: no mark drawn');
  t.deepEqual(marks(allSr.texts), [], 'no mark text');
  t.end();
});

/* ------------------------------------------------------------------ */
/* A Singapore company's till                                          */
/* ------------------------------------------------------------------ */

const fyo: Fyo = getTestFyo();
const who = {
  agentId: 'sg-till-receipt-120',
  reason: 'SG6b-1 test (synthetic)',
};
let seq = 0;
const k = (s: string) => `sg-till-receipt-120-${s}-${++seq}`;

const COMPANY = 'Example Pte Ltd (synthetic)';
const CUSTOMER = 'Sample Walk-in (synthetic)';
const SR_ITEM = 'Sample Consulting (synthetic)';
const ZR_ITEM = 'Sample Export Service (synthetic)';
const ES_ITEM = 'Sample Exempt Service (synthetic)';
const OS_ITEM = 'Sample Overseas Fee (synthetic)';
const UNCODED = 'Sample Uncoded Extra (synthetic)';
const OWN_ITEM = 'Sample Own-Rate Extra (synthetic)';
const OWN_ZERO = 'Zero (owner’s own, synthetic)';
const OWN_SEVEN = 'Seven (owner’s own, synthetic)';
const OWN_EIGHT_HALF = 'Eight and a half (owner’s own, synthetic)';
/** Made-up numbers in the UEN's and the GST registration number's shapes. */
const UEN = '202612345K';
const GST_NO = 'M91234567X';
const DAY = '2026-12-12';

const n: Record<string, string> = {};

async function write(tool: string, input: Record<string, unknown>) {
  return (
    await invokeAgentTool(fyo, tool, {
      idempotencyKey: k(tool),
      ...who,
      ...input,
    })
  ).result as Any;
}

/** A line: [item, rate, code (null: none), quantity]. */
type Line = [string, number, string | null, number?];

function invoiceOf(lines: Line[], fields: Record<string, unknown> = {}) {
  return fyo.doc.getNewDoc(ModelNameEnum.SalesInvoice, {
    party: CUSTOMER,
    date: parseCalendarDate(DAY),
    items: lines.map(([item, rate, tax, quantity]) => ({
      item,
      rate: fyo.pesa(rate),
      quantity: quantity ?? 1,
      ...(tax ? { tax } : {}),
    })),
    ...fields,
  } as DocValueMap);
}

/** A till sale in the session, paid in cash with `tendered` handed over. */
async function sell(lines: Line[], tendered?: number) {
  const inv = invoiceOf(lines, { tillSession: n.session, isPOS: true });
  await inv.runFormulas();
  await inv.sync();
  const total = (inv.grandTotal as Any).float as number;
  const pay = fyo.doc.getNewDoc('Payment', {
    party: CUSTOMER,
    date: inv.date as Date,
    paymentType: 'Receive',
    paymentMethod: 'Cash',
    account: inv.account as string,
    paymentAccount: n.cash,
    amount: fyo.pesa(total),
    tillSession: n.session,
    cashTendered: fyo.pesa(tendered ?? total),
  });
  await pay.append('for', {
    referenceType: 'SalesInvoice',
    referenceName: inv.name,
    amount: fyo.pesa(total),
  });
  await pay.sync();
  return inv.name!;
}

/**
 * A posted sale (unpaid), then its return in the session: the refund
 * lowers what the sale owes, so no refund payment.
 */
async function refund(lines: Line[]) {
  const e = invoiceOf(lines);
  await e.runFormulas();
  await e.sync();
  await e.submit();
  // task rsn: a new note states its reason.
  const ret = withReturnReason((await (e as Any).getReturnDoc()) as Doc);
  await ret.set('date', parseCalendarDate(DAY));
  await ret.set('tillSession', n.session);
  await ret.set('isPOS', true);
  await ret.sync();
  return ret.name!;
}

/** The receipt's model and the strings its PDF draws, in a language. */
async function receipt(invoice: string, language?: Lang) {
  const m = await tillReceiptModel(fyo, invoice, language ? { language } : {});
  return { m, texts: (await renderReceipt(m)).texts };
}

const preview = async () =>
  (
    (await previewClose(fyo, n.session, {
      closingCount: [{ denomination: '50', count: 1 }],
    })) as Any
  ).preview;

test('setup: a Singapore company on its own chart (a UEN, no GST number yet), its items and a till session', async (t) => {
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'Singapore',
    companyName: COMPANY,
    bankName: 'Sample Bank',
    fiscalYearStart: '2026-01-01',
    fiscalYearEnd: '2026-12-31',
  });
  await setupInstance(':memory:', options, fyo);
  const s = await fyo.doc.getDoc(ModelNameEnum.AccountingSettings);
  await s.setAndSync({ taxId: UEN } as DocValueMap);
  await write('create_party', { name: CUSTOMER, role: 'Customer' });
  // The chart's cash account (not "Cash" on Singapore's chart), for the
  // Cash method.
  const [cash] = (await fyo.db.getAllRaw('Account', {
    fields: ['name'],
    filters: { accountType: 'Cash', isGroup: false },
    orderBy: 'name',
    order: 'asc',
  })) as { name: string }[];
  n.cash = cash.name;
  const method = await fyo.doc.getDoc('PaymentMethod', 'Cash');
  await method.setAndSync('account', n.cash);
  for (const name of [SR_ITEM, ZR_ITEM, ES_ITEM, OS_ITEM, UNCODED, OWN_ITEM])
    await write('create_item', {
      name,
      for: 'Both',
      itemType: 'Service',
      incomeAccount: 'Sales Income',
      expenseAccount: 'Legal and Professional Fees',
      tax: null,
    });
  await write('create_tax_template', {
    name: OWN_ZERO,
    details: [{ account: 'GST-Output', rate: '0' }],
  });
  const opened = await openTillSession(fyo, {
    cashier: 'Sample Cashier',
    openingCount: [{ denomination: 50, count: 1 }],
  });
  n.session = opened.session;
  t.ok(n.session, `session ${n.session} open`);
  t.end();
});

test('unregistered: no sg part, no GST words, the close preview has no sgUncoded', async (t) => {
  n.unregistered = await sell(
    [
      [ZR_ITEM, 8, 'ZR'],
      [UNCODED, 3, null],
    ],
    20
  );
  const out = (
    await invokeAgentTool(fyo, 'print_till_receipt', {
      invoice: n.unregistered,
    })
  ).result as Any;
  t.notOk('sg' in out.receipt, 'print_till_receipt: no sg key');
  for (const language of LANGS) {
    const { m, texts } = await receipt(n.unregistered, language);
    t.notOk('sg' in m, `${language}: the model has no sg key`);
    t.ok(texts.includes(W.uen[language]), `${language}: the UEN, as before`);
    t.deepEqual(
      [
        texts.filter((x) => /GST/.test(x)),
        marks(texts),
        texts.includes(W.tax[language]),
      ],
      [[], [], false],
      `${language}: no GST word, no mark, no tax row (no tax), as before`
    );
    t.ok(
      texts.includes(`1 ${W.unit[language]} × 8.00`),
      `${language}: the unit in words`
    );
  }
  const p = await preview();
  t.notOk('sgUncoded' in p, 'the close preview: no sgUncoded');
  t.deepEqual(p.warnings, [], 'its warnings as before');
  t.end();
});

test('registered: an all-SR sale: no marks, "GST 9%", the sentence directly under the total', async (t) => {
  const s = await fyo.doc.getDoc(ModelNameEnum.AccountingSettings);
  await s.setAndSync({ gstRegistrationNumber: GST_NO } as DocValueMap);
  n.allSr = await sell(
    [
      [SR_ITEM, 10, 'SR', 2],
      [SR_ITEM, 5, 'SR'],
    ],
    30
  );
  const { m } = await receipt(n.allSr);
  t.deepEqual(
    m.sg,
    {
      gstRegistrationNumber: GST_NO,
      uen: UEN,
      lines: [
        { code: 'SR', rate: '9', kind: 'standard' },
        { code: 'SR', rate: '9', kind: 'standard' },
      ],
      gst: [{ rate: '9', base: null, amount: '2.25' }],
      mixed: false,
      allStandardRated: true,
      anyUncoded: false,
      priceIncludesGst: true,
    },
    'the model: the numbers, the lines, GST 9% (no base), the flags'
  );
  t.equal(m.taxTotal, '2.25', 'the stored tax');
  for (const language of LANGS) {
    const { texts } = await receipt(n.allSr, language);
    t.equal(
      after(texts, W.uenRegistered),
      W.gstRegNo,
      `${language}: the GST registration number under the UEN`
    );
    t.deepEqual(
      texts.filter((x) => /UEN|Mã số thuế|Numer podatkowy/.test(x)),
      [W.uenRegistered],
      `${language}: the tax ID labelled "UEN", never "${
        W.uen[language].split(':')[0]
      }"`
    );
    t.notOk(
      texts.some((x) => /^Tax ID/.test(x)),
      `${language}: never "Tax ID"`
    );
    t.deepEqual(marks(texts), [], `${language}: no marks`);
    t.deepEqual(
      [after(texts, W.gstAlone), texts.includes(W.tax[language])],
      ['2.25', false],
      `${language}: "GST 9%" 2.25, in place of the tax row`
    );
    const total = texts.indexOf(W.total[language]);
    t.deepEqual(
      texts.slice(total, total + 4),
      [W.total[language], '27.25', W.sentence, 'Cash'],
      `${language}: the sentence's line directly after the total's, before the payments`
    );
    t.ok(
      texts.includes(`2 ${W.unit[language]} × 10.00`),
      `${language}: the unit in words`
    );
  }
  t.end();
});

test('registered: mixed with a line with no code: marks, "GST 9% on 12.50", no sentence', async (t) => {
  n.mixedUncoded = await sell(
    [
      [SR_ITEM, 12.5, 'SR'],
      [ZR_ITEM, 8, 'ZR'],
      [ES_ITEM, 5, 'ES33'],
      [UNCODED, 3, null],
      [UNCODED, 1, null],
    ],
    50
  );
  const { m } = await receipt(n.mixedUncoded);
  const sg = m.sg!;
  t.deepEqual(
    [sg.lines, sg.mixed, sg.allStandardRated, sg.anyUncoded],
    [
      [
        { code: 'SR', rate: '9', kind: 'standard' },
        { code: 'ZR', rate: '0', kind: 'zero' },
        { code: 'ES33', rate: '0', kind: 'exempt' },
        { code: null, rate: null, kind: 'none' },
        { code: null, rate: null, kind: 'none' },
      ],
      true,
      false,
      true,
    ],
    "each line's code, rate and kind; mixed, with a line with no code"
  );
  t.deepEqual(
    sg.gst,
    [{ rate: '9', base: '12.50', amount: m.taxTotal }],
    'GST 9% with its base, the stored tax'
  );
  t.equal(sg.priceIncludesGst, false, 'no sentence');
  for (const language of LANGS) {
    const { texts } = await receipt(n.mixedUncoded, language);
    t.deepEqual(
      marks(texts),
      [W.sr, W.zr, W.es33[language], W.none[language], W.none[language]],
      `${language}: every line marked`
    );
    t.deepEqual(
      texts.slice(texts.indexOf(SR_ITEM) + 1, texts.indexOf(SR_ITEM) + 4),
      [`1 ${W.unit[language]} × 12.50`, W.sr, '12.50'],
      `${language}: the mark after "qty × price", the amount after it`
    );
    t.equal(
      after(texts, W.gstWithBase[language]),
      m.taxTotal,
      `${language}: "${W.gstWithBase[language]}"`
    );
    t.notOk(texts.includes(W.sentence), `${language}: no sentence`);
    t.equal(
      after(texts, W.uenRegistered),
      W.gstRegNo,
      `${language}: the GST registration number`
    );
  }
  const tool = (
    await invokeAgentTool(fyo, 'print_till_receipt', {
      invoice: n.mixedUncoded,
    })
  ).result as Any;
  t.deepEqual(tool.receipt.sg, sg, 'print_till_receipt: the same sg part');
  t.end();
});

test('registered: mixed with every line coded: marks, the base, the sentence', async (t) => {
  n.mixedCoded = await sell(
    [
      [SR_ITEM, 12.5, 'SR'],
      [ZR_ITEM, 8, 'ZR'],
      [OS_ITEM, 4, 'OS'],
      [ES_ITEM, 2, 'ESN33'],
    ],
    30
  );
  const { m } = await receipt(n.mixedCoded);
  t.deepEqual(
    [
      m.sg?.mixed,
      m.sg?.anyUncoded,
      m.sg?.priceIncludesGst,
      m.sg?.gst.map((g) => g.base),
    ],
    [true, false, true, ['12.50']],
    'mixed, every line coded: the sentence shows; the base'
  );
  t.deepEqual(
    m.sg?.lines.map((l) => l.kind),
    ['standard', 'zero', 'outOfScope', 'exempt'],
    'the kinds'
  );
  for (const language of LANGS) {
    const { texts } = await receipt(n.mixedCoded, language);
    t.deepEqual(
      marks(texts),
      [W.sr, W.zr, W.os[language], W.esn33[language]],
      `${language}: every line marked`
    );
    t.equal(
      after(texts, W.gstWithBase[language]),
      m.taxTotal,
      `${language}: the base`
    );
    const total = texts.indexOf(W.total[language]);
    t.equal(
      texts[total + 2],
      W.sentence,
      `${language}: the sentence directly after the total`
    );
  }
  t.end();
});

test('registered: no SR line: marks, no GST row (no tax), no sentence', async (t) => {
  n.noSr = await sell(
    [
      [ZR_ITEM, 8, 'ZR'],
      [ES_ITEM, 5, 'ES33'],
    ],
    20
  );
  const { m } = await receipt(n.noSr);
  t.deepEqual(
    [m.sg?.mixed, m.sg?.gst, m.sg?.priceIncludesGst, m.taxTotal],
    [true, [], false, '0.00'],
    'mixed, no GST row, no sentence, no tax'
  );
  for (const language of LANGS) {
    const { texts } = await receipt(n.noSr, language);
    t.deepEqual(
      [
        marks(texts),
        texts.includes(W.sentence),
        texts.includes(W.tax[language]),
        texts.filter((x) => /^GST \d/.test(x)),
      ],
      [[W.zr, W.es33[language]], false, false, []],
      `${language}: marks; no sentence; no tax or GST row, as a zero tax before`
    );
  }
  t.end();
});

test("registered: a line on the owner's own template counts as no code: no sentence", async (t) => {
  n.own = await sell(
    [
      [SR_ITEM, 12.5, 'SR'],
      [OWN_ITEM, 3, OWN_ZERO],
    ],
    20
  );
  const { m, texts } = await receipt(n.own);
  t.deepEqual(
    [m.sg?.lines[1], m.sg?.anyUncoded, m.sg?.priceIncludesGst],
    [{ code: null, rate: '0', kind: 'none' }, true, false],
    'no code (another template), its own rate; no sentence'
  );
  t.deepEqual(marks(texts), [W.sr, W.none.en], 'marked "no GST code"');
  t.ok(texts.includes(W.gstWithBase.en), 'the base');
  t.end();
});

test("registered: two rates charged (SR and the owner's own 7%): one GST row each, with its base", async (t) => {
  await write('create_tax_template', {
    name: OWN_SEVEN,
    details: [{ account: 'GST-Output', rate: '7' }],
  });
  n.twoRates = await sell(
    [
      [SR_ITEM, 10, 'SR'],
      [OWN_ITEM, 10, OWN_SEVEN],
    ],
    30
  );
  const { m } = await receipt(n.twoRates);
  t.deepEqual(
    [m.taxTotal, m.sg?.gst, m.sg?.priceIncludesGst],
    [
      '1.60',
      [
        { rate: '9', base: '10.00', amount: '0.90' },
        { rate: '7', base: '10.00', amount: '0.70' },
      ],
      false,
    ],
    'GST at each rate on its own base, adding up to the stored tax; no sentence'
  );
  const words = {
    en: ['GST 9% on 10.00', 'GST 7% on 10.00'],
    vi: ['GST 9% trên 10.00', 'GST 7% trên 10.00'],
    pl: ['GST 9% od 10.00', 'GST 7% od 10.00'],
  };
  for (const language of LANGS) {
    const { texts } = await receipt(n.twoRates, language);
    t.deepEqual(
      words[language].map((w) => after(texts, w)),
      ['0.90', '0.70'],
      `${language}: one row a rate`
    );
  }
  t.end();
});

test('registered: a refund: the same blocks, never the sentence', async (t) => {
  n.refund = await refund([[SR_ITEM, 12.5, 'SR']]);
  const { m } = await receipt(n.refund);
  t.deepEqual(
    [
      m.isReturn,
      m.sg?.allStandardRated,
      m.sg?.priceIncludesGst,
      m.sg?.gst.length,
    ],
    [true, true, false, 1],
    'a refund of an SR line: no sentence'
  );
  for (const language of LANGS) {
    const { texts } = await receipt(n.refund, language);
    t.equal(
      after(texts, W.uenRegistered),
      W.gstRegNo,
      `${language}: the GST registration number`
    );
    t.deepEqual(
      [after(texts, W.gstAlone), texts.includes(W.sentence), marks(texts)],
      ['-1.13', false, []],
      `${language}: "GST 9%" −1.13; no sentence; no marks`
    );
  }
  // A return of a sale with a line with no code, for the close (not counted).
  n.uncodedRefund = await refund([[UNCODED, 3, null]]);
  t.end();
});

test('the close preview: the items sold with no GST code, with their number of sales; returns not counted', async (t) => {
  const p = await preview();
  t.deepEqual(
    p.sgUncoded,
    [
      { item: OWN_ITEM, sales: 2 },
      { item: UNCODED, sales: 2 },
    ],
    'by name: the own-template item in 2 sales (0% and 7%); the uncoded one in 2 (the unregistered sale and the mixed one, twice on it counted once); the return of it left out; coded lines left out'
  );
  t.deepEqual(p.warnings, [], 'the warnings strings unchanged');
  t.equal(
    (
      (await fyo.db.getAllRaw('TillSession', {
        fields: ['status'],
        filters: { name: n.session },
      })) as Any[]
    )[0].status,
    'open',
    'the preview saved nothing'
  );
  t.end();
});

test('S4-1 (sweep-3a): a failed read of the items sold with no GST code leaves the close preview answering, with no sgUncoded', async (t) => {
  // The read sgUncodedSold makes of the session's lines throws, as a
  // database error would inside the close's transaction.
  const db = fyo.db as Any;
  const own = Object.prototype.hasOwnProperty.call(db, 'getAllRaw');
  const getAllRaw = db.getAllRaw;
  let thrown = 0;
  db.getAllRaw = async function (schemaName: string, options: Any = {}) {
    if (
      schemaName === 'SalesInvoiceItem' &&
      JSON.stringify(options.fields) === '["parent","item","tax"]'
    ) {
      thrown++;
      throw new Error('a synthetic database error');
    }
    return getAllRaw.call(this, schemaName, options);
  };
  let p: Any;
  try {
    p = await preview();
  } finally {
    if (own) db.getAllRaw = getAllRaw;
    else delete db.getAllRaw;
  }
  t.equal(thrown, 1, 'the read of the session’s lines failed');
  t.ok(
    p?.expected?.length,
    'the close preview still answers, its methods expected'
  );
  t.notOk('sgUncoded' in p, 'with no sgUncoded: no list');
  t.deepEqual(p.warnings, [], 'its warnings as before');
  t.deepEqual(
    (await preview()).sgUncoded,
    [
      { item: OWN_ITEM, sales: 2 },
      { item: UNCODED, sales: 2 },
    ],
    'the read working again: the list again'
  );
  t.end();
});

/* ------------------------------------------------------------------ */
/* #120 SG9a part 2: SRLVG and SRCA-S at the till                      */
/* ------------------------------------------------------------------ */

const LVG_ITEM = 'Sample Imported Gadget (synthetic)';
const CA_ITEM = 'Sample Prescribed Goods (synthetic)';
const W_CA = {
  en: '· Customer accounting SRCA-S',
  vi: '· Bên mua kê khai SRCA-S',
  pl: '· Rozliczenie przez nabywcę SRCA-S',
};

test('SG9a: SRLVG counts as standard-rated: an SR and SRLVG sale has no marks and the sentence; beside ZR, "9% SRLVG"', async (t) => {
  for (const name of [LVG_ITEM, CA_ITEM])
    await write('create_item', {
      name,
      for: 'Both',
      itemType: 'Service',
      incomeAccount: 'Sales Income',
      expenseAccount: 'Legal and Professional Fees',
      tax: null,
    });
  n.lvg = await sell(
    [
      [SR_ITEM, 12.5, 'SR'],
      [LVG_ITEM, 10, 'SRLVG'],
    ],
    30
  );
  const { m } = await receipt(n.lvg);
  t.deepEqual(
    [
      m.sg?.lines.map((l) => [l.code, l.kind]),
      m.sg?.allStandardRated,
      m.sg?.mixed,
      m.sg?.anyUncoded,
      m.sg?.priceIncludesGst,
    ],
    [
      [
        ['SR', 'standard'],
        ['SRLVG', 'standard'],
      ],
      true,
      false,
      false,
      true,
    ],
    'all standard-rated: not mixed, the sentence'
  );
  for (const language of LANGS) {
    const { texts } = await receipt(n.lvg, language);
    const total = texts.indexOf(W.total[language]);
    t.deepEqual(
      [marks(texts), texts[total + 2]],
      [[], W.sentence],
      `${language}: no marks; the sentence after the total`
    );
  }
  n.lvgZr = await sell(
    [
      [LVG_ITEM, 10, 'SRLVG'],
      [ZR_ITEM, 8, 'ZR'],
    ],
    20
  );
  const mixed = await receipt(n.lvgZr);
  t.deepEqual(
    [mixed.m.sg?.mixed, mixed.m.sg?.priceIncludesGst],
    [true, true],
    'beside ZR: mixed, every line coded, so the sentence (SG6b-1’s rule)'
  );
  for (const language of LANGS)
    t.deepEqual(
      marks((await receipt(n.lvgZr, language)).texts),
      ['· 9% SRLVG', W.zr],
      `${language}: "9% SRLVG" beside its line`
    );
  t.end();
});

test('SG9a: an SRCA-S line has its kind and mark, "Customer accounting SRCA-S" in en, vi and pl; never the sentence, alone or beside SR', async (t) => {
  n.ca = await sell(
    [
      [SR_ITEM, 12.5, 'SR'],
      [CA_ITEM, 20, 'SRCA-S'],
    ],
    40
  );
  const { m } = await receipt(n.ca);
  t.deepEqual(
    [
      m.sg?.lines.map((l) => [l.code, l.kind]),
      m.sg?.mixed,
      m.sg?.anyUncoded,
      m.sg?.priceIncludesGst,
    ],
    [
      [
        ['SR', 'standard'],
        ['SRCA-S', 'customerAccounting'],
      ],
      true,
      false,
      false,
    ],
    'its kind; mixed; not uncoded; no sentence'
  );
  for (const language of LANGS) {
    const { texts } = await receipt(n.ca, language);
    t.deepEqual(
      [marks(texts), texts.includes(W.sentence)],
      [[W.sr, W_CA[language]], false],
      `${language}: its mark; no sentence`
    );
  }
  n.caOnly = await sell([[CA_ITEM, 20, 'SRCA-S']], 20);
  const alone = await receipt(n.caOnly);
  t.deepEqual(
    [alone.m.sg?.mixed, alone.m.sg?.priceIncludesGst, alone.m.sg?.gst],
    [true, false, []],
    'alone: marked, no sentence, no GST row (no GST charged)'
  );
  for (const language of LANGS) {
    const { texts } = await receipt(n.caOnly, language);
    t.deepEqual(
      [marks(texts), texts.includes(W.sentence)],
      [[W_CA[language]], false],
      `${language}: alone, its mark; no sentence`
    );
  }
  t.end();
});

test('SG9a (the lead’s addendum): the close preview lists the items sold under SRCA-S apart, with code SRCA-S, not as uncoded; SRLVG in neither list', async (t) => {
  const p = await preview();
  t.deepEqual(
    p.sgUncoded,
    [
      { item: OWN_ITEM, sales: 2 },
      { item: UNCODED, sales: 2 },
      { item: CA_ITEM, sales: 2, code: 'SRCA-S' },
    ],
    'the uncoded items as before, then the SRCA-S item in its 2 sales; the SRLVG item in neither'
  );
  t.end();
});

test('S4-4 (sweep-3a): an owner’s template at 8.5% prints its rate in the paper’s number style, as its amounts, in en, vi and pl', async (t) => {
  await write('create_tax_template', {
    name: OWN_EIGHT_HALF,
    details: [{ account: 'GST-Output', rate: '8.5' }],
  });
  n.eightHalf = await sell(
    [
      [SR_ITEM, 10, 'SR'],
      [OWN_ITEM, 10, OWN_EIGHT_HALF],
    ],
    30
  );
  const { m } = await receipt(n.eightHalf);
  t.deepEqual(
    [m.taxTotal, m.sg?.gst, m.sg?.lines[1]],
    [
      '1.75',
      [
        { rate: '9', base: '10.00', amount: '0.90' },
        { rate: '8.5', base: '10.00', amount: '0.85' },
      ],
      { code: null, rate: '8.5', kind: 'none' },
    ],
    'the model keeps the stored rate, "8.5"'
  );
  const rows = {
    en: ['GST 9% on 10.00', 'GST 8.5% on 10.00'],
    vi: ['GST 9% trên 10.00', 'GST 8.5% trên 10.00'],
    pl: ['GST 9% od 10.00', 'GST 8.5% od 10.00'],
  };
  for (const language of LANGS) {
    const { texts } = await receipt(n.eightHalf, language);
    t.deepEqual(
      rows[language].map((w) => after(texts, w)),
      ['0.90', '0.85'],
      `${language}: "${rows[language][1]}"; 9% as before`
    );
  }
  // A line's mark shows the rate its SR or ZR template stores: one at 8.5%.
  const marked: SgReceipt = {
    ...SG_MIXED,
    lines: [
      { code: 'SR', rate: '8.5', kind: 'standard' },
      { code: 'ZR', rate: '0', kind: 'zero' },
    ],
    gst: [{ rate: '8.5', base: '12.50', amount: '1.06' }],
  };
  const plain: SgReceipt = {
    ...marked,
    lines: [{ code: 'SR', rate: '8.5', kind: 'standard' }],
    gst: [{ rate: '8.5', base: null, amount: '1.06' }],
    mixed: false,
    allStandardRated: true,
    anyUncoded: false,
    priceIncludesGst: true,
  };
  const words = {
    en: ['· 8.5% SR', 'GST 8.5% on 12.50', 'GST 8.5%'],
    vi: ['· 8.5% SR', 'GST 8.5% trên 12.50', 'GST 8.5%'],
    pl: ['· 8.5% SR', 'GST 8.5% od 12.50', 'GST 8.5%'],
  };
  for (const language of LANGS) {
    const mixed = (await renderReceipt(sgRegistered(marked, { language })))
      .texts;
    const alone = (await renderReceipt(sgRegistered(plain, { language })))
      .texts;
    t.deepEqual(
      [
        marks(mixed),
        after(mixed, words[language][1]),
        after(alone, words[language][2]),
      ],
      [[words[language][0], W.zr], '1.06', '1.06'],
      `${language}: "${words[language][0]}", "${words[language][1]}", "${words[language][2]}"; 0% as before`
    );
  }
  // The rate follows the paper's number style, as the amounts beside it do:
  // in a comma style it is "8,5" beside "12,50", in the receipt's own words.
  const comma = (
    await renderReceipt({
      ...sgRegistered(marked, { language: 'pl' }),
      numberStyle: amountStyle('pl-PL', 'SGD'),
    })
  ).texts;
  t.deepEqual(
    [marks(comma), after(comma, 'GST 8,5% od 12,50')],
    [['· 8,5% SR', W.zr], '1,06'],
    'a comma number style: "· 8,5% SR" and "GST 8,5% od 12,50"'
  );
  t.end();
});

test('S4-2 (sweep-3a): two rates whose GST, each rounded, is a cent short of the stored tax: the cent on the larger row, the rows adding up to it', async (t) => {
  // SR 10.05 × 9% = 0.9045 and 7% of 1.05 = 0.0735: rounded each, 0.90 and
  // 0.07; the stored tax row (one per account) rounds their sum, 0.978, to
  // 0.98. The cent left goes on the largest row, 9%.
  n.twoRatesCent = await sell(
    [
      [SR_ITEM, 10.05, 'SR'],
      [OWN_ITEM, 1.05, OWN_SEVEN],
    ],
    20
  );
  const { m, texts } = await receipt(n.twoRatesCent);
  t.deepEqual(
    [m.taxTotal, m.sg?.gst],
    [
      '0.98',
      [
        { rate: '9', base: '10.05', amount: '0.91' },
        { rate: '7', base: '1.05', amount: '0.07' },
      ],
    ],
    'the stored tax 0.98; 9% 0.90 + the cent = 0.91, 7% 0.07'
  );
  t.equal(
    (m.sg?.gst ?? [])
      .reduce((a, g) => a + Math.round(Number(g.amount) * 100), 0)
      .toString(),
    '98',
    'the rows add up to the stored tax'
  );
  t.deepEqual(
    [after(texts, 'GST 9% on 10.05'), after(texts, 'GST 7% on 1.05')],
    ['0.91', '0.07'],
    'on paper: one row a rate, the cent on 9%'
  );
  t.end();
});

test('S4-5 (sweep-3a): the refund of a mixed sale, through the till’s return: each line negative, "GST 9% on -12.50", never the sentence', async (t) => {
  const sale = invoiceOf([
    [SR_ITEM, 12.5, 'SR'],
    [ZR_ITEM, 8, 'ZR'],
  ]);
  await sale.runFormulas();
  await sale.sync();
  await sale.submit();
  const out = (await recordReturn(fyo, n.session, {
    idempotencyKey: k('till-return'),
    draftedBy: 'Sample Cashier',
    returnAgainst: sale.name,
    lines: [
      { item: SR_ITEM, quantity: 1 },
      { item: ZR_ITEM, quantity: 1 },
    ],
  })) as Any;
  n.mixedRefund = out.sale.invoice;
  const { m } = await receipt(n.mixedRefund);
  t.deepEqual(
    [
      m.isReturn,
      m.lines.map((l) => l.amount),
      m.sg?.mixed,
      m.sg?.gst,
      m.sg?.priceIncludesGst,
    ],
    [
      true,
      ['-12.50', '-8.00'],
      true,
      [{ rate: '9', base: '-12.50', amount: '-1.13' }],
      false,
    ],
    'the model: a refund, each line negative, GST 9% on the SR line’s base, negative; no sentence'
  );
  const rows = {
    en: 'GST 9% on -12.50',
    vi: 'GST 9% trên -12.50',
    pl: 'GST 9% od -12.50',
  };
  for (const language of LANGS) {
    const { texts } = await receipt(n.mixedRefund, language);
    const line = (item: string) =>
      texts.slice(texts.indexOf(item) + 1, texts.indexOf(item) + 4);
    t.deepEqual(
      [
        line(SR_ITEM),
        line(ZR_ITEM),
        after(texts, rows[language]),
        texts.includes(W.sentence),
      ],
      [
        [`-1 ${W.unit[language]} × 12.50`, W.sr, '-12.50'],
        [`-1 ${W.unit[language]} × 8.00`, W.zr, '-8.00'],
        '-1.13',
        false,
      ],
      `${language}: each line negative after its mark; "${rows[language]}" -1.13; never the sentence`
    );
  }
  t.end();
});

/* ------------------------------------------------------------------ */
/* Print sweep 2 (D, the lead's L21): a line's discount                */
/* ------------------------------------------------------------------ */

test('print sweep 2 (D): a line’s discount is the invoice’s own for that line: an amount (per unit, times the quantity) or a percentage, the discount before or after tax', async (t) => {
  const [expense] = (await fyo.db.getAllRaw('Account', {
    fields: ['name'],
    filters: { rootType: 'Expense', isGroup: false },
    orderBy: 'name',
    order: 'asc',
  })) as { name: string }[];
  await write('update_accounting_settings', {
    enableDiscounting: true,
    discountAccount: expense.name,
  });
  /** A till sale: 2 × 100.00 on SR (9%), with the line's discount. */
  const sold = async (line: Record<string, unknown>, afterTax: boolean) => {
    const inv = fyo.doc.getNewDoc(ModelNameEnum.SalesInvoice, {
      party: CUSTOMER,
      date: parseCalendarDate(DAY),
      tillSession: n.session,
      isPOS: true,
      discountAfterTax: afterTax,
      items: [
        { item: SR_ITEM, rate: fyo.pesa(100), quantity: 2, tax: 'SR', ...line },
      ],
    } as DocValueMap);
    await inv.runFormulas();
    await inv.sync();
    return inv;
  };
  /** #145: a sale's stored grand total and GST rows, as saved. */
  const storedTotals = async (name: string) => {
    const [row] = (await fyo.db.getAllRaw(ModelNameEnum.SalesInvoice, {
      fields: ['grandTotal'],
      filters: { name },
    })) as Any[];
    const taxes = (await fyo.db.getAllRaw(ModelNameEnum.TaxSummary, {
      fields: ['amount'],
      filters: { parent: name },
      orderBy: 'idx',
      order: 'asc',
    })) as Any[];
    return [
      Number(row.grandTotal).toFixed(2),
      taxes.map((x) => Number(x.amount).toFixed(2)),
    ];
  };
  const amount = {
    setItemDiscountAmount: true,
    itemDiscountAmount: fyo.pesa(10),
  };
  const percent = { itemDiscountPercent: 10 };
  const cases: [string, Record<string, unknown>, boolean, string][] = [
    ['10.00 off each unit, before tax', amount, false, '20.00'],
    ['10% off, before tax', percent, false, '20.00'],
    ['10.00 off each unit, after tax', amount, true, '20.00'],
    ['10% off, after tax: of 218.00 with GST', percent, true, '21.80'],
  ];
  const firstSave: Any[] = [];
  for (const [what, line, afterTax, expected] of cases) {
    const inv = await sold(line, afterTax);
    firstSave.push([what, ...(await storedTotals(inv.name!))]);
    const { m } = await receipt(inv.name!);
    t.deepEqual(
      [m.lines[0].amount, m.lines[0].discount, m.lines[0].discountIncludesTax],
      ['200.00', expected, afterTax],
      `${what}: the line’s discount ${expected}${
        afterTax ? ', including its GST' : ''
      }`
    );
    // The lead's S3-1 decision: after tax, the line's discount row says
    // "incl. GST" on this GST-registered company's receipt (the lead,
    // 12-14), in the receipt's words; before tax, as before.
    t.ok(m.sg, 'a GST-registered company’s receipt');
    for (const language of LANGS) {
      const { texts } = await receipt(inv.name!, language);
      const label = (afterTax ? W.discountInclGst : W.discount)[language];
      const qty = `2 ${W.unit[language]} × 100.00`;
      const row = texts.indexOf(qty);
      t.deepEqual(
        texts.slice(row, row + 4),
        [qty, '200.00', label, `-${expected}`],
        `${what}: ${language}: drawn under the line as "${label}" -${expected}`
      );
    }
    t.equal(
      Math.round(
        (Number(m.netTotal) -
          Number(m.discountTotal) +
          Number(m.taxTotal) -
          Number(m.grandTotal)) *
          100
      ),
      0,
      `${what}: net − the discount row + GST is the total, as before`
    );
  }
  // #145: one save stores the totals the sale posts with; 10% after tax is
  // 21.80 off 218.00, 1.80 of it GST (#122), so 196.20 and 16.20.
  t.deepEqual(
    firstSave,
    [
      ['10.00 off each unit, before tax', '196.20', ['16.20']],
      ['10% off, before tax', '196.20', ['16.20']],
      ['10.00 off each unit, after tax', '198.00', ['16.35']],
      ['10% off, after tax: of 218.00 with GST', '196.20', ['16.20']],
    ],
    'the first save stores the grand total and the GST row the sale posts with, 10% after tax too'
  );
  t.end();
});

// The verifier's S3-3: on a return, Invoice.getDiscountAmount gives an
// amount line and a percentage line opposite signs (the amount times the
// negative quantity, the percentage of the negative amount, each negated),
// so the receipt takes the line's discount without its sign, as the sale's.
test('print sweep 2 (D, S3-3): a refund through the till’s return: an amount line’s discount and a percentage line’s are each shown as the sale’s, never with opposite signs', async (t) => {
  const sale = fyo.doc.getNewDoc(ModelNameEnum.SalesInvoice, {
    party: CUSTOMER,
    date: parseCalendarDate(DAY),
    items: [
      {
        item: SR_ITEM,
        rate: fyo.pesa(100),
        quantity: 2,
        tax: 'SR',
        setItemDiscountAmount: true,
        itemDiscountAmount: fyo.pesa(10),
      },
      {
        item: ZR_ITEM,
        rate: fyo.pesa(100),
        quantity: 2,
        tax: 'ZR',
        itemDiscountPercent: 10,
      },
    ],
  } as DocValueMap);
  await sale.runFormulas();
  await sale.sync();
  await sale.submit();
  const out = (await recordReturn(fyo, n.session, {
    idempotencyKey: k('till-return'),
    draftedBy: 'Sample Cashier',
    returnAgainst: sale.name,
    lines: [
      { item: SR_ITEM, quantity: 2 },
      { item: ZR_ITEM, quantity: 2 },
    ],
  })) as Any;
  const refund = out.sale.invoice as string;
  const { m } = await receipt(refund);
  t.deepEqual(
    [
      m.isReturn,
      m.lines.map((l) => [l.amount, l.discount, l.discountIncludesTax]),
    ],
    [
      true,
      [
        ['-200.00', '20.00', false],
        ['-200.00', '20.00', false],
      ],
    ],
    'the model: each line negative, its discount 20.00 as the sale’s (10.00 off each of 2 units; 10% of 200.00), the same sign for both'
  );
  t.deepEqual(
    [m.netTotal, m.discountTotal],
    ['-400.00', '40.00'],
    'the model: before tax -400.00, the Discount row 40.00 (a magnitude)'
  );
  // Issue 120 (L43): a refund's discounts give part of it back, so they
  // are drawn without a minus, each line's and the Discount row, and the
  // rows add up as read (before tax + Discount + GST = total).
  const net = { en: 'Before tax', vi: 'Trước thuế', pl: 'Netto' };
  for (const language of LANGS) {
    const { texts } = await receipt(refund, language);
    /** The amount drawn on the line's discount row, under `item`. */
    const off = (item: string) => {
      const i = texts.indexOf(W.discount[language], texts.indexOf(item));
      return i < 0 ? '(no discount row)' : texts[i + 1];
    };
    const totals = texts.indexOf(net[language]);
    t.deepEqual(
      [off(SR_ITEM), off(ZR_ITEM), texts.slice(totals, totals + 4)],
      [
        '20.00',
        '20.00',
        [net[language], '-400.00', W.discount[language], '40.00'],
      ],
      `${language}: each line’s discount drawn as 20.00 and the Discount row as 40.00, without a minus (they give back)`
    );
  }
  t.end();
});

/* ------------------------------------------------------------------ */
/* #120 L17: the till refuses customer-accounting (SRCA-S) lines        */
/* ------------------------------------------------------------------ */

const L17 = {
  company: 'Sample Prescribed Goods Pte Ltd (synthetic)',
  customer: 'Sample Counter Buyer (synthetic)',
  supplier: 'Sample Wholesaler (synthetic)',
  place: 'Sample Shop Floor (synthetic)',
  cashier: 'Sample Cashier',
  /** Stocked, on SRCA-S, 1,500.00. */
  phone: 'Sample Prescribed Phone (synthetic)',
  /** Not stocked, on SRCA-S, 40.00. */
  card: 'Sample Prescribed Memory Card (synthetic)',
  /** Stocked, on SR, 20.00 (GST 1.80). */
  cover: 'Sample Phone Cover (synthetic)',
};

/** The refusals' words (tillWrites.ts refuseCustomerAccounting), written out. */
const L17_SALE = (named: string) =>
  `${named} under customer accounting (GST code SRCA-S). Goods under customer accounting need a tax invoice with the customer's GST registration number, which a till receipt isn't: make this sale as a sales invoice. Nothing was recorded.`;
const L17_RETURN = (named: string, invoice: string) =>
  `${named} under customer accounting (GST code SRCA-S). Goods under customer accounting need a tax invoice with the customer's GST registration number, which a till receipt isn't: make the refund as a credit note against the original invoice, ${invoice}. Nothing was recorded.`;

/** What a till write threw; null when it recorded. */
async function thrown(write: Promise<unknown>): Promise<Any> {
  try {
    await write;
  } catch (e) {
    return e;
  }
  return null;
}

{
  const ca: Fyo = getTestFyo();
  const c: Record<string, string> = {};
  let caSeq = 0;
  const caKey = (s: string) => `sg-till-l17-${s}-${++caSeq}`;
  type Lines = [string, number][];
  const asked = (lines: Lines) =>
    lines.map(([item, quantity]) => ({ item, quantity }));
  const sale = (lines: Lines, paid: string) => ({
    idempotencyKey: caKey('sale'),
    draftedBy: L17.cashier,
    customer: L17.customer,
    lines: asked(lines),
    payments: [{ method: 'Cash', amount: paid }],
  });
  const giveBack = (returnAgainst: string, lines: Lines) => ({
    idempotencyKey: caKey('return'),
    draftedBy: L17.cashier,
    returnAgainst,
    lines: asked(lines),
  });

  /** The rows a till write leaves, and the session's own row. */
  async function stored() {
    const count = async (schemaName: string) =>
      (await ca.db.getAllRaw(schemaName, { fields: ['name'] })).length;
    const [session] = await ca.db.getAllRaw(ModelNameEnum.TillSession, {
      fields: ['name', 'status', 'closedAt', 'batch', 'modified'],
      filters: { name: c.session },
    });
    return {
      invoices: await count(ModelNameEnum.SalesInvoice),
      payments: await count(ModelNameEnum.Payment),
      shipments: await count(ModelNameEnum.Shipment),
      sessions: await count(ModelNameEnum.TillSession),
      session: JSON.stringify(session),
    };
  }

  /**
   * What a till write threw, and the documents saved while it ran (the
   * call store's own AgentToolCall left out): a refusal before the first
   * save leaves none, not even inside the transaction it rolls back.
   */
  async function savedDuring(write: () => Promise<unknown>) {
    const saved: string[] = [];
    const sync = Doc.prototype.sync;
    Doc.prototype.sync = async function (this: Doc) {
      if (this.schemaName !== 'AgentToolCall') saved.push(this.schemaName);
      return sync.call(this);
    };
    try {
      return { e: await thrown(write()), saved };
    } finally {
      Doc.prototype.sync = sync;
    }
  }

  /** The items and codes of an invoice's lines, in order. */
  const linesOf = async (invoice: string) =>
    (
      (await ca.db.getAllRaw('SalesInvoiceItem', {
        fields: ['item', 'tax'],
        filters: { parent: invoice },
        orderBy: 'idx',
        order: 'asc',
      })) as { item: string; tax: string }[]
    ).map((r) => `${r.item} ${r.tax}`);

  /**
   * A sale posted as a sales invoice outside the till (as older data is
   * built), its stocked lines shipped and posted: unpaid, so its return
   * refunds nothing.
   */
  async function postedSale(lines: Lines) {
    const date = parseCalendarDate(c.today)!;
    const inv = ca.doc.getNewDoc(ModelNameEnum.SalesInvoice, {
      party: L17.customer,
      date,
    });
    for (const [item, quantity] of lines) {
      await inv.append('items', {});
      const row = (inv.items as Doc[]).at(-1)!;
      await row.set('item', item);
      await row.set('quantity', quantity);
    }
    await inv.sync();
    // task gstn: as posted before L-gstn-1 (sgBeforeGstn.ts).
    await submitAsBeforeGstn(inv);
    const shp = ca.doc.getNewDoc(ModelNameEnum.Shipment, {
      party: L17.customer,
      date,
      backReference: inv.name,
    });
    for (const r of inv.items as Doc[]) {
      if (r.item === L17.card) continue;
      await shp.append('items', {
        item: r.item as string,
        location: L17.place,
        quantity: r.quantity as number,
        rate: r.rate as Any,
      });
    }
    await shp.sync();
    await shp.submit();
    return inv.name!;
  }

  test("L17 setup: a registered Singapore company, stock at the till's place, a session open there", async (t) => {
    const year = new Date().getFullYear();
    const options = await resolveSetupWizardOptions(ca, {
      country: 'Singapore',
      companyName: L17.company,
      bankName: 'Sample Bank',
      fiscalYearStart: `${year}-01-01`,
      fiscalYearEnd: `${year}-12-31`,
    });
    await setupInstance(':memory:', options, ca);
    const settings = await ca.doc.getDoc(ModelNameEnum.AccountingSettings);
    await settings.setAndSync({
      taxId: UEN,
      gstRegistrationNumber: GST_NO,
    } as DocValueMap);
    for (const [name, role] of [
      [L17.customer, 'Customer'],
      [L17.supplier, 'Supplier'],
    ])
      await invokeAgentTool(ca, 'create_party', {
        idempotencyKey: caKey('party'),
        ...who,
        name,
        role,
      });
    const [cash] = (await ca.db.getAllRaw('Account', {
      fields: ['name'],
      filters: { accountType: 'Cash', isGroup: false },
      orderBy: 'name',
      order: 'asc',
    })) as { name: string }[];
    await (
      await ca.doc.getDoc('PaymentMethod', 'Cash')
    ).setAndSync('account', cash.name);
    await ca.doc.getNewDoc('Location', { name: L17.place }).sync();
    await ca.db.update('POSSettings', { inventory: L17.place });
    await ca.singles.POSSettings!.load();
    for (const [name, rate, tax, trackItem] of [
      [L17.phone, 1500, 'SRCA-S', true],
      [L17.card, 40, 'SRCA-S', false],
      [L17.cover, 20, 'SR', true],
    ] as [string, number, string, boolean][])
      await ca.doc
        .getNewDoc('Item', {
          name,
          rate: ca.pesa(rate),
          for: 'Both',
          trackItem,
          tax,
          incomeAccount: 'Sales Income',
        })
        .sync();
    c.today = await companyToday(ca);
    const received = ca.doc.getNewDoc('PurchaseReceipt', {
      party: L17.supplier,
      date: parseCalendarDate(c.today),
    });
    for (const item of [L17.phone, L17.cover])
      await received.append('items', {
        item,
        location: L17.place,
        quantity: 10,
        rate: ca.pesa(5),
      });
    await received.sync();
    await received.submit();
    const opened = await openTillSession(ca, {
      cashier: L17.cashier,
      openingCount: [{ denomination: 50, count: 1 }],
    });
    c.session = opened.session;
    t.deepEqual(
      [
        await ca.getValue(ModelNameEnum.TillSession, c.session, 'location'),
        await ca.getValue('Item', L17.phone, 'tax'),
      ],
      [L17.place, 'SRCA-S'],
      `session ${c.session} open at the shop floor; the phone's template SRCA-S`
    );
    t.end();
  });

  test('L17 unchanged: an SR sale, and the return of a posted SR sale, go through the till as before', async (t) => {
    const sold = (await recordSale(
      ca,
      c.session,
      sale([[L17.cover, 1]], '21.80')
    )) as Any;
    t.deepEqual(
      [
        sold.replayed,
        await linesOf(sold.sale.invoice),
        Boolean(sold.sale.shipment),
        sold.sale.payments.map((p: Any) => p.amount),
      ],
      [false, [`${L17.cover} SR`], true, ['21.80']],
      'the SR sale: recorded, with its shipment and its payment'
    );
    c.srSale = await postedSale([[L17.cover, 2]]);
    const back = (await recordReturn(
      ca,
      c.session,
      giveBack(c.srSale, [[L17.cover, 1]])
    )) as Any;
    t.deepEqual(
      [
        back.replayed,
        back.sale.isReturn,
        await linesOf(back.sale.invoice),
        Boolean(back.sale.shipment),
      ],
      [false, true, [`${L17.cover} SR`], true],
      'its return: the credit note on SR and the goods back'
    );
    t.end();
  });

  test('L17: a till sale with an SRCA-S line is refused, naming it; nothing is stored; the same key is refused again, never replayed', async (t) => {
    const before = await stored();
    const body = sale([[L17.phone, 1]], '1500.00');
    const { e, saved } = await savedDuring(() =>
      recordSale(ca, c.session, body)
    );
    t.deepEqual(
      [
        e?.code,
        e?.details?.reason,
        e?.details?.field,
        e?.details?.items,
        e?.details?.code,
      ],
      [
        'BUSINESS_RULE_VIOLATION',
        'TILL_CUSTOMER_ACCOUNTING',
        'lines',
        [L17.phone],
        'SRCA-S',
      ],
      'refused: TILL_CUSTOMER_ACCOUNTING, on the lines, the phone named'
    );
    t.equal(
      e?.message,
      L17_SALE(`"${L17.phone}" is`),
      'its words: the item, why, and the way out (a sales invoice)'
    );
    const answer = tillError(e);
    t.deepEqual(
      [
        answer.status,
        answer.code,
        answer.details.coreCode,
        answer.details.items,
        answer.message,
      ],
      [
        409,
        'TILL_CUSTOMER_ACCOUNTING',
        'TILL_CUSTOMER_ACCOUNTING',
        [L17.phone],
        e?.message,
      ],
      "the route's answer: 409 TILL_CUSTOMER_ACCOUNTING (TILL_CODES), the items and the words kept"
    );
    t.deepEqual(
      saved,
      [],
      'refused before the first save: no document saved, even inside the transaction'
    );
    t.deepEqual(
      await stored(),
      before,
      'nothing stored: no invoice, payment or shipment; the session as it was'
    );
    const again = await thrown(recordSale(ca, c.session, body));
    t.deepEqual(
      [again?.details?.reason, again?.message],
      ['TILL_CUSTOMER_ACCOUNTING', e?.message],
      'the same key and body again: refused the same way, not replayed'
    );
    const [call] = (await ca.db.getAllRaw('AgentToolCall', {
      fields: ['status', 'attempts', 'referenceName'],
      filters: { name: body.idempotencyKey },
    })) as Any[];
    t.deepEqual(
      [call?.status, call?.attempts, call?.referenceName ?? null],
      ['failed', 2, null],
      'its call record: failed, after two attempts, with no document: no success to replay'
    );
    t.deepEqual(await stored(), before, 'still nothing stored');
    t.end();
  });

  test('L17: a mixed sale (SR and SRCA-S) is refused too, naming each SRCA-S item once, in line order; nothing stored', async (t) => {
    const before = await stored();
    // 21.80 (SR, with GST) + 2 × 1,500.00 + 2 × 40.00 (SRCA-S, no GST).
    const e = await thrown(
      recordSale(
        ca,
        c.session,
        sale(
          [
            [L17.cover, 1],
            [L17.phone, 1],
            [L17.card, 2],
            [L17.phone, 1],
          ],
          '3101.80'
        )
      )
    );
    t.deepEqual(
      [e?.details?.reason, e?.details?.items, e?.message],
      [
        'TILL_CUSTOMER_ACCOUNTING',
        [L17.phone, L17.card],
        L17_SALE(`"${L17.phone}" and "${L17.card}" are`),
      ],
      'refused, naming the phone and the card, not the SR cover'
    );
    t.deepEqual(await stored(), before, 'nothing stored');
    t.end();
  });

  test('L17: pricing a sale with an SRCA-S line is refused as the sale is, before payment; an SR price as before', async (t) => {
    const before = await stored();
    const price = (lines: Lines) =>
      priceSale(ca, c.session, {
        customer: L17.customer,
        lines: asked(lines),
      });
    const e = await thrown(price([[L17.phone, 1]]));
    t.deepEqual(
      [
        e?.code,
        e?.details?.reason,
        e?.details?.field,
        e?.details?.items,
        e?.details?.code,
        e?.message,
      ],
      [
        'BUSINESS_RULE_VIOLATION',
        'TILL_CUSTOMER_ACCOUNTING',
        'lines',
        [L17.phone],
        'SRCA-S',
        L17_SALE(`"${L17.phone}" is`),
      ],
      "the phone's price: refused with the sale's reason, detail and words"
    );
    t.deepEqual(
      [tillError(e).status, tillError(e).code, tillError(e).details.items],
      [409, 'TILL_CUSTOMER_ACCOUNTING', [L17.phone]],
      "the price route's answer: 409 TILL_CUSTOMER_ACCOUNTING, the items kept"
    );
    const mixed = await thrown(
      price([
        [L17.cover, 1],
        [L17.card, 2],
      ])
    );
    t.deepEqual(
      [mixed?.details?.reason, mixed?.details?.items],
      ['TILL_CUSTOMER_ACCOUNTING', [L17.card]],
      'beside SR: refused, naming the card only'
    );
    const sr = (await price([[L17.cover, 2]])) as Any;
    t.deepEqual(
      [sr.priced.netTotal, sr.priced.taxTotal, sr.priced.grandTotal],
      ['40.00', '3.60', '43.60'],
      'an SR price: 2 × 20.00 + 9% GST = 43.60, as before'
    );
    t.deepEqual(await stored(), before, 'nothing stored by any price');
    t.end();
  });

  test('L17: the return of a posted sale is refused when a line it returns is on SRCA-S, nothing stored; its SR line alone still returns', async (t) => {
    c.caSale = await postedSale([
      [L17.phone, 2],
      [L17.cover, 1],
      [L17.card, 1],
    ]);
    t.deepEqual(
      await linesOf(c.caSale),
      [`${L17.phone} SRCA-S`, `${L17.cover} SR`, `${L17.card} SRCA-S`],
      'the sale posted outside the till, on SRCA-S and SR'
    );
    const before = await stored();
    const { e, saved } = await savedDuring(() =>
      recordReturn(ca, c.session, giveBack(c.caSale, [[L17.phone, 1]]))
    );
    t.deepEqual(
      [e?.code, e?.details?.reason, e?.details?.field, e?.details?.items],
      [
        'BUSINESS_RULE_VIOLATION',
        'TILL_CUSTOMER_ACCOUNTING',
        'lines',
        [L17.phone],
      ],
      'a phone back: refused, the phone named'
    );
    t.equal(
      e?.message,
      L17_RETURN(`"${L17.phone}" is`, c.caSale),
      'its words: the way out is a credit note against the original invoice'
    );
    t.deepEqual(
      [tillError(e).status, tillError(e).code, tillError(e).details.items],
      [409, 'TILL_CUSTOMER_ACCOUNTING', [L17.phone]],
      "the return route's answer: 409 TILL_CUSTOMER_ACCOUNTING, the items kept"
    );
    t.deepEqual(
      saved,
      [],
      'refused before the first save: no document saved, even inside the transaction'
    );
    t.deepEqual(
      await stored(),
      before,
      'nothing stored: no credit note, refund or goods back; the session as it was'
    );
    const all = await thrown(
      recordReturn(
        ca,
        c.session,
        giveBack(c.caSale, [
          [L17.cover, 1],
          [L17.card, 1],
          [L17.phone, 2],
        ])
      )
    );
    t.deepEqual(
      [all?.details?.items, all?.message],
      [
        [L17.phone, L17.card],
        L17_RETURN(`"${L17.phone}" and "${L17.card}" are`, c.caSale),
      ],
      "everything back: refused, the phone and the card named in the sale's line order"
    );
    t.deepEqual(await stored(), before, 'nothing stored');
    const cover = (await recordReturn(
      ca,
      c.session,
      giveBack(c.caSale, [[L17.cover, 1]])
    )) as Any;
    t.deepEqual(
      [
        cover.replayed,
        await linesOf(cover.sale.invoice),
        Boolean(cover.sale.shipment),
      ],
      [false, [`${L17.cover} SR`], true],
      'the SR cover alone: its credit note, on SR only, and its goods back'
    );
    t.end();
  });

  closeTestFyo(ca, __filename);
}

{
  const us: Fyo = getTestFyo();
  let usSeq = 0;
  const usKey = (s: string) => `sg-till-l17-us-${s}-${++usSeq}`;
  const BUYER = 'Sample US Walk-in (synthetic)';
  const GADGET = 'Sample US Gadget (synthetic)';
  const OWN_TAX = 'Sample Tax Payable (synthetic)';
  const CASHIER = 'Sample US Cashier';

  test('L17, the lead\'s required test: a company without the Singapore pack sells and returns at the till on a template it named "SRCA-S", as before', async (t) => {
    const year = new Date().getFullYear();
    const options = await resolveSetupWizardOptions(us, {
      country: 'United States',
      companyName: 'Sample Corner Store LLC (synthetic)',
      fiscalYearStart: `${year}-01-01`,
      fiscalYearEnd: `${year}-12-31`,
    });
    await setupInstance(':memory:', options, us);
    await us.doc
      .getNewDoc('Account', {
        name: OWN_TAX,
        parentAccount: 'Duties and Taxes',
        rootType: 'Liability',
        accountType: 'Tax',
        isGroup: false,
      })
      .sync();
    await us.doc
      .getNewDoc('Tax', {
        name: 'SRCA-S',
        details: [{ account: OWN_TAX, rate: 5 }],
      })
      .sync();
    const [income] = (await us.db.getAllRaw('Account', {
      fields: ['name'],
      filters: { rootType: 'Income', isGroup: false },
      orderBy: 'name',
      order: 'asc',
    })) as { name: string }[];
    await us.doc
      .getNewDoc('Item', {
        name: GADGET,
        rate: us.pesa(12),
        for: 'Both',
        incomeAccount: income.name,
        tax: 'SRCA-S',
      })
      .sync();
    await us.doc
      .getNewDoc('Party', {
        name: BUYER,
        role: 'Customer',
        defaultAccount: 'Debtors',
      })
      .sync();
    const { session } = await openTillSession(us, {
      cashier: CASHIER,
      openingCount: [{ denomination: 10, count: 5 }],
    });
    const taxesOf = async (invoice: string) =>
      (
        (await us.db.getAllRaw('SalesInvoiceItem', {
          fields: ['tax'],
          filters: { parent: invoice },
        })) as { tax: string }[]
      ).map((r) => r.tax);
    // 2 × 12.00 + 5% = 25.20.
    const priced = (await priceSale(us, session, {
      customer: BUYER,
      lines: [{ item: GADGET, quantity: 2 }],
    })) as Any;
    t.deepEqual(
      [priced.priced.taxTotal, priced.priced.grandTotal],
      ['1.20', '25.20'],
      'a price on its own "SRCA-S" (5%): 24.00 + 1.20 = 25.20'
    );
    const sold = (await recordSale(us, session, {
      idempotencyKey: usKey('sale'),
      draftedBy: CASHIER,
      customer: BUYER,
      lines: [{ item: GADGET, quantity: 2 }],
      payments: [{ method: 'Cash', amount: '25.20' }],
    })) as Any;
    t.deepEqual(
      [sold.replayed, await taxesOf(sold.sale.invoice)],
      [false, ['SRCA-S']],
      'a till sale on its own "SRCA-S": recorded, its line on that template'
    );
    const posted = us.doc.getNewDoc(ModelNameEnum.SalesInvoice, {
      party: BUYER,
      date: parseCalendarDate(await companyToday(us)),
    });
    await posted.append('items', {});
    const row = (posted.items as Doc[]).at(-1)!;
    await row.set('item', GADGET);
    await row.set('quantity', 2);
    await posted.sync();
    await posted.submit();
    const back = (await recordReturn(us, session, {
      idempotencyKey: usKey('return'),
      draftedBy: CASHIER,
      returnAgainst: posted.name,
      lines: [{ item: GADGET, quantity: 1 }],
    })) as Any;
    t.deepEqual(
      [back.replayed, back.sale.isReturn, await taxesOf(back.sale.invoice)],
      [false, true, ['SRCA-S']],
      'the return of a posted sale on it, through the till: recorded'
    );
    t.end();
  });

  closeTestFyo(us, __filename);
}

/* ------------------------------------------------------------------ */
/* Issue 120 (sweep 3, A): the GST base the sale or refund was taxed on */
/* ------------------------------------------------------------------ */

{
  const gb: Fyo = getTestFyo({ postingGate: approvalsPostingGate });
  const g: Record<string, string> = {};
  let gbSeq = 0;
  const gbKey = (s: string) => `sg-till-gst-base-${s}-${++gbSeq}`;
  const TOKEN = 'test-approver-token-sg-gst-base-0123456789';
  const BUYER = 'Sample Base Walk-in (synthetic)';
  const SR_LINE = 'Sample Base Bagel (synthetic)';
  const ZR_LINE = 'Sample Base Scone (synthetic)';
  const CASHIER = 'Sample Cashier';
  const ON = { en: 'on', vi: 'trên', pl: 'od' };

  const discounting = (on: boolean) =>
    invokeAgentTool(gb, 'update_accounting_settings', {
      idempotencyKey: gbKey('settings'),
      ...who,
      enableDiscounting: on,
    });

  /**
   * A till sale after tax, paid in cash: 2 × 100.00 on SR and 2 × 100.00
   * on ZR, each line with its discount.
   */
  async function soldAfterTax(
    sr: Record<string, unknown>,
    zr: Record<string, unknown>
  ) {
    const inv = gb.doc.getNewDoc(ModelNameEnum.SalesInvoice, {
      party: BUYER,
      date: parseCalendarDate(g.today),
      tillSession: g.session,
      isPOS: true,
      discountAfterTax: true,
    } as DocValueMap);
    for (const [item, tax, off] of [
      [SR_LINE, 'SR', sr],
      [ZR_LINE, 'ZR', zr],
    ] as [string, string, Record<string, unknown>][])
      await inv.append('items', {
        item,
        quantity: 2,
        rate: gb.pesa(100),
        tax,
        ...off,
      });
    await inv.runFormulas();
    await inv.sync();
    const total = (inv.grandTotal as Any).float as number;
    const pay = gb.doc.getNewDoc('Payment', {
      party: BUYER,
      date: inv.date as Date,
      paymentType: 'Receive',
      paymentMethod: 'Cash',
      account: inv.account as string,
      paymentAccount: g.cash,
      amount: gb.pesa(total),
      tillSession: g.session,
    });
    await pay.append('for', {
      referenceType: 'SalesInvoice',
      referenceName: inv.name,
      amount: gb.pesa(total),
    });
    await pay.sync();
    return inv.name!;
  }

  /** The till's refund of the whole sale, a draft in the session. */
  const refundedInFull = async (sale: string) =>
    (
      (await recordReturn(gb, g.session, {
        idempotencyKey: gbKey('return'),
        draftedBy: CASHIER,
        returnAgainst: sale,
        lines: [
          { item: SR_LINE, quantity: 2 },
          { item: ZR_LINE, quantity: 2 },
        ],
      })) as Any
    ).sale.invoice as string;

  /**
   * The session's close, counted as expected, its batch approved by a
   * Human and posted; then the next session is opened.
   */
  async function closeAndReopen() {
    const body = {
      closingCount: [{ denomination: '1', count: 0 }],
      cashOut: null,
      closedBy: CASHIER,
    };
    const { preview } = (await previewClose(gb, g.session, {
      ...body,
      idempotencyKey: gbKey('preview'),
    })) as Any;
    const cents = Math.round(
      Number(
        (preview.expected as Any[]).find((r) => r.type === 'Cash')?.expected
      ) * 100
    );
    const closed = (await closeSession(gb, g.session, {
      ...body,
      closingCount: [
        { denomination: '1', count: Math.floor(cents / 100) },
        ...(cents % 100 ? [{ denomination: '0.01', count: cents % 100 }] : []),
      ],
      idempotencyKey: gbKey('close'),
    })) as Any;
    await decideBatch(
      gb,
      closed.batch.id,
      {
        decision: 'approve',
        approverId: 'human-1',
        approverKind: 'human',
        reason: 'counted',
      },
      TOKEN
    );
    const posted = await postUiBatch(gb, closed.batch.id, CASHIER);
    g.session = (
      await openTillSession(gb, {
        cashier: CASHIER,
        openingCount: [{ denomination: 1, count: 1000 }],
      })
    ).session;
    return posted.result.complete as boolean;
  }

  /**
   * The receipt's status and GST rows, and on paper, in en, vi and pl,
   * the GST line and the figure drawn after it.
   */
  async function gstRead(invoice: string) {
    const m = await tillReceiptModel(gb, invoice);
    const paper: string[][] = [];
    for (const language of LANGS) {
      const { texts } = await renderReceipt(
        await tillReceiptModel(gb, invoice, { language })
      );
      const at = texts.findIndex((x) => x.startsWith('GST 9% '));
      paper.push([texts[at], texts[at + 1]]);
    }
    return [m.status, m.sg?.gst, paper];
  }
  /** What gstRead gives for a receipt whose GST is `amount` on `base`. */
  const reads = (status: string, base: string, amount: string) => [
    status,
    [{ rate: '9', base, amount }],
    LANGS.map((l) => [`GST 9% ${ON[l]} ${base}`, amount]),
  ];

  test('the GST base (sweep 3, A), setup: a registered Singapore company whose sessions post through the approver’s batch, discounting on, SR and ZR items at 100.00, a till session', async (t) => {
    process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
    const year = new Date().getFullYear();
    const options = await resolveSetupWizardOptions(gb, {
      country: 'Singapore',
      companyName: 'Sample Base Pte Ltd (synthetic)',
      bankName: 'Sample Bank',
      fiscalYearStart: `${year}-01-01`,
      fiscalYearEnd: `${year}-12-31`,
    });
    await setupInstance(':memory:', options, gb);
    const settings = await gb.doc.getDoc(ModelNameEnum.AccountingSettings);
    await settings.setAndSync({
      taxId: UEN,
      gstRegistrationNumber: GST_NO,
    } as DocValueMap);
    await invokeAgentTool(gb, 'create_party', {
      idempotencyKey: gbKey('party'),
      ...who,
      name: BUYER,
      role: 'Customer',
    });
    const leaf = async (where: Record<string, unknown>) =>
      (
        (await gb.db.getAllRaw('Account', {
          fields: ['name'],
          filters: { ...where, isGroup: false },
          orderBy: 'name',
          order: 'asc',
        })) as { name: string }[]
      )[0].name;
    g.cash = await leaf({ accountType: 'Cash' });
    await (
      await gb.doc.getDoc('PaymentMethod', 'Cash')
    ).setAndSync('account', g.cash);
    await invokeAgentTool(gb, 'update_accounting_settings', {
      idempotencyKey: gbKey('settings'),
      ...who,
      enableDiscounting: true,
      discountAccount: await leaf({ rootType: 'Expense' }),
    });
    for (const [name, tax] of [
      [SR_LINE, 'SR'],
      [ZR_LINE, 'ZR'],
    ])
      await gb.doc
        .getNewDoc('Item', {
          name,
          rate: gb.pesa(100),
          for: 'Both',
          itemType: 'Service',
          tax,
          incomeAccount: 'Sales Income',
        })
        .sync();
    g.today = await companyToday(gb);
    g.session = (
      await openTillSession(gb, {
        cashier: CASHIER,
        openingCount: [{ denomination: 1, count: 1000 }],
      })
    ).session;
    t.ok(g.session, `session ${g.session} open`);
    t.end();
  });

  // S3-3: a refund after tax that completes its sale was read on the full
  // price while a draft (getTaxItems), though its stored GST, and its
  // posted copy, are on the spread base.
  test('the GST base (sweep 3, A1): a mixed sale after tax refunded in full: the draft refund’s GST line gives the base the refund is taxed on, as its posted copy will (not the full -200.00)', async (t) => {
    // SR 10% off and ZR 10.00 off: the SR line 200.00 less 20.00 ex GST.
    g.saleA = await soldAfterTax(
      { itemDiscountPercent: 10 },
      { setItemDiscountAmount: true, itemDiscountAmount: gb.pesa(10) }
    );
    // SR 10.00 off and ZR 10%: the SR line 200.00 less 20.00 / 1.09.
    g.saleB = await soldAfterTax(
      { setItemDiscountAmount: true, itemDiscountAmount: gb.pesa(10) },
      { itemDiscountPercent: 10 }
    );
    t.ok(await closeAndReopen(), 'the sales posted through the close');
    g.refundA = await refundedInFull(g.saleA);
    g.refundB = await refundedInFull(g.saleB);
    t.deepEqual(
      [await gstRead(g.refundA), await gstRead(g.refundB)],
      [
        reads('draft', '-180.00', '-16.20'),
        reads('draft', '-181.65', '-16.35'),
      ],
      'the drafts: GST 9% on -180.00, -16.20, and on -181.65, -16.35 (each its stored GST), in en, vi and pl'
    );
    t.end();
  });

  // S4-2: a line may carry a discount while discounting is off (the
  // till's sale route sets it whatever the setting); the sale is taxed
  // and posted with none, and its receipt says so, a draft and posted.
  test('the GST base (sweep 3, A2): a till sale made with 10% off each line while discounting is off: GST 9% on 200.00, the base it is taxed on, as a draft, posted, and reprinted with discounting on', async (t) => {
    await discounting(false);
    const body = {
      customer: BUYER,
      lines: [
        { item: SR_LINE, quantity: 2, discountPercent: 10 },
        { item: ZR_LINE, quantity: 2, discountPercent: 10 },
      ],
    };
    const { priced } = (await priceSale(gb, g.session, body)) as Any;
    t.equal(priced.grandTotal, '418.00', 'priced at 400.00 + 18.00 GST');
    g.offSale = (
      (await recordSale(gb, g.session, {
        ...body,
        idempotencyKey: gbKey('sale'),
        draftedBy: CASHIER,
        payments: [{ method: 'Cash', amount: priced.grandTotal }],
      })) as Any
    ).sale.invoice;
    t.deepEqual(
      await gstRead(g.offSale),
      reads('draft', '200.00', '18.00'),
      'the draft: GST 9% on 200.00, 18.00'
    );
    t.ok(await closeAndReopen(), 'the session’s close posted it');
    t.deepEqual(
      await gstRead(g.offSale),
      reads('submitted', '200.00', '18.00'),
      'posted: GST 9% on 200.00, 18.00, as the draft (not 180.00)'
    );
    await discounting(true);
    t.deepEqual(
      await gstRead(g.offSale),
      reads('submitted', '200.00', '18.00'),
      'reprinted after discounting is back on: the same'
    );
    t.end();
  });

  // The refunds of A1 were posted by A2's close, while discounting was
  // off. A posted refund after tax reads the discounting it posted with
  // from its own stored totals (Invoice.postedWithDiscounting, #161),
  // whatever the setting says now.
  test('the GST base (sweep 3, A3): the posted refunds of A1 read the same bases as their drafts, reprinted with discounting off and on', async (t) => {
    const expected = [
      reads('submitted', '-180.00', '-16.20'),
      reads('submitted', '-181.65', '-16.35'),
    ];
    await discounting(false);
    t.deepEqual(
      [await gstRead(g.refundA), await gstRead(g.refundB)],
      expected,
      'discounting off: GST 9% on -180.00 and on -181.65, as the drafts'
    );
    await discounting(true);
    t.deepEqual(
      [await gstRead(g.refundA), await gstRead(g.refundB)],
      expected,
      'discounting on: the same'
    );
    t.end();
  });

  test('the GST base (sweep 3, A), teardown: the approver token', (t) => {
    delete process.env.PACIOLI_APPROVER_TOKEN;
    t.end();
  });

  closeTestFyo(gb, __filename);
}

closeTestFyo(fyo, __filename);
