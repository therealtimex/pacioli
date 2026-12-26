/**
 * #108 part 3 (lead core2-task r122): accounting books (sổ kế toán) for
 * agents and the view API: list_accounting_books, get_accounting_book
 * (json or csv) and print_accounting_book (a PDF, drawn by the statutory
 * forms' renderer). The books are data in the regional packs
 * (regional/books), read by one engine (agent-tools/books/engine.ts) from
 * the live ledger or the fixed asset register. Read-only: nothing is
 * stored or posted. A preview says so in its result, on its CSV's first
 * line and on the PDF.
 */
import { createHash } from 'crypto';
import { Fyo } from 'fyo';
import {
  fiscalYearStartOn,
  nextFiscalYearStartOn,
  organizationTypeOn,
  storedOrganizationType,
} from 'models/organizationType';
import { MICRO_GROUPS } from 'regional/vnMicro';
import { microSpans, tt132MicroDays } from '../books/microSpans';
import { addDays } from '../money';
import { ACCOUNTING_BOOKS, findBook } from 'regional/books';
import type { AccountingBookDefinition } from 'regional/books/types';
import { companyToday } from 'models/companyTimeZone';
import { getCountryInfo } from 'utils/misc';
import { evaluateBook, EvaluatedBook } from '../books/engine';
import { isMicroBook } from '../books/microSpans';
import { linesUnder } from '../books/oldWriteOffs';
import { householdBooksInYear } from '../household';
import { AgentToolError, fieldError } from '../errors';
import {
  AppliesAt,
  hiddenChartType,
  isHiddenChartType,
  notMicroOverPeriodWords,
  notOnHiddenChartWords,
  typeAt,
  typesOverPeriod,
} from '../hiddenChartRefusal';
import {
  exportFileName,
  FORM_PREVIEW_BANNER,
  FormPrintModel,
  renderForm,
} from '../print/formPdf';
import {
  amountStyle,
  formatAmount,
  formatQuantity,
} from '../print/numberFormat';
import { InferShape, s } from '../spec';
import { ReadTool } from '../types';
import { microBooksOn } from '../micro';
import { copyFileName } from '../print/copyStamp';
import { printOptions } from './print';
import { csvLine } from './vnReports';

export const ACCOUNTING_BOOK_CSV_LAYOUT = [
  '<title: the book name, and "preview" while it is one>',
  '<the period, and the currency>',
  '<header: one column per book column, in the book language (with its group)>',
  "<the columns' letters and numbers (A, B, 1, …)>",
  '<per section: its heading (when it has one), then its rows>',
] as const;

/** agent r191: judged by the type in force on `at` (see hiddenChartRefusal's typeAt). */
export async function bookApplies(
  fyo: Fyo,
  def: Pick<AccountingBookDefinition, 'appliesTo'>,
  at: AppliesAt = {}
): Promise<boolean> {
  const country = (await fyo.getValue('AccountingSettings', 'country')) as
    | string
    | undefined;
  if (def.appliesTo.country && def.appliesTo.country !== country) return false;
  const type = await typeAt(fyo, at);
  // task 112b: not on a type that keeps TT133's chart hidden.
  if (def.appliesTo.exceptHiddenChart && isHiddenChartType(type)) return false;
  // #112 / #110: a book for some organization types only, or not for some.
  const { organizationTypes, exceptOrganizationTypes } = def.appliesTo;
  if (organizationTypes || exceptOrganizationTypes) {
    if (organizationTypes && !organizationTypes.includes(type ?? ''))
      return false;
    if (type && exceptOrganizationTypes?.includes(type)) return false;
  }
  for (const name of def.appliesTo.accountNames ?? []) {
    if (!(await fyo.db.exists('Account', name))) return false;
  }
  for (const code of def.appliesTo.accountCodes ?? []) {
    const rows = await fyo.db.getAllRaw('Account', {
      fields: ['name'],
      filters: { accountNumber: code },
    });
    if (!rows.length) return false;
  }
  return true;
}

/**
 * tools r146 (Product/UX S3 5 on r144b): the tax groups over the fiscal
 * year that holds `day`, in order, so a page names every group's books
 * when the group changes inside the year, not only that day's. A span
 * with no group is `group: null`. A change into or out of micro takes
 * effect only at a fiscal year's start, so a micro day's whole fiscal
 * year is micro: every span here is a micro one.
 */
async function microYearGroups(fyo: Fyo, day: string) {
  const fromDate = await fiscalYearStartOn(fyo, day);
  const toDate = addDays(await nextFiscalYearStartOn(fyo, fromDate), -1);
  const out: {
    fromDate: string;
    toDate: string;
    group: number | null;
    words: { en: string; vi: string; pl: string } | null;
    books: string[];
  }[] = [];
  for (const s of await microSpans(fyo, fromDate, toDate)) {
    const g = MICRO_GROUPS.find((x) => x.group === s.group);
    out.push({
      fromDate: s.fromDate,
      toDate: s.toDate,
      group: s.group,
      words: g ? { ...g.words } : null,
      books: g ? [...g.books] : [],
    });
  }
  return out;
}

const listBooksInput = s.object({
  asOf: s.optional(
    s.date(
      "agent r191: judge `applies` by the organization type in force on this day (a period's last day), and name it (`asOf`, `organizationType` in the answer). Without it, today's type, and the answer is as before."
    )
  ),
});

export const listAccountingBooksTool: ReadTool = {
  name: 'list_accounting_books',
  kind: 'read',
  description:
    "The accounting books (sổ kế toán) the regional packs define (#108; Vietnam under Circular 133: S03a-DNN Sổ Nhật ký chung, S03b-DNN Sổ Cái, S04a-DNN Sổ quỹ tiền mặt, S04b-DNN Sổ kế toán chi tiết quỹ tiền mặt, S05-DNN Sổ tiền gửi ngân hàng, S09-DNN Sổ tài sản cố định, S12-DNN Sổ chi tiết thanh toán với người mua (người bán); a company on Circular 99, #110 (organization type tt99, which Circular 133's DNN books don't apply to), core2 r131: S03a-DN, S03b-DN, S07-DN, S07a-DN, S08-DN Sổ tiền gửi không kỳ hạn, S21-DN and S31-DN, each read as its Circular 133 counterpart; a micro-enterprise under Circular 58, #116: S1-DNSN, S2a-DNSN and S3a-DNSN, the revenue books with the tax due, S2b-DNSN Sổ chi tiết doanh thu, chi phí (costs in the form's six kinds, by each posting's other side), S2c-DNSN Sổ chi tiết vật liệu, dụng cụ, sản phẩm, hàng hóa (per item and store, what goes out at the period's weighted average, the difference from the ledger's cost on a row of its own), S2d-DNSN Sổ chi tiết tiền and S3b-DNSN Sổ theo dõi nghĩa vụ thuế GTGT, each read only over the days its tax group keeps it (`micro` in the result; a period it is kept on no day is refused, and one the company is micro on no day of is refused as not for its type, BOOK_NOT_FOR_ORGANIZATION_TYPE); a household under Circular 152, #112: S1a-HKD and S2a-HKD, and (core2 r131) S2b-HKD, S2c-HKD (revenue, six cost kinds, the difference and the PIT, whose rate is Decree 68/2026's), S2d-HKD, S2e-HKD for PIT on taxable income, and S3a-HKD for other taxes): id, name in the local language and English, the rule it follows, `source` (where the layout was read and whether that is the signed text, `primary`, or a copy, `secondary`), what it reads (`reads`), its columns (key, the form's letter or number, label, group), status (\"preview\" until a local accountant has reviewed it, with the note), and whether it applies to this company (Circular 133's DNN books don't apply to a type that keeps that chart hidden underneath and its own circular's books: a household business, organization type household, Circular 152's S1a-HKD and S2a-HKD; a micro-enterprise, micro, Circular 58's; asked for by address they are refused, BOOK_NOT_FOR_ORGANIZATION_TYPE). A company that is micro on the day (asOf, else today) also gets `micro` (tools r144, r145): that day's fiscal year's regime (TT132 for one that began before 2026-07-01, with regimeNote: Pacioli has no Circular 132 books; TT58 after), the tax group in force that day with its words (groupWords; null, with `missing` words asking the owner for one, when none is set) and the group's books (books; optionalBooks S4a–S4d any group may keep); `yearGroups` (tools r146): each tax group over that day's fiscal year, {fromDate, toDate, group (null: micro with no group set), words, books}, in order. On each micro (DNSN) book, `kept` (agent r192): whether the company's TT58 tax group on the day (asOf, else today) keeps it (false on a day the company isn't micro or has no group set; the optional S4a–S4d are kept by every group once a group is set). On each household (HKD) book of a company that is a household on the day (asOf, else today), `kept` and `days` (core2 r131b): whether a tax status in force in that day's fiscal year keeps it, and the days it is kept on, that status's last span in the year (the period to read it over: a whole year would mix days under other statuses); S3a-HKD is kept all year by any status (days null), and a book no status in the year keeps has days null. Read one with get_accounting_book.",
  input: listBooksInput,
  async run(ctx, input: InferShape<typeof listBooksInput.shape>) {
    const at: AppliesAt = input.asOf ? { asOf: input.asOf } : {};
    const books = [];
    // tools r144: which of them a micro-enterprise keeps, or why none;
    // tools r145: on asOf when given (the type and the group then), else
    // today.
    const day = input.asOf ?? (await companyToday(ctx.fyo));
    const type = await hiddenChartType(ctx.fyo, day);
    const micro =
      type === 'micro'
        ? {
            ...(await microBooksOn(ctx.fyo, day)),
            yearGroups: await microYearGroups(ctx.fyo, day),
          }
        : null;
    // agent r192, tools r147: kept on each DNSN book reads the same answer
    // as `micro` (agent-dev's rule: false with no group or on a day the
    // company isn't micro; the optional S4a–S4d kept by every group).
    const keeps = (id: string) =>
      micro !== null &&
      micro.group !== null &&
      (micro.books.includes(id) || micro.optionalBooks.includes(id));
    // core2 r131b: a household's HKD books, kept by its statuses in the
    // day's fiscal year, each with its status's days; null when the
    // company isn't a household on the day.
    const hkd =
      type === 'household' ? await householdBooksInYear(ctx.fyo, day) : null;
    for (const def of ACCOUNTING_BOOKS) {
      let kept:
        | { kept: boolean; days?: { from: string; to: string } | null }
        | undefined = isMicroBook(def.id) ? { kept: keeps(def.id) } : undefined;
      const k = def.id.endsWith('-HKD') ? hkd?.get(def.id) : undefined;
      if (k) kept = { kept: k.kept, days: k.days };
      books.push({
        id: def.id,
        country: def.country,
        name: def.name,
        basis: def.basis,
        source: def.source,
        reads: def.reads,
        columns: def.columns.map((c) => ({
          key: c.key,
          code: c.code,
          label: c.label,
          group: c.group ?? null,
        })),
        status: def.status,
        statusNote: def.statusNote,
        applies: await bookApplies(ctx.fyo, def, at),
        ...kept,
      });
    }
    const microPart = micro ? { micro } : {};
    if (!input.asOf) return { count: books.length, books, ...microPart };
    return {
      asOf: input.asOf,
      organizationType: await typeAt(ctx.fyo, at),
      count: books.length,
      books,
      ...microPart,
    };
  },
};

const bookInput = s.object({
  book: s.string({
    max: 100,
    description: 'The book id, e.g. "VN-S03a-DNN" (see list_accounting_books).',
  }),
  fromDate: s.date('The first day (inclusive).'),
  toDate: s.date('The last day (inclusive).'),
  account: s.optional(
    s.string({
      max: 200,
      description:
        'Only this account\'s sections (a name or a code; a group takes the accounts under it), e.g. "131" in S12-DNN or "112" in S03b-DNN.',
    })
  ),
  party: s.optional(
    s.string({
      max: 200,
      description: "Only this party's rows (a party book such as S12-DNN).",
    })
  ),
  format: s.optional(
    s.enum(
      ['json', 'csv'] as const,
      '"json" (default): the sections and their rows. "csv": the book in its own columns and language in `csv`, instead of `sections`.'
    )
  ),
});

type BookToolArgs = InferShape<typeof bookInput.shape>;

/**
 * Task 112b: refuses a book its definition excepts for the company, in
 * words: Circular 133's DNN books on a type that keeps that chart hidden
 * (exceptHiddenChart: household, micro), or a type it names
 * (exceptOrganizationTypes). Only the exceptions: a book for some types
 * only (Circular 152's HKD books) is read by address as before on any
 * company.
 */
export async function assertBookForCompany(
  fyo: Fyo,
  def: Pick<AccountingBookDefinition, 'id' | 'appliesTo'>,
  what = def.id,
  /**
   * task 112b v2 (core-dev's S2): the book's last day: the type in force
   * then decides. Not given: today's.
   */
  day?: string,
  /**
   * tools r145 (core-dev's S3-3): the book's first day. A book for some
   * types only that is Circular 58's (micro) is refused when the company
   * is that type on no day from it to `day`; a period that crosses the
   * change reads its micro days (microBook's spans).
   */
  fromDate?: string
): Promise<void> {
  let type: string | null = null;
  let words = '';
  const only = def.appliesTo.organizationTypes ?? [];
  if (only.includes('micro') && fromDate && day) {
    const types = await typesOverPeriod(fyo, fromDate, day);
    if (!types.some((x) => x !== null && only.includes(x))) {
      type = types[types.length - 1] ?? null;
      words = notMicroOverPeriodWords(what, def.id, fromDate, day, types);
    }
  }
  if (!words && def.appliesTo.exceptHiddenChart) {
    type = await hiddenChartType(fyo, day);
    if (type) words = notOnHiddenChartWords(what, def.id, 'book', type);
  }
  const except = def.appliesTo.exceptOrganizationTypes ?? [];
  if (!words && except.length) {
    const stored = day
      ? await organizationTypeOn(fyo, day)
      : await storedOrganizationType(fyo);
    if (stored && except.includes(stored)) {
      type = stored;
      words = `${what}: ${def.id} is not for organization type ${stored}. Nothing was read.`;
    }
  }
  if (!words) return;
  throw new AgentToolError('BUSINESS_RULE_VIOLATION', words, {
    field: 'book',
    reason: 'BOOK_NOT_FOR_ORGANIZATION_TYPE',
    book: def.id,
    organizationType: type,
  });
}

/** The book read for get_accounting_book and print_accounting_book. */
export async function readAccountingBook(
  ctx: Parameters<ReadTool['run']>[0],
  args: Omit<BookToolArgs, 'format'>
): Promise<{ def: AccountingBookDefinition; out: EvaluatedBook }> {
  const def = findBook(args.book);
  if (!def) {
    throw fieldError(
      'book',
      `unknown book "${args.book}"; one of ${ACCOUNTING_BOOKS.map(
        (b) => b.id
      ).join(', ')}`,
      'NOT_FOUND'
    );
  }
  await assertBookForCompany(ctx.fyo, def, def.id, args.toDate, args.fromDate);
  if (args.toDate < args.fromDate)
    throw fieldError('toDate', 'must be on or after fromDate');
  if (
    args.party !== undefined &&
    !(await ctx.fyo.db.exists('Party', args.party))
  )
    throw fieldError(
      'party',
      `Party "${args.party}" does not exist`,
      'NOT_FOUND'
    );
  return {
    def,
    out: await evaluateBook(ctx, def, {
      fromDate: args.fromDate,
      toDate: args.toDate,
      ...(args.account !== undefined ? { account: args.account } : {}),
      ...(args.party !== undefined ? { party: args.party } : {}),
    }),
  };
}

/**
 * tools r150 (lead): what a printed Circular 58 book says on its face about
 * the days it holds: the days its group keeps it (when not the whole
 * period), then the days before that are in a Circular 132 year. Local
 * words, then English, as the banner is.
 */
export function bookCoverageNotes(out: EvaluatedBook): string[] {
  const m = out.micro;
  if (!m) return [];
  return [
    ...(m.note ? [`${m.note.local} / ${m.note.en}`] : []),
    ...(m.tt132 ? [`${m.tt132.note.vi} / ${m.tt132.note.en}`] : []),
  ];
}

const headerText = (c: EvaluatedBook['columns'][number]) =>
  c.group ? `${c.group.local}: ${c.label.local}` : c.label.local;

/** Where a section's heading is written: the description, else the asset's name. */
const headingColumn = (out: EvaluatedBook) => {
  const i = out.columns.findIndex(
    (c) => c.key === 'description' || c.key === 'assetName'
  );
  return i < 0 ? 0 : i;
};

const title = (def: AccountingBookDefinition) =>
  `${def.name.local} (${def.id.replace(/^VN-/, 'Mẫu số ')})${
    def.status === 'preview'
      ? ' (BẢN XEM TRƯỚC, CẦN KẾ TOÁN RÀ SOÁT / PREVIEW, NEEDS LOCAL REVIEW)'
      : ''
  }`;

/** A book as CSV in its own columns (ACCOUNTING_BOOK_CSV_LAYOUT). */
export function accountingBookCsv(
  def: AccountingBookDefinition,
  out: EvaluatedBook
): string {
  const at = headingColumn(out);
  const lines = [
    csvLine([title(def)]),
    csvLine([
      `Từ ngày ${out.fromDate} đến ngày ${out.toDate}; ${out.currency}`,
    ]),
    ...bookCoverageNotes(out).map((n) => csvLine([n])),
    csvLine(out.columns.map(headerText)),
    csvLine(out.columns.map((c) => c.code)),
  ];
  for (const s of out.sections) {
    if (s.heading)
      lines.push(
        csvLine(out.columns.map((_, i) => (i === at ? s.heading : '')))
      );
    for (const r of s.rows)
      lines.push(csvLine(out.columns.map((c) => r.cells[c.key] ?? '')));
    // Issue 263: under the section, in the column its heading is in.
    for (const { local, en } of linesUnder(s)) {
      lines.push(
        csvLine(out.columns.map((_, i) => (i === at ? `${local} / ${en}` : '')))
      );
    }
  }
  return `${lines.join('\n')}\n`;
}

export const getAccountingBookTool: ReadTool = {
  name: 'get_accounting_book',
  kind: 'read',
  description:
    "Read an accounting book (list_accounting_books) for fromDate..toDate (both inclusive), from the live ledger (a cancelled document and its reversal both left out) or, for the fixed asset register, from the fixed assets: `sections` (one per account, per account and party, per cash fund or bank account, or per asset account, as the book says; a journal has one), each with its heading, `rows` (`kind`: the form's fixed rows, opening, movements, monthTotal, monthClosing, quarterToDate, total, closing, in its words in the description column; and `entry`, with its document in `reference`), and the section's opening, debits, credits and closing. Every row has one `cells` value per column (keys as `columns`), '' when blank; amounts are exact decimal strings in the company currency. A row that is its entry's only one on its side is split by contra account, each line with the contra row's amount; otherwise the contra column lists the accounts. A section's `oldWriteOffs` { amount, words } (issue 263): payments with a write-off posted before Pacioli posted only the money that moved, so its debits and credits are each too high by `amount`; its opening and closing are right. Say so, and correct nothing. A VAT book's `correctedTax` [{ kind, amount, updatedOn, words }] (issue 279): its figures here are right; until this file was updated on `updatedOn` it showed them `amount` higher (`paid`: the period's tax and the tax paid; `payable`: the tax payable; `refunded`: the input tax and the tax refunded), because VAT held until payment moved in the same entry as a refund or a write-off. Tell the user before they compare with a copy printed earlier; post nothing for it. For `paid` or `payable`, ask whether they filed a return or paid tax from an older copy; if so, their accountant decides what to do. On a costs book (S2b-DNSN, S2c-HKD) the costs section may have `writeOffCosts` [{ kind, amount, words }] (issue 272): payments closed for less than was owed, inside the costs as posted: `notPaid` (customers didn't pay it, in the costs), `letOff` (suppliers or customers let it off, the costs are lower by it; `letOffIncome` is the same for a company), `notPaidBack` (suppliers didn't return it, in the costs). Repeat its `words` when the user reads or files this book. Never net one against another, and change no figure for it: whether it is deductible, or income instead, is their accountant's to say. `checks`: the journal's debits = its credits = the trial balance's movements; each section's opening, movements and closing = get_trial_balance's for the same account (and party); the register's cost and depreciation = the accounts' balances. Optional `account` and `party` narrow the sections. `book.status` is \"preview\" until a local accountant has reviewed it; `book.source` says where its layout was read. A Circular 58 book also has `micro`: its kept spans (with each one's regime), `note` when it is kept for part of the period only, and `tt132` (tools r150): the days of the period the company was micro on in a fiscal year still on Circular 132, which no Circular 58 book holds, with words in en, vi and pl, or null. format \"csv\": the book in its own columns and language (a Circular 58 book's `micro.note` and `micro.tt132` under the period, local words then English). Read-only.",
  input: bookInput,
  async run(ctx, args: BookToolArgs) {
    const { format, ...rest } = args;
    const read = await readAccountingBook(ctx, rest);
    if (format !== 'csv') return read.out;
    const { sections, ...head } = read.out;
    return {
      ...head,
      rowCount: sections.reduce((a, s) => a + s.rows.length, 0),
      csv: accountingBookCsv(read.def, read.out),
    };
  },
};

/** A book's print model (formPdf.ts draws it, as a statutory form). */
export async function accountingBookPrintModel(
  fyo: Fyo,
  def: AccountingBookDefinition,
  out: EvaluatedBook
): Promise<FormPrintModel> {
  const country = (await fyo.getValue('AccountingSettings', 'country')) as
    | string
    | undefined;
  const locale = (country && getCountryInfo()[country]?.locale) || 'en-US';
  const companyName =
    ((await fyo.getValue('AccountingSettings', 'companyName')) as string) || '';
  const style = amountStyle(locale, out.currency);
  const at = headingColumn(out);
  const wide = new Set(['description', 'assetName', 'decreaseReason']);
  const rows: FormPrintModel['rows'] = [];
  for (const s of out.sections) {
    if (s.heading)
      rows.push({
        cells: out.columns.map((_, i) => (i === at ? s.heading : '')),
        bold: true,
        indent: 0,
      });
    // Issue 204: a foreign-currency section's own amounts in its currency.
    const foreignStyle = s.currency ? amountStyle(locale, s.currency) : style;
    for (const r of s.rows)
      rows.push({
        cells: out.columns.map((c) => {
          const v = r.cells[c.key] ?? '';
          const number = /^-?\d+(\.\d+)?$/.test(v);
          // Issue 204: the rate, as a number in the company's way.
          if (c.key === 'exchangeRate' && number)
            return formatQuantity(Number(v), style);
          // #112: words in an amount cell (rates not confirmed) stay words.
          // A total marked incomplete keeps them after its number, as the
          // page shows it (ui lib/accountingBooks bookAmount).
          const m = c.amount ? /^(-?\d+(?:\.\d+)?)( \(.+\))?$/.exec(v) : null;
          return m
            ? `${formatAmount(m[1], c.foreign ? foreignStyle : style)}${
                m[2] ?? ''
              }`
            : v;
        }),
        bold: r.kind !== 'entry',
        indent: 0,
      });
    // Issue 263: across the page, under the section.
    for (const words of linesUnder(s, (a) => formatAmount(a, style))) {
      rows.push({
        cells: out.columns.map((_, i) =>
          i === 0 ? `${words.local} / ${words.en}` : ''
        ),
        bold: false,
        indent: 0,
        span: 0,
      });
    }
  }
  return {
    companyName,
    title: `${def.name.local} (${def.id.replace(/^VN-/, 'Mẫu số ')})`,
    banner: def.status === 'preview' ? FORM_PREVIEW_BANNER : null,
    when: `Từ ngày ${out.fromDate} đến ngày ${out.toDate}; Đơn vị tính / Currency: ${out.currency}`,
    notes: bookCoverageNotes(out),
    landscape: true,
    columns: out.columns.map((c) => ({
      text: `${headerText(c)} (${c.code})`,
      amount: c.amount,
      weight: wide.has(c.key) ? 3 : c.amount ? 1.6 : 1.1,
    })),
    rows,
    checks: out.checks.map(
      (c) =>
        `${c.label.local}: ${
          c.ties ? 'khớp / ties' : `lệch / differs: ${c.differences.join('; ')}`
        }`
    ),
    pageLabel: 'Trang / Page',
  };
}

/**
 * #116 116-5 (agent r193): a TT58 book over a fiscal year still on
 * Circular 132 (one that began before 2026-07-01: Q-116-2) is read with
 * the note, but not printed: a printed TT58 form for a TT132 year would
 * look filed under the wrong circular. `spans`: its days in such a year.
 */
function refuseTt132BookPrint(
  def: AccountingBookDefinition,
  spans: { fromDate: string; toDate: string }[]
) {
  if (!spans.length) return;
  throw new AgentToolError(
    'BUSINESS_RULE_VIOLATION',
    `${def.id} is a Circular 58 book, and ${spans
      .map((x) => `${x.fromDate}..${x.toDate}`)
      .join(
        ', '
      )} is in a fiscal year that began before 2026-07-01, still on Circular 132 (a question for your accountant). Pacioli shows its figures with that note (get_accounting_book) but doesn't print a Circular 58 book for it. Print a period from a fiscal year starting on or after 2026-07-01. Nothing was printed.`,
    {
      field: 'fromDate',
      reason: 'TT132_YEAR_NOT_PRINTED',
      question: 'Q-116-2',
      spans: spans.map((x) => ({ fromDate: x.fromDate, toDate: x.toDate })),
    }
  );
}

/** print_accounting_book and GET /api/view/accounting-book.pdf. */
export async function accountingBookPdf(
  ctx: Parameters<ReadTool['run']>[0],
  args: Omit<BookToolArgs, 'format'>
) {
  const { def, out } = await readAccountingBook(ctx, args).catch(
    async (e: unknown) => {
      // tools r150 (ui r152): a book kept on no day of the period, by a
      // company micro on a day of a Circular 132 year (no group can be set
      // there since tools r147c): the TT132 reason, as the forms give it,
      // not "not kept". A group set later wouldn't print it either.
      const def = findBook(args.book);
      if (
        def &&
        e instanceof AgentToolError &&
        e.details?.reason === 'BOOK_NOT_KEPT'
      )
        refuseTt132BookPrint(
          def,
          isMicroBook(def.id)
            ? await tt132MicroDays(ctx.fyo, args.fromDate, args.toDate)
            : []
        );
      throw e;
    }
  );
  refuseTt132BookPrint(
    def,
    (out.micro?.spans ?? []).filter((x) => x.regime === 'TT132')
  );
  const model = await accountingBookPrintModel(ctx.fyo, def, out);
  const made = await printOptions(ctx.fyo);
  const rendered = await renderForm(model, made);
  const buffer = Buffer.from(rendered.bytes);
  return {
    // tools r144: the CSV's name with .pdf (exportFileName).
    fileName: copyFileName(
      made.copy,
      exportFileName(def.id, [args.fromDate, args.toDate], 'pdf')
    ),
    contentType: 'application/pdf',
    bytes: buffer.length,
    pages: rendered.pages,
    sha256: createHash('sha256').update(buffer).digest('hex'),
    fonts: rendered.fonts,
    pdfBase64: buffer.toString('base64'),
    book: out.book,
    checks: out.checks.map((c) => ({ id: c.id, ties: c.ties })),
    model,
  };
}

const printBookInput = s.object({
  book: bookInput.shape.book,
  fromDate: bookInput.shape.fromDate,
  toDate: bookInput.shape.toDate,
  account: bookInput.shape.account,
  party: bookInput.shape.party,
});

export const printAccountingBookTool: ReadTool = {
  name: 'print_accounting_book',
  kind: 'read',
  description:
    "An accounting book (list_accounting_books) as a PDF, in its own columns and language: the rows get_accounting_book gives for the same book, dates, account and party, unchanged, drawn with the company, the book's name and form number, \"BẢN XEM TRƯỚC, CẦN KẾ TOÁN RÀ SOÁT / PREVIEW, NEEDS LOCAL REVIEW\" while it is a preview, the period and the currency (then, for a Circular 58 book, the days its group keeps it when that isn't the whole period, `micro.note`, and the days before it the company was micro on in a Circular 132 year, which no Circular 58 book holds, `micro.tt132`: local words, then English; tools r150), the table (each column's words and its letter or number; the header on every page; each section's heading and its fixed rows in bold), then its checks (tied, or what differs). A4 landscape. Returns pdfBase64 with fileName, bytes, pages and sha256, the book and its checks, and the print model. Nothing is stored or posted. Refusals as get_accounting_book's; a Circular 58 (DNSN) book over any day of a fiscal year still on Circular 132 (begun before 2026-07-01, Q-116-2) is refused, BUSINESS_RULE_VIOLATION with details.reason TT132_YEAR_NOT_PRINTED (agent r193; get_accounting_book shows it with the note); a book kept on no day of the period by a company micro on a day of such a year gets this reason too, with those days in `spans`, not BOOK_NOT_KEPT (tools r150); and FONT_MISSING for text the fonts cannot draw. Also GET /api/view/accounting-book.pdf (approver token).",
  input: printBookInput,
  async run(ctx, args: InferShape<typeof printBookInput.shape>) {
    return accountingBookPdf(ctx, args);
  },
};
