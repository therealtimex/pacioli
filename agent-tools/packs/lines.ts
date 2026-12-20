/**
 * Issue 241 (spec 06, 4.1): a pack's lines and where each comes from.
 *
 * A source line holds a figure exactly as a read tool gives it, with the
 * tool, the input that gives the same answer and the path of the field. A
 * derived line holds a figure the pack computes, with its formula (an `op`
 * a verifier can recompute, and words) and its inputs, each a line of its
 * own. An unavailable line says why it has no figure (NOT_BUILT, REFUSED,
 * UNKNOWN, NOT_IN_COPY), and nothing stands in for it.
 *
 * Every source is read through its tool's own input spec and `run`, in
 * process, on one context (the pack's tool already holds the agent lock, so
 * invokeAgentTool, which takes it again, is not used). A call is made once
 * per input; lines reading the same answer share it, so one pack reads one
 * moment.
 */
import { AgentToolError, toAgentToolError, validationError } from '../errors';
import type { FieldIssue } from '../errors';
import type { ReadTool, ToolContext } from '../types';

export interface Words {
  en: string;
  vi: string;
}

export interface SourceRef {
  tool: string;
  input: Record<string, unknown>;
  /** The field's path in the tool's answer, e.g. `rows[7].closingCash`. */
  path: string;
  /** Where the line's `detail` fields sit in the answer, e.g. `rows[7]`. */
  detailPath?: string;
}

export type Unavailable = 'NOT_BUILT' | 'REFUSED' | 'UNKNOWN' | 'NOT_IN_COPY';

/** The ops a derived line may use; a verifier recomputes each (4.1). */
export type Op =
  /** Σ inputs, exact. */
  | 'sum'
  /** inputs[0] − Σ the rest, exact. */
  | 'difference'
  /** The smallest input, the earliest (first) on a tie. */
  | 'minEarliest'
  /** How many inputs. */
  | 'count'
  /** inputs[0] ÷ inputs[1], to 6 places, half away from zero (kpis ratio). */
  | 'ratio'
  /** inputs[0] × inputs[1], exact (a threshold times an amount). */
  | 'product'
  /** inputs[0] ÷ inputs[1], to `places`, half away from zero (money). */
  | 'quotient'
  /** inputs[0] ÷ inputs[1] × 100, to one place, half away from zero. */
  | 'percent'
  /**
   * max(0, min(inputs[0], −inputs[1])): what one document moved between
   * two sides, e.g. a loan's debit paid from cash (inputs[1] is the cash
   * side's debit − credit, so −inputs[1] is the cash paid out).
   */
  | 'pairedMin';

interface Base {
  id: string;
  /** What the line is, without its figure (en, vi): a table's row label. */
  label: Words;
  /** The owner's sentence (en, vi): words may group figures, data never. */
  sentence: Words;
}

export interface SourceLine extends Base {
  kind: 'source';
  status: 'available';
  value: unknown;
  source: SourceRef;
  /** Fields of the answer at `source.detailPath` the words use, as given. */
  detail?: Record<string, unknown>;
}

export interface DerivedLine extends Base {
  kind: 'derived';
  status: 'available';
  /** An exact amount, or a count, as a string. */
  value: string;
  /** `places`: the quotient op's (the currency's decimals). */
  formula: { op: Op; sentence: Words; places?: number };
  inputs: string[];
  /** minEarliest: the input line chosen. */
  chosen?: string;
  /** Fields of the chosen input's detail, for the words. */
  detail?: Record<string, unknown>;
}

export interface UnavailableLine extends Base {
  kind: 'source' | 'derived';
  status: 'unavailable';
  reason: Unavailable;
  /** NOT_BUILT: the issue and round that builds it. */
  issue?: string;
  /** REFUSED: the source's code. */
  code?: string;
  /** UNKNOWN: the fact that is missing. */
  fact?: string;
  /**
   * `path`: a REFUSED line whose source answers with the refusal inside
   * its answer, not by refusing the call (get_finance_kpis'
   * workingCapital.reason NO_CURRENT_GROUPS): the code is there.
   */
  source?: { tool: string; input?: Record<string, unknown>; path?: string };
}

export type Line = SourceLine | DerivedLine | UnavailableLine;

export type Answer =
  | { ok: true; answer: unknown }
  | { ok: false; code: string; message: string };

/** `a.b[2].c` → the value there; undefined when absent. */
export function atPath(root: unknown, path: string): unknown {
  let at: unknown = root;
  for (const part of path.split('.')) {
    const m = /^([^[\]]*)((?:\[\d+\])*)$/.exec(part);
    if (!m) return undefined;
    if (m[1]) {
      if (at === null || typeof at !== 'object') return undefined;
      at = (at as Record<string, unknown>)[m[1]];
    }
    for (const idx of m[2].match(/\d+/g) ?? []) {
      if (!Array.isArray(at)) return undefined;
      at = at[Number(idx)];
    }
  }
  return at;
}

/** The source's own code for a refusal: its sourceCode, reason, else code. */
export function refusalCode(err: AgentToolError): string {
  const d = err.details ?? {};
  for (const k of ['sourceCode', 'reason']) {
    if (typeof d[k] === 'string' && d[k]) return d[k] as string;
  }
  return err.code;
}

/** Pesa-free exact sums of decimal strings (amounts as tools give them). */
function scaled(v: string): { units: bigint; places: number } {
  const m = /^(-?)(\d+)(?:\.(\d+))?$/.exec(v.trim());
  if (!m) throw new Error(`not an amount: ${v}`);
  const frac = m[3] ?? '';
  const units = BigInt(`${m[2]}${frac}` || '0');
  return { units: m[1] ? -units : units, places: frac.length };
}

function toString(units: bigint, places: number): string {
  const neg = units < 0n;
  const s = (neg ? -units : units).toString().padStart(places + 1, '0');
  const whole = places ? s.slice(0, -places) : s;
  const frac = places ? `.${s.slice(-places)}` : '';
  return `${neg ? '-' : ''}${whole}${frac}`;
}

/** Exact a + b − …, at the most places among the inputs. */
export function exactSum(values: string[], signs?: number[]): string {
  const xs = values.map(scaled);
  const places = Math.max(0, ...xs.map((x) => x.places));
  let total = 0n;
  xs.forEach((x, i) => {
    const v = x.units * 10n ** BigInt(places - x.places);
    total += (signs?.[i] ?? 1) < 0 ? -v : v;
  });
  return toString(total, places);
}

/** a × b, exact. */
export function exactProduct(a: string, b: string): string {
  const x = scaled(a);
  const y = scaled(b);
  return toString(x.units * y.units, x.places + y.places);
}

/** a ÷ b to `places`, half away from zero; null when b is 0. */
export function exactQuotient(
  a: string,
  b: string,
  places: number
): string | null {
  const x = scaled(a);
  const y = scaled(b);
  if (y.units === 0n) return null;
  // (X / 10^px) / (Y / 10^py) × 10^places = X × 10^(py + places) / (Y × 10^px)
  let n = x.units * 10n ** BigInt(y.places + places);
  let d = y.units * 10n ** BigInt(x.places);
  if (d < 0n) {
    n = -n;
    d = -d;
  }
  const neg = n < 0n;
  const a2 = neg ? -n : n;
  const q = a2 / d;
  const r = a2 % d;
  const rounded = r * 2n >= d ? q + 1n : q;
  return toString(neg ? -rounded : rounded, places);
}

/** -1, 0, 1 for exact decimal strings. */
export function compareExact(a: string, b: string): number {
  const d = scaled(exactSum([a, b], [1, -1])).units;
  return d < 0n ? -1 : d > 0n ? 1 : 0;
}

export class PackBuilder {
  readonly lines: Line[] = [];
  private readonly answers = new Map<string, Promise<Answer>>();

  constructor(readonly ctx: ToolContext) {}

  /** The tool's answer for `input`, read once per input (one moment). */
  read(tool: ReadTool, input: Record<string, unknown>): Promise<Answer> {
    const key = `${tool.name}\u0000${JSON.stringify(input)}`;
    let p = this.answers.get(key);
    if (!p) {
      p = (async (): Promise<Answer> => {
        try {
          const issues: FieldIssue[] = [];
          const parsed = tool.input.parse(input, '', issues) as
            | Record<string, unknown>
            | undefined;
          if (!parsed || issues.length) throw validationError(issues);
          return { ok: true, answer: await tool.run(this.ctx, parsed) };
        } catch (e) {
          const err = toAgentToolError(e);
          return { ok: false, code: refusalCode(err), message: err.message };
        }
      })();
      this.answers.set(key, p);
    }
    return p;
  }

  private add<L extends Line>(line: L): L {
    if (this.lines.some((l) => l.id === line.id))
      throw new Error(`pack line ${line.id} twice`);
    this.lines.push(line);
    return line;
  }

  get(id: string): Line {
    const l = this.lines.find((x) => x.id === id);
    if (!l) throw new Error(`no pack line ${id}`);
    return l;
  }

  /**
   * A line from an answer already read. A refused read gives a REFUSED
   * line; a field the answer lacks is a programming error, not a line.
   */
  source(
    id: string,
    label: Words,
    tool: ReadTool,
    input: Record<string, unknown>,
    answer: Answer,
    path: string,
    words: (value: unknown, detail?: Record<string, unknown>) => Words,
    detail?: { path: string; fields: string[] }
  ): SourceLine | UnavailableLine {
    if (!answer.ok)
      return this.unavailable(id, 'REFUSED', label, {
        code: answer.code,
        source: { tool: tool.name, input },
      });
    const value = atPath(answer.answer, path);
    if (value === undefined)
      throw new Error(`${tool.name} has no ${path} for pack line ${id}`);
    let d: Record<string, unknown> | undefined;
    if (detail) {
      const at = atPath(answer.answer, detail.path) as Record<string, unknown>;
      d = Object.fromEntries(detail.fields.map((f) => [f, at[f]]));
    }
    return this.add<SourceLine>({
      id,
      label,
      kind: 'source',
      status: 'available',
      value,
      source: {
        tool: tool.name,
        input,
        path,
        ...(detail ? { detailPath: detail.path } : {}),
      },
      ...(d ? { detail: d } : {}),
      sentence: words(value, d),
    });
  }

  /**
   * A derived line. An unavailable input makes it unavailable (4.1),
   * naming the first such input as its fact.
   */
  derived(
    id: string,
    label: Words,
    op: Op,
    inputs: string[],
    formula: Words,
    words: (value: string, detail?: Record<string, unknown>) => Words,
    places?: number
  ): DerivedLine | UnavailableLine {
    const lines = inputs.map((i) => this.get(i));
    const missing = lines.find((l) => l.status !== 'available');
    if (missing)
      return this.unavailable(id, 'UNKNOWN', label, {
        fact: `input ${missing.id} is unavailable (${
          (missing as UnavailableLine).reason
        })`,
        kind: 'derived',
      });
    const values = lines.map((l) => String((l as SourceLine).value));
    let value: string;
    let chosen: Line | undefined;
    switch (op) {
      case 'sum':
        value = exactSum(values);
        break;
      case 'difference':
        value = exactSum(
          values,
          values.map((_, i) => (i ? -1 : 1))
        );
        break;
      case 'minEarliest': {
        let best = 0;
        values.forEach((v, i) => {
          if (compareExact(v, values[best]) < 0) best = i;
        });
        value = values[best];
        chosen = lines[best];
        break;
      }
      case 'count':
        value = String(lines.length);
        break;
      case 'product':
        value = exactProduct(values[0], values[1]);
        break;
      case 'ratio':
      case 'quotient':
      case 'percent': {
        const q = exactQuotient(
          op === 'percent' ? exactProduct(values[0], '100') : values[0],
          values[1],
          op === 'ratio' ? 6 : op === 'percent' ? 1 : places ?? 2
        );
        // A zero divisor is the engine's to catch first (an UNKNOWN line).
        if (q === null) throw new Error(`pack line ${id}: ÷ 0`);
        value = q;
        break;
      }
      case 'pairedMin': {
        const paid = exactSum([values[1]], [-1]);
        const m = compareExact(values[0], paid) < 0 ? values[0] : paid;
        value = compareExact(m, '0') > 0 ? m : '0';
        break;
      }
    }
    const detail = (chosen as SourceLine | undefined)?.detail;
    return this.add<DerivedLine>({
      id,
      label,
      kind: 'derived',
      status: 'available',
      value,
      formula: {
        op,
        sentence: formula,
        ...(op === 'quotient' ? { places: places ?? 2 } : {}),
      },
      inputs,
      ...(chosen ? { chosen: chosen.id } : {}),
      ...(detail ? { detail } : {}),
      sentence: words(value, detail),
    });
  }

  /** `label` is what the line is ("Runway"); the words add why it is missing. */
  unavailable(
    id: string,
    reason: Unavailable,
    label: Words,
    extra: {
      issue?: string;
      code?: string;
      fact?: string;
      source?: { tool: string; input?: Record<string, unknown>; path?: string };
      kind?: 'source' | 'derived';
    } = {}
  ): UnavailableLine {
    const { kind, ...rest } = extra;
    // "input X is unavailable" is for machines (`fact`); the sentence says
    // why X is missing in X's own words, in each language.
    const input = /^input (\S+) is unavailable/.exec(extra.fact ?? '')?.[1];
    const missing = input ? this.lines.find((l) => l.id === input) : undefined;
    return this.add<UnavailableLine>({
      id,
      label,
      kind: kind ?? 'source',
      status: 'unavailable',
      reason,
      ...rest,
      sentence:
        reason === 'UNKNOWN' && missing
          ? {
              en: `${label.en}: not known (${missing.sentence.en})`,
              vi: `${label.vi}: chưa biết (${missing.sentence.vi})`,
            }
          : unavailableWords(label, reason, extra),
    });
  }
}

/* ------------------------------------------------------------------ */
/* Words                                                               */
/* ------------------------------------------------------------------ */

function unavailableWords(
  label: Words,
  reason: Unavailable,
  x: { issue?: string; code?: string; fact?: string }
): Words {
  switch (reason) {
    case 'NOT_BUILT':
      return {
        en: `${label.en}: not built yet (${String(x.issue)})`,
        vi: `${label.vi}: chưa xây dựng (${String(x.issue)})`,
      };
    case 'REFUSED':
      // A fault (EXECUTION_ERROR: the source broke, e.g. a database
      // error) is no refusal: the source failed (#241 S4-2).
      if (x.code === 'EXECUTION_ERROR')
        return {
          en: `${label.en}: not available, the source failed (EXECUTION_ERROR)`,
          vi: `${label.vi}: không có số liệu, nguồn bị lỗi (EXECUTION_ERROR)`,
        };
      return {
        en: `${label.en}: not available, the source refused (${String(
          x.code
        )})`,
        vi: `${label.vi}: không có số liệu, nguồn từ chối (${String(x.code)})`,
      };
    case 'UNKNOWN':
      return {
        en: `${label.en}: not known (${String(x.fact)})`,
        vi: `${label.vi}: chưa biết (${String(x.fact)})`,
      };
    case 'NOT_IN_COPY':
      return {
        en: `${label.en}: not read in a what-if copy`,
        vi: `${label.vi}: không đọc trong bản mô phỏng`,
      };
  }
}

/**
 * An amount for a sentence: grouped (en 180,000.50; vi 180.000,50), a zero
 * fraction left off. Display only: the line's value stays exact.
 */
export function amountWords(v: string, lang: 'en' | 'vi'): string {
  const m = /^(-?)(\d+)(?:\.(\d+))?$/.exec(String(v).trim());
  if (!m) return String(v);
  const group = lang === 'vi' ? '.' : ',';
  const point = lang === 'vi' ? ',' : '.';
  const whole = m[2].replace(/\B(?=(\d{3})+(?!\d))/g, group);
  const frac = m[3] && /[1-9]/.test(m[3]) ? `${point}${m[3]}` : '';
  return `${m[1] ? '−' : ''}${whole}${frac}`;
}

const MONTHS_EN = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];
const DAYS_EN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const DAYS_VI = [
  'Chủ nhật',
  'Thứ Hai',
  'Thứ Ba',
  'Thứ Tư',
  'Thứ Năm',
  'Thứ Sáu',
  'Thứ Bảy',
];

/** A company date (YYYY-MM-DD) in words; read as a calendar day (UTC). */
export function dateWords(
  iso: string,
  lang: 'en' | 'vi',
  opts: { weekday?: boolean; year?: boolean } = {}
): string {
  const [y, mo, d] = iso.split('-').map(Number);
  const dow = new Date(Date.UTC(y, mo - 1, d)).getUTCDay();
  if (lang === 'vi') {
    const day = `${String(d).padStart(2, '0')}/${String(mo).padStart(2, '0')}${
      opts.year === false ? '' : `/${y}`
    }`;
    return opts.weekday ? `${DAYS_VI[dow]} ${day}` : day;
  }
  const day = `${d} ${MONTHS_EN[mo - 1]}${opts.year === false ? '' : ` ${y}`}`;
  return opts.weekday ? `${DAYS_EN[dow]} ${day}` : day;
}

/** Days from a to b (company dates). */
export function daysBetween(a: string, b: string): number {
  const t = (s: string) => Date.parse(`${s}T00:00:00Z`);
  return Math.round((t(b) - t(a)) / 86_400_000);
}

export function addDays(iso: string, days: number): string {
  const t = Date.parse(`${iso}T00:00:00Z`) + days * 86_400_000;
  return new Date(t).toISOString().slice(0, 10);
}

/* ------------------------------------------------------------------ */
/* Quoted notes, in the owner's words                                  */
/* ------------------------------------------------------------------ */

/**
 * get_cash_forecast's and get_tax_calendar's `cannotKnow` notes are written
 * for the agent, in English, with their own names (asOf, onAccount, rows,
 * ties). A pack says each in the owner's words, in both languages, and
 * keeps the source's text beside it as `quote` (equal to the source's,
 * check 1). A note not here (the tax calendar's for a country it has no
 * calendar for, which names the country) is quoted as it is, in both
 * languages. The tax calendar's are a #241 follow-up: a Vietnamese pack
 * quoted them in English.
 */
const QUOTED_WORDS: Record<string, Words> = {
  'sales and purchases not yet invoiced or set up as a recurring template': {
    en: 'Sales and purchases not yet invoiced or set up to repeat',
    vi: 'Doanh thu và mua hàng chưa lập hóa đơn hoặc chưa đặt lặp lại',
  },
  'payroll, tax payments and loan repayments with no recurring template': {
    en: 'Payroll, tax payments and loan repayments not set up to repeat',
    vi: 'Lương, nộp thuế và trả nợ vay chưa đặt lặp lại',
  },
  'when an overdue customer actually pays, or an overdue supplier is paid': {
    en: 'When an overdue customer will actually pay, or an overdue supplier will be paid',
    vi: 'Khi nào khách hàng quá hạn thực sự trả, hoặc nhà cung cấp quá hạn được trả',
  },
  'exchange rates after asOf: foreign items are at their booked rate': {
    en: 'Exchange rates after the forecast date: foreign-currency items stay at their booked rate',
    vi: 'Tỷ giá sau ngày dự báo: các khoản ngoại tệ giữ tỷ giá đã ghi sổ',
  },
  'capital spending not yet invoiced': {
    en: 'Capital spending not yet invoiced',
    vi: 'Chi đầu tư chưa có hóa đơn',
  },
  'documents drafted but not posted (listed under drafts, in no row)': {
    en: 'Documents drafted but not posted: not in the weeks',
    vi: 'Chứng từ nháp chưa ghi sổ: không tính vào các tuần',
  },
  'payments on account and advances: in the ties, in no row (no due date)': {
    en: 'Payments on account and advances: no due date, so not in the weeks',
    vi: 'Khoản trả trước và tạm ứng: không có hạn, nên không tính vào các tuần',
  },
  'the rest of a credit or debit note with no open invoice to net it against: in the ties (onAccount), in no row (no due date)':
    {
      en: 'What is left of a credit or debit note with no open invoice to set it against: no due date, so not in the weeks',
      vi: 'Phần còn lại của giấy báo có hoặc nợ chưa có hóa đơn để cấn trừ: không có hạn, nên không tính vào các tuần',
    },
  // get_tax_calendar: every country's (taxCalendar.ts).
  'tax on sales, purchases and payroll after asOf': {
    en: 'Tax on sales, purchases and payroll after the date',
    vi: 'Thuế trên doanh thu, mua hàng và tiền lương sau ngày này',
  },
  'late charges as amounts: only the rates and their sources are given': {
    en: 'Late charges as amounts: only the rates and where they come from are given',
    vi: 'Số tiền phạt nộp chậm: chỉ có mức phạt và căn cứ của mức phạt',
  },
  // Vietnam's (tax/vn.ts).
  'public holidays (Tết, 30 April, 1 May, compensated days): each moves a due day later; the day given is never too late':
    {
      en: 'Public holidays (Tết, 30 April, 1 May and days off in lieu) move a due day later; the day given is never too late',
      vi: 'Ngày lễ (Tết, 30/4, 1/5 và ngày nghỉ bù) lùi hạn nộp; ngày ghi ở đây không bao giờ trễ hạn',
    },
  'payroll not run through Pacioli: PIT and insurance hold only what the accounts show':
    {
      en: 'Payroll not run in Pacioli: PIT and insurance are only what the accounts show',
      vi: 'Tiền lương không tính trong Pacioli: thuế TNCN và bảo hiểm chỉ theo số trên tài khoản',
    },
  // Singapore's (tax/sg.ts).
  'CIT by year of assessment: Income Tax Payable is read as one balance unless the owner splits it.':
    {
      en: 'Income tax by year of assessment: Income Tax Payable is read as one balance unless the owner splits it.',
      vi: 'Thuế thu nhập theo từng năm tính thuế: tài khoản Income Tax Payable được đọc là một số dư, trừ khi chủ doanh nghiệp tách ra.',
    },
  'Singapore public holidays: Pacioli moves a CPF pay-by day past weekends only.':
    {
      en: 'Singapore public holidays: a CPF pay-by day moves past weekends only.',
      vi: 'Ngày lễ ở Singapore: hạn đóng CPF chỉ lùi qua ngày cuối tuần.',
    },
  // The United States' (tax/us.ts).
  'Owners’ personal estimated tax (1040-ES) for sole proprietors, S corporations and partnerships: a personal return, outside Pacioli.':
    {
      en: 'Owners’ personal estimated tax (1040-ES) for sole proprietors, S corporations and partnerships: a personal return, outside Pacioli.',
      vi: 'Thuế ước tính cá nhân của chủ sở hữu (1040-ES) với doanh nghiệp tư nhân, S corporation và công ty hợp danh: tờ khai cá nhân, ngoài Pacioli.',
    },
  'State sales tax filing frequencies and due days: each state sets its own; Pacioli reads only what is stated.':
    {
      en: 'State sales tax: each state sets how often it is filed and when; only what you state is read.',
      vi: 'Thuế bán hàng của bang: mỗi bang tự quy định kỳ khai và hạn nộp; chỉ đọc theo thông tin bạn cung cấp.',
    },
  'Payroll run outside Pacioli: only what the payroll accounts show.': {
    en: 'Payroll run outside Pacioli: only what the payroll accounts show.',
    vi: 'Tiền lương tính ngoài Pacioli: chỉ theo số trên các tài khoản tiền lương.',
  },
};

/** The source texts said in owner words (testOwnerBrief241 pins each). */
export const QUOTED_SOURCES = Object.keys(QUOTED_WORDS);

/** A quoted note: its sentence, and the source's text when they differ. */
export function quotedNote(text: string): { sentence: Words; quote?: string } {
  const words = QUOTED_WORDS[text];
  return words
    ? { sentence: words, quote: text }
    : { sentence: { en: text, vi: text } };
}
