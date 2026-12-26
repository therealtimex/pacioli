/**
 * Issue 241 round 3 (spec 06, 4.9; B3): the owner's packs as a PDF, on
 * A4. The weekly brief on one page; the board summary, then its appendix;
 * the lender pack as a cover, the ratios and covenants, then the
 * statements.
 *
 * Every string comes from the pack's own answer (each line's `sentence`),
 * so the page and the answer say the same thing. Packs speak en and vi, so
 * a page is in one of the two (a Polish company's in en); a Vietnamese
 * lender pack is bilingual, vi with en beneath. On every page, a header:
 * the company, its tax id under the country's label, the currency, the
 * period or test date, "prepared on" the company's today and "unaudited";
 * and a footer with the page number. CreationDate and ModDate are pinned to
 * the pack's own date, so the same pack on the same day gives the same
 * bytes (the header's "prepared on" is the company's today).
 *
 * Fonts as for every print (Noto Sans, a fallback from `<data>/fonts`,
 * else FONT_MISSING: never blank boxes). The invoice engine is untouched.
 */
import fontkit from '@pdf-lib/fontkit';
import path from 'path';
import { PDFDocument, PDFFont, PDFPage, rgb } from 'pdf-lib';
import { AgentToolError } from '../errors';
import { CovenantTest, LenderResult, MEASURE_WORDS } from '../packs/lenderPack';
import {
  amountWords,
  dateWords,
  exactQuotient,
  Line,
  Words,
} from '../packs/lines';
import { chaseNote } from '../packs/ownerBrief';
import {
  BOLD,
  BUNDLED_FONT_DIR,
  embedPdfFont,
  fontkitFont,
  FontkitFont,
  nfc,
  planFontsFor,
  REGULAR,
  RenderedPdf,
  RenderOptions,
  savePdf,
} from './pdfEngine';

export type PackKind = 'brief' | 'board' | 'lender';
export type PackLanguage = 'en' | 'vi';

export type PackBlock =
  | {
      kind: 'title' | 'heading' | 'text' | 'note';
      /** In the page's language. */
      text: string;
      /** English beneath, on a bilingual page. */
      en?: string;
      /** Bold, so it stands out without colour (a covenant not met). */
      strong?: boolean;
    }
  | {
      kind: 'table';
      /** Each column's header and share of the width; figures right. */
      columns: { text: string; en?: string; width: number; right?: boolean }[];
      rows: {
        cells: string[];
        /** The first cell's English beneath, on a bilingual page. */
        en?: string;
        strong?: boolean;
        /** A rule above (a total). */
        rule?: boolean;
      }[];
    }
  | { kind: 'page' };

export interface PackPrintModel {
  pack: PackKind;
  language: PackLanguage;
  bilingual: boolean;
  title: string;
  fileName: string;
  /** The header's lines, the same on every page. */
  header: { company: string; details: string };
  /** The footer's page words: "Page {n} of {count}". */
  pageWords: string;
  /** The pack's own date (YYYY-MM-DD): CreationDate and ModDate. */
  pinned: string;
  blocks: PackBlock[];
}

/* ------------------------------------------------------------------ */
/* Words                                                               */
/* ------------------------------------------------------------------ */

const LABELS = {
  en: {
    prepared: 'prepared on',
    unaudited: 'unaudited',
    page: 'Page {n} of {count}',
    decide: 'To decide',
    headline: 'Headline',
    unknowns: 'What we don’t know',
    appendix: 'Appendix',
    sources: 'Where each figure comes from',
    covenants: 'Ratios and covenants',
    statements: 'Statements',
    lenders: 'Lenders',
    asOf: 'as at',
    testDate: 'test date',
  },
  vi: {
    prepared: 'lập ngày',
    unaudited: 'chưa kiểm toán',
    page: 'Trang {n}/{count}',
    decide: 'Cần quyết định',
    headline: 'Tóm tắt',
    unknowns: 'Những điều chưa biết',
    appendix: 'Phụ lục',
    sources: 'Nguồn của từng số liệu',
    covenants: 'Các hệ số và cam kết',
    statements: 'Báo cáo tài chính',
    lenders: 'Bên cho vay',
    asOf: 'tại ngày',
    testDate: 'ngày kiểm tra',
  },
} as const;

/** 4.9's titles by country (Vietnam, Singapore, the United States). */
export function packTitle(
  pack: PackKind,
  country: string | null,
  language: PackLanguage
): string {
  const c = (country ?? '').toLowerCase();
  if (language === 'vi')
    return {
      brief: 'Báo cáo tuần cho chủ doanh nghiệp',
      board: 'Báo cáo quản trị tháng',
      lender: 'Hồ sơ tài chính gửi ngân hàng',
    }[pack];
  if (pack === 'brief') return 'Weekly owner brief';
  if (c === 'us')
    return pack === 'board'
      ? 'Monthly financial summary'
      : 'Lender financial package';
  return pack === 'board'
    ? 'Monthly management accounts'
    : 'Management accounts for the bank';
}

const fill = (s: string, v: Record<string, string>) =>
  s.replace(/\{(\w+)\}/g, (_, k: string) => v[k] ?? '');

/* ------------------------------------------------------------------ */
/* The model, from a pack's answer                                     */
/* ------------------------------------------------------------------ */

interface Section {
  id: string;
  title: Words;
  lines: string[];
}
interface PackAnswer {
  company: string;
  currency: string;
  country: string | null;
  lines: Line[];
  sections?: Section[];
  unknowns: {
    from: string;
    line?: string;
    source?: { tool: string };
    sentence: Words;
  }[];
  [k: string]: unknown;
}

const w = (en: string, vi: string): Words => ({ en, vi });

/** A source's refusal code in the owner's words (Product/UX r3: no codes on paper). */
/**
 * A refusal code in words: what the source checked, never more (verifier
 * r3 S2-1). get_finance_kpis gives NO_COST_OF_SALES when no account of
 * type Cost of Goods Sold moved in its window, whatever the accounts are
 * called: a chart whose cost of sales account has no type gets it too.
 */
export const CODE_WORDS: Record<string, Words> = {
  NO_COST_OF_SALES: w(
    'no account of type Cost of Goods Sold moved in the period; set that type on the cost of sales account',
    'không có tài khoản loại Giá vốn hàng bán (Cost of Goods Sold) phát sinh trong kỳ; hãy đặt loại này cho tài khoản giá vốn'
  ),
  // A fault, not a refusal (#241 S4-2): the source broke.
  EXECUTION_ERROR: w(
    'the report could not be read: an error in Pacioli',
    'không đọc được báo cáo: lỗi trong Pacioli'
  ),
  NO_SALES: w(
    'no sales were invoiced in the period',
    'không có hóa đơn bán hàng trong kỳ'
  ),
  NO_PURCHASES: w(
    'no purchases were invoiced in the period',
    'không có hóa đơn mua hàng trong kỳ'
  ),
  NO_REVENUE: w(
    'net revenue in the period is zero or less',
    'doanh thu thuần trong kỳ bằng 0 hoặc âm'
  ),
  NEGATIVE_STOCK: w('the stock balance is below zero', 'số dư hàng tồn kho âm'),
  AFTER_LAST_ENTRY: w(
    'the date is after the last entry in the books',
    'ngày này sau bút toán cuối cùng trong sổ'
  ),
  NO_CURRENT_GROUPS: w(
    'the chart of accounts has no "Current Assets" or "Current Liabilities" group',
    'hệ thống tài khoản không có nhóm "Current Assets" hoặc "Current Liabilities"'
  ),
};

/** Where a section's figures come from, in people's words (the appendix). */
const TOOL_WORDS: Record<string, Words> = {
  get_profit_and_loss: w('the profit and loss', 'báo cáo kết quả kinh doanh'),
  get_budget_variance: w(
    'the budget against the books',
    'ngân sách so với sổ sách'
  ),
  get_cash_bridge: w(
    'the bridge from profit to cash',
    'bảng đối chiếu lợi nhuận và tiền'
  ),
  explain_change: w(
    'each group’s change against the month before',
    'thay đổi của từng nhóm so với tháng trước'
  ),
  get_finance_kpis: w(
    'the key figures over the last 3 months',
    'các chỉ số chính trong 3 tháng qua'
  ),
  get_balance_sheet: w('the balance sheet', 'bảng cân đối kế toán'),
  get_covenants: w('the covenants you saved', 'các cam kết bạn đã lưu'),
  get_period_close_check: w(
    'the month’s close check',
    'kiểm tra khóa sổ của tháng'
  ),
  get_tax_calendar: w('the tax calendar', 'lịch nộp thuế'),
  get_cash_forecast: w('the 13-week cash forecast', 'dự báo tiền 13 tuần'),
};

/** A source's name, heading the notes quoted from it on the brief. */
const SOURCE_NAMES: Record<string, Words> = {
  get_cash_forecast: w('Cash forecast', 'Dự báo tiền'),
  get_tax_calendar: w('Tax calendar', 'Lịch nộp thuế'),
  get_control_findings: w('Control findings', 'Phát hiện kiểm soát'),
};

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

/**
 * Internal names out of a sentence for paper: an issue number in brackets,
 * a code (UPPER_CASE) or a field name (camelCase) in brackets.
 */
/**
 * A field name, as the answers spell them: a dotted path (`rows[3].closingCash`,
 * `spendable.unknown`) or a camelCase name with two or more lower-case
 * letters before its first capital (`openingCash`). A bracket made wholly of
 * them goes; one holding a name like "eBay" or "iPhone" stays (verifier r3
 * S4-3).
 */
const FIELD = String.raw`(?:[a-z][\w[\]]*(?:\.[\w[\]]+)+|[a-z]{2,}[A-Z]\w*)`;
const FIELD_BRACKET = new RegExp(
  String.raw`\s*\(${FIELD}(?:(?:,\s*|\s+and\s+|\s*\/\s*)${FIELD})*\)`,
  'g'
);
export function paperText(t: string): string {
  return t
    .replace(/\s*\(#\d+[^()]*\)/g, '')
    .replace(/\s*\((?:[A-Z0-9]+(?:_[A-Z0-9]+)+)\)/g, '')
    .replace(FIELD_BRACKET, '')
    .replace(/\basOf\b/g, 'the date')
    .replace(/^\p{Ll}/u, (c) => c.toUpperCase());
}
const paper = (x: Words): Words => w(paperText(x.en), paperText(x.vi));

/** A line on paper: its sentence, or why it is missing in words (S3-4). */
function paperLine(l: Line, byId: Map<string, Line>, depth = 0): Words {
  if (l.status === 'available') return paper(l.sentence);
  const label = l.label;
  if (l.reason === 'NOT_BUILT')
    return w(`${label.en}: not available yet`, `${label.vi}: chưa có`);
  if (l.reason === 'REFUSED') {
    const c = l.code ? CODE_WORDS[l.code] : undefined;
    return w(
      `${label.en}: not available${c ? ` (${c.en})` : ''}`,
      `${label.vi}: không có số liệu${c ? ` (${c.vi})` : ''}`
    );
  }
  if (l.reason === 'UNKNOWN') {
    const input = /^input (\S+) is unavailable/.exec(l.fact ?? '')?.[1];
    const missing = input ? byId.get(input) : undefined;
    if (missing && depth < 20) {
      const m = paperLine(missing, byId, depth + 1);
      return w(
        `${label.en}: not known (${m.en})`,
        `${label.vi}: chưa biết (${m.vi})`
      );
    }
    const fact =
      l.fact && !/[A-Z_.[\]]|[a-z][A-Z]/.test(l.fact) ? l.fact : null;
    return w(
      `${label.en}: not known${fact ? ` (${fact})` : ''}`,
      `${label.vi}: chưa biết`
    );
  }
  return paper(l.sentence);
}

export function packPrintModel(
  kind: PackKind,
  answer: PackAnswer,
  opts: {
    language: PackLanguage;
    taxIdLabel: string;
    taxId: string | null;
    today: string;
  }
): PackPrintModel {
  const lang = opts.language;
  const bilingual =
    kind === 'lender' && answer.country === 'vn' && lang === 'vi';
  const L = LABELS[lang];
  const byId = new Map(answer.lines.map((l) => [l.id, l]));
  // S3-6: a text the same in both languages is printed once.
  const said = (x: Words) =>
    bilingual && x.vi !== x.en ? { text: x.vi, en: x.en } : { text: x[lang] };
  const both = (en: string, vi: string) => said({ en, vi });
  const blocks: PackBlock[] = [];
  const add = (
    k: 'title' | 'heading' | 'text' | 'note',
    x: Words,
    strong = false
  ) => blocks.push({ kind: k, ...said(x), ...(strong ? { strong } : {}) });
  const ok = (id: string) => byId.get(id)?.status === 'available';
  const value = (id: string) =>
    (byId.get(id) as { value?: unknown } | undefined)?.value;
  const lineText = (id: string, strong = false) => {
    const l = byId.get(id);
    if (!l) return;
    const x = paperLine(l, byId);
    // Product/UX r3 S4: a bilingual "words: figure" line gives its English
    // words beneath, not the figure again in English format.
    const tail = /: [−-]?[\d.,]+%?$/;
    const enHead = x.en.replace(tail, '');
    if (bilingual && tail.test(x.vi) && tail.test(x.en) && enHead !== x.vi)
      blocks.push({
        kind: 'text',
        text: x.vi,
        en: enHead,
        ...(strong ? { strong } : {}),
      });
    else add('text', x, strong);
  };

  /* Figures, as the page shows them ---------------------------------- */
  const money = (v: unknown) => amountWords(String(v), lang);
  const decimal = (v: string) => {
    const s = v.replace(/^-/, '−');
    return lang === 'vi' ? s.replace('.', ',') : s;
  };
  // S3-5: a ratio once, to the two places a covenant is given in.
  const ratio = (v: unknown) => {
    const q = exactQuotient(String(v), '1', 2);
    return q === null ? '—' : decimal(q);
  };
  const percent = (v: unknown) =>
    v === null || v === undefined ? '—' : `${decimal(String(v))}%`;
  const cell = (id: string, f: (v: unknown) => string = money) =>
    ok(id) ? f(value(id)) : '—';
  const isZero = (v: unknown) =>
    v === 0 || (typeof v === 'string' && /^-?0+(\.0+)?$/.test(v));
  const isCountZero = (v: unknown) =>
    v === 0 || (typeof v === 'string' && /^0$/.test(v));
  const col = (en: string, vi: string, width: number, right = false) => ({
    ...said({ en, vi }),
    width,
    ...(right ? { right } : {}),
  });
  const row = (
    label: Words,
    cells: string[],
    extra: { strong?: boolean; rule?: boolean } = {}
  ) => ({
    cells: [said(label).text, ...cells],
    ...(said(label).en ? { en: said(label).en } : {}),
    ...extra,
  });
  const monthWords = (date: string): Words => {
    const [y, m] = date.split('-');
    return w(`${MONTHS[Number(m) - 1]} ${y}`, `Tháng ${Number(m)}/${y}`);
  };

  const unknownWords = () =>
    answer.unknowns.map((u) => {
      const l = u.from === 'line' && u.line ? byId.get(u.line) : undefined;
      return l ? paperLine(l, byId) : paper(u.sentence);
    });
  const unknownBlocks = () => {
    blocks.push({
      kind: 'heading',
      ...both(LABELS.en.unknowns, LABELS.vi.unknowns),
    });
    for (const x of unknownWords()) add('note', x);
  };

  /** A lender's covenants as a table (S3-1), a breach in bold (S3-2). */
  const covenantTable = (x: {
    covenants: CovenantTest[];
    projectedDscr?: string | null;
  }) => {
    const rows = x.covenants.map((c) => {
      const cash = c.measure === 'minimumCash';
      const actual = c.shown ? (cash ? money(c.shown) : decimal(c.shown)) : '—';
      const t = value(c.threshold);
      const need =
        t === undefined
          ? '—'
          : `${
              c.comparator === '>='
                ? lang === 'en'
                  ? 'at least'
                  : 'tối thiểu'
                : lang === 'en'
                ? 'at most'
                : 'tối đa'
            } ${cash ? money(t) : ratio(t)}`;
      const status =
        c.status === 'met'
          ? w('Met', 'Đạt')
          : c.status === 'breached'
          ? w('NOT MET', 'KHÔNG ĐẠT')
          : c.status === 'unknown'
          ? w('Not known', 'Chưa biết')
          : w(
              `Next test ${c.nextTest ? dateWords(c.nextTest, 'en') : '—'}`,
              `Kiểm tra tiếp ${c.nextTest ? dateWords(c.nextTest, 'vi') : '—'}`
            );
      const room = c.headroom?.percent
        ? cell(c.headroom.percent, percent)
        : '—';
      return row(
        MEASURE_WORDS[c.measure],
        [actual, need, said(status).text, c.status === 'met' ? room : '—'],
        { strong: c.status === 'breached' }
      );
    });
    if (x.projectedDscr && byId.get(x.projectedDscr))
      rows.push(
        row(byId.get(x.projectedDscr)!.label, [
          cell(x.projectedDscr, ratio),
          '',
          '',
          '',
        ])
      );
    blocks.push({
      kind: 'table',
      columns: [
        col('Covenant', 'Cam kết', 0.36),
        col('Actual', 'Thực tế', 0.14, true),
        col('Required', 'Yêu cầu', 0.18, true),
        col('Status', 'Tình trạng', 0.18, true),
        col('Headroom', 'Khoảng an toàn', 0.14, true),
      ],
      rows,
    });
  };

  const title = packTitle(kind, answer.country, lang);
  const titleEn = packTitle(kind, answer.country, 'en');
  blocks.push({
    kind: 'title',
    text: title,
    ...(bilingual && title !== titleEn ? { en: titleEn } : {}),
  });

  let period: string;
  let pinned: string;
  if (kind === 'brief') {
    const asOf = String(answer.asOf);
    pinned = asOf;
    period = `${L.asOf} ${dateWords(asOf, lang)}`;
    blocks.push({
      kind: 'heading',
      ...both(LABELS.en.decide, LABELS.vi.decide),
    });
    const decisions = (answer.decisions as { sentence: Words }[]) ?? [];
    for (const d of decisions) add('text', paper(d.sentence));
    if (!decisions.length && answer.nothingToDecide)
      add('text', answer.nothingToDecide as Words);
    // S3-8: a line that repeats a decision, or counts nothing, is left off.
    const bare = (t: string) => t.replace(/\.$/, '').toLowerCase();
    const decided = new Set(decisions.map((d) => bare(d.sentence.en)));
    // A covenant's figures a decision already says (D6) are not said again.
    const restsOn = new Set(
      (answer.decisions as { lines?: string[] }[] | undefined)?.flatMap(
        (d) => d.lines ?? []
      ) ?? []
    );
    const printed = new Set<string>();
    const printedIds = new Set<string>();
    for (const s of answer.sections ?? []) {
      const ids = s.lines.filter((id) => {
        const l = byId.get(id);
        if (!l) return false;
        // The week below a minimum is said in its shortfall's sentence.
        if (s.lines.includes(`${id}.shortfall`)) return false;
        if (s.id === 'covenants' && restsOn.has(id)) return false;
        if (printed.has(l.sentence.en)) return false;
        printed.add(l.sentence.en);
        printedIds.add(id);
        if (l.status === 'available' && isCountZero(l.value)) return false;
        return !decided.has(bare(l.sentence.en));
      });
      if (!ids.length) continue;
      add('heading', s.title);
      if (s.id === 'chase' && ids.some((id) => id.startsWith('chase.item'))) {
        blocks.push({
          kind: 'table',
          columns: [
            col('Customer', 'Khách hàng', 0.3),
            col('Invoice', 'Hoá đơn', 0.5),
            col('Amount', 'Số tiền', 0.2, true),
          ],
          rows: [
            ...ids
              .filter((id) => id.startsWith('chase.item'))
              .map((id) => {
                const l = byId.get(id) as Line & {
                  detail?: Record<string, unknown>;
                };
                const d = l.detail ?? {};
                return {
                  cells: [
                    String(d.party),
                    chaseNote(d)[lang],
                    money(value(id)),
                  ],
                };
              }),
            ...(ok('chase.total')
              ? [
                  row(
                    byId.get('chase.total')!.label,
                    ['', money(value('chase.total'))],
                    { strong: true, rule: true }
                  ),
                ]
              : []),
          ],
        });
        ids
          .filter((id) => !/^chase\.(item|total)/.test(id))
          .forEach((id) => lineText(id));
        continue;
      }
      for (const id of ids)
        lineText(
          id,
          s.id === 'covenants' &&
            /not met|breached ahead/.test(byId.get(id)!.sentence.en)
        );
    }
    // The brief's one page (4.9): what we don't know is its one open-ended
    // section, so the notes quoted from one source share a line, under the
    // source's name.
    blocks.push({
      kind: 'heading',
      ...both(LABELS.en.unknowns, LABELS.vi.unknowns),
    });
    // A line said in its section is not said again here.
    const all = unknownWords();
    const notes = answer.unknowns
      .map((u, i) => ({ u, x: all[i] }))
      .filter(
        ({ u }) => !(u.from === 'line' && u.line && printedIds.has(u.line))
      );
    const words = notes.map((n) => n.x);
    const sources = notes.map((n) => n.u.source?.tool);
    for (let i = 0; i < notes.length; ) {
      const tool = sources[i];
      const name = tool ? SOURCE_NAMES[tool] : undefined;
      let k = i + 1;
      while (name && k < notes.length && sources[k] === tool) k++;
      if (!name || k - i < 2) {
        add('note', words[i]);
        i += 1;
        continue;
      }
      const group = words.slice(i, k);
      const said = (l: 'en' | 'vi') =>
        `${name[l]}: ${group.map((x) => x[l].replace(/\.$/, '')).join('; ')}.`;
      add('note', w(said('en'), said('vi')));
      i = k;
    }
  } else if (kind === 'board') {
    pinned = String(answer.toDate);
    const basis = answer.basis as { sentence: Words };
    const from = String(answer.fromDate);
    period = `${dateWords(from, lang, { year: false })}–${dateWords(
      pinned,
      lang
    )}`;
    blocks.push({
      kind: 'heading',
      ...both(LABELS.en.headline, LABELS.vi.headline),
    });
    for (const h of (answer.headline as { sentence: Words }[]) ?? [])
      add('text', paper(h.sentence));
    add('note', basis.sentence);
    const month = monthWords(from);
    const ytd = w('Year to date', 'Lũy kế năm');
    const boardLenders = (answer.covenants as LenderResult[]) ?? [];
    for (const s of answer.sections ?? []) {
      if (!s.lines.length) continue;
      add('heading', s.title);
      if (s.id === 'results') {
        blocks.push({
          kind: 'table',
          columns: [
            col('', '', 0.5),
            col(month.en, month.vi, 0.25, true),
            col(ytd.en, ytd.vi, 0.25, true),
          ],
          rows: (
            [
              ['income', w('Income', 'Thu nhập')],
              ['expense', w('Expenses', 'Chi phí')],
              ['netProfit', w('Profit (loss)', 'Lợi nhuận (lỗ)')],
            ] as const
          ).map(([k, label]) =>
            row(
              label,
              [cell(`results.month.${k}`), cell(`results.ytd.${k}`)],
              k === 'netProfit' ? { strong: true, rule: true } : {}
            )
          ),
        });
      } else if (s.id === 'budget') {
        if (!ok('budget.version')) {
          s.lines.forEach((id) => lineText(id));
          continue;
        }
        lineText('budget.version');
        const rows: Extract<PackBlock, { kind: 'table' }>['rows'] = [];
        for (const [span, spanLabel] of [
          ['month', month],
          ['ytd', ytd],
        ] as const) {
          rows.push(row(spanLabel, ['', '', '', ''], { strong: true }));
          for (let i = 0; byId.has(`budget.${span}[${i}].actual`); i++) {
            const id = `budget.${span}[${i}]`;
            const label = byId.get(`${id}.actual`)!.label;
            const name = (t: string) => t.slice(0, t.lastIndexOf(', '));
            rows.push(
              row(w(name(label.en), name(label.vi)), [
                cell(`${id}.actual`),
                cell(`${id}.budget`),
                cell(`${id}.variance`),
                ok(`${id}.percent`) ? percent(value(`${id}.percent`)) : '—',
              ])
            );
          }
        }
        blocks.push({
          kind: 'table',
          columns: [
            col('', '', 0.32),
            col('Actual', 'Thực tế', 0.17, true),
            col('Budget', 'Ngân sách', 0.17, true),
            col('Variance', 'Chênh lệch', 0.17, true),
            col('%', '%', 0.17, true),
          ],
          rows,
        });
      } else if (s.id === 'bridge') {
        if (!ok('bridge.netChange')) {
          s.lines.forEach((id) => lineText(id));
          continue;
        }
        const steps = s.lines.filter((id) => id.startsWith('bridge.step'));
        blocks.push({
          kind: 'table',
          columns: [
            col('', '', 0.7),
            col('Cash effect', 'Ảnh hưởng đến tiền', 0.3, true),
          ],
          rows: [
            row(w('Profit (loss)', 'Lợi nhuận (lỗ)'), [cell('bridge.start')], {
              strong: true,
            }),
            ...steps
              .filter((id) => ok(id) && !isZero(value(id)))
              .map((id) => {
                const d =
                  (byId.get(id) as { detail?: Record<string, unknown> })
                    .detail ?? {};
                return row(byId.get(id)!.label, [cell(id)], {
                  strong: d.kind === 'subtotal',
                });
              }),
            row(
              w('Change in cash', 'Tiền tăng (giảm)'),
              [cell('bridge.netChange')],
              { strong: true, rule: true }
            ),
          ],
        });
      } else if (s.id === 'changes') {
        // S3-8: each change once, in its own sentence; its drivers are in it.
        s.lines
          .filter((id) => !id.includes('.driver['))
          .filter((id) => !id.startsWith('changes.rest'))
          .forEach((id) => lineText(id));
      } else if (s.id === 'covenants' && boardLenders.length) {
        for (const x of boardLenders) {
          if (boardLenders.length > 1) add('text', w(x.lender, x.lender), true);
          covenantTable({ covenants: x.covenants });
          x.breachAhead
            .filter((id) => id.endsWith('.shortfall'))
            .forEach((id) => lineText(id, true));
        }
      } else s.lines.forEach((id) => lineText(id));
    }
    blocks.push({ kind: 'page' });
    blocks.push({
      kind: 'title',
      ...both(LABELS.en.appendix, LABELS.vi.appendix),
    });
    unknownBlocks();
    // S3-4: where each section's figures come from, in people's words; the
    // report paths stay in the pack's data.
    blocks.push({
      kind: 'heading',
      ...both(LABELS.en.sources, LABELS.vi.sources),
    });
    const toolsOf = (id: string, depth = 0): string[] => {
      const l = byId.get(id);
      if (!l || depth > 20) return [];
      if (l.kind === 'source')
        return 'source' in l && l.source ? [l.source.tool] : [];
      return (
        (l as { inputs?: string[] }).inputs?.flatMap((i) =>
          toolsOf(i, depth + 1)
        ) ?? []
      );
    };
    for (const s of answer.sections ?? []) {
      const tools = [...new Set(s.lines.flatMap((id) => toolsOf(id)))]
        .map((t) => TOOL_WORDS[t])
        .filter(Boolean);
      if (!tools.length) continue;
      add(
        'note',
        w(
          `${s.title.en}: ${tools.map((t) => t.en).join('; ')}`,
          `${s.title.vi}: ${tools.map((t) => t.vi).join('; ')}`
        )
      );
    }
    add(
      'note',
      w(
        'Each figure’s exact source, down to the report line, is in the summary’s data.',
        'Nguồn chính xác của từng số liệu, đến từng dòng báo cáo, có trong dữ liệu của báo cáo.'
      )
    );
  } else {
    pinned = String(answer.testDate);
    period = `${L.testDate} ${dateWords(pinned, lang)}`;
    const basis = answer.basis as { sentence: Words };
    const lenders = (answer.lenders as LenderResult[]) ?? [];
    // S3-3: no cover; the lenders and the basis open the ratios page.
    add('note', basis.sentence);
    blocks.push({
      kind: 'heading',
      ...both(LABELS.en.covenants, LABELS.vi.covenants),
    });
    blocks.push({
      kind: 'table',
      columns: [
        col('Measure', 'Chỉ tiêu', 0.7),
        col('Value', 'Giá trị', 0.3, true),
      ],
      rows: ((answer.measures as string[]) ?? []).map((id) => {
        const l = byId.get(id)!;
        const isRatio =
          l.kind === 'derived' && 'formula' in l && l.formula.op === 'ratio';
        return row(l.label, [
          ok(id)
            ? isRatio
              ? ratio(value(id))
              : money(value(id))
            : lang === 'en'
            ? 'not known'
            : 'chưa biết',
        ]);
      }),
    });
    for (const x of lenders) {
      add('heading', w(x.lender, x.lender));
      covenantTable(x);
      x.breachAhead
        .filter((id) => id.endsWith('.shortfall'))
        .forEach((id) => lineText(id, true));
    }
    blocks.push({ kind: 'page' });
    blocks.push({
      kind: 'heading',
      ...both(LABELS.en.statements, LABELS.vi.statements),
    });
    // 4.9: Vietnam's statements are B01 and B02 previews, not the filed ones.
    if (answer.country === 'vn')
      blocks.push({
        kind: 'note',
        ...both(
          'B01, B02 (preview, not the filed statements)',
          'B01, B02 (bản xem trước, không phải báo cáo đã nộp)'
        ),
      });
    // Issue 269: a cooperative's follow Circular 133, not its own rule.
    const cooperative = answer.cooperativeStatements as Words | null;
    if (cooperative)
      blocks.push({ kind: 'note', ...both(cooperative.en, cooperative.vi) });
    ((answer.statements as string[]) ?? []).forEach((id) => lineText(id));
    unknownBlocks();
  }
  const details = [
    opts.taxId ? `${opts.taxIdLabel}: ${opts.taxId}` : '',
    answer.currency,
    period,
    `${L.prepared} ${dateWords(opts.today, lang)}`,
    L.unaudited,
  ]
    .filter(Boolean)
    .join(' · ');
  const slug = {
    brief: 'owner-brief',
    board: 'board-summary',
    lender: 'lender-pack',
  }[kind];
  return {
    pack: kind,
    language: lang,
    bilingual,
    title,
    fileName: `${slug}-${pinned}.pdf`,
    header: { company: answer.company, details },
    pageWords: L.page,
    pinned,
    blocks,
  };
}

/* ------------------------------------------------------------------ */
/* Layout                                                              */
/* ------------------------------------------------------------------ */

const A4: [number, number] = [595.28, 841.89];
const MARGIN = 42;
const WIDTH = A4[0] - 2 * MARGIN;
const GREY = rgb(0.4, 0.4, 0.4);
const RULE = rgb(0.8, 0.8, 0.8);
const SIZE = { title: 13, heading: 10, text: 8.5, note: 7.5, header: 7.5 };

class PackLayout {
  page!: PDFPage;
  y = 0;
  pages = 0;
  texts: string[] = [];
  runs: { text: string; page: number; x: number; y: number; width: number }[] =
    [];
  constructor(
    private pdf: PDFDocument,
    private regular: PDFFont,
    private bold: PDFFont,
    private coverage: FontkitFont,
    private m: PackPrintModel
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
        `the pack would show "${text}" with characters its font cannot draw (${[
          ...new Set(missing),
        ].join(' ')}); a PDF is never made with blank boxes`,
        { printCode: 'FONT_MISSING', characters: [...new Set(missing)], text }
      );
  }

  width(text: string, size: number, bold = false) {
    return (bold ? this.bold : this.regular).widthOfTextAtSize(nfc(text), size);
  }

  wrap(text: string, size: number, bold = false, width = WIDTH): string[] {
    const out: string[] = [];
    let line = '';
    const fits = (t: string) => this.width(t, size, bold) <= width;
    for (const word of nfc(text).split(/\s+/).filter(Boolean)) {
      const next = line ? `${line} ${word}` : word;
      if (fits(next)) {
        line = next;
        continue;
      }
      if (line) out.push(line);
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

  draw(
    text: string,
    x: number,
    y: number,
    size: number,
    opts: { bold?: boolean; grey?: boolean; right?: boolean } = {}
  ) {
    text = nfc(text);
    this.check(text);
    const width = this.width(text, size, opts.bold);
    const at = opts.right ? x - width : x;
    this.page.drawText(text, {
      x: at,
      y,
      size,
      font: opts.bold ? this.bold : this.regular,
      color: opts.grey ? GREY : rgb(0, 0, 0),
    });
    this.texts.push(text);
    this.runs.push({ text, page: this.pages, x: at, y, width });
  }

  /** A new page with the header (every page). */
  newPage() {
    this.page = this.pdf.addPage(A4);
    this.pages += 1;
    let y = A4[1] - MARGIN;
    this.draw(this.m.header.company, MARGIN, y, 10, { bold: true });
    for (const part of this.wrap(this.m.header.details, SIZE.header)) {
      y -= 10;
      this.draw(part, MARGIN, y, SIZE.header, { grey: true });
    }
    y -= 6;
    this.page.drawLine({
      start: { x: MARGIN, y },
      end: { x: A4[0] - MARGIN, y },
      thickness: 0.5,
      color: RULE,
    });
    this.y = y - 16;
    this.top = this.y;
  }

  /** The page's lowest line. */
  static readonly BOTTOM = MARGIN + 14;
  /** Where a page's first block starts (after the header). */
  top = 0;

  need(height: number): boolean {
    if (this.y - height >= PackLayout.BOTTOM) return false;
    this.newPage();
    return true;
  }

  private textHeight(
    text: string,
    kind: 'title' | 'heading' | 'text' | 'note',
    under: boolean,
    strong?: boolean
  ) {
    const size = under ? SIZE.note : SIZE[kind];
    const bold = !under && (kind === 'title' || kind === 'heading' || !!strong);
    return (
      this.wrap(text, size, bold).length * size * 1.35 +
      (kind === 'heading' && !under ? 6 : 0) +
      (kind === 'title' && !under ? 4 : 0)
    );
  }

  /** A block's height, to keep a heading with its section (S3-7). */
  heightOf(b: PackBlock): number {
    if (b.kind === 'page') return 0;
    if (b.kind === 'table')
      return (
        this.tableHeader(b, false) +
        b.rows.reduce((h, r) => h + this.tableRow(b, r, false), 0) +
        4
      );
    return (
      this.textHeight(b.text, b.kind, false, b.strong) +
      (b.en ? this.textHeight(b.en, b.kind, true) : 0)
    );
  }

  block(
    text: string,
    kind: 'title' | 'heading' | 'text' | 'note',
    under = false,
    strong = false
  ) {
    const size = under ? SIZE.note : SIZE[kind];
    const bold = !under && (kind === 'title' || kind === 'heading' || strong);
    const lead = size * 1.35;
    const parts = this.wrap(text, size, bold);
    if (kind === 'heading' && !under) this.y -= 6;
    for (const part of parts) {
      this.need(lead);
      this.draw(part, MARGIN, this.y, size, {
        bold,
        grey: under || kind === 'note',
      });
      this.y -= lead;
    }
    if (kind === 'title' && !under) this.y -= 4;
  }

  private colX(t: Extract<PackBlock, { kind: 'table' }>, i: number) {
    const left =
      MARGIN + t.columns.slice(0, i).reduce((x, c) => x + c.width * WIDTH, 0);
    return { left, right: left + t.columns[i].width * WIDTH - 2 };
  }

  /** The header row: drawn when `draw`, its height either way. */
  tableHeader(t: Extract<PackBlock, { kind: 'table' }>, draw: boolean) {
    const lead = SIZE.note * 1.35;
    const lines = t.columns.some((c) => c.en) ? 2 : 1;
    if (draw) {
      t.columns.forEach((c, i) => {
        const { left, right } = this.colX(t, i);
        const at = c.right ? right : left;
        if (c.text)
          this.draw(c.text, at, this.y, SIZE.note, {
            bold: true,
            right: c.right,
          });
        if (c.en)
          this.draw(c.en, at, this.y - lead, SIZE.note, {
            grey: true,
            right: c.right,
          });
      });
      const y = this.y - (lines - 1) * lead - 3;
      this.page.drawLine({
        start: { x: MARGIN, y },
        end: { x: MARGIN + WIDTH, y },
        thickness: 0.5,
        color: RULE,
      });
      this.y -= lines * lead + 4;
    }
    return lines * lead + 4;
  }

  /** A row: its first cell wraps in its column; figures sit right. */
  tableRow(
    t: Extract<PackBlock, { kind: 'table' }>,
    r: Extract<PackBlock, { kind: 'table' }>['rows'][number],
    draw: boolean
  ) {
    const size = SIZE.text;
    const lead = size * 1.35;
    const bold = !!r.strong;
    const cols = t.columns.map((c, i) => {
      const { left, right } = this.colX(t, i);
      return c.right
        ? [r.cells[i] ?? '']
        : this.wrap(r.cells[i] ?? '', size, bold, right - left);
    });
    const first = this.colX(t, 0);
    const en = r.en
      ? this.wrap(r.en, SIZE.note, false, first.right - first.left)
      : [];
    const height =
      Math.max(...cols.map((c) => c.length), 1) * lead +
      en.length * SIZE.note * 1.35 +
      (r.rule ? 3 : 0);
    if (!draw) return height;
    if (this.need(height)) this.tableHeader(t, true);
    if (r.rule) {
      this.page.drawLine({
        start: { x: MARGIN, y: this.y + lead - 2 },
        end: { x: MARGIN + WIDTH, y: this.y + lead - 2 },
        thickness: 0.5,
        color: RULE,
      });
      this.y -= 3;
    }
    const y0 = this.y;
    cols.forEach((parts, i) => {
      const { left, right } = this.colX(t, i);
      const c = t.columns[i];
      parts.forEach((part, k) => {
        if (part)
          this.draw(part, c.right ? right : left, y0 - k * lead, size, {
            bold,
            right: c.right,
          });
      });
    });
    const below = y0 - cols[0].length * lead;
    en.forEach((part, k) =>
      this.draw(part, first.left, below - k * SIZE.note * 1.35, SIZE.note, {
        grey: true,
      })
    );
    this.y = y0 - height + (r.rule ? 3 : 0);
    return height;
  }

  table(t: Extract<PackBlock, { kind: 'table' }>) {
    this.need(
      this.tableHeader(t, false) +
        this.tableRow(t, t.rows[0] ?? { cells: [] }, false)
    );
    this.tableHeader(t, true);
    for (const r of t.rows) this.tableRow(t, r, true);
    this.y -= 4;
  }

  /** The footer on every page, once the count is known. */
  footers() {
    const all = this.pdf.getPages();
    all.forEach((p, i) => {
      this.page = p;
      const words = fill(this.m.pageWords, {
        n: String(i + 1),
        count: String(all.length),
      });
      const keep = this.pages;
      this.pages = i + 1;
      this.draw(words, A4[0] - MARGIN, MARGIN / 2, 7, {
        right: true,
        grey: true,
      });
      this.pages = keep;
    });
  }
}

function packTexts(m: PackPrintModel) {
  const out: { text: string; field: string }[] = [
    { text: m.header.company, field: 'company' },
    { text: m.header.details, field: 'header' },
    { text: m.pageWords, field: 'page' },
  ];
  m.blocks.forEach((b, i) => {
    if (b.kind === 'page') return;
    if (b.kind === 'table') {
      b.columns.forEach((c, j) => {
        out.push({ text: c.text, field: `blocks[${i}].columns[${j}]` });
        if (c.en)
          out.push({ text: c.en, field: `blocks[${i}].columns[${j}].en` });
      });
      b.rows.forEach((r, k) => {
        r.cells.forEach((c, j) =>
          out.push({ text: c, field: `blocks[${i}].rows[${k}][${j}]` })
        );
        if (r.en) out.push({ text: r.en, field: `blocks[${i}].rows[${k}].en` });
      });
      return;
    }
    out.push({ text: b.text, field: `blocks[${i}]` });
    if (b.en) out.push({ text: b.en, field: `blocks[${i}].en` });
  });
  return out.filter((x) => x.text);
}

export async function renderPack(
  m: PackPrintModel,
  options: RenderOptions = {}
): Promise<RenderedPdf> {
  const fallback = planFontsFor(packTexts(m), options.fontDirs ?? []);
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  pdf.setTitle(`${m.title}: ${m.header.company}`);
  pdf.setProducer('Pacioli');
  pdf.setCreator('Pacioli');
  // B3: a fixed date, the pack's own, so the same pack on the same day
  // gives the same bytes ("prepared on" is the company's today).
  const at = new Date(`${m.pinned}T00:00:00Z`);
  pdf.setCreationDate(at);
  pdf.setModificationDate(at);
  const regularFile = fallback ?? path.join(BUNDLED_FONT_DIR, REGULAR);
  const boldFile = fallback ?? path.join(BUNDLED_FONT_DIR, BOLD);
  const regular = await embedPdfFont(pdf, regularFile);
  const bold =
    boldFile === regularFile ? regular : await embedPdfFont(pdf, boldFile);
  const l = new PackLayout(
    pdf,
    regular,
    bold,
    fontkitFont(regularFile) ??
      fontkitFont(path.join(BUNDLED_FONT_DIR, REGULAR))!,
    m
  );
  l.newPage();
  m.blocks.forEach((b, i) => {
    if (b.kind === 'page') {
      l.newPage();
      return;
    }
    // S3-7: a heading keeps its section: the whole section moves to the
    // next page when it fits there and not here; a long one keeps at
    // least its heading and first block together.
    if (b.kind === 'heading' || (b.kind === 'title' && i > 0)) {
      let end = i + 1;
      while (
        end < m.blocks.length &&
        !['heading', 'title', 'page'].includes(m.blocks[end].kind)
      )
        end++;
      const section = m.blocks
        .slice(i, end)
        .reduce((h, x) => h + l.heightOf(x), 0);
      const lead =
        l.heightOf(b) + (end > i + 1 ? l.heightOf(m.blocks[i + 1]) : 0);
      const room = l.y - PackLayout.BOTTOM;
      if (
        (section > room && section <= l.top - PackLayout.BOTTOM) ||
        Math.min(lead, l.top - PackLayout.BOTTOM) > room
      )
        l.newPage();
    }
    if (b.kind === 'table') {
      l.table(b);
      return;
    }
    l.block(b.text, b.kind, false, !!b.strong);
    if (b.en) l.block(b.en, b.kind, true);
  });
  l.footers();
  const bytes = await savePdf(pdf, options.copy, m.language);
  return {
    bytes,
    pages: l.pages,
    texts: l.texts,
    runs: l.runs,
    fonts: [...new Set([regularFile, boldFile])].map((f) => path.basename(f)),
  };
}
