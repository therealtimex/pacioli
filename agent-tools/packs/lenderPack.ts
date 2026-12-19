/**
 * Issue 241 round 2b (spec 06, 4.5): the lender engine and the lender and
 * covenant pack, read-only.
 *
 * At a test date (a month end) the engine reads the measures, every amount
 * a line (lines.ts):
 * - current and quick ratio from get_finance_kpis (months 1: a point in
 *   time); quick assets less the Stock accounts (Vietnam: B01 line 140);
 * - debt to equity from get_balance_sheet (borrowings: the set's loan
 *   leaves);
 * - DSCR over the 12 months ending at the test date: EBITDA from the P&L
 *   and the set's accounts (defaults: type Tax, or 821 in Vietnam; type
 *   Depreciation, or 214 by the pairing rule in Vietnam), principal repaid
 *   per document (max(0, min(loan debit, cash paid)), Opening and Closing
 *   Entries left out), each document's amounts read from the ledger;
 * - minimum cash from get_cash_forecast's opening cash, and the first week
 *   below the minimum ahead.
 *
 * A covenant due on the test date is met or breached on the amounts, cross
 * multiplied (never on a rounded ratio), with its headroom; one not due
 * shows its figures and its next test. The brief reads the same engine at
 * each covenant's last test (D6). Nothing is written.
 */
import { statedFiscalYear } from 'models/fiscalYear';
import { liveRowsUpTo } from 'reports/statements/ledger';
import { getCurrencyMinorUnit } from 'utils/currency';
import { equityByName } from '../equityOutsideEquity';
import { fieldError } from '../errors';
import { companyCurrency } from '../helpers';
import { getCovenantsTool } from '../tools/covenants';
import { getCashForecastTool, getFinanceKpisTool } from '../tools/finance';
import { getStatutoryFormTool } from '../tools/forms';
import { getPeriodCloseCheckTool } from '../tools/periodClose';
import {
  getBalanceSheetTool,
  getGeneralLedgerTool,
  getProfitAndLossTool,
} from '../tools/statements';
import type { ReadTool, ToolContext } from '../types';
import {
  amountWords,
  Answer,
  atPath,
  compareExact,
  dateWords,
  exactQuotient,
  Line,
  PackBuilder,
  quotedNote,
  SourceLine,
  Words,
} from './lines';

const w = (en: string, vi: string): Words => ({ en, vi });
const en = (v: unknown) => amountWords(String(v), 'en');
const vi = (v: unknown) => amountWords(String(v), 'vi');
/** A ratio as shown: its places kept (2.00, vi 2,00). */
const ratioWords = (v: string, lang: 'en' | 'vi') =>
  lang === 'vi' ? v.replace('.', ',') : v;

type Measure =
  | 'currentRatio'
  | 'quickRatio'
  | 'debtToEquity'
  | 'dscr'
  | 'minimumCash';
type Frequency = 'monthly' | 'quarterly' | 'annually';

export interface SetRead {
  lender: string;
  covenants: {
    measure: Measure;
    comparator: '>=' | '<=';
    threshold: string;
    testFrequency: Frequency;
    basis?: 'totalLiabilities' | 'borrowings';
  }[];
  loanAccounts: string[];
  interestAccounts: string[];
  incomeTaxAccounts: string[] | null;
  depreciationAccounts: string[] | null;
  amortisationAccounts: string[] | null;
  nextTwelveMonthsDebtService: { amount: string; statedOn: string } | null;
  actionId: string | null;
  savedOn: string | null;
  unreadable?: true;
  leaves: Partial<Record<string, string[]>>;
}

export const MEASURE_WORDS: Record<Measure, Words> = {
  currentRatio: w('Current ratio', 'Hệ số thanh toán ngắn hạn'),
  quickRatio: w('Quick ratio', 'Hệ số thanh toán nhanh'),
  debtToEquity: w('Debt to equity', 'Hệ số nợ/vốn chủ sở hữu'),
  dscr: w(
    'Debt service cover (DSCR), last 12 months',
    'Hệ số khả năng trả nợ (DSCR), 12 tháng qua'
  ),
  minimumCash: w('Minimum cash', 'Tiền tối thiểu'),
};

/* ------------------------------------------------------------------ */
/* Dates                                                               */
/* ------------------------------------------------------------------ */

const ymd = (y: number, m: number, d: number) =>
  `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
export function monthEnd(y: number, m: number): string {
  return ymd(y, m, new Date(Date.UTC(y, m, 0)).getUTCDate());
}
export const isMonthEnd = (iso: string) => {
  const [y, m] = iso.split('-').map(Number);
  return /^\d{4}-\d{2}-\d{2}$/.test(iso) && monthEnd(y, m) === iso;
};
/** The month end `n` months after (or before, n < 0) iso's month. */
function monthEndPlus(iso: string, n: number): string {
  const [y, m] = iso.split('-').map(Number);
  const k = y * 12 + (m - 1) + n;
  return monthEnd(Math.floor(k / 12), (k % 12) + 1);
}
function monthStart(iso: string): string {
  return `${iso.slice(0, 8)}01`;
}

/** Whether a covenant of this frequency is tested at a month end. */
export function isTestDate(
  freq: Frequency,
  iso: string,
  fyStartMonth: number
): boolean {
  const m = Number(iso.slice(5, 7));
  const inYear = ((m - fyStartMonth + 12) % 12) + 1;
  if (freq === 'monthly') return true;
  if (freq === 'quarterly') return inYear % 3 === 0;
  return inYear === 12;
}
export function nextTestDate(
  freq: Frequency,
  iso: string,
  fyStartMonth: number
): string {
  let d = monthEndPlus(iso, 1);
  while (!isTestDate(freq, d, fyStartMonth)) d = monthEndPlus(d, 1);
  return d;
}
/** The latest month end on or before asOf that is one of its test dates. */
export function lastTestDate(
  freq: Frequency,
  asOf: string,
  fyStartMonth: number
): string {
  const [y, m] = asOf.split('-').map(Number);
  let d = monthEnd(y, m) === asOf ? asOf : monthEndPlus(asOf, -1);
  while (!isTestDate(freq, d, fyStartMonth)) d = monthEndPlus(d, -1);
  return d;
}

/* ------------------------------------------------------------------ */
/* The engine                                                          */
/* ------------------------------------------------------------------ */

interface ChartRow {
  name: string;
  rootType: string;
  accountType: string | null;
  accountNumber: string | null;
  isGroup: boolean;
  currency: string | null;
}

export interface Unknown {
  from: 'line' | 'source' | 'pack';
  line?: string;
  lines?: string[];
  source?: { tool: string; input: Record<string, unknown>; path: string };
  code?: string;
  /** The source's own text at `path`, when the sentence says it in the owner's words. */
  quote?: string;
  sentence: Words;
}

export interface CovenantTest {
  measure: Measure;
  comparator: '>=' | '<=';
  basis?: string;
  testFrequency: Frequency;
  /** Its threshold's line (get_covenants). */
  threshold: string;
  due: boolean;
  nextTest: string | null;
  status: 'met' | 'breached' | 'unknown' | null;
  /** The lines the status compares: the measure's amount and what it needs. */
  compares: [string, string] | null;
  /** The measure's value line (a ratio, or the cash). */
  value: string | null;
  exact: string | null;
  shown: string | null;
  headroom: { percent: string | null; amounts: string[] } | null;
  unknownBecause?: Words;
  sentence: Words;
}

export interface LenderResult {
  lender: string;
  actionId: string | null;
  savedOn: string | null;
  covenants: CovenantTest[];
  dscr: string | null;
  projectedDscr: string | null;
  breachAhead: string[];
  leaves: Record<string, string[]>;
  leftOut: { referenceType: string; referenceName: string; why: string }[];
  months: number;
}

/** The figure an owner can act on, per measure: its amount lines' words. */
/**
 * Headroom words: [while met, when breached]. A breached covenant shows
 * its shortfall in the same terms (4.5): "equity short by 0.05".
 */
const HEADROOM_WORDS = {
  numFall: (m: Measure): [Words, Words] =>
    m === 'dscr'
      ? [
          w('EBITDA could fall by', 'EBITDA có thể giảm'),
          w('EBITDA short by', 'EBITDA thiếu'),
        ]
      : m === 'minimumCash'
      ? [
          w('cash above the minimum:', 'tiền trên mức tối thiểu:'),
          w('cash short by', 'tiền thiếu'),
        ]
      : m === 'quickRatio'
      ? [
          w(
            'quick assets could fall by',
            'tài sản thanh toán nhanh có thể giảm'
          ),
          w('quick assets short by', 'tài sản thanh toán nhanh thiếu'),
        ]
      : [
          w('current assets could fall by', 'tài sản ngắn hạn có thể giảm'),
          w('current assets short by', 'tài sản ngắn hạn thiếu'),
        ],
  denRise: [
    w('current liabilities could rise by', 'nợ ngắn hạn có thể tăng thêm'),
    w('current liabilities over by', 'nợ ngắn hạn vượt'),
  ] as [Words, Words],
  denFall: [
    w('equity could fall by', 'vốn chủ sở hữu có thể giảm'),
    w('equity short by', 'vốn chủ sở hữu thiếu'),
  ] as [Words, Words],
  numRise: [
    w('the measure could rise by', 'chỉ tiêu có thể tăng thêm'),
    w('the measure over by', 'chỉ tiêu vượt'),
  ] as [Words, Words],
};

export async function lenderEngine(
  ctx: ToolContext,
  b: PackBuilder,
  p: string,
  testDate: string,
  sets: { index: number; set: SetRead; only?: number[] }[],
  covenantsAnswer: Answer,
  opts: { ahead: boolean } = { ahead: true }
) {
  const { fyo } = ctx;
  const fy = await statedFiscalYear(fyo);
  const fyStartMonth = Number(fy?.start.slice(5, 7) ?? 1);
  const country = String(fyo.singles.SystemSettings?.countryCode ?? '');
  const currency = companyCurrency(fyo);
  const places = getCurrencyMinorUnit(currency)?.decimals ?? 2;
  const quoted: Unknown[] = [];
  const limits: Unknown[] = [];
  const chart = (
    (await fyo.db.getAllRaw('Account', {
      fields: [
        'name',
        'rootType',
        'accountType',
        'accountNumber',
        'isGroup',
        'currency',
      ],
    })) as Record<string, unknown>[]
  ).map(
    (r): ChartRow => ({
      name: String(r.name),
      rootType: String(r.rootType),
      accountType: (r.accountType as string) || null,
      accountNumber: (r.accountNumber as string) || null,
      isGroup: !!r.isGroup,
      currency: (r.currency as string) || null,
    })
  );
  const has = (id: string) => b.lines.some((l) => l.id === id);
  const ok = (id: string) => has(id) && b.get(id).status === 'available';
  const val = (id: string) => String((b.get(id) as SourceLine).value);

  /** A source line, or the line already read (shared by several sets). */
  const source = (
    id: string,
    label: Words,
    tool: ReadTool,
    input: Record<string, unknown>,
    answer: Answer,
    path: string,
    words: (v: unknown) => Words,
    detail?: { path: string; fields: string[] }
  ) =>
    has(id)
      ? b.get(id)
      : b.source(id, label, tool, input, answer, path, words, detail);
  const derived = (...a: Parameters<PackBuilder['derived']>) =>
    has(a[0]) ? b.get(a[0]) : b.derived(...a);

  /* Current and quick ------------------------------------------------- */
  const bsIn = { date: testDate };
  const bs = await b.read(getBalanceSheetTool, bsIn);
  const kpisIn = { asOf: testDate, months: 1 };
  const kpis = await b.read(getFinanceKpisTool, kpisIn);
  const wc = kpis.ok
    ? (atPath(kpis.answer, 'workingCapital') as {
        method?: string;
        reason?: string;
        value: string | null;
        currentAssets?: { accounts?: { account: string }[] };
      })
    : null;
  const wcRefused = (id: string, label: Words) =>
    has(id)
      ? b.get(id)
      : b.unavailable(id, 'REFUSED', label, {
          code: String(wc?.reason),
          source: {
            tool: getFinanceKpisTool.name,
            input: kpisIn,
            path: 'workingCapital.reason',
          },
        });
  const caLabel = w('Current assets', 'Tài sản ngắn hạn');
  const clLabel = w('Current liabilities', 'Nợ ngắn hạn');
  const CA = `${p}current.assets`;
  const CL = `${p}current.liabilities`;
  if (kpis.ok && wc && wc.value === null && wc.reason) {
    wcRefused(CA, caLabel);
    wcRefused(CL, clLabel);
  } else {
    source(
      CA,
      caLabel,
      getFinanceKpisTool,
      kpisIn,
      kpis,
      'workingCapital.currentAssets.total',
      (v) => w(`Current assets: ${en(v)}`, `Tài sản ngắn hạn: ${vi(v)}`)
    );
    source(
      CL,
      clLabel,
      getFinanceKpisTool,
      kpisIn,
      kpis,
      'workingCapital.currentLiabilities.total',
      (v) => w(`Current liabilities: ${en(v)}`, `Nợ ngắn hạn: ${vi(v)}`)
    );
  }
  // Vietnam: the B01 the KPI read (its method), for line 140 and the note.
  const b01 = wc?.method?.startsWith('VN-') ? wc.method : null;
  const formIn = b01 ? { form: b01, asOf: testDate } : null;
  const form = formIn ? await b.read(getStatutoryFormTool, formIn) : null;
  const formLine = (code: string) => {
    if (!form?.ok) return -1;
    const lines = (atPath(form.answer, 'lines') as { code: string }[]) ?? [];
    return lines.findIndex((l) => l.code === code);
  };

  const INV = `${p}quick.inventories`;
  const invLabel = w('Inventories', 'Hàng tồn kho');
  if (formIn && form) {
    const k = formLine('140');
    if (k >= 0)
      source(
        INV,
        invLabel,
        getStatutoryFormTool,
        formIn,
        form,
        `lines[${k}].amounts.current`,
        (v) =>
          w(
            `Inventories (B01 line 140): ${en(v)}`,
            `Hàng tồn kho (mã số 140): ${vi(v)}`
          )
      );
    else if (!has(INV))
      b.unavailable(INV, form.ok ? 'UNKNOWN' : 'REFUSED', invLabel, {
        ...(form.ok
          ? { fact: `${String(b01)} has no line 140` }
          : {
              code: form.code,
              source: { tool: getStatutoryFormTool.name, input: formIn },
            }),
      });
  } else if (!has(INV) && ok(CA)) {
    // The Stock accounts among the current assets (types from the
    // balance sheet's asset rows).
    const assetRows = bs.ok
      ? (atPath(bs.answer, 'asset.accounts') as {
          account: string;
          accountType: string | null;
        }[]) ?? []
      : [];
    const stock = new Set(
      assetRows.filter((a) => a.accountType === 'Stock').map((a) => a.account)
    );
    const ids: string[] = [];
    (wc?.currentAssets?.accounts ?? []).forEach((a, k) => {
      if (!stock.has(a.account)) return;
      const id = `${p}quick.stock[${ids.length}]`;
      ids.push(id);
      b.source(
        id,
        w(a.account, a.account),
        getFinanceKpisTool,
        kpisIn,
        kpis,
        `workingCapital.currentAssets.accounts[${k}].balance`,
        (v) => w(`${a.account}: ${en(v)}`, `${a.account}: ${vi(v)}`),
        {
          path: `workingCapital.currentAssets.accounts[${k}]`,
          fields: ['account'],
        }
      );
    });
    b.derived(
      INV,
      invLabel,
      'sum',
      ids,
      w(
        'the current assets of type Stock',
        'các tài sản ngắn hạn loại hàng tồn kho'
      ),
      (v) => w(`Inventories: ${en(v)}`, `Hàng tồn kho: ${vi(v)}`)
    );
  }
  const QA = `${p}quick.assets`;
  if (!has(QA)) {
    if (ok(CA) && ok(INV))
      b.derived(
        QA,
        w('Quick assets', 'Tài sản thanh toán nhanh'),
        'difference',
        [CA, INV],
        w('current assets − inventories', 'tài sản ngắn hạn − hàng tồn kho'),
        (v) => w(`Quick assets: ${en(v)}`, `Tài sản thanh toán nhanh: ${vi(v)}`)
      );
    else
      b.unavailable(
        QA,
        'UNKNOWN',
        w('Quick assets', 'Tài sản thanh toán nhanh'),
        {
          kind: 'derived',
          fact: `input ${ok(CA) ? INV : CA} is unavailable`,
        }
      );
  }

  /* Debt to equity ------------------------------------------------------ */
  const TL = `${p}de.liabilities`;
  const TE = `${p}de.equity`;
  source(
    TL,
    w('Total liabilities', 'Tổng nợ phải trả'),
    getBalanceSheetTool,
    bsIn,
    bs,
    'totalLiability',
    (v) => w(`Total liabilities: ${en(v)}`, `Tổng nợ phải trả: ${vi(v)}`)
  );
  source(
    TE,
    w('Total equity', 'Vốn chủ sở hữu'),
    getBalanceSheetTool,
    bsIn,
    bs,
    'totalEquity',
    (v) => w(`Total equity: ${en(v)}`, `Vốn chủ sở hữu: ${vi(v)}`)
  );
  const bsRows = bs.ok
    ? (atPath(bs.answer, 'liability.accounts') as {
        account: string;
        isGroup: boolean;
        balance: string;
      }[]) ?? []
    : [];

  /* Cash -------------------------------------------------------------- */
  const fcIn = { asOf: testDate, horizon: '13weeks', timing: 'dueDate' };
  const fc = await b.read(getCashForecastTool, fcIn);
  const CASH = `${p}cash.atTest`;
  source(
    CASH,
    w('Cash at the test date', 'Tiền tại ngày kiểm tra'),
    getCashForecastTool,
    fcIn,
    fc,
    'openingCash',
    (v) =>
      w(
        `Cash at ${dateWords(testDate, 'en')}: ${en(v)}`,
        `Tiền tại ${dateWords(testDate, 'vi')}: ${vi(v)}`
      )
  );
  if (fc.ok && !quoted.length) {
    const xs = (atPath(fc.answer, 'cannotKnow') as unknown[]) ?? [];
    xs.forEach((text, i) =>
      quoted.push({
        from: 'source',
        source: {
          tool: getCashForecastTool.name,
          input: fcIn,
          path: `cannotKnow[${i}]`,
        },
        ...quotedNote(String(text)),
      })
    );
  }
  const cashAccounts = fc.ok
    ? (atPath(fc.answer, 'cashAccounts') as string[]) ?? []
    : [];

  /* The 12 months ------------------------------------------------------- */
  const windowFrom = monthStart(monthEndPlus(testDate, -11));
  const firstRow = (
    (await fyo.db.getAllRaw('AccountingLedgerEntry', {
      fields: ['date'],
      filters: { reverted: false },
      orderBy: 'date',
      order: 'asc',
      limit: 1,
    })) as { date: unknown }[]
  )[0];
  const booksStart = firstRow
    ? new Date(String(firstRow.date)).toISOString().slice(0, 10)
    : null;
  const from = booksStart && booksStart > windowFrom ? booksStart : windowFrom;
  const months =
    (Number(testDate.slice(0, 4)) - Number(from.slice(0, 4))) * 12 +
    (Number(testDate.slice(5, 7)) - Number(from.slice(5, 7))) +
    1;
  const plIn = { fromDate: from, toDate: testDate, periodicity: 'none' };
  const pl = await b.read(getProfitAndLossTool, plIn);
  const plRows = pl.ok
    ? (atPath(pl.answer, 'expense.accounts') as {
        account: string;
        isGroup: boolean;
      }[]) ?? []
    : [];
  const NP = `${p}dscr.netProfit`;
  source(
    NP,
    w('Net profit, the 12 months', 'Lợi nhuận sau thuế, 12 tháng'),
    getProfitAndLossTool,
    plIn,
    pl,
    'netProfit.total',
    (v) =>
      w(
        `Net profit, ${dateWords(from, 'en')}–${dateWords(
          testDate,
          'en'
        )}: ${en(v)}`,
        `Lợi nhuận sau thuế, ${dateWords(from, 'vi')}–${dateWords(
          testDate,
          'vi'
        )}: ${vi(v)}`
      )
  );
  const rows = await liveRowsUpTo(fyo, testDate);
  const inWindow = rows.filter((r) => r.date >= from);
  const docKey = (r: { referenceType: string; referenceName: string }) =>
    `${r.referenceType}\u0000${r.referenceName}`;
  const jeTypes = new Map(
    (
      (await fyo.db.getAllRaw('JournalEntry', {
        fields: ['name', 'entryType'],
      })) as { name: string; entryType: string }[]
    ).map((r) => [r.name, r.entryType])
  );

  /** One document's net (debit − credit) on accounts: a line per account. */
  const docNets = (
    pre: string,
    doc: { referenceType: string; referenceName: string },
    accounts: string[]
  ) =>
    accounts.map((account, k) => {
      const input = {
        fromDate: from,
        toDate: testDate,
        account,
        referenceType: doc.referenceType,
        referenceName: doc.referenceName,
      };
      const id = `${pre}[${k}]`;
      return { id, input, account };
    });

  /**
   * Per document, max(0, min(the first side, −the second side)).
   * `bothSides`: only documents touching both sides get lines; the rest
   * are 0 by definition (an empty side), so a default read over every
   * P&L account (Vietnam's 214) doesn't grow with the books. `said` ends
   * the total's sentence ("(default: 214)").
   */
  async function paired(
    pre: string,
    label: Words,
    first: Set<string>,
    second: Set<string>,
    formula: Words,
    leaveOut: (doc: {
      referenceType: string;
      referenceName: string;
    }) => string | null,
    opts: { bothSides?: boolean; said?: Words } = {}
  ) {
    const docs = new Map<
      string,
      { referenceType: string; referenceName: string; touched: Set<string> }
    >();
    for (const r of inWindow) {
      const k = docKey(r);
      if (!docs.has(k))
        docs.set(k, {
          referenceType: r.referenceType,
          referenceName: r.referenceName,
          touched: new Set(),
        });
      docs.get(k)!.touched.add(r.account);
    }
    const ids: string[] = [];
    const leftOut: LenderResult['leftOut'] = [];
    let n = 0;
    for (const d of docs.values()) {
      const a = [...d.touched].filter((x) => first.has(x)).sort();
      if (!a.length) continue;
      if (opts.bothSides && ![...d.touched].some((x) => second.has(x)))
        continue;
      const why = leaveOut(d);
      if (why) {
        leftOut.push({
          referenceType: d.referenceType,
          referenceName: d.referenceName,
          why,
        });
        continue;
      }
      const c = [...d.touched].filter((x) => second.has(x)).sort();
      const at = `${pre}[${n++}]`;
      const sideIds: string[][] = [];
      for (const [side, accts] of [
        ['a', a],
        ['b', c],
      ] as const) {
        const idsOf: string[] = [];
        for (const x of docNets(`${at}.${side}`, d, accts)) {
          const answer = await b.read(getGeneralLedgerTool, x.input);
          b.source(
            x.id,
            w(x.account, x.account),
            getGeneralLedgerTool,
            x.input,
            answer,
            'closingBalance',
            (v) =>
              w(
                `${d.referenceName}, ${x.account}: ${en(v)} (debit − credit)`,
                `${d.referenceName}, ${x.account}: ${vi(v)} (nợ − có)`
              )
          );
          idsOf.push(x.id);
        }
        b.derived(
          `${at}.${side}`,
          w(d.referenceName, d.referenceName),
          'sum',
          idsOf,
          w('debit − credit, these accounts', 'nợ − có, các tài khoản này'),
          (v) =>
            w(`${d.referenceName}: ${en(v)}`, `${d.referenceName}: ${vi(v)}`)
        );
        sideIds.push(idsOf);
      }
      b.derived(at, label, 'pairedMin', [`${at}.a`, `${at}.b`], formula, (v) =>
        w(
          `${d.referenceType} ${d.referenceName}: ${en(v)}`,
          `${d.referenceType} ${d.referenceName}: ${vi(v)}`
        )
      );
      ids.push(at);
    }
    b.derived(pre, label, 'sum', ids, formula, (v) =>
      w(
        `${label.en}: ${en(v)}${opts.said?.en ?? ''}`,
        `${label.vi}: ${vi(v)}${opts.said?.vi ?? ''}`
      )
    );
    return { ids, leftOut };
  }

  /** The P&L amount of a list's leaves: a line per leaf with an amount. */
  function plAmount(id: string, label: Words, leaves: string[], how: Words) {
    if (has(id)) return b.get(id);
    const ids: string[] = [];
    leaves.forEach((leaf) => {
      const k = plRows.findIndex((r) => r.account === leaf && !r.isGroup);
      if (k < 0) return;
      const lid = `${id}[${ids.length}]`;
      ids.push(lid);
      b.source(
        lid,
        w(leaf, leaf),
        getProfitAndLossTool,
        plIn,
        pl,
        `expense.accounts[${k}].total`,
        (v) => w(`${leaf}: ${en(v)}`, `${leaf}: ${vi(v)}`),
        { path: `expense.accounts[${k}]`, fields: ['account'] }
      );
    });
    return b.derived(id, label, 'sum', ids, how, (v) =>
      w(
        `${label.en}: ${en(v)} (${how.en})`,
        `${label.vi}: ${vi(v)} (${how.vi})`
      )
    );
  }
  const leavesOf = (pred: (a: ChartRow) => boolean) =>
    chart.filter((a) => !a.isGroup && pred(a)).map((a) => a.name);

  /* Company measures (shown whether a covenant or not) ---------------- */
  const measure = (
    id: string,
    op: 'ratio',
    ins: [string, string],
    label: Words,
    f: Words,
    zero: string
  ) => {
    if (has(id)) return id;
    if (!ok(ins[0]) || !ok(ins[1]))
      b.unavailable(id, 'UNKNOWN', label, {
        kind: 'derived',
        fact: `input ${ok(ins[0]) ? ins[1] : ins[0]} is unavailable`,
      });
    else if (compareExact(val(ins[1]), '0') <= 0)
      b.unavailable(id, 'UNKNOWN', label, { kind: 'derived', fact: zero });
    else
      b.derived(id, label, op, ins, f, (v) =>
        w(`${label.en}: ${v}`, `${label.vi}: ${ratioWords(v, 'vi')}`)
      );
    return id;
  };
  const measures = [
    measure(
      `${p}current.ratio`,
      'ratio',
      [CA, CL],
      MEASURE_WORDS.currentRatio,
      w(
        'current assets ÷ current liabilities',
        'tài sản ngắn hạn ÷ nợ ngắn hạn'
      ),
      'no current liabilities'
    ),
    measure(
      `${p}quick.ratio`,
      'ratio',
      [QA, CL],
      MEASURE_WORDS.quickRatio,
      w(
        'quick assets ÷ current liabilities',
        'tài sản thanh toán nhanh ÷ nợ ngắn hạn'
      ),
      'no current liabilities'
    ),
    measure(
      `${p}de.ratio`,
      'ratio',
      [TL, TE],
      MEASURE_WORDS.debtToEquity,
      w(
        'total liabilities ÷ total equity',
        'tổng nợ phải trả ÷ vốn chủ sở hữu'
      ),
      'equity is zero or negative'
    ),
    CASH,
  ];

  /* Each lender --------------------------------------------------------- */
  const lenders: LenderResult[] = [];
  for (const { index: I, set, only } of sets) {
    const tested = (j: number) => !only || only.includes(j);
    const s = `${p}sets[${I}]`;
    const L = set.leaves;
    const loans = L.loanAccounts ?? [];
    const lenderLeftOut: LenderResult['leftOut'] = [];
    const usedLeaves: Record<string, string[]> = { loanAccounts: loans };

    // Borrowings (debt to equity on loans): the loan leaves' balances.
    const BOR = `${s}.de.borrowings`;
    if (set.covenants.some((c) => c.basis === 'borrowings')) {
      const ids: string[] = [];
      loans.forEach((leaf) => {
        const k = bsRows.findIndex((r) => r.account === leaf && !r.isGroup);
        if (k < 0) return;
        const id = `${BOR}[${ids.length}]`;
        ids.push(id);
        b.source(
          id,
          w(leaf, leaf),
          getBalanceSheetTool,
          bsIn,
          bs,
          `liability.accounts[${k}].balance`,
          (v) => w(`${leaf}: ${en(v)}`, `${leaf}: ${vi(v)}`),
          { path: `liability.accounts[${k}]`, fields: ['account'] }
        );
      });
      b.derived(
        BOR,
        w('Borrowings', 'Các khoản vay'),
        'sum',
        ids,
        w('the loan accounts’ balances', 'số dư các tài khoản vay'),
        (v) => w(`Borrowings: ${en(v)}`, `Các khoản vay: ${vi(v)}`)
      );
    }

    // DSCR: EBITDA and debt service over the 12 months.
    let dscr: string | null = null;
    let projected: string | null = null;
    const dscrWanted = set.covenants.some((c) => c.measure === 'dscr');
    if (dscrWanted) {
      const D = `${s}.dscr`;
      const interestLeaves = L.interestAccounts ?? [];
      usedLeaves.interestAccounts = interestLeaves;
      plAmount(
        `${D}.interest`,
        w('Interest expensed', 'Chi phí lãi vay'),
        interestLeaves,
        w('named accounts', 'tài khoản đã chọn')
      );
      // Income tax: named, else the defaults; none found: not known.
      const vn = country === 'vn';
      const taxNamed = set.incomeTaxAccounts !== null;
      const taxLeaves = taxNamed
        ? L.incomeTaxAccounts ?? []
        : vn
        ? leavesOf(
            (a) =>
              a.rootType === 'Expense' && !!a.accountNumber?.startsWith('821')
          )
        : leavesOf((a) => a.rootType === 'Expense' && a.accountType === 'Tax');
      usedLeaves.incomeTaxAccounts = taxLeaves;
      const TAX = `${D}.incomeTax`;
      if (!taxNamed && !taxLeaves.length)
        b.unavailable(TAX, 'UNKNOWN', w('Income tax', 'Thuế thu nhập'), {
          kind: 'derived',
          fact: 'name your income tax accounts',
        });
      else
        plAmount(
          TAX,
          w('Income tax', 'Thuế thu nhập'),
          taxLeaves,
          taxNamed
            ? w('named accounts', 'tài khoản đã chọn')
            : vn
            ? w('default: 821', 'mặc định: 821')
            : w('default: type Tax', 'mặc định: loại Thuế')
        );
      // Depreciation: named, else type Depreciation, else (Vietnam) 214.
      const DEP = `${D}.depreciation`;
      const depNamed = set.depreciationAccounts !== null;
      const depLabel = w('Depreciation', 'Khấu hao');
      if (depNamed) {
        usedLeaves.depreciationAccounts = L.depreciationAccounts ?? [];
        plAmount(
          DEP,
          depLabel,
          L.depreciationAccounts ?? [],
          w('named accounts', 'tài khoản đã chọn')
        );
      } else if (!vn) {
        const typed = leavesOf(
          (a) => a.rootType === 'Expense' && a.accountType === 'Depreciation'
        );
        usedLeaves.depreciationAccounts = typed;
        if (typed.length)
          plAmount(
            DEP,
            depLabel,
            typed,
            w('default: type Depreciation', 'mặc định: loại Khấu hao')
          );
        else
          b.unavailable(DEP, 'UNKNOWN', depLabel, {
            kind: 'derived',
            fact: 'name your depreciation accounts',
          });
      } else {
        const acc214 = leavesOf((a) => !!a.accountNumber?.startsWith('214'));
        usedLeaves.depreciationAccounts = acc214;
        if (!acc214.length)
          b.unavailable(DEP, 'UNKNOWN', depLabel, {
            kind: 'derived',
            fact: 'name your depreciation accounts',
          });
        else if (!has(DEP)) {
          const plLeaves = new Set(
            leavesOf((a) => a.rootType === 'Expense' || a.rootType === 'Income')
          );
          await paired(
            DEP,
            depLabel,
            plLeaves,
            new Set(acc214),
            w(
              'default: 214, per document max(0, min(net debit on income and expense accounts, net credit on 214))',
              'mặc định: 214, mỗi chứng từ max(0, min(nợ thuần trên tài khoản thu nhập và chi phí, có thuần trên 214))'
            ),
            () => null,
            {
              bothSides: true,
              said: w(' (default: 214)', ' (mặc định: 214)'),
            }
          );
        }
      }
      const AMO = `${D}.amortisation`;
      if (set.amortisationAccounts !== null) {
        usedLeaves.amortisationAccounts = L.amortisationAccounts ?? [];
        plAmount(
          AMO,
          w('Amortisation', 'Phân bổ'),
          L.amortisationAccounts ?? [],
          w('named accounts', 'tài khoản đã chọn')
        );
      }
      b.derived(
        `${D}.ebitda`,
        w('EBITDA', 'EBITDA'),
        'sum',
        [NP, `${D}.interest`, TAX, DEP, ...(has(AMO) ? [AMO] : [])],
        w(
          'net profit + interest + income tax + depreciation and amortisation',
          'lợi nhuận sau thuế + lãi vay + thuế thu nhập + khấu hao và phân bổ'
        ),
        (v) => w(`EBITDA: ${en(v)}`, `EBITDA: ${vi(v)}`)
      );
      // Principal repaid, per document.
      const repaid = await paired(
        `${D}.principal`,
        w('Principal repaid', 'Gốc vay đã trả'),
        new Set(loans),
        new Set(cashAccounts),
        w(
          'per document max(0, min(debit − credit on the loan accounts, credit − debit on the cash accounts)); Opening and Closing Entries left out',
          'mỗi chứng từ max(0, min(nợ − có trên tài khoản vay, có − nợ trên tài khoản tiền)); bỏ bút toán mở sổ và kết chuyển'
        ),
        (d) => {
          const t =
            d.referenceType === 'JournalEntry'
              ? jeTypes.get(d.referenceName)
              : null;
          return t === 'Opening Entry' || t === 'Closing Entry' ? t : null;
        }
      );
      lenderLeftOut.push(...repaid.leftOut);
      const DS = `${D}.debtService`;
      b.derived(
        DS,
        w('Debt service', 'Nghĩa vụ trả nợ'),
        'sum',
        [`${D}.principal`, `${D}.interest`],
        w(
          'principal repaid + interest expensed',
          'gốc đã trả + chi phí lãi vay'
        ),
        (v) => w(`Debt service: ${en(v)}`, `Nghĩa vụ trả nợ: ${vi(v)}`)
      );
      const ratioLabel = MEASURE_WORDS.dscr;
      if (!ok(`${D}.ebitda`) || !ok(DS))
        b.unavailable(`${D}.ratio`, 'UNKNOWN', ratioLabel, {
          kind: 'derived',
          fact: `input ${ok(DS) ? `${D}.ebitda` : DS} is unavailable`,
        });
      else if (compareExact(val(DS), '0') <= 0)
        b.unavailable(`${D}.ratio`, 'UNKNOWN', ratioLabel, {
          kind: 'derived',
          fact: 'no debt service in the 12 months',
        });
      else
        b.derived(
          `${D}.ratio`,
          ratioLabel,
          'ratio',
          [`${D}.ebitda`, DS],
          w('EBITDA ÷ debt service', 'EBITDA ÷ nghĩa vụ trả nợ'),
          (v) =>
            w(
              `DSCR, ${
                months < 12
                  ? `${months} months, not annualised`
                  : 'last 12 months'
              }: ${v}`,
              `DSCR, ${
                months < 12
                  ? `${months} tháng, chưa quy ra năm`
                  : '12 tháng qua'
              }: ${ratioWords(v, 'vi')}`
            )
        );
      dscr = `${D}.ratio`;
      // The next 12 months, from the owner's stated schedule.
      if (set.nextTwelveMonthsDebtService && ok(`${D}.ebitda`)) {
        const ST = `${D}.stated`;
        b.source(
          ST,
          w(
            'Stated debt service, next 12 months',
            'Nghĩa vụ trả nợ đã khai, 12 tháng tới'
          ),
          getCovenantsTool,
          {},
          covenantsAnswer,
          `sets[${I}].nextTwelveMonthsDebtService.amount`,
          (v) =>
            w(
              `Stated debt service, next 12 months: ${en(
                v
              )} (from your repayment schedule, not from the books)`,
              `Nghĩa vụ trả nợ đã khai, 12 tháng tới: ${vi(
                v
              )} (theo lịch trả nợ bạn khai, không lấy từ sổ sách)`
            )
        );
        b.derived(
          `${D}.projected`,
          w('DSCR, next 12 months (projected)', 'DSCR, 12 tháng tới (dự kiến)'),
          'ratio',
          [`${D}.ebitda`, ST],
          w(
            'EBITDA ÷ the stated debt service',
            'EBITDA ÷ nghĩa vụ trả nợ đã khai'
          ),
          (v) =>
            w(
              `DSCR, next 12 months (projected: from your stated repayment schedule, not from the books): ${v}`,
              `DSCR, 12 tháng tới (dự kiến: theo lịch trả nợ bạn khai, không lấy từ sổ sách): ${ratioWords(
                v,
                'vi'
              )}`
            )
        );
        projected = `${D}.projected`;
      }
    }

    // The covenants.
    const tests: CovenantTest[] = [];
    const breachAhead: string[] = [];
    for (const [j, c] of set.covenants.entries()) {
      if (!tested(j)) continue;
      const T = `${s}.covenants[${j}].threshold`;
      const name = MEASURE_WORDS[c.measure];
      b.source(
        T,
        w(`${name.en}: the limit`, `${name.vi}: mức yêu cầu`),
        getCovenantsTool,
        {},
        covenantsAnswer,
        `sets[${I}].covenants[${j}].threshold`,
        (v) =>
          w(
            `${set.lender}: ${name.en} ${
              c.comparator === '>=' ? 'at least' : 'at most'
            } ${c.measure === 'minimumCash' ? en(v) : String(v)}`,
            `${set.lender}: ${name.vi} ${
              c.comparator === '>=' ? 'ít nhất' : 'tối đa'
            } ${
              c.measure === 'minimumCash' ? vi(v) : ratioWords(String(v), 'vi')
            }`
          ),
        { path: `sets[${I}]`, fields: ['lender', 'actionId', 'savedOn'] }
      );
      tests.push(
        testOne(c, j, T, name, {
          b,
          s,
          p,
          testDate,
          fyStartMonth,
          places,
          months,
          dscr,
          borrowings: BOR,
        })
      );
      // Minimum cash: the first week ahead below it.
      if (c.measure === 'minimumCash' && opts.ahead)
        breachAhead.push(
          ...aheadLines(
            b,
            `${s}.covenants[${j}].ahead`,
            T,
            c.threshold,
            fc,
            fcIn
          )
        );
    }
    lenders.push({
      lender: set.lender,
      actionId: set.actionId,
      savedOn: set.savedOn,
      covenants: tests,
      dscr,
      projectedDscr: projected,
      breachAhead,
      leaves: usedLeaves,
      leftOut: lenderLeftOut,
      months,
    });
    // Foreign-currency loans: at the books' rates (7.11).
    const foreign = loans.filter((l) => {
      const a = chart.find((x) => x.name === l);
      return a?.currency && a.currency !== currency;
    });
    if (foreign.length)
      limits.push({
        from: 'pack',
        sentence: w(
          `${set.lender}: ${foreign.join(', ')} ${
            foreign.length === 1 ? 'is' : 'are'
          } in another currency, at the books' rates.`,
          `${set.lender}: ${foreign.join(
            ', '
          )} bằng ngoại tệ, theo tỷ giá trên sổ.`
        ),
      });
  }

  /* Vietnam: long-term loans counted as current (the note, line 321/416). */
  if (formIn && form?.ok) {
    const code = b01 === 'VN-B01b-DNN' ? '416' : '321';
    const k = formLine(code);
    if (k >= 0 && !has(`${p}vn.currentLoans`)) {
      b.source(
        `${p}vn.currentLoans`,
        w(`B01 line ${code}`, `Mã số ${code}`),
        getStatutoryFormTool,
        formIn,
        form,
        `lines[${k}].amounts.current`,
        (v) =>
          w(
            `Line ${code} holds ${en(
              v
            )} of loans, long-term ones (341) included: a long-term loan counts as current here.`,
            `Mã số ${code} gồm ${vi(
              v
            )} khoản vay, kể cả khoản vay dài hạn (341): khoản vay dài hạn được tính vào nợ ngắn hạn ở đây.`
          )
      );
      limits.push({
        from: 'pack',
        lines: [`${p}vn.currentLoans`],
        sentence: (b.get(`${p}vn.currentLoans`) as SourceLine).sentence,
      });
    }
  }

  /* The pack's fixed notes (4.5, 6.3). ------------------------------- */
  const note = (en2: string, vi2: string) =>
    limits.push({ from: 'pack', sentence: w(en2, vi2) });
  note(
    'Prepaid expenses are counted in quick assets.',
    'Chi phí trả trước được tính trong tài sản thanh toán nhanh.'
  );
  if (lenders.some((l) => l.dscr))
    note(
      'The SBA-style adjustments (owner’s draws, one-off items, capital spending) are not made to EBITDA; interest is the amount expensed.',
      'EBITDA chưa điều chỉnh theo kiểu SBA (rút vốn của chủ, khoản bất thường, chi đầu tư); lãi vay là số đã ghi chi phí.'
    );
  if (
    sets.some(({ set }) =>
      set.covenants.some(
        (c) => c.measure !== 'minimumCash' && c.measure !== 'dscr'
      )
    )
  )
    note(
      'Ratio covenants (current, quick, debt to equity) can’t be projected: the forecast holds cash only.',
      'Không dự báo được các cam kết hệ số (thanh toán ngắn hạn, nhanh, nợ/vốn): dự báo chỉ có tiền.'
    );
  note('The books are unaudited.', 'Sổ sách chưa được kiểm toán.');

  /* #243: capital or reserves kept under Liabilities (lead, Q2). ------- */
  // Capital or reserves by name, the account's or a group's above it
  // (Singapore: Liabilities > Capital Account > Shareholder Funds). Not
  // "quỹ": 353's welfare fund is a liability under the Circulars. A name
  // that also says loan, lease, borrowing, provision or warranty is a real
  // liability ("Working Capital Loan", "Capital lease obligation",
  // "Reserve for warranties"), and stops the walk up the chain.
  const CAPITAL = /capital|reserve|shareholder|vốn/i;
  const NOT_CAPITAL =
    /loan|lease|borrow|provision|warrant|\bvay\b|thuê|dự phòng|bảo hành/i;
  const parentOf = new Map(
    (bs.ok
      ? (atPath(bs.answer, 'liability.accounts') as {
          account: string;
          parentAccount: string | null;
        }[]) ?? []
      : []
    ).map((r) => [r.account, r.parentAccount])
  );
  const capitalLike = (name: string) => {
    for (let at: string | null | undefined = name, n = 0; at && n < 20; n++) {
      if (NOT_CAPITAL.test(at)) return false;
      if (CAPITAL.test(at)) return true;
      at = parentOf.get(at);
    }
    return false;
  };
  const capitalIds: string[] = [];
  bsRows.forEach((r, k) => {
    if (r.isGroup || !capitalLike(r.account)) return;
    if (compareExact(r.balance, '0') === 0) return;
    const id = `${p}de.capitalAsLiability[${capitalIds.length}]`;
    if (has(id)) return;
    capitalIds.push(id);
    b.source(
      id,
      w(r.account, r.account),
      getBalanceSheetTool,
      bsIn,
      bs,
      `liability.accounts[${k}].balance`,
      (v) => w(`${r.account}: ${en(v)}`, `${r.account}: ${vi(v)}`),
      { path: `liability.accounts[${k}]`, fields: ['account'] }
    );
  });
  if (capitalIds.length) {
    const names = capitalIds.map((id) =>
      String((b.get(id) as SourceLine).detail?.account)
    );
    limits.push({
      from: 'pack',
      lines: capitalIds,
      sentence: w(
        `Your chart keeps ${names.join(
          ', '
        )} under Liabilities, so debt to equity counts ${
          names.length === 1 ? 'it' : 'them'
        } as debt, not equity. A journal entry to an equity account moves ${
          names.length === 1 ? 'it' : 'them'
        }.`,
        `Hệ thống tài khoản của bạn để ${names.join(
          ', '
        )} trong Nợ phải trả, nên hệ số nợ/vốn chủ sở hữu tính chúng là nợ, không phải vốn. Một bút toán chuyển sang tài khoản vốn chủ sở hữu sẽ chuyển chúng.`
      ),
    });
  }

  // Issue 243 piece 2: equity kept under Assets (Guatemala's Patrimonio,
  // typed Asset in companies set up before): debt to equity leaves it out
  // of equity. The narrow rule (agent-tools/equityOutsideEquity.ts), not
  // the one above: "Reserve bank accounts" and "Capital Equipments" are
  // assets.
  const assetChain = new Map(
    (bs.ok
      ? (atPath(bs.answer, 'asset.accounts') as {
          account: string;
          parentAccount: string | null;
        }[]) ?? []
      : []
    ).map((r) => [
      r.account,
      { name: r.account, parentAccount: r.parentAccount },
    ])
  );
  const assetRowsDe = bs.ok
    ? (atPath(bs.answer, 'asset.accounts') as {
        account: string;
        isGroup: boolean;
        balance: string;
      }[]) ?? []
    : [];
  const assetIds: string[] = [];
  assetRowsDe.forEach((r, k) => {
    if (r.isGroup || !equityByName(r.account, assetChain)) return;
    if (compareExact(r.balance, '0') === 0) return;
    const id = `${p}de.equityAsAsset[${assetIds.length}]`;
    if (has(id)) return;
    assetIds.push(id);
    b.source(
      id,
      w(r.account, r.account),
      getBalanceSheetTool,
      bsIn,
      bs,
      `asset.accounts[${k}].balance`,
      (v) => w(`${r.account}: ${en(v)}`, `${r.account}: ${vi(v)}`),
      { path: `asset.accounts[${k}]`, fields: ['account'] }
    );
  });
  if (assetIds.length) {
    const names = assetIds.map((id) =>
      String((b.get(id) as SourceLine).detail?.account)
    );
    const them = names.length === 1 ? 'it' : 'them';
    limits.push({
      from: 'pack',
      lines: assetIds,
      sentence: w(
        `Your chart keeps ${names.join(
          ', '
        )} under Assets, so debt to equity leaves ${them} out of equity. A journal entry to an equity account moves ${them}.`,
        `Hệ thống tài khoản của bạn để ${names.join(
          ', '
        )} trong Tài sản, nên hệ số nợ/vốn chủ sở hữu không tính chúng vào vốn. Một bút toán chuyển sang tài khoản vốn chủ sở hữu sẽ chuyển chúng.`
      ),
    });
  }

  return {
    measures,
    lenders,
    quoted,
    limits,
    country,
    b01,
    window: { fromDate: from, toDate: testDate, months },
    inputs: { kpisIn, bsIn, plIn, fcIn, formIn },
  };
}

/* ------------------------------------------------------------------ */
/* One covenant                                                        */
/* ------------------------------------------------------------------ */

function testOne(
  c: SetRead['covenants'][number],
  j: number,
  T: string,
  name: Words,
  x: {
    b: PackBuilder;
    s: string;
    p: string;
    testDate: string;
    fyStartMonth: number;
    places: number;
    months: number;
    dscr: string | null;
    borrowings: string;
  }
): CovenantTest {
  const { b, s, p } = x;
  const has = (id: string) => b.lines.some((l) => l.id === id);
  const ok = (id: string) => has(id) && b.get(id).status === 'available';
  const val = (id: string) => String((b.get(id) as SourceLine).value);
  const due = isTestDate(c.testFrequency, x.testDate, x.fyStartMonth);
  const nextTest = due
    ? null
    : nextTestDate(c.testFrequency, x.testDate, x.fyStartMonth);
  const C = `${s}.covenants[${j}]`;
  const cmpWords = (lang: 'en' | 'vi') =>
    c.comparator === '>='
      ? lang === 'en'
        ? 'at least'
        : 'ít nhất'
      : lang === 'en'
      ? 'at most'
      : 'tối đa';

  // The measure's amount (numerator), its base (denominator) and value line.
  let num: string;
  let den: string | null;
  let value: string;
  switch (c.measure) {
    case 'currentRatio':
      [num, den, value] = [
        `${p}current.assets`,
        `${p}current.liabilities`,
        `${p}current.ratio`,
      ];
      break;
    case 'quickRatio':
      [num, den, value] = [
        `${p}quick.assets`,
        `${p}current.liabilities`,
        `${p}quick.ratio`,
      ];
      break;
    case 'debtToEquity':
      num = c.basis === 'borrowings' ? x.borrowings : `${p}de.liabilities`;
      den = `${p}de.equity`;
      value = c.basis === 'borrowings' ? `${C}.ratio` : `${p}de.ratio`;
      break;
    case 'dscr':
      num = `${s}.dscr.ebitda`;
      den = `${s}.dscr.debtService`;
      value = `${s}.dscr.ratio`;
      break;
    default:
      num = `${p}cash.atTest`;
      den = null;
      value = num;
  }
  // Borrowings ÷ equity, this set's own ratio.
  if (value === `${C}.ratio` && !has(value)) {
    if (ok(num) && ok(den!) && compareExact(val(den!), '0') > 0)
      b.derived(
        value,
        w('Borrowings to equity', 'Vay/vốn chủ sở hữu'),
        'ratio',
        [num, den!],
        w('borrowings ÷ total equity', 'các khoản vay ÷ vốn chủ sở hữu'),
        (v) =>
          w(
            `Borrowings to equity: ${v}`,
            `Vay/vốn chủ sở hữu: ${ratioWords(v, 'vi')}`
          )
      );
    else
      b.unavailable(
        value,
        'UNKNOWN',
        w('Borrowings to equity', 'Vay/vốn chủ sở hữu'),
        {
          kind: 'derived',
          fact: ok(den!)
            ? 'equity is zero or negative'
            : `input ${String(den)} is unavailable`,
        }
      );
  }
  const valueOk = ok(value);
  const exact = valueOk && den ? val(value) : null;
  const shown2 = exact ? exactQuotient(exact, '1', 2) : null;

  // Why the status can't be told.
  let unknownBecause: Words | undefined;
  if (!valueOk) {
    // The first missing line down the chain ("input X is unavailable"),
    // said by its own sentence: a refusal, a missing default, a 0 divisor.
    let at = b.get(value);
    for (let hops = 0; hops < 20 && at.status === 'unavailable'; hops++) {
      const next = /^input (.+) is unavailable$/.exec(at.fact ?? '')?.[1];
      if (!next || !has(next)) break;
      at = b.get(next);
    }
    unknownBecause = at.sentence;
  } else if (c.measure === 'dscr' && x.months < 12)
    unknownBecause = w(
      `the books hold ${x.months} months, not 12`,
      `sổ sách mới có ${x.months} tháng, chưa đủ 12`
    );

  const describe = (lang: 'en' | 'vi', status: string) => {
    const shown =
      c.measure === 'minimumCash'
        ? lang === 'en'
          ? en(val(value))
          : vi(val(value))
        : exact
        ? ratioWords(shownOf(), lang)
        : '';
    const limit =
      c.measure === 'minimumCash'
        ? lang === 'en'
          ? en(c.threshold)
          : vi(c.threshold)
        : ratioWords(c.threshold, lang);
    const nm = lang === 'en' ? name.en : name.vi;
    return `${nm}: ${shown}, ${
      lang === 'en' ? 'required' : 'yêu cầu'
    } ${cmpWords(lang)} ${limit}: ${status}`;
  };
  // When the 2-place display would hide the side, 6 places are shown.
  let sixPlaces = false;
  const shownOf = () => (sixPlaces ? (exact as string) : (shown2 as string));

  if (!due) {
    const st = (lang: 'en' | 'vi') =>
      lang === 'en'
        ? `not a test date; next test ${dateWords(nextTest!, 'en')}`
        : `chưa đến ngày kiểm tra; lần tới ${dateWords(nextTest!, 'vi')}`;
    return {
      measure: c.measure,
      comparator: c.comparator,
      ...(c.basis ? { basis: c.basis } : {}),
      testFrequency: c.testFrequency,
      threshold: T,
      due,
      nextTest,
      status: null,
      compares: null,
      value: valueOk ? value : null,
      exact,
      shown:
        c.measure === 'minimumCash' ? (valueOk ? val(value) : null) : shown2,
      headroom: null,
      sentence: valueOk
        ? w(describe('en', st('en')), describe('vi', st('vi')))
        : w(`${name.en}: ${st('en')}`, `${name.vi}: ${st('vi')}`),
    };
  }
  if (unknownBecause) {
    return {
      measure: c.measure,
      comparator: c.comparator,
      ...(c.basis ? { basis: c.basis } : {}),
      testFrequency: c.testFrequency,
      threshold: T,
      due,
      nextTest,
      status: 'unknown',
      compares: null,
      value: valueOk ? value : null,
      exact,
      shown: shown2,
      headroom: null,
      unknownBecause,
      sentence: w(
        `${name.en}: not known (${unknownBecause.en})`,
        `${name.vi}: chưa biết (${unknownBecause.vi})`
      ),
    };
  }

  // What the measure needs: the threshold × the base (cash: the threshold).
  const REQ = den ? `${C}.required` : T;
  if (den)
    b.derived(
      REQ,
      w(`${name.en}: what it needs`, `${name.vi}: mức cần`),
      'product',
      [T, den],
      w('the limit × the base', 'mức yêu cầu × cơ sở tính'),
      (v) => w(`${name.en} needs ${en(v)}`, `${name.vi} cần ${vi(v)}`)
    );
  const cmp = compareExact(val(num), val(REQ));
  const met = c.comparator === '>=' ? cmp >= 0 : cmp <= 0;
  // 2 places hiding the side (2.00 against ≤ 2.00, breached): show 6.
  if (shown2) {
    const s2 = compareExact(shown2, c.threshold);
    const looks = c.comparator === '>=' ? s2 >= 0 : s2 <= 0;
    sixPlaces = looks !== met;
  }

  // Headroom (or the shortfall), in the figure an owner can act on.
  const amounts: string[] = [];
  const H = `${C}.headroom`;
  const place = x.places;
  const fall = (
    id: string,
    ins: [string, string],
    [room, short]: [Words, Words],
    f: Words
  ) => {
    b.derived(id, room, 'difference', ins, f, (v) =>
      compareExact(v, '0') >= 0
        ? w(`${room.en} ${en(v)}`, `${room.vi} ${vi(v)}`)
        : w(
            `${short.en} ${en(v.replace('-', ''))}`,
            `${short.vi} ${vi(v.replace('-', ''))}`
          )
    );
    amounts.push(id);
  };
  const cap = (id: string, ins: [string, string]) =>
    b.derived(
      id,
      w('What the limit allows', 'Mức giới hạn cho phép'),
      'quotient',
      ins,
      w('the amount ÷ the limit', 'số tiền ÷ mức yêu cầu'),
      (v) => w(en(v), vi(v)),
      place
    );
  if (c.measure === 'minimumCash')
    fall(
      `${H}.cash`,
      [num, T],
      HEADROOM_WORDS.numFall('minimumCash'),
      w('cash − the minimum', 'tiền − mức tối thiểu')
    );
  else if (c.comparator === '>=') {
    // Current and quick: what current liabilities could rise by first,
    // then what the assets could fall by (6.3).
    if (c.measure === 'currentRatio' || c.measure === 'quickRatio') {
      cap(`${H}.cap`, [num, T]);
      fall(
        `${H}.denominator`,
        [`${H}.cap`, den!],
        HEADROOM_WORDS.denRise,
        w('the amount ÷ the limit − the base', 'số tiền ÷ mức yêu cầu − cơ sở')
      );
    }
    fall(
      `${H}.numerator`,
      [num, REQ],
      HEADROOM_WORDS.numFall(c.measure),
      w('the amount − the limit × the base', 'số tiền − mức yêu cầu × cơ sở')
    );
  } else if (c.measure === 'debtToEquity') {
    cap(`${H}.cap`, [num, T]);
    fall(
      `${H}.denominator`,
      [den!, `${H}.cap`],
      HEADROOM_WORDS.denFall,
      w('equity − the debt ÷ the limit', 'vốn − nợ ÷ mức yêu cầu')
    );
  } else
    fall(
      `${H}.numerator`,
      [REQ, num],
      HEADROOM_WORDS.numRise,
      w('the limit × the base − the amount', 'mức yêu cầu × cơ sở − số tiền')
    );
  // The percent, while met: (actual − t) ÷ actual for a minimum, (t −
  // actual) ÷ t for a maximum, on the amounts.
  let percent: string | null = null;
  if (met) {
    const top = amounts[amounts.length - 1];
    const base = c.comparator === '>=' ? num : REQ;
    if (c.measure === 'debtToEquity') {
      b.derived(
        `${H}.gap`,
        w('Limit less the measure', 'Mức yêu cầu trừ chỉ tiêu'),
        'difference',
        [REQ, num],
        w('the limit × equity − the debt', 'mức yêu cầu × vốn − nợ'),
        (v) => w(en(v), vi(v))
      );
    }
    const gap = c.measure === 'debtToEquity' ? `${H}.gap` : top;
    if (compareExact(val(base), '0') > 0) {
      b.derived(
        `${H}.percent`,
        w('Headroom', 'Khoảng an toàn'),
        'percent',
        [gap, base],
        c.comparator === '>='
          ? w('(actual − limit) ÷ actual', '(thực tế − mức yêu cầu) ÷ thực tế')
          : w(
              '(limit − actual) ÷ limit',
              '(mức yêu cầu − thực tế) ÷ mức yêu cầu'
            ),
        (v) => w(`headroom ${v}%`, `khoảng an toàn ${v.replace('.', ',')}%`)
      );
      percent = `${H}.percent`;
    }
  }
  const status = met ? 'met' : 'breached';
  const head = (lang: 'en' | 'vi') =>
    [
      ...(percent ? [(b.get(percent) as SourceLine).sentence[lang]] : []),
      ...amounts.map((id) => (b.get(id) as SourceLine).sentence[lang]),
    ].join('; ');
  return {
    measure: c.measure,
    comparator: c.comparator,
    ...(c.basis ? { basis: c.basis } : {}),
    testFrequency: c.testFrequency,
    threshold: T,
    due,
    nextTest,
    status,
    compares: [num, REQ],
    value,
    exact,
    shown: c.measure === 'minimumCash' ? val(value) : shownOf(),
    headroom: { percent, amounts },
    sentence: w(
      `${describe('en', met ? 'met' : 'not met')} (${en(
        val(num)
      )} ${compareWords(c.comparator, met, 'en')} ${en(val(REQ))}); ${head(
        'en'
      )}`,
      `${describe('vi', met ? 'đạt' : 'không đạt')} (${vi(
        val(num)
      )} ${compareWords(c.comparator, met, 'vi')} ${vi(val(REQ))}); ${head(
        'vi'
      )}`
    ),
  };
}

/**
 * The comparison in words, not ≥ or ≤ (round 3: the printed pack's Noto
 * Sans has no such glyphs, and the page says what the answer says).
 */
function compareWords(
  comparator: '>=' | '<=',
  met: boolean,
  lang: 'en' | 'vi'
): string {
  const at = comparator === '>=' ? (met ? 0 : 1) : met ? 2 : 3;
  return (
    lang === 'en'
      ? ['is at least', 'is below', 'is at most', 'is above']
      : ['không thấp hơn', 'thấp hơn', 'không cao hơn', 'cao hơn']
  )[at];
}

export type LenderEngine = Awaited<ReturnType<typeof lenderEngine>>;
export type { Line };

/* ------------------------------------------------------------------ */
/* The lender pack (get_lender_pack)                                   */
/* ------------------------------------------------------------------ */

export interface LenderPackArgs {
  testDate: string;
  lender?: string;
}

/** The sets get_covenants gives, as the engine reads them. */
export function setsOf(answer: Answer): SetRead[] {
  return answer.ok ? (atPath(answer.answer, 'sets') as SetRead[]) ?? [] : [];
}

export async function refuseWithoutYear(ctx: ToolContext, field: string) {
  if (!(await statedFiscalYear(ctx.fyo)))
    throw fieldError(
      field,
      'the company has no fiscal year set, so its books have no year to be read in; set it in the company settings first',
      'BUSINESS_RULE_VIOLATION',
      { sourceCode: 'NO_FISCAL_YEAR' }
    );
}

export async function lenderPack(ctx: ToolContext, args: LenderPackArgs) {
  const { fyo } = ctx;
  await refuseWithoutYear(ctx, 'testDate');
  const { testDate } = args;
  if (!isMonthEnd(testDate)) {
    const [y, m] = testDate.split('-').map(Number);
    throw fieldError(
      'testDate',
      `covenants are tested at a month end${
        y && m ? `: ${monthEnd(y, m)}, not ${testDate}` : ''
      }`,
      'BUSINESS_RULE_VIOLATION',
      { sourceCode: 'TEST_DATE_NOT_MONTH_END' }
    );
  }
  const b = new PackBuilder(ctx);
  const covenants = await b.read(getCovenantsTool, {});
  const all = setsOf(covenants);
  if (args.lender !== undefined && !all.some((x) => x.lender === args.lender))
    throw fieldError(
      'lender',
      `no covenants are saved for "${args.lender}"; get_covenants lists the lenders that have some`,
      'NOT_FOUND'
    );
  if (!covenants.ok)
    b.unavailable('covenants', 'REFUSED', w('Covenants', 'Cam kết'), {
      code: covenants.code,
      source: { tool: getCovenantsTool.name, input: {} },
    });
  const chosen = all
    .map((set, index) => ({ index, set }))
    .filter(
      ({ set }) => args.lender === undefined || set.lender === args.lender
    );
  const e = await lenderEngine(ctx, b, '', testDate, chosen, covenants);

  /* The statements ----------------------------------------------------- */
  const { bsIn, plIn } = e.inputs;
  const bs = await b.read(getBalanceSheetTool, bsIn);
  const pl = await b.read(getProfitAndLossTool, plIn);
  b.source(
    'statements.totalAsset',
    w('Total assets', 'Tổng tài sản'),
    getBalanceSheetTool,
    bsIn,
    bs,
    'totalAsset',
    (v) => w(`Total assets: ${en(v)}`, `Tổng tài sản: ${vi(v)}`)
  );
  b.source(
    'statements.income',
    w('Income, the 12 months', 'Thu nhập, 12 tháng'),
    getProfitAndLossTool,
    plIn,
    pl,
    'income.total.total',
    (v) => w(`Income: ${en(v)}`, `Thu nhập: ${vi(v)}`)
  );
  b.source(
    'statements.expense',
    w('Expense, the 12 months', 'Chi phí, 12 tháng'),
    getProfitAndLossTool,
    plIn,
    pl,
    'expense.total.total',
    (v) => w(`Expense: ${en(v)}`, `Chi phí: ${vi(v)}`)
  );
  const statements = [
    'statements.totalAsset',
    'de.liabilities',
    'de.equity',
    'statements.income',
    'statements.expense',
    'dscr.netProfit',
  ];

  /* Closed? ------------------------------------------------------------ */
  const closeIn = { fromDate: `${testDate.slice(0, 8)}01`, toDate: testDate };
  const close = await b.read(getPeriodCloseCheckTool, closeIn);
  b.source(
    'close.ready',
    w('The month closed', 'Tháng đã khóa sổ'),
    getPeriodCloseCheckTool,
    closeIn,
    close,
    'ready',
    (v) =>
      v === true
        ? w('The month is closed.', 'Tháng đã khóa sổ.')
        : w('The month is not closed.', 'Tháng chưa khóa sổ.')
  );
  b.unavailable(
    'close.controlsSignOff',
    'NOT_BUILT',
    w('The month’s controls review', 'Rà soát kiểm soát của tháng'),
    { issue: '#241 round 3' }
  );

  const unknowns: Unknown[] = [
    ...b.lines
      .filter((l) => l.status === 'unavailable')
      .map((l) => ({
        from: 'line' as const,
        line: l.id,
        sentence: l.sentence,
      })),
    ...e.quoted,
    ...e.limits,
    ...(b.get('close.ready').status === 'available'
      ? [
          {
            from: 'pack' as const,
            lines: ['close.ready'],
            sentence: b.get('close.ready').sentence,
          },
        ]
      : []),
  ];
  return {
    pack: 'lenderPack' as const,
    testDate,
    company: String(fyo.singles.AccountingSettings?.companyName ?? ''),
    currency: companyCurrency(fyo),
    country: e.country || null,
    basis: {
      window: e.window,
      sentence: w(
        `Balances at ${dateWords(testDate, 'en')}; the DSCR over ${dateWords(
          e.window.fromDate,
          'en'
        )}–${dateWords(testDate, 'en')}${
          e.window.months < 12
            ? ` (${e.window.months} months, not annualised)`
            : ''
        }. A status is decided on the amounts, never on a rounded ratio; limits are inclusive.`,
        `Số dư tại ${dateWords(testDate, 'vi')}; DSCR trong kỳ ${dateWords(
          e.window.fromDate,
          'vi'
        )}–${dateWords(testDate, 'vi')}${
          e.window.months < 12
            ? ` (${e.window.months} tháng, chưa quy ra năm)`
            : ''
        }. Kết quả đạt hay không được tính trên số tiền, không trên hệ số đã làm tròn; mức giới hạn tính cả bằng.`
      ),
    },
    measures: e.measures,
    lenders: e.lenders,
    statements,
    lines: b.lines,
    unknowns,
    readOnly:
      'Read-only: every figure is read from a tool at the test date; nothing is written, drafted or sent.',
  };
}

/**
 * Minimum cash breached ahead (4.5): the first 13-week forecast row whose
 * closing cash is below the threshold (line T), and the shortfall. No
 * lines when none is, or the forecast was refused (its line says so).
 */
export function aheadLines(
  b: PackBuilder,
  A: string,
  T: string,
  threshold: string,
  fc: Answer,
  fcIn: Record<string, unknown>
): string[] {
  if (!fc.ok) return [];
  const rows = (atPath(fc.answer, 'rows') as { closingCash: string }[]) ?? [];
  const k = rows.findIndex((r) => compareExact(r.closingCash, threshold) < 0);
  if (k < 0) return [];
  const row = b.source(
    A,
    w('Below the minimum ahead', 'Dưới mức tối thiểu sắp tới'),
    getCashForecastTool,
    fcIn,
    fc,
    `rows[${k}].closingCash`,
    (v) => w(`Week ${k + 1}: ${en(v)}`, `Tuần ${k + 1}: ${vi(v)}`),
    { path: `rows[${k}]`, fields: ['fromDate', 'toDate'] }
  ) as SourceLine;
  const d = row.detail ?? {};
  const span = (lang: 'en' | 'vi') =>
    `${dateWords(String(d.fromDate), lang, { year: false })}–${dateWords(
      String(d.toDate),
      lang
    )}`;
  b.derived(
    `${A}.shortfall`,
    w('Shortfall ahead', 'Số thiếu sắp tới'),
    'difference',
    [T, A],
    w(
      'the minimum − the week’s closing cash',
      'mức tối thiểu − tiền cuối tuần'
    ),
    (v) =>
      w(
        `Minimum cash breached ahead, first in week ${k + 1} (${span(
          'en'
        )}), at ${en(row.value)}: short by ${en(v)}`,
        `Tiền dưới mức tối thiểu sắp tới, lần đầu ở tuần ${k + 1} (${span(
          'vi'
        )}), còn ${vi(row.value)}: thiếu ${vi(v)}`
      )
  );
  return [A, `${A}.shortfall`];
}
