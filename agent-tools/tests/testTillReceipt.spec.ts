/**
 * The till receipt (#21, lead's POS decision 5): an 80 mm PDF from a till
 * sale, drawn from its model. A Vietnamese sale and a US one, each with a
 * line discount, a coupon and loyalty points, and a VN refund.
 *
 * Asserted: the draft's number, the session, the date and the lines as
 * given; amounts in the company's number format; no "DRAFT"; the title is
 * a receipt, and "tax invoice" / "VAT invoice" / "hóa đơn" / "faktura"
 * appear only in the line that says it is not one and, in Vietnam, the
 * line that says the VAT invoice follows separately.
 *
 * Every name and figure is made up (shared rule 9).
 */
import fs from 'fs';
import path from 'path';
import { PDFDocument, PDFPage } from 'pdf-lib';
import test from 'tape';
import { amountStyle } from '../print/numberFormat';
import {
  RECEIPT_LABELS,
  RECEIPT_WIDTH,
  ReceiptModel,
  receiptLanguage,
  renderReceipt,
} from '../print/receipt';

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
      unit: 'Unit',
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

/** With PACIOLI_RECEIPT_OUT set, the PDFs are kept there (to read back). */
function keep(name: string, bytes: Uint8Array) {
  const dir = process.env.PACIOLI_RECEIPT_OUT;
  if (dir) fs.writeFileSync(path.join(dir, name), bytes);
}

const INVOICE_WORDS = /tax invoice|vat invoice|hóa đơn|faktur|e-invoice/i;

/**
 * What names an invoice outside the two allowed lines: the line that says
 * the receipt is not one, and the one that says the VAT invoice follows.
 * The drawn strings are joined with spaces, since a long line wraps.
 */
function claims(texts: string[], m: ReceiptModel): string[] {
  const t = RECEIPT_LABELS[m.language];
  let rest = texts.join(' ');
  for (const allowed of [t.notInvoice, t.vatFollows])
    rest = rest.split(allowed).join(' ');
  const found = rest.match(new RegExp(INVOICE_WORDS.source, 'gi'));
  return found ?? [];
}
const drawn = (texts: string[], sentence: string) =>
  texts.join(' ').includes(sentence);

test('a Vietnamese till sale: 80 mm, vi, VND, the VAT invoice follows', async (t) => {
  const out = await renderReceipt(vnSale);
  keep('receipt-vn.pdf', out.bytes);
  const all = out.texts.join('\n');
  const pdf = await PDFDocument.load(out.bytes);
  const { width, height } = pdf.getPage(0).getSize();
  t.equal(pdf.getPageCount(), 1, 'one page');
  t.ok(
    Math.abs(width - RECEIPT_WIDTH) < 0.01,
    `80 mm wide (${width.toFixed(2)} pt)`
  );
  t.ok(height > 200, `as tall as its content (${height.toFixed(0)} pt)`);
  t.ok(out.texts.includes('Biên nhận bán hàng'), 'titled a receipt');
  t.ok(out.texts.includes('Số SINV-1042'), "the draft's own number");
  t.ok(out.texts.includes('ca TS-0007, Quầy 1'), 'the session and till');
  t.ok(out.texts.includes('2026-07-15 14:32'), 'the date and time');
  t.ok(out.texts.includes('Cà phê rang xay 500g'), 'a line');
  t.ok(out.texts.includes('2 Gói × 150.000'), 'quantity × rate, VN grouping');
  t.ok(out.texts.includes('270.000'), 'the line amount');
  t.ok(out.texts.includes('-30.000'), 'the line discount');
  t.ok(out.texts.includes('Mã giảm giá KHAIRUONG10'), 'the coupon');
  t.ok(out.texts.includes('Điểm thưởng (100)'), 'loyalty points');
  t.ok(out.texts.includes('-10.000'), 'their amount');
  t.ok(out.texts.includes('Tổng cộng (VND)'), 'the total');
  t.ok(out.texts.includes('563.480'), 'the grand total as signed');
  t.ok(out.texts.includes('16.520'), 'the change');
  t.ok(out.texts.includes('MST: 0300000001'), "the company's tax code");
  t.ok(
    drawn(out.texts, 'Biên nhận này không phải là hóa đơn.'),
    'says it is not an invoice'
  );
  t.ok(
    drawn(out.texts, 'Hóa đơn GTGT (hóa đơn điện tử) được xuất riêng.'),
    'the VAT invoice line'
  );
  t.deepEqual(claims(out.texts, vnSale), [], 'claims no invoice anywhere else');
  t.notOk(/draft|nháp/i.test(all), 'no DRAFT');
  t.deepEqual(out.fonts, ['NotoSans-Regular.ttf', 'NotoSans-Bold.ttf']);
});

test('a US till sale: en, USD, no VAT line', async (t) => {
  const out = await renderReceipt(usSale);
  keep('receipt-us.pdf', out.bytes);
  t.ok(out.texts.includes('Receipt'), 'titled a receipt');
  t.ok(out.texts.includes('No. SINV-2001'));
  t.ok(out.texts.includes('session TS-0003, Front counter'));
  t.ok(
    out.texts.includes('3 pcs × 12.50'),
    'US grouping and cents; the default unit in words (#120 SG6b-1)'
  );
  t.ok(out.texts.includes('1,250.00'), 'thousands grouped');
  t.ok(out.texts.includes('-3.75'), 'the line discount');
  t.ok(out.texts.includes('-128.38'), 'the discount total');
  t.ok(out.texts.includes('Coupon SPRING10'));
  t.ok(out.texts.includes('Loyalty points (50)'));
  t.ok(out.texts.includes('Total (USD)'));
  t.ok(out.texts.includes('1,240.64'));
  t.ok(
    out.texts.includes('Card') && out.texts.includes('Cash'),
    'each payment'
  );
  t.ok(out.texts.includes('9.36'), 'the change');
  t.ok(drawn(out.texts, 'This receipt is not a tax invoice.'));
  t.notOk(
    out.texts.includes(RECEIPT_LABELS.en.vatFollows),
    'no VAT invoice line outside Vietnam'
  );
  t.notOk(
    out.texts.some((x) => /^Tax ID/.test(x)),
    'no tax ID line when none'
  );
  t.deepEqual(claims(out.texts, usSale), [], 'claims no invoice');
  t.notOk(/draft/i.test(out.texts.join('\n')), 'no DRAFT');
});

test('a refund, Polish wording, and the language rule', async (t) => {
  const refund = await renderReceipt({
    ...vnSale,
    isReturn: true,
    grandTotal: '-563480',
    payments: [{ method: 'Tiền mặt', amount: '-563480' }],
    change: '0',
  });
  t.ok(refund.texts.includes('Biên nhận hoàn tiền'), 'a refund receipt');
  t.ok(refund.texts.includes('-563.480'), 'the refund, negative');
  // Issue 120 (L43): a refund's discounts give part of it back, so they
  // are drawn without a minus, the line's and the Discount row alike.
  t.deepEqual(
    [
      refund.texts.slice(refund.texts.indexOf('270.000') + 1).slice(0, 2),
      refund.texts.slice(refund.texts.indexOf('Trước thuế')).slice(0, 4),
    ],
    [
      ['Chiết khấu', '30.000'],
      ['Trước thuế', '590.000', 'Chiết khấu', '59.000'],
    ],
    'the line’s discount 30.000 and the Discount row 59.000, without a minus'
  );
  t.notOk(
    refund.texts.includes('-30.000') || refund.texts.includes('-59.000'),
    'no -30.000 or -59.000 on the refund'
  );
  t.deepEqual(claims(refund.texts, vnSale), []);

  const pl = await renderReceipt({
    ...usSale,
    language: 'pl',
    numberStyle: amountStyle('pl-PL', 'PLN'),
    currency: 'PLN',
  });
  t.ok(pl.texts.includes('Potwierdzenie sprzedaży'));
  t.ok(
    drawn(
      pl.texts,
      'To potwierdzenie nie jest fakturą VAT ani paragonem fiskalnym.'
    ),
    'says it is not a VAT invoice (wrapped)'
  );
  t.deepEqual(claims(pl.texts, { ...usSale, language: 'pl' }), []);

  t.equal(receiptLanguage('Vietnam'), 'vi');
  t.equal(receiptLanguage('Poland'), 'pl');
  t.equal(receiptLanguage('United States'), 'en');
  t.equal(receiptLanguage('Vietnam', 'en'), 'en', 'asked for wins');
});

test('decomposed text (NFD) prints composed (NFC)', async (t) => {
  const composed = 'Khách lẻ Thử';
  const decomposed = composed.normalize('NFD');
  const out = await renderReceipt({ ...vnSale, customer: decomposed });
  t.ok(out.texts.includes(`Khách hàng: ${composed}`), 'drawn composed');
  t.notOk(
    out.texts.some((x) => x.includes(decomposed)),
    'never decomposed'
  );
});

test('a name the bundled font cannot draw is refused, not left blank', async (t) => {
  try {
    await renderReceipt({ ...usSale, customer: '山田商店' });
    t.fail('expected FONT_MISSING');
  } catch (e) {
    t.equal(
      (e as { details?: { printCode?: string } }).details?.printCode,
      'FONT_MISSING'
    );
  }
});

/** Each text and rule as drawn, its left and right edges in mm. */
async function edges(m: ReceiptModel) {
  const mm = (points: number) => (points / 72) * 25.4;
  const found: { what: string; left: number; right: number }[] = [];
  const proto = PDFPage.prototype;
  const { drawText, drawLine } = proto;
  proto.drawText = function (text, o) {
    const left = o!.x!;
    const right = left + o!.font!.widthOfTextAtSize(text, o!.size!);
    found.push({ what: text, left: mm(left), right: mm(right) });
    return drawText.call(this, text, o);
  };
  proto.drawLine = function (o) {
    found.push({ what: 'rule', left: mm(o.start.x), right: mm(o.end.x) });
    return drawLine.call(this, o);
  };
  try {
    const out = await renderReceipt(m);
    return { found, ...out };
  } finally {
    Object.assign(proto, { drawText, drawLine });
  }
}

test('issue 203: nothing within 4.5 mm of either side: the longest amounts, names and Vietnamese', async (t) => {
  const CODE = 'WWWW-MMMM-2026-'.repeat(5);
  const NAME =
    'Nước giải khát hương chanh muối Đặc biệt Thượng hạng loại lớn dành cho quầy phục vụ';
  const VND = '999999999999999';
  const long = (m: ReceiptModel, big: string): ReceiptModel => ({
    ...m,
    company: { name: `${NAME} ${CODE}`, address: [NAME, CODE], taxId: CODE },
    session: CODE,
    till: NAME,
    customer: `${NAME} ${CODE}`,
    lines: [NAME, CODE].map((itemName) => ({
      itemName,
      quantity: '999999.999',
      unit: CODE,
      rate: big,
      discount: big,
      discountIncludesTax: true,
      amount: big,
    })),
    netTotal: big,
    discountTotal: big,
    taxTotal: big,
    grandTotal: big,
    payments: [
      { method: NAME, amount: big },
      { method: CODE, amount: big },
    ],
    change: big,
    coupon: { code: CODE },
    loyaltyRedeemed: { points: '999999999', amount: big, worth: big },
  });
  for (const [name, m] of [
    ['a usual sale', vnSale],
    ['VND', long(vnSale, VND)],
    ['VND, a refund', { ...long(vnSale, `-${VND}`), isReturn: true }],
    ['USD', long(usSale, '9999999999999.99')],
  ] as [string, ReceiptModel][]) {
    const { found, bytes, texts } = await edges(m);
    keep(`edges-${name.replace(/\W+/g, '-')}.pdf`, bytes);
    t.ok(found.length > 20, `${name}: ${found.length} drawn`);
    t.deepEqual(
      found.filter((f) => f.left < 4.5 || f.right > 80 - 4.5),
      [],
      `${name}: 4.5 mm clear on both sides`
    );
    // Broken, never cut: every letter of a long code is still there.
    if (m.session === CODE)
      t.ok(texts.join('').replace(/\s/g, '').includes(CODE), `${name}: whole`);
  }
});
