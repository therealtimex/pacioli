import { legalIdentity } from 'models/baseModels/Invoice/invoiceNow';
import { legalRegistrationLabel } from './language';
import { identifierRow } from './identifierRow';
import { isSingaporeCompany } from 'regional/sg';
/**
 * A party's statement as a PDF (#45, lead tools-task r12): agent-dev's
 * `partyStatement()` (tools/partyStatement.ts), unchanged, drawn on A4:
 * the company and the party, the period, the opening balance, each line
 * with its running balance, the closing balance, the open items (each
 * invoice or payment still open at the end date, by due date, with the days
 * overdue: lead tools-task r36) and the ageing table.
 * en/vi/pl; amounts in the company's number format (numberFormat.ts).
 *
 * The model holds the statement's own strings; the renderer computes
 * nothing. Fonts as for every print (Noto Sans, a fallback from
 * `<data>/fonts`, else FONT_MISSING: never blank boxes).
 */
import fontkit from '@pdf-lib/fontkit';
import { Fyo } from 'fyo';
import path from 'path';
import { PDFDocument, PDFFont, PDFPage, rgb } from 'pdf-lib';
import { getCountryInfo } from 'utils/misc';
import { formatUnits, parseUnits, ZERO } from '../decimal';
import { AgentToolError } from '../errors';
import { companyContact, partyContact } from '../tools/contacts';
import {
  BUCKETS,
  DIFFERENCE_CLOSED,
  linesByMoney,
  partyStatement,
  Side,
  statementJson,
} from '../tools/partyStatement';
import { AmountStyle, amountStyle, formatAmount } from './numberFormat';
import {
  BOLD,
  BUNDLED_FONT_DIR,
  fontkitFont,
  FontkitFont,
  nfc,
  planFontsFor,
  REGULAR,
  RenderedPdf,
  RenderOptions,
  embedPdfFont,
  savePdf,
} from './pdfEngine';
import { RECEIPT_LANGUAGES, ReceiptLanguage, receiptLanguage } from './receipt';
import { taxIdLabel } from './language';
import { notesInDoubt } from '../noteTotals';

export const STATEMENT_LANGUAGES = RECEIPT_LANGUAGES;
export type StatementLanguage = ReceiptLanguage;
type Bucket = typeof BUCKETS[number];

export interface StatementPrintModel {
  language: StatementLanguage;
  /** 91b v3: the tax id's label, by the company's country. */
  taxIdLabel?: string;
  company: { name: string; address: string[]; taxId: string | null };
  /** r178: `taxIdLabel` is the party's own country's (see printModel). */
  party: {
    name: string;
    address: string[];
    taxId: string | null;
    taxIdLabel?: string;
    legalRegistrationNumber?: string | null;
    legalRegistrationLabel?: string;
  };
  side: Side;
  currency: string;
  fromDate: string;
  toDate: string;
  opening: string;
  lines: {
    date: string;
    kind: string;
    document: string;
    against: string | null;
    foreign: { currency: string; amount: string } | null;
    amount: string;
    balance: string;
  }[];
  closing: string;
  /** Issue 413: the notes that may change the balance; none on most. */
  underReview: string[];
  /** Those that an entry after toDate corrected: not in this balance. */
  correctedLater: { date: string; note: string }[];
  /**
   * What is still open at toDate (the ageing's items), by due date: an
   * item with no due date falls due on its date. Their total is the
   * ageing total. Empty: no table.
   */
  openItems: {
    document: string;
    date: string;
    due: string;
    daysOverdue: number;
    outstanding: string;
  }[];
  openTotal: string;
  ageing: {
    asOf: string;
    buckets: Record<Bucket, string>;
    onAccount: string;
    total: string;
  };
  numberStyle: AmountStyle;
}

type Labels = {
  title: string;
  customer: string;
  supplier: string;
  taxId: string;
  period: string;
  date: string;
  document: string;
  type: string;
  reference: string;
  amount: string;
  balance: string;
  opening: string;
  closing: string;
  underReview: string;
  correctedLater: string;
  ageing: string;
  buckets: Record<Bucket, string>;
  onAccount: string;
  total: string;
  openItems: string;
  due: string;
  daysOverdue: string;
  outstanding: string;
  kinds: Record<string, string>;
  page: string;
};

export const STATEMENT_LABELS: Record<StatementLanguage, Labels> = {
  en: {
    title: 'Statement of account',
    customer: 'Customer',
    supplier: 'Supplier',
    taxId: 'Tax ID: {taxId}',
    period: 'Period {from} to {to}, in {currency}',
    date: 'Date',
    document: 'Document',
    type: 'Type',
    reference: 'Reference',
    amount: 'Amount',
    balance: 'Balance',
    opening: 'Opening balance',
    closing: 'Closing balance',
    underReview:
      'This balance is under review and may change because of {notes}.',
    correctedLater:
      'This balance doesn’t include the correction of {date} for {notes}.',
    ageing: 'Ageing as of {date}',
    buckets: {
      notDue: 'Not due',
      '1-30': '1–30 days',
      '31-60': '31–60 days',
      '61-90': '61–90 days',
      over90: 'Over 90 days',
    },
    onAccount: 'On account',
    total: 'Total',
    openItems: 'Open items as of {date}',
    due: 'Due',
    daysOverdue: 'Days overdue',
    outstanding: 'Outstanding',
    kinds: {
      Invoice: 'Invoice',
      'Credit note': 'Credit note',
      'Debit note': 'Debit note',
      Receive: 'Payment received',
      Pay: 'Payment made',
      Journal: 'Journal entry',
      [DIFFERENCE_CLOSED]: 'Difference closed',
    },
    page: 'Page {n}',
  },
  vi: {
    title: 'Bảng kê công nợ',
    customer: 'Khách hàng',
    supplier: 'Nhà cung cấp',
    taxId: 'MST: {taxId}',
    period: 'Từ {from} đến {to}, đơn vị tiền {currency}',
    date: 'Ngày',
    document: 'Chứng từ',
    type: 'Loại',
    reference: 'Tham chiếu',
    amount: 'Số tiền',
    balance: 'Số dư',
    opening: 'Số dư đầu kỳ',
    closing: 'Số dư cuối kỳ',
    underReview: 'Số dư này đang được kiểm tra và có thể thay đổi do {notes}.',
    correctedLater:
      'Số dư này chưa gồm phần điều chỉnh ngày {date} cho {notes}.',
    ageing: 'Tuổi nợ tại ngày {date}',
    buckets: {
      notDue: 'Chưa đến hạn',
      '1-30': '1–30 ngày',
      '31-60': '31–60 ngày',
      '61-90': '61–90 ngày',
      over90: 'Trên 90 ngày',
    },
    onAccount: 'Trả trước',
    total: 'Tổng',
    openItems: 'Chứng từ còn mở tại ngày {date}',
    due: 'Hạn thanh toán',
    daysOverdue: 'Số ngày quá hạn',
    outstanding: 'Còn lại',
    kinds: {
      Invoice: 'Hóa đơn',
      'Credit note': 'Hàng bán trả lại',
      'Debit note': 'Hàng mua trả lại',
      Receive: 'Thu tiền',
      Pay: 'Chi tiền',
      Journal: 'Bút toán',
      [DIFFERENCE_CLOSED]: 'Chênh lệch ghi giảm',
    },
    page: 'Trang {n}',
  },
  pl: {
    title: 'Zestawienie rozrachunków',
    customer: 'Klient',
    supplier: 'Dostawca',
    taxId: 'NIP: {taxId}',
    period: 'Okres od {from} do {to}, w {currency}',
    date: 'Data',
    document: 'Dokument',
    type: 'Rodzaj',
    reference: 'Odniesienie',
    amount: 'Kwota',
    balance: 'Saldo',
    opening: 'Saldo początkowe',
    closing: 'Saldo końcowe',
    underReview:
      'To saldo jest sprawdzane i może się zmienić z powodu {notes}.',
    correctedLater:
      'To saldo nie obejmuje poprawki z {date} dotyczącej {notes}.',
    ageing: 'Struktura wiekowa na {date}',
    buckets: {
      notDue: 'Nieprzeterminowane',
      '1-30': '1–30 dni',
      '31-60': '31–60 dni',
      '61-90': '61–90 dni',
      over90: 'Powyżej 90 dni',
    },
    onAccount: 'Zaliczki',
    total: 'Razem',
    openItems: 'Pozycje otwarte na {date}',
    due: 'Termin',
    daysOverdue: 'Dni po terminie',
    outstanding: 'Do zapłaty',
    kinds: {
      Invoice: 'Faktura',
      'Credit note': 'Korekta sprzedaży',
      'Debit note': 'Korekta zakupu',
      Receive: 'Wpłata',
      Pay: 'Wypłata',
      Journal: 'Polecenie księgowania',
      [DIFFERENCE_CLOSED]: 'Różnica rozliczona',
    },
    page: 'Strona {n}',
  },
};

const fill = (template: string, values: Record<string, string>) =>
  template.replace(/\{(\w+)\}/g, (_, k: string) => values[k] ?? '');

const str = (v: unknown) => (typeof v === 'string' && v !== '' ? v : null);

/** The statement's print model: partyStatement() and the two contacts. */
export async function statementPrintModel(
  fyo: Fyo,
  input: {
    party: string;
    fromDate: string;
    toDate: string;
    side?: Side;
    language?: StatementLanguage;
  }
): Promise<StatementPrintModel> {
  const st = statementJson(
    await partyStatement(fyo, {
      party: input.party,
      fromDate: input.fromDate,
      toDate: input.toDate,
      side: input.side,
    })
  );
  const company = await companyContact(fyo);
  const party = await partyContact(fyo, st.party, 'party');
  const partyRow = (await fyo.db.get('Party', st.party)) as Record<
    string,
    unknown
  >;
  const country = str(fyo.singles.AccountingSettings?.country);
  const locale = (country && getCountryInfo()[country]?.locale) || 'en-US';
  const openItems = st.ageing.items
    .map((i) => ({
      document: i.name,
      date: i.date,
      due: i.dueDate || i.date,
      daysOverdue: i.daysOverdue,
      outstanding: i.outstanding,
    }))
    .sort((a, b) =>
      a.due !== b.due
        ? a.due < b.due
          ? -1
          : 1
        : a.date !== b.date
        ? a.date < b.date
          ? -1
          : 1
        : a.document < b.document
        ? -1
        : 1
    );
  const doubt =
    (await notesInDoubt(fyo, st.toDate, st.party, st.side)).notesInDoubt
      ?.notes ?? [];
  return {
    language: receiptLanguage(country, input.language),
    taxIdLabel: isSingaporeCompany(fyo)
      ? 'UEN'
      : taxIdLabel(country, receiptLanguage(country, input.language)),
    company: {
      name: company.companyName ?? '',
      address: company.address?.lines ?? [],
      taxId:
        str(fyo.singles.AccountingSettings?.gstin) ??
        str(fyo.singles.AccountingSettings?.taxId),
    },
    party: {
      name: st.party,
      address: party.address?.lines ?? [],
      ...(isSingaporeCompany(fyo)
        ? {
            legalRegistrationNumber: legalIdentity(partyRow).isIndividual
              ? null
              : legalIdentity(partyRow).legalRegistrationNumber,
            legalRegistrationLabel: legalRegistrationLabel(
              party.address?.country,
              receiptLanguage(country, input.language)
            ),
          }
        : {}),
      taxId: str(partyRow.gstin) ?? str(partyRow.taxId),
      taxIdLabel: isSingaporeCompany(fyo)
        ? 'GST Reg. No.'
        : taxIdLabel(
            party.address?.country,
            receiptLanguage(country, input.language)
          ),
    },
    side: st.side,
    currency: st.currency,
    fromDate: st.fromDate,
    toDate: st.toDate,
    opening: st.opening,
    // #262: a payment with a write-off is two lines, the money and what
    // closes the difference.
    lines: linesByMoney(st.lines).map((l) => ({
      date: l.date,
      kind: l.kind,
      document: l.name,
      against: l.against,
      foreign: l.foreign,
      amount: l.amount,
      balance: l.balance,
    })),
    closing: st.closing,
    underReview: doubt.flatMap((n) => (n.correctedOn ? [] : [n.note])),
    correctedLater: doubt.flatMap(({ note, correctedOn }) =>
      correctedOn ? [{ date: correctedOn, note }] : []
    ),
    openItems,
    openTotal: formatUnits(
      openItems.reduce((a, i) => a + (parseUnits(i.outstanding) ?? ZERO), ZERO)
    ),
    ageing: {
      asOf: st.ageing.asOf,
      buckets: st.ageing.buckets as Record<Bucket, string>,
      onAccount: st.ageing.onAccount,
      total: st.ageing.total,
    },
    numberStyle: amountStyle(locale, st.currency),
  };
}

/* ------------------------------------------------------------------ */
/* Layout                                                              */
/* ------------------------------------------------------------------ */

const A4: [number, number] = [595.28, 841.89];
const MARGIN = 42;
/** Where the party's block starts; the company's ends 10 pt before. */
const PARTY_X = 320;
const GREY = rgb(0.4, 0.4, 0.4);
const LINE = rgb(0.8, 0.8, 0.8);
/** Column x positions (left edges; amounts are right-aligned at `right`). */
const COL = {
  date: MARGIN,
  document: 100,
  type: 190,
  reference: 290,
  amount: 470,
  balance: 553,
};

class StatementLayout {
  page!: PDFPage;
  y = 0;
  pages = 0;
  texts: string[] = [];
  /** Where each string was drawn (for checks: nothing passes its edge). */
  boxes: { text: string; page: number; x: number; right: number; y: number }[] =
    [];
  constructor(
    private pdf: PDFDocument,
    private regular: PDFFont,
    private bold: PDFFont,
    private coverage: FontkitFont,
    private pageLabel: string
  ) {}

  private check(text: string) {
    const missing = [...text].filter(
      (ch) =>
        ch.codePointAt(0)! >= 0x20 &&
        !/\s/.test(ch) &&
        !this.coverage.hasGlyphForCodePoint(ch.codePointAt(0)!)
    );
    if (missing.length)
      throw new AgentToolError(
        'VALIDATION_ERROR',
        `the statement would show "${text}" with characters its font cannot draw (${[
          ...new Set(missing),
        ].join(' ')}); a PDF is never made with blank boxes`,
        { printCode: 'FONT_MISSING', characters: [...new Set(missing)], text }
      );
  }

  width(text: string, size: number, bold = false) {
    return (bold ? this.bold : this.regular).widthOfTextAtSize(nfc(text), size);
  }

  /** Cut a string to fit `max` points (a long reference), with "…". */
  /** Split a string into lines that fit `max` points (words, then letters). */
  wrap(text: string, size: number, max: number, bold = false): string[] {
    text = nfc(text);
    const out: string[] = [];
    let line = '';
    const fits = (t: string) => this.width(t, size, bold) <= max;
    for (const word of text.split(/\s+/).filter(Boolean)) {
      const next = line ? `${line} ${word}` : word;
      if (fits(next)) {
        line = next;
        continue;
      }
      if (line) out.push(line);
      // A word longer than the line is cut into pieces that fit.
      let rest = word;
      while (!fits(rest)) {
        let cut = rest.length - 1;
        while (cut > 1 && !fits(rest.slice(0, cut))) cut--;
        out.push(rest.slice(0, cut));
        rest = rest.slice(cut);
      }
      line = rest;
    }
    if (line) out.push(line);
    return out;
  }

  fit(text: string, size: number, max: number) {
    text = nfc(text);
    if (this.width(text, size) <= max) return text;
    let t = text;
    while (t.length > 1 && this.width(`${t}…`, size) > max) t = t.slice(0, -1);
    return `${t}…`;
  }

  text(
    text: string,
    x: number,
    opts: {
      size?: number;
      bold?: boolean;
      right?: boolean;
      grey?: boolean;
    } = {}
  ) {
    if (!text) return;
    text = nfc(text);
    this.check(text);
    const size = opts.size ?? 8.5;
    const full = this.width(text, size, opts.bold);
    const w = opts.right ? full : 0;
    this.boxes.push({
      text,
      page: this.pages,
      x: opts.right ? x - full : x,
      right: opts.right ? x : x + full,
      y: this.y,
    });
    this.page.drawText(text, {
      x: opts.right ? x - w : x,
      y: this.y,
      size,
      font: opts.bold ? this.bold : this.regular,
      color: opts.grey ? GREY : rgb(0, 0, 0),
    });
    this.texts.push(text);
  }

  rule() {
    this.page.drawLine({
      start: { x: MARGIN, y: this.y },
      end: { x: A4[0] - MARGIN, y: this.y },
      thickness: 0.5,
      color: LINE,
    });
  }

  newPage(onNew?: () => void) {
    this.page = this.pdf.addPage(A4);
    this.pages += 1;
    this.y = A4[1] - MARGIN;
    const label = fill(this.pageLabel, { n: String(this.pages) });
    const keep = this.y;
    this.y = MARGIN / 2;
    this.text(label, A4[0] - MARGIN, { size: 7, right: true, grey: true });
    this.y = keep;
    onNew?.();
  }

  need(height: number, onNew?: () => void) {
    if (this.y - height < MARGIN) this.newPage(onNew);
  }
}

function lay(m: StatementPrintModel, l: StatementLayout) {
  const t = STATEMENT_LABELS[m.language];
  const amount = (v: string) => formatAmount(v, m.numberStyle);
  // verifier-2 r22: names and address lines are wrapped within their
  // block (the company 42–310, the party 320–553), so a long Vietnamese
  // name or address neither runs into the other block nor off the page.
  const block = (
    heading: string,
    p: {
      name: string;
      address: string[];
      taxId: string | null;
      taxIdLabel?: string;
      legalRegistrationNumber?: string | null;
      legalRegistrationLabel?: string;
    },
    x: number,
    width: number
  ) => {
    const top = l.y;
    l.text(heading, x, { size: 7.5, grey: true });
    l.y -= 12;
    for (const part of l.wrap(p.name, 10, width, true)) {
      l.text(part, x, { size: 10, bold: true });
      l.y -= 12;
    }
    for (const line of p.address)
      for (const part of l.wrap(line, 8.5, width)) {
        l.text(part, x);
        l.y -= 10.5;
      }
    const identifierRows: [string, string | null | undefined][] = [
      [p.legalRegistrationLabel ?? 'UEN', p.legalRegistrationNumber],
      [p.taxIdLabel ?? m.taxIdLabel ?? 'Tax ID', p.taxId],
    ];
    for (const [label, value] of identifierRows) {
      if (!value) continue;
      for (const part of identifierRow(label, value, width, (text) =>
        l.width(text, 8.5)
      )) {
        l.text(part, x);
        l.y -= 10.5;
      }
    }
    const bottom = l.y;
    l.y = top;
    return bottom;
  };

  l.newPage();
  l.text(t.title, MARGIN, { size: 16, bold: true });
  l.y -= 16;
  l.text(
    fill(t.period, { from: m.fromDate, to: m.toDate, currency: m.currency }),
    MARGIN,
    { grey: true }
  );
  l.y -= 22;
  const a = block('', m.company, MARGIN, PARTY_X - 10 - MARGIN);
  const b = block(
    m.side === 'receivable' ? t.customer : t.supplier,
    m.party,
    PARTY_X,
    A4[0] - MARGIN - PARTY_X
  );
  l.y = Math.min(a, b) - 10;

  const header = () => {
    l.text(t.date, COL.date, { bold: true });
    l.text(t.document, COL.document, { bold: true });
    l.text(t.type, COL.type, { bold: true });
    l.text(t.reference, COL.reference, { bold: true });
    l.text(t.amount, COL.amount, { bold: true, right: true });
    l.text(t.balance, COL.balance, { bold: true, right: true });
    l.y -= 5;
    l.rule();
    l.y -= 11;
  };
  header();
  l.text(m.fromDate, COL.date);
  l.text(t.opening, COL.document, { bold: true });
  l.text(amount(m.opening), COL.balance, { right: true, bold: true });
  l.y -= 12;
  for (const line of m.lines) {
    l.need(12, header);
    l.text(line.date, COL.date);
    l.text(
      l.fit(line.document, 8.5, COL.type - COL.document - 6),
      COL.document
    );
    l.text(
      l.fit(t.kinds[line.kind] ?? line.kind, 8.5, COL.reference - COL.type - 6),
      COL.type
    );
    const ref = [
      line.against,
      line.foreign ? `${line.foreign.currency} ${line.foreign.amount}` : null,
    ]
      .filter(Boolean)
      .join(' · ');
    l.text(l.fit(ref, 8.5, COL.amount - 70 - COL.reference), COL.reference, {
      grey: true,
    });
    l.text(amount(line.amount), COL.amount, { right: true });
    l.text(amount(line.balance), COL.balance, { right: true });
    l.y -= 12;
  }
  l.need(30, header);
  l.y += 4;
  l.rule();
  l.y -= 12;
  l.text(m.toDate, COL.date);
  l.text(t.closing, COL.document, { bold: true });
  l.text(amount(m.closing), COL.balance, { right: true, bold: true });
  const days = [...new Set(m.correctedLater.map(({ date }) => date))];
  const remarks = [
    ...(m.underReview.length
      ? [fill(t.underReview, { notes: m.underReview.join(', ') })]
      : []),
    ...days.map((date) => {
      const its = m.correctedLater.filter((n) => n.date === date);
      const notes = its.map(({ note }) => note).join(', ');
      return fill(t.correctedLater, { date, notes });
    }),
  ];
  if (remarks.length) l.y -= 4;
  for (const words of remarks)
    for (const part of l.wrap(
      words,
      8.5,
      A4[0] - MARGIN - COL.document,
      true
    )) {
      l.y -= 12;
      l.need(12);
      l.text(part, COL.document, { bold: true });
    }
  l.y -= 30;

  // The open items (lead r36): by due date, their total the ageing total.
  if (m.openItems.length) {
    const OPEN = {
      document: MARGIN,
      date: 190,
      due: 270,
      days: 440,
      outstanding: COL.balance,
    };
    const openHeader = () => {
      l.text(t.document, OPEN.document, { bold: true });
      l.text(t.date, OPEN.date, { bold: true });
      l.text(t.due, OPEN.due, { bold: true });
      l.text(t.daysOverdue, OPEN.days, { bold: true, right: true });
      l.text(t.outstanding, OPEN.outstanding, { bold: true, right: true });
      l.y -= 5;
      l.rule();
      l.y -= 11;
    };
    l.need(60);
    l.text(fill(t.openItems, { date: m.ageing.asOf }), MARGIN, {
      size: 10,
      bold: true,
    });
    l.y -= 16;
    openHeader();
    for (const item of m.openItems) {
      l.need(12, openHeader);
      l.text(
        l.fit(item.document, 8.5, OPEN.date - OPEN.document - 6),
        OPEN.document
      );
      l.text(item.date, OPEN.date);
      l.text(item.due, OPEN.due);
      l.text(String(item.daysOverdue), OPEN.days, { right: true });
      l.text(amount(item.outstanding), OPEN.outstanding, { right: true });
      l.y -= 12;
    }
    l.need(24, openHeader);
    l.y += 4;
    l.rule();
    l.y -= 12;
    l.text(t.total, OPEN.document, { bold: true });
    l.text(amount(m.openTotal), OPEN.outstanding, { right: true, bold: true });
    l.y -= 30;
  }

  // The ageing table.
  const cols = [...BUCKETS.map((k) => t.buckets[k]), t.onAccount, t.total];
  const values = [
    ...BUCKETS.map((k) => m.ageing.buckets[k]),
    m.ageing.onAccount,
    m.ageing.total,
  ];
  const span = (A4[0] - 2 * MARGIN) / cols.length;
  l.need(60);
  l.text(fill(t.ageing, { date: m.ageing.asOf }), MARGIN, {
    size: 10,
    bold: true,
  });
  l.y -= 16;
  cols.forEach((c, i) =>
    l.text(l.fit(c, 8, span - 6), MARGIN + span * (i + 1) - 4, {
      size: 8,
      bold: true,
      right: true,
    })
  );
  l.y -= 5;
  l.rule();
  l.y -= 12;
  values.forEach((v, i) =>
    l.text(amount(v), MARGIN + span * (i + 1) - 4, {
      right: true,
      bold: i === values.length - 1,
    })
  );
}

function statementTexts(m: StatementPrintModel) {
  const t = STATEMENT_LABELS[m.language];
  const out: { text: string; field: string }[] = [
    { text: m.company.name, field: 'company.name' },
    ...m.company.address.map((x, i) => ({
      text: x,
      field: `company.address[${i}]`,
    })),
    { text: m.party.name, field: 'party' },
    ...m.party.address.map((x, i) => ({
      text: x,
      field: `party.address[${i}]`,
    })),
    // 91b/r178: the tax-id labels, so a fallback font must have them too.
    { text: m.taxIdLabel ?? '', field: 'taxIdLabel' },
    { text: m.party.taxIdLabel ?? '', field: 'party.taxIdLabel' },
    {
      text: m.party.legalRegistrationNumber ?? '',
      field: 'party.legalRegistrationNumber',
    },
    {
      text: m.party.legalRegistrationLabel ?? '',
      field: 'party.legalRegistrationLabel',
    },
    ...m.lines.flatMap((l, i) => [
      { text: l.document, field: `lines[${i}].document` },
      { text: l.against ?? '', field: `lines[${i}].against` },
    ]),
    ...m.openItems.map((o, i) => ({
      text: o.document,
      field: `openItems[${i}].document`,
    })),
    // #262: "Difference closed" only when a line has it, so a fallback font
    // for any other statement needs no more characters than before.
    ...Object.entries({
      ...t,
      kinds: Object.fromEntries(
        Object.entries(t.kinds).filter(
          ([kind]) =>
            kind !== DIFFERENCE_CLOSED || m.lines.some((l) => l.kind === kind)
        )
      ),
    })
      .flatMap(([, v]) => (typeof v === 'string' ? [v] : Object.values(v)))
      .map((text) => ({ text, field: 'labels' })),
  ];
  return out.filter((x) => x.text);
}

export async function renderStatement(
  m: StatementPrintModel,
  options: RenderOptions = {}
): Promise<RenderedPdf & { boxes: StatementLayout['boxes'] }> {
  const fallback = planFontsFor(statementTexts(m), options.fontDirs ?? []);
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  const t = STATEMENT_LABELS[m.language];
  pdf.setTitle(`${t.title} ${m.party.name} ${m.fromDate}–${m.toDate}`);
  pdf.setProducer('Pacioli');
  pdf.setCreator('Pacioli');
  const embed = (file: string) => embedPdfFont(pdf, file);
  const regularFile = fallback ?? path.join(BUNDLED_FONT_DIR, REGULAR);
  const boldFile = fallback ?? path.join(BUNDLED_FONT_DIR, BOLD);
  const regular = await embed(regularFile);
  const bold = boldFile === regularFile ? regular : await embed(boldFile);
  const layout = new StatementLayout(
    pdf,
    regular,
    bold,
    fontkitFont(regularFile) ??
      fontkitFont(path.join(BUNDLED_FONT_DIR, REGULAR))!,
    t.page
  );
  lay(m, layout);
  const bytes = await savePdf(pdf, options.copy, m.language);
  return {
    bytes,
    pages: layout.pages,
    texts: layout.texts,
    boxes: layout.boxes,
    fonts: [...new Set([regularFile, boldFile])].map((f) => path.basename(f)),
  };
}
