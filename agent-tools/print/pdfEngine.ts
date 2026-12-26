import { identifierRow } from './identifierRow';
/**
 * The PDF engine (#6): draws a print model (printModel.ts) as an A4 PDF.
 *
 * Lead's choice (tools-task r5): pdf-lib with @pdf-lib/fontkit, behind the
 * `PdfEngine` interface so another engine (a browser) can be added later
 * without touching the print model. The engine only lays out the model's
 * strings: it never computes an amount.
 *
 * Fonts. Noto Sans Regular and Bold are bundled (./fonts, SIL Open Font
 * License 1.1, see OFL.txt there; not AGPL). They cover Latin, Vietnamese,
 * Greek and Cyrillic. For other scripts (Japanese, Chinese, Korean, …) the
 * engine looks for a TrueType font in the data directory's `fonts/` folder
 * that has the glyphs. With none, it refuses the document, naming the
 * characters and the font to add: it never prints blank boxes.
 */
import fontkit from '@pdf-lib/fontkit';
import fs from 'fs';
import path from 'path';
import {
  PDFDict,
  PDFDocument,
  PDFFont,
  PDFName,
  PDFPage,
  PDFRawStream,
  PDFRef,
  decodePDFRawStream,
  degrees,
  rgb,
} from 'pdf-lib';
import { AgentToolError } from '../errors';
import {
  amountStyle,
  formatAmount,
  formatQuantity,
  rateText,
} from './numberFormat';
import type { PrintedCopy } from './copyStamp';
import { stampCopy } from './copyStamp';
import { PrintLanguage } from './language';
import { PrintedPoints, PrintModel, PrintParty } from './printModel';
import type { SgSupplyKind, SgTaxInvoiceLine } from './sgTaxInvoice';
import { drawVnPaymentPaper, vnPaymentPaperTexts } from './vnPaymentPaperPdf';

export interface RenderOptions {
  /** Folders to look in for extra fonts (`<data>/fonts`). */
  fontDirs?: string[];
  /** Issue 376: the copy these are made in (copyStamp.ts); null: the books. */
  copy?: PrintedCopy | null;
}

export interface RenderedPdf {
  bytes: Uint8Array;
  pages: number;
  /**
   * Every string drawn, in order: what the PDF shows (for checks), without
   * a copy's line (copyStamp.ts).
   */
  texts: string[];
  /**
   * core2 r136b: where each string was drawn (page, x, baseline y, width),
   * so a check can see that nothing on a line overlaps. Forms, and the A4
   * print (#120 SG9a: a GST cell stays inside the right margin).
   */
  runs?: { text: string; page: number; x: number; y: number; width: number }[];
  /** The fonts used, by file name. */
  fonts: string[];
}

export interface PdfEngine {
  id: string;
  render(model: PrintModel, options?: RenderOptions): Promise<RenderedPdf>;
}

export const BUNDLED_FONT_DIR = path.join(__dirname, 'fonts');

/**
 * Text composed (NFC) before it is measured, wrapped, checked or drawn
 * (verifier-2 r24): pdf-lib does not position combining marks, so a name
 * typed decomposed (Unikey's "Unicode tổ hợp") would print its accents
 * beside the letters. Every Vietnamese letter has a precomposed form.
 */
export const nfc = (text: string) => text.normalize('NFC');
export const REGULAR = 'NotoSans-Regular.ttf';
export const BOLD = 'NotoSans-Bold.ttf';

/**
 * The text a PDF copies and searches (tools r144, the bookkeeper's v0.4.8
 * check: "Tiền Việt Nam" pasted as nonsense). Two faults in pdf-lib 1.17's
 * font embedding, both fixed here for every renderer:
 *
 * - **Its ToUnicode map is one `bfchar` block of every glyph.** The PDF
 *   format allows at most 100 entries in a block (ISO 32000-1 §9.10.3), and
 *   a strict reader (Preview, Acrobat) drops a map that breaks it, so a page
 *   with over 100 distinct glyphs copies as glyph numbers. `savePdf`
 *   rewrites each map in blocks of 100 and leaves out the empty entries
 *   pdf-lib writes for a glyph with no character (`<0012> <>`).
 * - **The bundled Noto Sans's `ccmp` splits the dot-below letters** (ẹ, ị,
 *   ọ, ụ, ỵ …) into a letter and a combining dot whose map entry is wrong
 *   ("ẹ" copied as "e8"). Text is composed (NFC) before it's drawn and Noto
 *   has every precomposed Vietnamese and Polish letter, so `embedPdfFont`
 *   turns `ccmp` off for the bundled font; a font from the data directory
 *   (another script) keeps its own shaping.
 */
export const TO_UNICODE_BLOCK = 100;

/** A ToUnicode CMap's `bfchar` entries in blocks of at most 100. */
export function toUnicodeInBlocks(cmap: string): string {
  const m = /\d+ beginbfchar\n([\s\S]*?)\nendbfchar/.exec(cmap);
  if (!m) return cmap;
  const rows = m[1]
    .split('\n')
    .map((r) => r.trim())
    .filter((r) => r && !/<>\s*$/.test(r));
  const blocks: string[] = [];
  for (let i = 0; i < rows.length; i += TO_UNICODE_BLOCK) {
    const part = rows.slice(i, i + TO_UNICODE_BLOCK);
    blocks.push(`${part.length} beginbfchar\n${part.join('\n')}\nendbfchar`);
  }
  return cmap.replace(m[0], blocks.join('\n'));
}

/** A font embedded for drawing: subset; the bundled one without `ccmp`. */
export function embedPdfFont(pdf: PDFDocument, file: string) {
  const bundled =
    path.dirname(path.resolve(file)) === path.resolve(BUNDLED_FONT_DIR);
  return pdf.embedFont(fs.readFileSync(file), {
    subset: true,
    ...(bundled ? { features: { ccmp: false } } : {}),
  });
}

/**
 * The PDF's bytes, its fonts' ToUnicode maps in blocks (see above). Made in
 * a copy (issue 376), each of its pages says so.
 */
export async function savePdf(
  pdf: PDFDocument,
  copy: PrintedCopy | null | undefined,
  language?: PrintLanguage
): Promise<Uint8Array> {
  if (copy) await stampCopy(pdf, copy, language ?? copy.language);
  // Fonts are embedded (and their maps written) on flush; fix the maps,
  // then save: a flushed font isn't embedded again.
  await pdf.flush();
  const context = pdf.context;
  for (const [, obj] of context.enumerateIndirectObjects()) {
    if (!(obj instanceof PDFDict)) continue;
    const ref = obj.get(PDFName.of('ToUnicode'));
    if (!(ref instanceof PDFRef)) continue;
    const stream = context.lookup(ref);
    if (!(stream instanceof PDFRawStream)) continue;
    const text = Buffer.from(decodePDFRawStream(stream).decode()).toString(
      'latin1'
    );
    const fixed = toUnicodeInBlocks(text);
    if (fixed !== text) context.assign(ref, context.flateStream(fixed));
  }
  return pdf.save({ useObjectStreams: false });
}

export type FontkitFont = { hasGlyphForCodePoint(cp: number): boolean };
const coverage = new Map<string, FontkitFont>();

export function fontkitFont(file: string): FontkitFont | null {
  if (!coverage.has(file)) {
    try {
      const f = fontkit.create(fs.readFileSync(file)) as unknown as FontkitFont;
      if (typeof f.hasGlyphForCodePoint !== 'function') return null;
      coverage.set(file, f);
    } catch {
      return null;
    }
  }
  return coverage.get(file) ?? null;
}

/* ------------------------------------------------------------------ */
/* #59: the labels, in the model's language                            */
/* ------------------------------------------------------------------ */

interface A4Labels {
  titles: Record<string, string>;
  date: string;
  due: string;
  status: string;
  statuses: Record<PrintModel['status'], string>;
  /** #47: an order's own status, its reason, dates and terms. */
  orderStatuses: Record<NonNullable<PrintModel['order']>['status'], string>;
  reason: string;
  expected: string;
  paymentTerms: string;
  days: string;
  currency: string;
  /** The currency with a foreign document's rate. */
  withRate: string;
  /** Issue 276: the rate of a document in VND on other books. */
  dongFor: string;
  returns: string;
  vatSeries: string;
  vatNumber: string;
  vatDate: string;
  from: string;
  billTo: string;
  supplier: string;
  paidTo: string;
  receivedFrom: string;
  taxId: string;
  email: string;
  phone: string;
  item: string;
  qty: string;
  rate: string;
  amount: string;
  tax: string;
  /** A line entered in another unit: its stock figures under it. */
  entered: string;
  discount: string;
  /** Task rd2 (#133): a line's discount given as an amount, which is per unit. */
  discountPerUnit: string;
  /** Task lp1 (#176): the points a sale redeemed, as the till receipt says it. */
  loyaltyPoints: string;
  /** The same, where the row's amount isn't what the points are worth. */
  loyaltyPointsWorth: string;
  loyaltyPointsBack: string;
  loyaltyPointsBackWorth: string;
  /** Issue 201: a credit note whose points part makes no whole point. */
  loyaltyPointsNone: string;
  loyaltyPointsNoneWhy: string;
  /** Issue 201: all the goods are back, but not all the points. */
  loyaltyPointsStay: string;
  netTotal: string;
  grandTotal: string;
  outstanding: string;
  /**
   * Task pw1: a foreign-currency invoice's outstanding, in the company
   * currency, labelled with it.
   */
  outstandingIn: string;
  method: string;
  reference: string;
  cleared: string;
  settles: string;
  terms: string;
  watermarks: Record<'DRAFT' | 'CANCELLED', string>;
  /** #120 SG6: a Singapore tax invoice's own words. */
  sg: SgLabels;
}

/**
 * #120 SG6 (Product/UX's sketch). IRAS's three terms stay English in every
 * language: "Tax Invoice" (in `titles`), "GST Reg. No." and "Price payable
 * includes GST". #120 SG9a (Product/UX Q2): so does the customer-accounting
 * statement, and (print sweep 1) a credit note's.
 */
interface SgLabels {
  gstRegNo: string;
  priceIncludesGst: string;
  /** SG9a: a customer-accounting invoice's statement, under its totals. */
  customerAccountingStatement: string;
  /**
   * Print sweep 1: a customer-accounting credit note's statement, IRAS's
   * words [S23 §9.5.2, §9.5.3(a)], where the invoice's goes.
   */
  customerAccountingCreditStatement: string;
  description: string;
  unitPrice: string;
  amount: string;
  gst: string;
  exempt: string;
  outOfScope: string;
  /** SG9a: an SRCA-S line's GST cell, its code under it. */
  customerAccounting: string;
  kinds: Record<SgSupplyKind, string>;
  /** Issue 120: the lines' sum, above a discount shared over the kinds. */
  totalBeforeDiscount: string;
  /** Issue 120: under the totals, when the kinds' rounding shows. */
  kindsRounded: string;
  totalExcl: string;
  gstWithBase: string;
  gstAlone: string;
  totalIncl: string;
  amountPayable: string;
  loyalty: string;
  sgdBlock: string;
  sgdGst: string;
  /** Outstanding after the SGD block: the stored amount, in SGD. */
  outstandingIn: string;
  credits: string;
}

const IRAS_TERMS = {
  gstRegNo: 'GST Reg. No.',
  priceIncludesGst: 'Price payable includes GST',
  customerAccountingStatement:
    'Sale made under customer accounting. Customer to account for GST of {amount}.',
  // Print sweep 1: IRAS's statement for a credit given [S23 §9.5.2, its
  // Example 6: a credit of $1,000 states -$90]: {amount} the GST on the
  // credit, its magnitude; the minus sign is IRAS's, here.
  customerAccountingCreditStatement:
    'Customer accounting: Customer to account for output tax adjustment of -{amount} to IRAS.',
};

export const A4_LABELS: Record<PrintLanguage, A4Labels> = {
  en: {
    titles: {
      'Sales Invoice': 'Sales Invoice',
      'Purchase Invoice': 'Purchase Invoice',
      'Credit Note': 'Credit Note',
      'Debit Note': 'Debit Note',
      Payment: 'Payment',
      Receipt: 'Receipt',
      'Sales Order': 'Order Confirmation',
      'Purchase Order': 'Purchase Order',
      'Tax Invoice': 'Tax Invoice',
    },
    date: 'Date',
    due: 'Due',
    status: 'Status',
    statuses: { submitted: 'Posted', draft: 'Draft', cancelled: 'Cancelled' },
    orderStatuses: {
      draft: 'Draft',
      confirmed: 'Confirmed',
      closed: 'Closed',
      cancelled: 'Cancelled',
    },
    reason: 'Reason',
    expected: 'Expected',
    paymentTerms: 'Payment terms',
    days: '{days} days',
    currency: 'Currency',
    withRate: '{currency} (rate {rate})',
    dongFor: '{rate} VND for 1 {currency}',
    returns: 'Returns',
    vatSeries: 'VAT invoice series',
    vatNumber: 'VAT invoice number',
    vatDate: 'VAT invoice date',
    from: 'From',
    billTo: 'Bill to',
    supplier: 'Supplier',
    paidTo: 'Paid to',
    receivedFrom: 'Received from',
    taxId: 'Tax ID',
    email: 'Email',
    phone: 'Phone',
    item: 'Item',
    qty: 'Qty',
    rate: 'Rate',
    amount: 'Amount',
    tax: 'Tax',
    entered: '= {quantity} {unit} at {rate} (1 {entered} = {factor} {unit})',
    discount: 'Discount {amount}',
    discountPerUnit: 'Discount {amount} per unit',
    loyaltyPoints: 'Loyalty points ({points})',
    loyaltyPointsWorth: 'Loyalty points ({points}, worth {worth} with tax)',
    loyaltyPointsBack: 'Loyalty points given back ({points})',
    loyaltyPointsBackWorth:
      'Loyalty points given back ({points}, worth {worth} with tax)',
    loyaltyPointsNone: 'Paid with loyalty points',
    loyaltyPointsNoneWhy:
      'No points are given back: points only go back whole, and the {worth} paid with them on these goods doesn’t make one.',
    loyaltyPointsStay:
      'All the goods of {sale} are back, but {worth} paid with points (points: {points}) is not given back: a discount or tax on a return was changed, so the goods came to less than on the sale.',
    netTotal: 'Net total',
    grandTotal: 'Grand total ({currency})',
    outstanding: 'Outstanding',
    outstandingIn: 'Outstanding ({currency})',
    method: 'Method',
    reference: 'Reference',
    cleared: 'Cleared',
    settles: 'Settles',
    terms: 'Terms',
    watermarks: { DRAFT: 'DRAFT', CANCELLED: 'CANCELLED' },
    sg: {
      ...IRAS_TERMS,
      description: 'Description',
      unitPrice: 'Unit price',
      amount: 'Amount excl. GST',
      gst: 'GST',
      exempt: 'Exempt',
      outOfScope: 'Out of scope',
      customerAccounting: 'Customer accounting',
      kinds: {
        standard: 'Standard-rated supplies',
        zero: 'Zero-rated supplies',
        exempt: 'Exempt supplies',
        outOfScope: 'Out-of-scope supplies',
        customerAccounting: 'Supplies under customer accounting',
        none: 'Lines with no GST code',
      },
      totalBeforeDiscount: 'Total before discount',
      kindsRounded:
        'Each type of supply is rounded separately, so together they differ slightly from Total excluding GST.',
      totalExcl: 'Total excluding GST',
      gstWithBase: 'GST {rate}% on {base}',
      gstAlone: 'GST {rate}%',
      totalIncl: 'Total including GST ({currency})',
      amountPayable: 'Amount payable ({currency})',
      loyalty: 'Loyalty points redeemed',
      sgdBlock: 'In SGD at 1 {currency} = {rate} SGD',
      sgdGst: 'GST',
      outstandingIn: 'Outstanding ({currency})',
      credits: 'Credits {invoice}, issued {date}',
    },
  },
  vi: {
    titles: {
      'Sales Invoice': 'Hóa đơn bán hàng',
      'Purchase Invoice': 'Hóa đơn mua hàng',
      'Credit Note': 'Hàng bán trả lại',
      'Debit Note': 'Hàng mua trả lại',
      Payment: 'Phiếu chi',
      Receipt: 'Phiếu thu',
      'Sales Order': 'Xác nhận đơn hàng',
      'Purchase Order': 'Đơn đặt hàng',
      'Tax Invoice': 'Tax Invoice',
    },
    date: 'Ngày',
    due: 'Hạn thanh toán',
    status: 'Trạng thái',
    statuses: {
      submitted: 'Đã ghi sổ',
      draft: 'Nháp',
      cancelled: 'Đã hủy',
    },
    orderStatuses: {
      draft: 'Nháp',
      confirmed: 'Đã xác nhận',
      closed: 'Đã đóng',
      cancelled: 'Đã hủy',
    },
    reason: 'Lý do',
    expected: 'Ngày giao dự kiến',
    paymentTerms: 'Thời hạn thanh toán',
    days: '{days} ngày',
    currency: 'Tiền tệ',
    withRate: '{currency} (tỷ giá {rate})',
    dongFor: '{rate} đồng cho 1 {currency}',
    returns: 'Trả lại cho',
    vatSeries: 'Ký hiệu hóa đơn',
    vatNumber: 'Số hóa đơn',
    vatDate: 'Ngày hóa đơn',
    from: 'Đơn vị',
    billTo: 'Khách hàng',
    supplier: 'Nhà cung cấp',
    paidTo: 'Người nhận',
    receivedFrom: 'Người nộp',
    taxId: 'MST',
    email: 'Email',
    phone: 'Điện thoại',
    item: 'Hàng hóa, dịch vụ',
    qty: 'SL',
    rate: 'Đơn giá',
    amount: 'Thành tiền',
    tax: 'Thuế',
    entered: '= {quantity} {unit} giá {rate} (1 {entered} = {factor} {unit})',
    discount: 'Chiết khấu {amount}',
    discountPerUnit: 'Chiết khấu {amount} mỗi đơn vị',
    loyaltyPoints: 'Điểm thưởng ({points})',
    loyaltyPointsWorth: 'Điểm thưởng ({points}, trị giá {worth} gồm thuế)',
    loyaltyPointsBack: 'Điểm thưởng hoàn lại ({points})',
    loyaltyPointsBackWorth:
      'Điểm thưởng hoàn lại ({points}, trị giá {worth} gồm thuế)',
    loyaltyPointsNone: 'Đã trả bằng điểm thưởng',
    loyaltyPointsNoneWhy:
      'Không có điểm nào được hoàn lại: chỉ hoàn lại điểm nguyên, và phần {worth} đã trả bằng điểm cho các mặt hàng này chưa đủ một điểm.',
    loyaltyPointsStay:
      'Toàn bộ hàng của {sale} đã được trả lại, nhưng {worth} đã trả bằng điểm (số điểm: {points}) không được hoàn lại: chiết khấu hoặc thuế trên một phiếu trả hàng đã bị thay đổi, nên giá trị hàng thấp hơn lúc bán.',
    netTotal: 'Cộng tiền hàng',
    grandTotal: 'Tổng cộng ({currency})',
    outstanding: 'Còn lại',
    outstandingIn: 'Còn lại ({currency})',
    method: 'Hình thức',
    reference: 'Tham chiếu',
    cleared: 'Ngày đối chiếu',
    settles: 'Thanh toán cho',
    terms: 'Điều khoản',
    watermarks: { DRAFT: 'BẢN NHÁP', CANCELLED: 'ĐÃ HỦY' },
    sg: {
      ...IRAS_TERMS,
      description: 'Mô tả',
      unitPrice: 'Đơn giá',
      amount: 'Thành tiền chưa GST',
      gst: 'GST',
      exempt: 'Miễn thuế',
      outOfScope: 'Ngoài phạm vi',
      customerAccounting: 'Bên mua kê khai',
      kinds: {
        standard: 'Hàng hóa, dịch vụ chịu thuế suất chuẩn',
        zero: 'Hàng hóa, dịch vụ thuế suất 0%',
        exempt: 'Hàng hóa, dịch vụ được miễn thuế',
        outOfScope: 'Hàng hóa, dịch vụ ngoài phạm vi GST',
        customerAccounting: 'Hàng hóa thuộc diện bên mua kê khai',
        none: 'Dòng chưa có mã GST',
      },
      totalBeforeDiscount: 'Tổng cộng trước chiết khấu',
      kindsRounded:
        'Mỗi loại hàng hóa, dịch vụ được làm tròn riêng nên cộng lại hơi lệch so với Tổng cộng chưa GST.',
      totalExcl: 'Tổng cộng chưa GST',
      gstWithBase: 'GST {rate}% trên {base}',
      gstAlone: 'GST {rate}%',
      totalIncl: 'Tổng cộng gồm GST ({currency})',
      amountPayable: 'Số tiền phải trả ({currency})',
      loyalty: 'Điểm thưởng đã dùng',
      sgdBlock: 'Quy đổi sang SGD theo tỷ giá 1 {currency} = {rate} SGD',
      sgdGst: 'GST',
      outstandingIn: 'Còn lại ({currency})',
      credits: 'Điều chỉnh giảm cho {invoice}, lập ngày {date}',
    },
  },
  pl: {
    titles: {
      'Sales Invoice': 'Faktura sprzedaży',
      'Purchase Invoice': 'Faktura zakupu',
      'Credit Note': 'Korekta sprzedaży',
      'Debit Note': 'Korekta zakupu',
      Payment: 'Wypłata',
      Receipt: 'Wpłata',
      'Sales Order': 'Potwierdzenie zamówienia',
      'Purchase Order': 'Zamówienie zakupu',
      'Tax Invoice': 'Tax Invoice',
    },
    date: 'Data',
    due: 'Termin płatności',
    status: 'Status',
    statuses: {
      submitted: 'Zaksięgowany',
      draft: 'Szkic',
      cancelled: 'Anulowany',
    },
    orderStatuses: {
      draft: 'Szkic',
      confirmed: 'Potwierdzone',
      closed: 'Zamknięte',
      cancelled: 'Anulowane',
    },
    reason: 'Powód',
    expected: 'Oczekiwana dostawa',
    paymentTerms: 'Termin płatności',
    days: '{days} dni',
    currency: 'Waluta',
    withRate: '{currency} (kurs {rate})',
    dongFor: '{rate} VND za 1 {currency}',
    returns: 'Korekta do',
    vatSeries: 'Seria faktury VAT',
    vatNumber: 'Numer faktury VAT',
    vatDate: 'Data faktury VAT',
    from: 'Od',
    billTo: 'Nabywca',
    supplier: 'Dostawca',
    paidTo: 'Zapłacono dla',
    receivedFrom: 'Otrzymano od',
    taxId: 'NIP',
    email: 'E-mail',
    phone: 'Telefon',
    item: 'Pozycja',
    qty: 'Ilość',
    rate: 'Cena',
    amount: 'Wartość',
    tax: 'Podatek',
    entered: '= {quantity} {unit} po {rate} (1 {entered} = {factor} {unit})',
    discount: 'Rabat {amount}',
    discountPerUnit: 'Rabat {amount} za jednostkę',
    loyaltyPoints: 'Punkty lojalnościowe ({points})',
    loyaltyPointsWorth:
      'Punkty lojalnościowe ({points}, warte {worth} z podatkiem)',
    loyaltyPointsBack: 'Zwrócone punkty lojalnościowe ({points})',
    loyaltyPointsBackWorth:
      'Zwrócone punkty lojalnościowe ({points}, warte {worth} z podatkiem)',
    loyaltyPointsNone: 'Zapłacono punktami lojalnościowymi',
    loyaltyPointsNoneWhy:
      'Żadne punkty nie wracają: wracają tylko w całości, a {worth} zapłacone nimi za te towary nie daje całego punktu.',
    loyaltyPointsStay:
      'Cały towar z {sale} wrócił, ale {worth} zapłacone punktami (punkty: {points}) nie wraca: zmieniono rabat lub podatek na zwrocie, więc towar wyszedł taniej niż przy sprzedaży.',
    netTotal: 'Razem netto',
    grandTotal: 'Razem brutto ({currency})',
    outstanding: 'Pozostało do zapłaty',
    outstandingIn: 'Pozostało do zapłaty ({currency})',
    method: 'Metoda',
    reference: 'Odniesienie',
    cleared: 'Data rozliczenia',
    settles: 'Rozlicza',
    terms: 'Warunki',
    watermarks: { DRAFT: 'SZKIC', CANCELLED: 'ANULOWANO' },
    sg: {
      ...IRAS_TERMS,
      description: 'Opis',
      unitPrice: 'Cena jednostkowa',
      amount: 'Kwota bez GST',
      gst: 'GST',
      exempt: 'Zwolnione',
      outOfScope: 'Poza zakresem',
      customerAccounting: 'Rozliczenie przez nabywcę',
      kinds: {
        standard: 'Dostawy opodatkowane stawką podstawową',
        zero: 'Dostawy opodatkowane stawką zerową',
        exempt: 'Dostawy zwolnione',
        outOfScope: 'Dostawy poza zakresem GST',
        customerAccounting: 'Dostawy objęte rozliczeniem przez nabywcę',
        none: 'Pozycje bez kodu GST',
      },
      totalBeforeDiscount: 'Razem przed rabatem',
      kindsRounded:
        'Każdy rodzaj dostaw jest zaokrąglany osobno, dlatego ich suma nieco różni się od kwoty Razem bez GST.',
      totalExcl: 'Razem bez GST',
      gstWithBase: 'GST {rate}% od {base}',
      gstAlone: 'GST {rate}%',
      totalIncl: 'Razem z GST ({currency})',
      amountPayable: 'Do zapłaty ({currency})',
      loyalty: 'Wykorzystane punkty lojalnościowe',
      sgdBlock: 'W SGD po kursie 1 {currency} = {rate} SGD',
      sgdGst: 'GST',
      outstandingIn: 'Pozostało do zapłaty ({currency})',
      credits: 'Koryguje {invoice} z dnia {date}',
    },
  },
};

/**
 * #262: a payment with a write-off, on the paper the other side keeps. The
 * write-off can be a balance let go or a bank's fee taken off money the
 * customer paid in full, so the words are true of both and never say
 * "written off". Apart from A4_LABELS: a fallback font for any other print
 * needs no more characters than before.
 */
export const PAYMENT_MONEY_LABELS: Record<
  PrintLanguage,
  { received: string; paid: string; closed: string; settled: string }
> = {
  en: {
    received: 'Amount received',
    paid: 'Amount paid',
    closed: 'Difference closed',
    settled: 'Total settled',
  },
  vi: {
    received: 'Số tiền đã thu',
    paid: 'Số tiền đã chi',
    // finance-architect (rcp1): "đã tất toán" would say the whole debt is
    // closed, and a payment can settle a part of it.
    closed: 'Chênh lệch ghi giảm',
    settled: 'Tổng công nợ được ghi giảm',
  },
  pl: {
    received: 'Kwota otrzymana',
    paid: 'Kwota zapłacona',
    closed: 'Różnica rozliczona',
    settled: 'Razem rozliczono',
  },
};

/** #120 SG6: a line with no Singapore supply code, in its GST cell. */
const NO_CODE = '\u2014';

const fillIn = (template: string, values: Record<string, string>) =>
  template.replace(/\{(\w+)\}/g, (_, k: string) => values[k] ?? '');

/** The labels for a model (en for a model from before #59). */
// 91b v3: the tax id's label is the company country's when the model has one.
const labelsOf = (m: PrintModel): A4Labels => {
  const t = A4_LABELS[m.language ?? 'en'];
  return m.taxIdLabel ? { ...t, taxId: m.taxIdLabel } : t;
};

/**
 * Every label string a print in this language may draw: SG6's words only
 * on a Singapore tax invoice, so a fallback font for any other print needs
 * no more characters than before.
 */
function labelTexts(t: A4Labels, sg: boolean): string[] {
  const out: string[] = [];
  const walk = (v: unknown) =>
    typeof v === 'string'
      ? out.push(v.replace(/\{\w+\}/g, ''))
      : Object.values(v as object).forEach(walk);
  const { sg: sgLabels, ...rest } = t;
  walk(rest);
  if (sg) walk(sgLabels);
  return out;
}

/** All the strings a model prints, with where they come from. */
function modelTexts(m: PrintModel): { text: string; field: string }[] {
  const out: { text: string; field: string }[] = [];
  const add = (text: string | null | undefined, field: string) => {
    if (text) out.push({ text, field });
  };
  const party = (p: PrintParty | null, field: string) => {
    if (!p) return;
    add(p.name, `${field}.name`);
    add(p.taxId, `${field}.taxId`);
    add(p.taxIdLabel, `${field}.taxIdLabel`);
    add(p.legalRegistrationNumber, `${field}.legalRegistrationNumber`);
    add(p.legalRegistrationLabel, `${field}.legalRegistrationLabel`);
    add(p.email, `${field}.email`);
    add(p.phone, `${field}.phone`);
    p.address?.lines.forEach((l, i) => add(l, `${field}.address.lines[${i}]`));
  };
  add(m.name, 'name');
  party(m.company, 'company');
  party(m.party, 'party');
  m.lines.forEach((l, i) => {
    add(l.item, `lines[${i}].item`);
    add(l.description, `lines[${i}].description`);
    add(l.unit, `lines[${i}].unit`);
    add(l.tax, `lines[${i}].tax`);
  });
  m.taxes.forEach((t, i) => add(t.account, `taxes[${i}].account`));
  add(m.payment?.paymentMethod, 'payment.paymentMethod');
  add(m.payment?.referenceId, 'payment.referenceId');
  add(m.vatInvoice?.series, 'vatInvoice.series');
  add(m.vatInvoice?.number, 'vatInvoice.number');
  add(m.terms, 'terms');
  // Print sweep 1: a registered Singapore company's Receipt, its row.
  if (m.sgPaymentReceipt) {
    add(
      m.sgPaymentReceipt.gstRegistrationNumber,
      'sgPaymentReceipt.gstRegistrationNumber'
    );
    add(labelsOf(m).sg.gstRegNo, 'labels');
  }
  const sg = m.sgTaxInvoice;
  if (sg) {
    add(sg.gstRegistrationNumber, 'sgTaxInvoice.gstRegistrationNumber');
    sg.lines.forEach((l, i) =>
      add(l.otherTemplate, `sgTaxInvoice.lines[${i}].otherTemplate`)
    );
    add(sg.creditNote?.invoice, 'sgTaxInvoice.creditNote.invoice');
    add(
      sg.customerGstRegistrationNumber,
      'sgTaxInvoice.customerGstRegistrationNumber'
    );
    add(NO_CODE, 'sgTaxInvoice.lines');
  }
  if (m.payment?.money)
    for (const text of Object.values(PAYMENT_MONEY_LABELS[m.language ?? 'en']))
      add(text, 'labels');
  if (m.vnPaymentPaper)
    for (const text of vnPaymentPaperTexts(m.vnPaymentPaper))
      add(text, 'labels');
  // #59: the labels in its language, so a fallback font must have them too.
  for (const text of labelTexts(labelsOf(m), !!sg)) add(text, 'labels');
  return out;
}

/** Which font file to suggest for a character the bundled fonts lack. */
function suggestFont(cp: number): string {
  if ((cp >= 0x3040 && cp <= 0x30ff) || (cp >= 0x31f0 && cp <= 0x31ff))
    return 'NotoSansJP-Regular.ttf';
  if (
    (cp >= 0xac00 && cp <= 0xd7af) ||
    (cp >= 0x1100 && cp <= 0x11ff) ||
    (cp >= 0x3130 && cp <= 0x318f)
  )
    return 'NotoSansKR-Regular.ttf';
  if ((cp >= 0x3400 && cp <= 0x9fff) || (cp >= 0xf900 && cp <= 0xfaff))
    return 'NotoSansJP-Regular.ttf (Japanese) or NotoSansSC-Regular.ttf (Chinese)';
  return 'a TrueType font (.ttf) that has these characters';
}

function fontFiles(dirs: string[]): string[] {
  const files: string[] = [];
  for (const dir of dirs) {
    let names: string[] = [];
    try {
      names = fs.readdirSync(dir);
    } catch {
      continue;
    }
    for (const n of names.sort())
      if (/\.ttf$/i.test(n)) files.push(path.join(dir, n));
  }
  return files;
}

/**
 * The fallback font for the characters the bundled font lacks, or a
 * refusal naming them. Whitespace and controls never need a glyph.
 */
function planFonts(m: PrintModel, dirs: string[]): string | null {
  return planFontsFor(modelTexts(m), dirs);
}

/**
 * As planFonts, for any document's strings (the till receipt, #21): null
 * when the bundled font draws them all, else the fallback font file, else a
 * FONT_MISSING refusal naming the first field.
 */
export function planFontsFor(
  texts: { text: string; field: string }[],
  dirs: string[]
): string | null {
  const regular = fontkitFont(path.join(BUNDLED_FONT_DIR, REGULAR))!;
  const missing = new Map<number, string>();
  const all = new Set<number>();
  for (const { text: raw, field } of texts) {
    const text = nfc(raw);
    for (const ch of text) {
      const cp = ch.codePointAt(0)!;
      if (cp < 0x20 || /\s/.test(ch)) continue;
      all.add(cp);
      if (!regular.hasGlyphForCodePoint(cp) && !missing.has(cp))
        missing.set(cp, field);
    }
  }
  if (!missing.size) return null;
  // The fallback then draws the whole document, so it must have every
  // character in it (and the labels' Latin), not only the missing ones.
  for (const ch of 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789.,:%()-')
    all.add(ch.codePointAt(0)!);
  const candidates = fontFiles(dirs);
  for (const file of candidates) {
    const f = fontkitFont(file);
    if (f && [...all].every((cp) => f.hasGlyphForCodePoint(cp))) return file;
  }
  const chars = [...missing.keys()]
    .slice(0, 10)
    .map((cp) => String.fromCodePoint(cp));
  const [firstCp, firstField] = [...missing.entries()][0];
  const where = dirs.length ? dirs.join(', ') : '<data>/fonts/';
  throw new AgentToolError(
    'VALIDATION_ERROR',
    `${firstField}: the document has characters the bundled font (Noto Sans) cannot show: ${chars.join(
      ' '
    )}. Add ${suggestFont(firstCp)} to ${where}${
      candidates.length
        ? ` (the fonts there, ${candidates
            .map((c) => path.basename(c))
            .join(', ')}, lack some of them)`
        : ''
    } and print again; a PDF is never made with blank boxes.`,
    {
      field: firstField,
      issues: [{ field: firstField, message: 'characters without a font' }],
      printCode: 'FONT_MISSING',
      characters: chars,
      suggestedFont: suggestFont(firstCp),
      fontDir: where,
    }
  );
}

/* ------------------------------------------------------------------ */
/* Layout                                                              */
/* ------------------------------------------------------------------ */

const A4: [number, number] = [595.28, 841.89];
const MARGIN = 42;
const GREY = rgb(0.4, 0.4, 0.4);
const LINE = rgb(0.8, 0.8, 0.8);

export class Layout {
  page!: PDFPage;
  y = 0;
  pages = 0;
  texts: string[] = [];
  /** Where each string was drawn (RenderedPdf's `runs`). */
  runs: NonNullable<RenderedPdf['runs']> = [];
  constructor(
    private pdf: PDFDocument,
    private regular: PDFFont,
    private bold: PDFFont,
    private watermark: string | null,
    /** The glyphs of the font that draws (verifier-2 r8's backstop). */
    private coverage: FontkitFont
  ) {
    this.newPage();
  }

  /**
   * Every string is checked against the font before it is drawn: a
   * character it lacks would print as nothing, and a PDF is never handed
   * over with blank amounts or names (labels and currency included, which
   * planFonts does not see).
   */
  private assertDrawable(text: string) {
    const missing = [...text].filter(
      (ch) =>
        ch.codePointAt(0)! >= 0x20 &&
        !/\s/.test(ch) &&
        !this.coverage.hasGlyphForCodePoint(ch.codePointAt(0)!)
    );
    if (missing.length) {
      throw new AgentToolError(
        'VALIDATION_ERROR',
        `the PDF would show "${text}" with characters its font cannot draw (${[
          ...new Set(missing),
        ].join(' ')}); a PDF is never made with blank boxes`,
        {
          printCode: 'FONT_MISSING',
          characters: [...new Set(missing)],
          text,
        }
      );
    }
  }

  newPage() {
    this.page = this.pdf.addPage(A4);
    this.pages += 1;
    this.y = A4[1] - MARGIN;
    if (this.watermark) {
      const size = 96;
      const width = this.bold.widthOfTextAtSize(this.watermark, size);
      this.page.drawText(this.watermark, {
        x: A4[0] / 2 - (width * Math.SQRT1_2) / 2,
        y: A4[1] / 2 - (width * Math.SQRT1_2) / 2,
        size,
        font: this.bold,
        color: rgb(0.85, 0.85, 0.85),
        rotate: degrees(45),
      });
      this.texts.push(this.watermark);
    }
  }

  need(height: number) {
    if (this.y - height < MARGIN) this.newPage();
  }

  width(text: string, size: number, bold = false) {
    return (bold ? this.bold : this.regular).widthOfTextAtSize(nfc(text), size);
  }

  /** Split a string into lines that fit `max` points. */
  wrap(text: string, size: number, max: number, bold = false): string[] {
    const out: string[] = [];
    for (const para of nfc(text).split('\n')) {
      let line = '';
      for (const word of para.split(/(\s+)/)) {
        const next = line + word;
        if (line && this.width(next.trimEnd(), size, bold) > max) {
          out.push(line.trimEnd());
          line = word.trimStart();
        } else line = next;
      }
      out.push(line.trimEnd());
    }
    return out;
  }

  text(
    text: string,
    x: number,
    opts: {
      size?: number;
      bold?: boolean;
      color?: ReturnType<typeof rgb>;
      right?: boolean;
    } = {}
  ) {
    text = nfc(text);
    this.assertDrawable(text);
    const size = opts.size ?? 9;
    const w = this.width(text, size, opts.bold);
    const at = opts.right ? x - w : x;
    this.page.drawText(text, {
      x: at,
      y: this.y,
      size,
      font: opts.bold ? this.bold : this.regular,
      color: opts.color ?? rgb(0, 0, 0),
    });
    this.texts.push(text);
    this.runs.push({ text, page: this.pages, x: at, y: this.y, width: w });
  }

  rule() {
    this.page.drawLine({
      start: { x: MARGIN, y: this.y },
      end: { x: A4[0] - MARGIN, y: this.y },
      thickness: 0.5,
      color: LINE,
    });
  }
}

function partyBlock(
  l: Layout,
  heading: string,
  p: PrintParty,
  x: number,
  width: number,
  t: A4Labels,
  /** #120 SG6: rows after the tax id ("GST Reg. No."). */
  afterTaxId: [string, string | null][] = []
): number {
  const startY = l.y;
  l.text(heading, x, { size: 8, color: GREY });
  l.y -= 12;
  for (const name of l.wrap(p.name, 10, width, true)) {
    l.text(name, x, { size: 10, bold: true });
    l.y -= 13;
  }
  for (const line of p.address?.lines ?? []) {
    for (const part of l.wrap(line, 9, width)) {
      l.text(part, x);
      l.y -= 11;
    }
  }
  const rows: [string, string | null][] = [
    // r178: the party's label is its own country's; the company's is t's.
    [p.legalRegistrationLabel ?? 'UEN', p.legalRegistrationNumber ?? null],
    [p.taxIdLabel ?? t.taxId, p.taxId],
    ...afterTaxId,
    [t.email, p.email],
    [t.phone, p.phone],
  ];
  for (const [label, value] of rows) {
    if (!value) continue;
    for (const part of identifierRow(label, value, width, (text) =>
      l.width(text, 9)
    )) {
      l.text(part, x, { color: GREY });
      l.y -= 11;
    }
  }
  const used = startY - l.y;
  l.y = startY;
  return used;
}

/** A totals row: label, value, bold, and how far left of its columns (pt). */
type TotalsRow = [string, string, boolean, number?];

/**
 * Issue 120 (Product/UX): how far left a Singapore tax invoice's kinds move,
 * label and amount together, when they come under a discount.
 */
const KIND_INSET = 60;

/**
 * #120 SG6: a Singapore tax invoice's totals, in Product/UX's order: the
 * kinds (only when they mix), a discount before GST, the total excluding
 * GST, GST per rate (its base when kinds mix), the total including GST, a
 * discount after tax, the loyalty points redeemed and the amount payable.
 * Issue 120 (Product/UX, option A): when that discount is shared over the
 * kinds, the total before it and the discount come first, and the kinds are
 * set in (KIND_INSET), so the amount column still adds straight down.
 * A simplified one: the total including GST (and a discount after tax or
 * points, with the amount payable).
 * "Outstanding" follows, as for every print; on a foreign-currency
 * invoice it comes after the SGD block instead, as "Outstanding (SGD)".
 */
function sgTotals(
  m: PrintModel,
  t: A4Labels,
  money: (v: string) => string
): TotalsRow[] {
  const sg = m.sgTaxInvoice!;
  const s = t.sg;
  const currency = m.currency;
  const discount = fillIn(t.discount, { amount: '' }).trim();
  // #120 SG9a (Product/UX Q3): a customer-accounting invoice has GST rows
  // only for what its lines charge, no total including GST, and ends with
  // the amount payable, in bold.
  const ca = Boolean(sg.customerAccounting);
  const rows: TotalsRow[] = [];
  if (!sg.simplified) {
    const mixed = sg.kinds.length > 0;
    const before = sg.totalBeforeDiscount;
    const kinds = sg.kinds.map(
      (k): TotalsRow => [
        s.kinds[k.kind],
        money(k.amount),
        false,
        before ? KIND_INSET : 0,
      ]
    );
    if (before) rows.push([s.totalBeforeDiscount, money(before), false]);
    else rows.push(...kinds);
    if (sg.discount?.applies === 'beforeGst')
      rows.push([discount, money(sg.discount.amount), false]);
    if (before) rows.push(...kinds);
    rows.push([s.totalExcl, money(sg.totals.excludingGst), false]);
    // Sweep-3a (SG6b-1 verifier S4-4): the rate in the paper's number
    // style, as its amounts are and as the till receipt writes it.
    const rate = (r: number) => rateText(r, m.numberStyle);
    for (const g of sg.gst.filter((g) => !ca || g.rate > 0))
      rows.push([
        mixed && g.rate > 0
          ? fillIn(s.gstWithBase, { rate: rate(g.rate), base: money(g.base) })
          : fillIn(s.gstAlone, { rate: rate(g.rate) }),
        money(g.amount),
        false,
      ]);
  }
  if (!ca)
    rows.push([
      fillIn(s.totalIncl, { currency }),
      money(sg.totals.includingGst),
      true,
    ]);
  if (sg.discount?.applies === 'afterTax')
    rows.push([discount, money(sg.discount.amount), false]);
  if (sg.loyalty) rows.push([s.loyalty, money(sg.loyalty.amount), false]);
  if (sg.totals.amountPayable !== null)
    rows.push([
      fillIn(s.amountPayable, { currency }),
      money(sg.totals.amountPayable),
      ca,
    ]);
  return rows;
}

/** Issue 201: a credit note says it gives points back, or that they make none. */
function pointsLabel(
  { points, worth, back }: PrintedPoints,
  t: A4Labels
): string {
  if (!back) return worth ? t.loyaltyPointsWorth : t.loyaltyPoints;
  if (!Number(points)) return t.loyaltyPointsNone;
  return worth ? t.loyaltyPointsBackWorth : t.loyaltyPointsBack;
}

/** Issue 201: why a credit note gives no point back, though some paid for it. */
function noPointsWhy(
  m: PrintModel,
  t: A4Labels,
  money: (v: string) => string
): string | null {
  const l = m.totals?.loyalty;
  if (!l?.back || Number(l.points) || !Number(l.amount)) return null;
  return fillIn(t.loyaltyPointsNoneWhy, { worth: money(l.worth ?? l.amount) });
}

/**
 * #120 SG9a (Product/UX Q2, S2-2): a customer-accounting invoice's
 * statement, in English in every language; its amount the SGD figure on a
 * foreign-currency invoice. None on a simplified paper.
 *
 * Print sweep 1: a credit note with an SRCA-S line states instead what IRAS
 * asks of one [S23 §9.5.2, §9.5.3(a)]: "Customer accounting: Customer to
 * account for output tax adjustment of -$X to IRAS.", X the GST on the
 * credit given. That is `customerAccounting.gst` (`sgd.gst` on a
 * foreign-currency credit note), negative on a credit note, so its
 * magnitude, formatted as the invoice's amount is; the minus sign is the
 * template's. The invoice's sentence never prints on a credit note
 * (Q-SG9c-16 was about that sentence).
 *
 * Sweep 2: the GST is at the rate on the original invoice's date
 * (sgTaxInvoice.ts `sgGstRateOn`). No statement when there is none (a
 * document dated, or crediting an invoice dated, before customer
 * accounting began on 1 Jan 2019), nor when it is 0.00: a credit note
 * would otherwise read "-0.00".
 */
function caStatement(
  m: PrintModel,
  t: A4Labels,
  money: (v: string) => string
): string | null {
  const sg = m.sgTaxInvoice;
  const ca = sg?.customerAccounting;
  if (!sg || !ca || sg.simplified) return null;
  const credit = Boolean(sg.creditNote);
  const sgd = Boolean(sg.sgd && ca.sgd);
  const stored = sgd ? ca.sgd!.gst : ca.gst;
  if (stored === null || Number(stored) === 0) return null;
  const value = credit ? stored.replace(/^-/, '') : stored;
  const amount = sgd
    ? formatAmount(value, amountStyle(m.numberStyle.locale, 'SGD'))
    : money(value);
  return fillIn(
    credit
      ? t.sg.customerAccountingCreditStatement
      : t.sg.customerAccountingStatement,
    { amount }
  );
}

/**
 * task rsn (Product/UX PRODUCTUX-1 S3-1): where a fact's lines go. One line
 * is right-aligned like every fact. A fact that wraps (a note's reason) is a
 * block in the facts column: each line starts at the column's left edge
 * (`right - half`), so a sentence reads from one place; it stays under the
 * invoice it explains.
 */
export function factLinePlaces(
  parts: string[],
  right: number,
  half: number
): { text: string; x: number; right: boolean }[] {
  if (parts.length <= 1)
    return parts.map((text) => ({ text, x: right, right: true }));
  return parts.map((text) => ({ text, x: right - half, right: false }));
}

function draw(
  m: PrintModel,
  pdf: PDFDocument,
  regular: PDFFont,
  bold: PDFFont,
  coverage: FontkitFont
): Layout {
  const t = labelsOf(m);
  const l = new Layout(
    pdf,
    regular,
    bold,
    m.watermark ? t.watermarks[m.watermark] : null,
    coverage
  );
  // Lead tools-task r7: amounts grouped in the company's convention, at the
  // document currency's minor unit; formatting only, never rounding.
  const money = (v: string) => formatAmount(v, m.numberStyle);
  const qty = (v: number) => formatQuantity(v, m.numberStyle);
  const right = A4[0] - MARGIN;
  if (m.vnPaymentPaper) {
    // Issue 266: a paper of its own; every other payment is drawn below.
    drawVnPaymentPaper(l, m, m.vnPaymentPaper, {
      left: MARGIN,
      right,
      grey: GREY,
      money: (v) => `${money(v)} ${m.currency}`,
      figure: money,
      labels: { ...t, ...PAYMENT_MONEY_LABELS.vi },
    });
    return l;
  }
  const half = (A4[0] - 2 * MARGIN) / 2 - 10;
  // #120 SG6: a Singapore tax invoice's own rows; null for any other print.
  const sg = m.sgTaxInvoice ?? null;
  const s = t.sg;
  const simplified = sg?.simplified ?? false;

  // Title and the document's own facts.
  l.text(t.titles[m.title] ?? m.title, MARGIN, { size: 18, bold: true });
  l.text(m.name, right, { size: 12, bold: true, right: true });
  l.y -= 16;
  // A null label: the value alone (SG6's "Credits …"). task rsn: 'wrap'
  // for the owner's own text (a note's reason).
  const facts: [string | null, string | null, 'wrap'?][] = [
    [t.date, m.date],
    // #45: under the date, only when the invoice has one.
    [t.due, m.dueDate ?? null],
    // #47: an order's expected date, its own status (a draft says only
    // "Draft"), and why it was closed or cancelled.
    [t.expected, m.order?.expectedDate ?? null],
    [
      t.status,
      m.order ? t.orderStatuses[m.order.status] : t.statuses[m.status],
    ],
    [
      t.reason,
      m.order && (m.order.status === 'closed' || m.order.status === 'cancelled')
        ? m.order.statusReason
        : null,
    ],
    [
      t.currency,
      m.exchangeRate
        ? fillIn(t.withRate, {
            currency: m.currency,
            // Sweep 12-19 (pw1 FU 4): in the company's number style.
            rate: m.dongRate
              ? fillIn(t.dongFor, {
                  rate: rateText(m.dongRate.rate, m.numberStyle),
                  currency: m.dongRate.currency,
                })
              : rateText(m.exchangeRate, m.numberStyle),
          })
        : m.currency,
    ],
    // #120 SG6: a Singapore credit note names the invoice it credits, with
    // its date, in place of "Returns".
    sg?.creditNote
      ? [
          null,
          fillIn(s.credits, {
            invoice: sg.creditNote.invoice,
            date: sg.creditNote.date ?? '',
          }),
        ]
      : [t.returns, m.returnAgainst],
    // task rsn: a note's reason, right under the invoice it returns.
    [t.reason, m.returnReason ?? null, 'wrap'],
    [t.vatSeries, m.vatInvoice?.series ?? null],
    [t.vatNumber, m.vatInvoice?.number ?? null],
    [t.vatDate, m.vatInvoice?.date ?? null],
    [
      t.paymentTerms,
      m.order?.paymentTermDays
        ? fillIn(t.days, { days: String(m.order.paymentTermDays) })
        : null,
    ],
  ];
  for (const [label, value, wrap] of facts) {
    if (!value) continue;
    const line = label === null ? value : `${label}: ${value}`;
    // task rsn: a note's reason is the owner's text, maybe long or on
    // several lines. Other facts are short and print on one line, as before.
    const parts = wrap ? l.wrap(line, 9, half) : [line];
    for (const at of factLinePlaces(parts, right, half)) {
      l.text(at.text, at.x, { right: at.right, color: GREY });
      l.y -= 11;
    }
  }
  l.y -= 10;

  // Company and party side by side.
  const partyHeading =
    m.schemaName === 'Payment'
      ? m.payment?.paymentType === 'Pay'
        ? t.paidTo
        : t.receivedFrom
      : m.schemaName === 'PurchaseInvoice' || m.schemaName === 'PurchaseOrder'
      ? t.supplier
      : t.billTo;
  // Print sweep 1: a registered Singapore company's Receipt takes the tax
  // invoice's row, after the UEN.
  const companyGst =
    sg?.gstRegistrationNumber ??
    m.sgPaymentReceipt?.gstRegistrationNumber ??
    null;
  const h1 = partyBlock(
    l,
    t.from,
    m.company,
    MARGIN,
    half,
    t,
    companyGst ? [[s.gstRegNo, companyGst]] : []
  );
  // #120 SG9a (Product/UX Q1, S3-2): a tax invoice or credit note shows the
  // customer's GST registration number (`sg.customerGstRegistrationNumber`:
  // a posted document's as signed at posting or confirmed later by the
  // owner; the party's now only on a draft, or on a posted one with none
  // stored, sgTaxInvoice.ts), in the slot the From block's takes. Its taxId
  // shows once, as that: no "UEN" or "Tax ID" row for the customer. Every
  // other paper keeps the party's row.
  const customerGst = sg?.customerGstRegistrationNumber;
  const h2 = m.party
    ? partyBlock(
        l,
        partyHeading,
        sg ? { ...m.party, taxId: null } : m.party,
        MARGIN + half + 20,
        half,
        t,
        customerGst ? [[s.gstRegNo, customerGst]] : []
      )
    : 0;
  l.y -= Math.max(h1, h2) + 10;

  if (m.totals) {
    // Lines. #120 SG6: a Singapore tax invoice's columns are Description,
    // Qty, Unit price, Amount excl. GST and GST, set to fit their words in
    // en, vi and pl; a simplified one's Description and Qty only.
    const cols = sg
      ? {
          item: MARGIN,
          qty: MARGIN + 224,
          rate: MARGIN + 322,
          amount: MARGIN + 424,
          tax: MARGIN + 432,
        }
      : {
          item: MARGIN,
          qty: MARGIN + 270,
          rate: MARGIN + 340,
          amount: MARGIN + 420,
          tax: MARGIN + 430,
        };
    const header = () => {
      l.need(30);
      l.rule();
      l.y -= 12;
      l.text(sg ? s.description : t.item, cols.item, { bold: true });
      l.text(t.qty, cols.qty, { bold: true, right: true });
      if (!simplified) {
        l.text(sg ? s.unitPrice : t.rate, cols.rate, {
          bold: true,
          right: true,
        });
        l.text(sg ? s.amount : t.amount, cols.amount, {
          bold: true,
          right: true,
        });
        l.text(sg ? s.gst : t.tax, cols.tax, { bold: true });
      }
      l.y -= 6;
      l.rule();
      l.y -= 12;
    };
    /**
     * SG6: the GST cell: the treatment in words ("9%", "Exempt", "Out of
     * scope"), the code after it small and grey; "—" with no code, and the
     * template's name small and grey when it isn't a supply code (under the
     * dash when it doesn't fit). The lines it takes.
     * #120 SG9a (Product/UX S2-1): the words wrap within the cell (its
     * 79.3 pt) at word breaks, 9 pt on 11 pt lines; the code stays after
     * one line of words when it fits ("9% SRLVG"), else goes under them;
     * an SRCA-S line's ("Customer accounting") always under them. The row
     * takes the cell's height.
     */
    const gstCell = (sl: SgTaxInvoiceLine, top: number, draw: boolean) => {
      const words =
        sl.kind === 'standard' || sl.kind === 'zero'
          ? `${rateText(sl.rate ?? 0, m.numberStyle)}%`
          : sl.kind === 'exempt'
          ? s.exempt
          : sl.kind === 'outOfScope'
          ? s.outOfScope
          : sl.kind === 'customerAccounting'
          ? s.customerAccounting
          : NO_CODE;
      const tag = sl.code ?? sl.otherTemplate;
      const width = right - cols.tax;
      const parts = l.wrap(words, 9, width);
      const after = cols.tax + l.width(parts[parts.length - 1], 9) + 4;
      const inline =
        !tag ||
        (parts.length === 1 &&
          sl.kind !== 'customerAccounting' &&
          after + l.width(tag, 7) <= right);
      const under = tag && !inline ? l.wrap(tag, 7, width) : [];
      if (draw) {
        parts.forEach((part, i) => {
          l.y = top - 11 * i;
          l.text(part, cols.tax);
        });
        l.y = top;
        if (tag && inline) l.text(tag, after, { size: 7, color: GREY });
        under.forEach((part, i) => {
          l.y = top - 11 * parts.length - 8 * i;
          l.text(part, cols.tax, { size: 7, color: GREY });
        });
        l.y = top;
      }
      return 11 * parts.length + 8 * under.length;
    };
    header();
    for (const [index, line] of m.lines.entries()) {
      const sl = sg?.lines[index] ?? null;
      const item = l.wrap(
        line.description ? `${line.item}: ${line.description}` : line.item,
        9,
        cols.qty - cols.item - 50
      );
      const cell = sl && !simplified ? gstCell(sl, l.y, false) : 0;
      const rows = Math.max(11 * item.length, cell);
      l.need(rows + 4 + (line.entered && !simplified ? 10 : 0));
      if (l.y > A4[1] - MARGIN - 1) header();
      const top = l.y;
      item.forEach((part, i) => {
        l.y = top - 11 * i;
        l.text(part, cols.item);
      });
      l.y = top;
      // A line entered in another unit prints as entered (#17/#51), its
      // stock figures (what is stored and posted) under it.
      const e = line.entered;
      l.text(
        e
          ? `${qty(e.quantity)} ${e.unit}`
          : line.unit
          ? `${qty(line.quantity)} ${line.unit}`
          : qty(line.quantity),
        cols.qty,
        { right: true }
      );
      if (sl) {
        // SG6: the amount excluding GST, a line discount before tax off.
        // A simplified tax invoice shows no amount per line.
        if (!simplified) {
          l.text(money(e ? e.rate : line.rate), cols.rate, { right: true });
          l.text(money(sl.amount), cols.amount, { right: true });
          gstCell(sl, top, true);
        }
        l.y = top - rows;
      } else {
        l.text(money(e ? e.rate : line.rate), cols.rate, { right: true });
        l.text(money(line.amount), cols.amount, { right: true });
        if (line.tax) l.text(line.tax, cols.tax, { color: GREY });
        l.y = top - 11 * item.length;
      }
      if (e && !simplified) {
        l.text(
          fillIn(t.entered, {
            quantity: qty(line.quantity),
            unit: line.unit ?? '',
            rate: money(line.rate),
            entered: e.unit,
            factor: qty(e.conversionFactor),
          }).replace(/ +/g, ' '),
          cols.item,
          { color: GREY, size: 8 }
        );
        l.y -= 10;
      }
      const discount = sl ? sl.discount : line.discount;
      // Task pr1: a line's percentage, as given ("Discount 10%"). A
      // Singapore tax invoice's line keeps its own figure (sgTaxInvoice.ts).
      const percent = sl ? undefined : line.discountPercent;
      if (percent) {
        l.text(
          fillIn(t.discount, {
            amount: `${rateText(percent, m.numberStyle)}%`,
          }),
          cols.item,
          { color: GREY, size: 8 }
        );
        l.y -= 10;
      } else if (discount && !simplified) {
        // Task rd2 (#133): a line's discount given as an amount is the
        // amount off each unit (InvoiceItem.itemDiscountAmount), so it says
        // so. Print sweep 2 (B): an SG line's too, by its `discountPerUnit`;
        // its percentage discount keeps the line's discount, as before.
        const perUnit = sl ? sl.discountPerUnit : line.discount;
        const words = perUnit
          ? fillIn(t.discountPerUnit, { amount: money(perUnit) })
          : fillIn(t.discount, { amount: money(discount) });
        l.text(words, cols.item, { color: GREY, size: 8 });
        l.y -= 10;
      }
      l.y -= 3;
    }
    l.rule();
    l.y -= 14;

    // Totals: the document's own figures.
    const rows: TotalsRow[] = sg
      ? sgTotals(m, t, money)
      : [[t.netTotal, money(m.totals.netTotal), false]];
    if (!sg) {
      for (const t of m.taxes)
        rows.push([`${t.account} ${t.rate}%`, money(t.amount), false]);
      if (m.totals.discount)
        rows.push([
          fillIn(t.discount, { amount: '' }).trim(),
          money(m.totals.discount),
          false,
        ]);
      if (m.totals.loyalty && Number(m.totals.loyalty.amount)) {
        const { points, amount, worth } = m.totals.loyalty;
        rows.push([
          fillIn(pointsLabel(m.totals.loyalty, t), {
            points: qty(Number(points)),
            worth: money(worth ?? amount),
          }),
          money(amount),
          false,
        ]);
      }
      rows.push([
        fillIn(t.grandTotal, { currency: m.currency }),
        money(m.totals.grandTotal),
        true,
      ]);
    }
    // SG6: with the SGD block, Outstanding (the stored outstandingAmount,
    // in the company's SGD) comes last, after the block, labelled in SGD.
    const outstandingLast = Boolean(sg?.sgd) && !simplified;
    // Task pw1: every other country's foreign-currency invoice: its
    // outstanding is in the company currency, so it is set apart from the
    // totals above (in the invoice's currency) and labelled with its own.
    const outstandingApart =
      !sg && m.totals.outstanding !== null && m.totals.outstandingCurrency
        ? m.totals.outstandingCurrency
        : null;
    // #120 SG9a (Product/UX Q2): a customer-accounting invoice's
    // statement, directly under its last total (the amount payable), before
    // Outstanding; on a foreign-currency invoice under the SGD block.
    const statement = caStatement(m, t, money);
    /**
     * 6 pt under the row above, right-aligned on the amount column, in
     * black, and 6 pt under it before what follows (Product/UX S4-1).
     */
    const drawStatement = (text: string) => {
      l.y -= 6;
      for (const part of l.wrap(text, 9, cols.amount - MARGIN)) {
        l.need(14);
        l.text(part, cols.amount, { right: true });
        l.y -= 13;
      }
      l.y -= 6;
    };
    const statementAfter = statement && !sg?.sgd ? rows.length : -1;
    if (
      m.totals.outstanding !== null &&
      !simplified &&
      !outstandingLast &&
      !outstandingApart
    )
      rows.push([t.outstanding, money(m.totals.outstanding), false]);
    for (const [i, [label, value, strong, inset = 0]] of rows.entries()) {
      l.need(14);
      l.text(label, cols.rate - inset, { right: true, bold: strong });
      l.text(value, cols.amount - inset, { right: true, bold: strong });
      l.y -= 13;
      if (statement && i === statementAfter - 1) drawStatement(statement);
    }
    const whyNone = noPointsWhy(m, t, money);
    if (whyNone) drawStatement(whyNone);
    const stays = m.totals?.loyalty?.stays;
    if (stays)
      drawStatement(
        fillIn(t.loyaltyPointsStay, { ...stays, worth: money(stays.worth) })
      );
    if (outstandingApart && m.totals.outstanding !== null) {
      l.y -= 10;
      l.need(14);
      l.text(
        fillIn(t.outstandingIn, { currency: outstandingApart }),
        cols.rate,
        {
          right: true,
        }
      );
      l.text(
        formatAmount(
          m.totals.outstanding,
          amountStyle(m.numberStyle.locale, outstandingApart)
        ),
        cols.amount,
        { right: true }
      );
      l.y -= 13;
    }
    // SG6, simplified (IRAS 5.1.4): under the total including GST.
    if (simplified) {
      l.need(14);
      l.text(s.priceIncludesGst, cols.amount, { right: true });
      l.y -= 13;
    }
    // SG6: a foreign-currency invoice's totals in SGD, at its stored rate,
    // under the totals in the same column.
    if (sg?.sgd && !simplified) {
      const d = sg.sgd;
      const sgd = (v: string) =>
        formatAmount(v, amountStyle(m.numberStyle.locale, 'SGD'));
      l.y -= 6;
      l.need(14 * 4);
      l.text(
        fillIn(s.sgdBlock, { currency: d.currency, rate: String(d.rate) }),
        cols.amount,
        { right: true, color: GREY }
      );
      l.y -= 13;
      // #120 SG9a (Product/UX S2-2): a customer-accounting invoice's block
      // has no total including GST, a GST row only when its lines charge
      // GST (as its main totals), and the statement under it.
      const ca = Boolean(sg.customerAccounting);
      const noGst = !/[1-9]/.test(d.gst);
      for (const [label, value] of [
        [s.totalExcl, d.excludingGst],
        ...(ca && noGst ? [] : [[s.sgdGst, d.gst]]),
        ...(ca
          ? []
          : [[fillIn(s.totalIncl, { currency: 'SGD' }), d.includingGst]]),
      ]) {
        l.text(label, cols.rate, { right: true });
        l.text(sgd(value), cols.amount, { right: true });
        l.y -= 13;
      }
      if (statement) drawStatement(statement);
      if (outstandingLast && m.totals.outstanding !== null) {
        // 4 pt under the block; under the statement, its own 6.
        if (!statement) l.y -= 4;
        l.need(14);
        l.text(fillIn(s.outstandingIn, { currency: 'SGD' }), cols.rate, {
          right: true,
        });
        l.text(sgd(m.totals.outstanding), cols.amount, { right: true });
        l.y -= 13;
      }
    }
    // Issue 120 (Product/UX S4-1): the last line under the totals, small and
    // grey, so it stands between no two figures.
    if (sg?.kindsRounded) {
      l.y -= 4;
      for (const part of l.wrap(s.kindsRounded, 8, cols.amount - MARGIN)) {
        l.need(12);
        l.text(part, cols.amount, { right: true, color: GREY, size: 8 });
        l.y -= 11;
      }
    }
  }

  if (m.payment) {
    // #262: with a write-off, the amount is the money that moved. What closes
    // the difference and what they settle come apart from it, under the
    // payment's own facts (a phiếu thu's amount is the cash that entered the
    // fund). The values move right of the longest label. Without a write-off,
    // everything is where it always was.
    const paid = m.payment.money;
    const words = PAYMENT_MONEY_LABELS[m.language ?? 'en'];
    const main = !paid
      ? t.amount
      : paid.paymentType === 'Pay'
      ? words.paid
      : words.received;
    const amount = (v: string) => `${money(v)} ${m.currency}`;
    const settles: [string, string][] = paid
      ? [
          [words.closed, amount(paid.writtenOff)],
          [words.settled, amount(paid.settled)],
        ]
      : [];
    const valueX =
      MARGIN +
      Math.max(
        90,
        ...(paid
          ? [main, ...settles.map(([label]) => label)].map(
              (label) => l.width(label, 9) + 12
            )
          : [])
      );
    l.need(paid ? 90 : 60);
    l.rule();
    l.y -= 14;
    const rows: [string, string | null][] = [
      [main, amount(paid?.moved ?? m.payment.amount)],
      [t.method, m.payment.paymentMethod],
      [t.reference, m.payment.referenceId],
      [t.cleared, m.payment.clearanceDate],
    ];
    for (const [label, value] of rows) {
      if (!value) continue;
      l.text(label, MARGIN, { color: GREY });
      l.text(value, valueX, { bold: label === main });
      l.y -= 13;
    }
    if (settles.length) l.y -= 6;
    for (const [label, value] of settles) {
      l.need(13);
      l.text(label, MARGIN, { color: GREY });
      l.text(value, valueX);
      l.y -= 13;
    }
    if (m.payment.for.length) {
      l.y -= 4;
      l.text(t.settles, MARGIN, { color: GREY });
      l.y -= 13;
      for (const f of m.payment.for) {
        l.need(13);
        l.text(f.referenceName, valueX);
        l.text(money(f.amount), valueX + 210, { right: true });
        l.y -= 13;
      }
    }
  }

  if (m.terms) {
    l.y -= 10;
    l.need(24);
    l.text(t.terms, MARGIN, { color: GREY });
    l.y -= 12;
    for (const part of l.wrap(m.terms, 8, A4[0] - 2 * MARGIN)) {
      l.need(11);
      l.text(part, MARGIN, { size: 8 });
      l.y -= 10;
    }
  }
  return l;
}

export const pdfLibEngine: PdfEngine = {
  id: 'pdf-lib',
  async render(model, options = {}) {
    const fallback = planFonts(model, options.fontDirs ?? []);
    const pdf = await PDFDocument.create();
    pdf.registerFontkit(fontkit);
    pdf.setTitle(`${model.title} ${model.name}`);
    pdf.setProducer('Pacioli');
    pdf.setCreator('Pacioli');
    const embed = (file: string) => embedPdfFont(pdf, file);
    const regularFile = fallback ?? path.join(BUNDLED_FONT_DIR, REGULAR);
    const boldFile = fallback ?? path.join(BUNDLED_FONT_DIR, BOLD);
    const regular = await embed(regularFile);
    const bold = boldFile === regularFile ? regular : await embed(boldFile);
    const layout = draw(
      model,
      pdf,
      regular,
      bold,
      fontkitFont(regularFile) ??
        fontkitFont(path.join(BUNDLED_FONT_DIR, REGULAR))!
    );
    const bytes = await savePdf(pdf, options.copy, model.language);
    return {
      bytes,
      pages: layout.pages,
      texts: layout.texts,
      runs: layout.runs,
      fonts: [...new Set([regularFile, boldFile])].map((f) => path.basename(f)),
    };
  },
};

let engine: PdfEngine = pdfLibEngine;
export const getPdfEngine = () => engine;
/** For another engine (a browser, later); tests restore the default. */
export function setPdfEngine(e: PdfEngine) {
  engine = e;
}
