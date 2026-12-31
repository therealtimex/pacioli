/**
 * Issue 241 round 3 (spec 06, 4.4): the month-end board summary, read-only.
 *
 * Every figure is a line (lines.ts) read from a tool on master for one
 * month: the P&L (the month and the fiscal year to date), the budget in
 * force (get_budget_variance, ytd), the cash bridge (#239 r1), the changes
 * worth explaining (explain_change, #239 r2, each P&L group against the
 * month before), the key figures (get_finance_kpis, 3 months), the balance
 * sheet, the covenants tested at the month end (the lender engine), the
 * close check, and what is ahead (the tax calendar where it is built, the
 * 13-week forecast's lowest week). The headline is at most 5 sentences,
 * chosen by 4.4's rule. Nothing is written.
 */
import { statedFiscalYear } from 'models/fiscalYear';
import { companyCurrency } from '../helpers';
import { getBudgetVarianceTool } from '../tools/budgets';
import { getCovenantsTool } from '../tools/covenants';
import {
  explainChangeTool,
  getCashBridgeTool,
  getCashForecastTool,
  getFinanceKpisTool,
} from '../tools/finance';
import { getPeriodCloseCheckTool } from '../tools/periodClose';
import { getBalanceSheetTool, getProfitAndLossTool } from '../tools/statements';
import type { ReadTool, ToolContext } from '../types';
import {
  CovenantTest,
  lenderEngine,
  LenderResult,
  MEASURE_WORDS,
  monthEnd,
  refuseWithoutYear,
  setsOf,
  Unknown,
} from './lenderPack';
import {
  amountWords,
  Answer,
  atPath,
  compareExact,
  dateWords,
  PackBuilder,
  SourceLine,
  Words,
} from './lines';
import { notMetWords, quoteList, taxLines, weekLines } from './ownerBrief';
import { stepWords } from './stepWords';

export interface BoardSummaryArgs {
  month: string;
}

export interface Headline {
  /** 4.4's rule: 1 profit, 2 cash, 3 a change, 4 covenants, 5 the close. */
  rule: 1 | 2 | 3 | 4 | 5;
  lines: string[];
  sentence: Words;
}

const w = (en: string, vi: string): Words => ({ en, vi });
const en = (v: unknown) => amountWords(String(v), 'en');
const vi = (v: unknown) => amountWords(String(v), 'vi');
const abs = (v: unknown) => String(v).replace(/^-/, '');
const negative = (v: unknown) => String(v).startsWith('-');
/** A percent as said: a minus sign, and a decimal comma in Vietnamese. */
const pct = (v: unknown, lang: 'en' | 'vi') => {
  const t = `${negative(v) ? '−' : ''}${abs(v)}`;
  return lang === 'vi' ? t.replace('.', ',') : t;
};

/** Section 4's groups shown (the lead, r3); the rest are counted. */
export const CHANGES_SHOWN = 5;

const MONTH_NAMES = [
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

export function monthWords(month: string, lang: 'en' | 'vi'): string {
  const [y, m] = month.split('-').map(Number);
  return lang === 'vi' ? `tháng ${m}/${y}` : `${MONTH_NAMES[m - 1]} ${y}`;
}

/** "a profit of X" / "a loss of X", by the sign. */
function profitWords(v: unknown, lang: 'en' | 'vi'): string {
  const amount = lang === 'vi' ? vi(abs(v)) : en(abs(v));
  if (lang === 'vi') return negative(v) ? `lỗ ${amount}` : `lãi ${amount}`;
  return negative(v) ? `a loss of ${amount}` : `a profit of ${amount}`;
}

/** The first day of the fiscal year holding `month`. */
function yearStart(fyStart: string, month: string): string {
  const [y, m] = month.split('-').map(Number);
  const sm = Number(fyStart.slice(5, 7));
  const sd = fyStart.slice(8, 10);
  const year = m >= sm ? y : y - 1;
  return `${year}-${String(sm).padStart(2, '0')}-${sd}`;
}

export async function boardSummary(ctx: ToolContext, args: BoardSummaryArgs) {
  const { fyo } = ctx;
  await refuseWithoutYear(ctx, 'month');
  const { month } = args;
  const [y, m] = month.split('-').map(Number);
  const fromDate = `${month}-01`;
  const toDate = monthEnd(y, m);
  const fy = await statedFiscalYear(fyo);
  const ytdFrom = yearStart(fy?.start ?? `${y}-01-01`, month);
  const country = String(fyo.singles.SystemSettings?.countryCode ?? '');
  const b = new PackBuilder(ctx);
  const quoted: Unknown[] = [];
  const monthEn = monthWords(month, 'en');
  const monthVi = monthWords(month, 'vi');

  /**
   * A figure the source may leave null with its reason beside it: REFUSED
   * with that reason as its code (its path given), as the lender pack's
   * NO_CURRENT_GROUPS.
   */
  const orReason = (
    id: string,
    label: Words,
    tool: ReadTool,
    input: Record<string, unknown>,
    answer: Answer,
    path: string,
    reasonPath: string,
    words: (v: unknown, d?: Record<string, unknown>) => Words,
    detail?: { path: string; fields: string[] }
  ) => {
    if (answer.ok && atPath(answer.answer, path) === null) {
      const code = atPath(answer.answer, reasonPath);
      if (typeof code === 'string')
        return b.unavailable(id, 'REFUSED', label, {
          code,
          source: { tool: tool.name, input, path: reasonPath },
        });
      return b.unavailable(id, 'UNKNOWN', label, {
        fact: `${tool.name} gives no ${path}`,
      });
    }
    return b.source(id, label, tool, input, answer, path, words, detail);
  };

  /* 1. Results --------------------------------------------------------- */
  const results: string[] = [];
  const spans = [
    {
      key: 'month',
      input: { fromDate, toDate, periodicity: 'none' },
      words: w(monthEn, monthVi),
    },
    {
      key: 'ytd',
      input: { fromDate: ytdFrom, toDate, periodicity: 'none' },
      words: w('the year to date', 'lũy kế từ đầu năm'),
    },
  ] as const;
  for (const span of spans) {
    const pl = await b.read(getProfitAndLossTool, span.input);
    for (const [part, path, label] of [
      ['income', 'income.total.total', w('Income', 'Thu nhập')],
      ['expense', 'expense.total.total', w('Expense', 'Chi phí')],
      ['netProfit', 'netProfit.total', w('Net profit', 'Lợi nhuận')],
    ] as const) {
      const id = `results.${span.key}.${part}`;
      results.push(id);
      b.source(
        id,
        w(`${label.en}, ${span.words.en}`, `${label.vi}, ${span.words.vi}`),
        getProfitAndLossTool,
        span.input,
        pl,
        path,
        (v) =>
          part === 'netProfit'
            ? w(
                `${span.words.en}: ${profitWords(v, 'en')}`,
                `${span.words.vi}: ${profitWords(v, 'vi')}`
              )
            : w(
                `${label.en}, ${span.words.en}: ${en(v)}`,
                `${label.vi}, ${span.words.vi}: ${vi(v)}`
              )
      );
    }
  }

  /* 2. Against budget -------------------------------------------------- */
  const budgetIds: string[] = [];
  const bvIn = { fromPeriod: month, toPeriod: month, ytd: true };
  const bv = await b.read(getBudgetVarianceTool, bvIn);
  const budgetLabel = w('Against budget', 'So với ngân sách');
  if (bv.ok) {
    budgetIds.push('budget.version');
    b.source(
      'budget.version',
      w('The budget', 'Ngân sách'),
      getBudgetVarianceTool,
      bvIn,
      bv,
      'version.name',
      (v, d) =>
        w(
          `Against the budget “${String(v)}” (${String(d?.status)})`,
          `So với ngân sách “${String(v)}” (${String(d?.status)})`
        ),
      { path: 'version', fields: ['status'] }
    );
    const rows =
      (atPath(bv.answer, 'rows') as Record<string, unknown>[] | undefined) ??
      [];
    let n = 0;
    rows.forEach((r, k) => {
      if (r.level !== 0) return;
      if (r.rootType !== 'Income' && r.rootType !== 'Expense') return;
      const i = n++;
      const name = String(r.account);
      for (const [span, at, f, spanWords] of [
        [
          'month',
          `rows[${k}].total`,
          ['budget', 'actual', 'variance', 'percent', 'favourable'],
          w(monthEn, monthVi),
        ],
        [
          'ytd',
          `rows[${k}].periods[0]`,
          [
            'ytdBudget',
            'ytdActual',
            'ytdVariance',
            'ytdPercent',
            'ytdFavourable',
          ],
          w('the year to date', 'lũy kế từ đầu năm'),
        ],
      ] as const) {
        const [kb, ka, kv, kp, kf] = f;
        const id = `budget.${span}[${i}]`;
        for (const [part, key] of [
          ['budget', kb],
          ['actual', ka],
        ] as const) {
          budgetIds.push(`${id}.${part}`);
          b.source(
            `${id}.${part}`,
            w(
              `${name}, ${spanWords.en}: ${part}`,
              `${name}, ${spanWords.vi}: ${
                part === 'budget' ? 'ngân sách' : 'thực tế'
              }`
            ),
            getBudgetVarianceTool,
            bvIn,
            bv,
            `${at}.${key}`,
            (v) =>
              part === 'budget'
                ? w(
                    `${name}, ${spanWords.en}: budget ${en(v)}`,
                    `${name}, ${spanWords.vi}: ngân sách ${vi(v)}`
                  )
                : w(
                    `${name}, ${spanWords.en}: actual ${en(v)}`,
                    `${name}, ${spanWords.vi}: thực tế ${vi(v)}`
                  )
          );
        }
        budgetIds.push(`${id}.variance`);
        b.source(
          `${id}.variance`,
          w(
            `${name}, ${spanWords.en}: variance`,
            `${name}, ${spanWords.vi}: chênh lệch`
          ),
          getBudgetVarianceTool,
          bvIn,
          bv,
          `${at}.${kv}`,
          (v, d) => {
            const p = d?.[kp];
            const fav = d?.[kf];
            const side = (lang: 'en' | 'vi') =>
              fav === true
                ? lang === 'en'
                  ? ', favourable'
                  : ', thuận lợi'
                : fav === false
                ? lang === 'en'
                  ? ', unfavourable'
                  : ', bất lợi'
                : '';
            const pctWords = (lang: 'en' | 'vi') =>
              p === null || p === undefined
                ? ''
                : ` (${pct(p, lang)}%${side(lang)})`;
            return w(
              `${name}, ${spanWords.en}: ${en(
                d?.[ka]
              )} against a budget of ${en(d?.[kb])}: ${en(v)}${pctWords('en')}`,
              `${name}, ${spanWords.vi}: ${vi(d?.[ka])} so với ngân sách ${vi(
                d?.[kb]
              )}: ${vi(v)}${pctWords('vi')}`
            );
          },
          { path: at, fields: [kb, ka, kp, kf] }
        );
        budgetIds.push(`${id}.percent`);
        b.source(
          `${id}.percent`,
          w(
            `${name}, ${spanWords.en}: percent`,
            `${name}, ${spanWords.vi}: tỷ lệ`
          ),
          getBudgetVarianceTool,
          bvIn,
          bv,
          `${at}.${kp}`,
          (v, d) =>
            v === null
              ? w(
                  `${name}, ${spanWords.en}: no budget to compare with`,
                  `${name}, ${spanWords.vi}: không có ngân sách để so sánh`
                )
              : w(
                  `${name}, ${spanWords.en}: ${pct(v, 'en')}% (${
                    d?.[kf] === true
                      ? 'favourable'
                      : d?.[kf] === false
                      ? 'unfavourable'
                      : 'on budget'
                  })`,
                  `${name}, ${spanWords.vi}: ${pct(v, 'vi')}% (${
                    d?.[kf] === true
                      ? 'thuận lợi'
                      : d?.[kf] === false
                      ? 'bất lợi'
                      : 'đúng ngân sách'
                  })`
                ),
          { path: at, fields: [kf] }
        );
      }
    });
  } else {
    budgetIds.push('budget');
    b.unavailable('budget', 'REFUSED', budgetLabel, {
      code: bv.code,
      source: { tool: getBudgetVarianceTool.name, input: bvIn },
    });
  }

  /* 3. Why cash moved -------------------------------------------------- */
  const bridgeIds: string[] = [];
  const brIn = { fromDate, toDate };
  const br = await b.read(getCashBridgeTool, brIn);
  const bridgeSaid = (
    br.ok ? atPath(br.answer, 'sentence') : null
  ) as Words | null;
  bridgeIds.push('bridge.netChange');
  b.source(
    'bridge.netChange',
    w('Why cash moved', 'Vì sao tiền thay đổi'),
    getCashBridgeTool,
    brIn,
    br,
    'end.amount',
    () => w(String(bridgeSaid?.en), String(bridgeSaid?.vi))
  );
  if (br.ok) {
    b.source(
      'bridge.start',
      w('Net profit, the bridge’s start', 'Lợi nhuận, điểm bắt đầu'),
      getCashBridgeTool,
      brIn,
      br,
      'start.amount',
      (v) =>
        w(`Start: ${profitWords(v, 'en')}`, `Bắt đầu: ${profitWords(v, 'vi')}`)
    );
    bridgeIds.push('bridge.start');
    const steps = (atPath(br.answer, 'steps') as unknown[]) ?? [];
    steps.forEach((step, i) => {
      const id = `bridge.step[${i}]`;
      bridgeIds.push(id);
      // The step's own words, Vietnamese too (#241 follow-up).
      const st = step as { line?: unknown; label?: unknown };
      const label = stepWords(String(st.line ?? ''), String(st.label ?? ''));
      b.source(
        id,
        label,
        getCashBridgeTool,
        brIn,
        br,
        `steps[${i}].amount`,
        (v) => w(`${label.en}: ${en(v)}`, `${label.vi}: ${vi(v)}`),
        { path: `steps[${i}]`, fields: ['kind', 'line', 'label'] }
      );
    });
  }

  /* 4. Changes worth explaining ---------------------------------------- */
  const changeIds: string[] = [];
  const flagged: { id: string; size: string }[] = [];
  const plMonth = await b.read(getProfitAndLossTool, spans[0].input);
  const plRows = (side: string) =>
    plMonth.ok
      ? (atPath(plMonth.answer, `${side}.accounts`) as Record<
          string,
          unknown
        >[]) ?? []
      : [];
  const groups = [...plRows('income'), ...plRows('expense')].filter(
    (r) => r.isGroup === true && Number(r.level) >= 1
  );
  // Each row's groups above it, from the P&L's tree order (Product/UX r3:
  // a change is explained once, at one level of the tree).
  const above = new Map<string, string[]>();
  for (const side of ['income', 'expense']) {
    const stack: { name: string; level: number }[] = [];
    for (const r of plRows(side)) {
      const level = Number(r.level);
      while (stack.length && stack[stack.length - 1].level >= level)
        stack.pop();
      above.set(
        String(r.account),
        stack.map((x) => x.name)
      );
      stack.push({ name: String(r.account), level });
    }
  }
  const nested = (a: string, c: string) =>
    !!above.get(a)?.includes(c) || !!above.get(c)?.includes(a);
  // The lead (r3): at most CHANGES_SHOWN groups, largest change first (P&L
  // order on a tie); the rest are lines too, counted in `changes.more`, so
  // a busy month can't grow the page without limit.
  const worth: { name: string; ecIn: Record<string, unknown>; ec: Answer }[] =
    [];
  for (const g of groups) {
    const ecIn = { subject: String(g.account), fromDate, toDate, top: 3 };
    const ec = await b.read(explainChangeTool, ecIn);
    if (!ec.ok) {
      const id = `changes.refused[${changeIds.length}]`;
      changeIds.push(id);
      b.unavailable(
        id,
        'REFUSED',
        w(
          `Change in ${String(g.account)}`,
          `Thay đổi của ${String(g.account)}`
        ),
        { code: ec.code, source: { tool: explainChangeTool.name, input: ecIn } }
      );
      continue;
    }
    if (atPath(ec.answer, 'worthExplaining.value') === true)
      worth.push({ name: String(g.account), ecIn, ec });
  }
  const size = (x: { ec: Answer }) =>
    abs(atPath((x.ec as { answer: unknown }).answer, 'change'));
  // Largest first; a group inside one already taken, or holding one, is
  // explained there (its change is among that one's), so it is left out.
  const ranked: (typeof worth[number] & { k: number })[] = [];
  for (const x of worth
    .map((y, k) => ({ ...y, k }))
    .sort((a, c) => compareExact(size(c), size(a)) || a.k - c.k))
    if (!ranked.some((y) => nested(x.name, y.name))) ranked.push(x);
  const restIds: string[] = [];
  ranked.forEach(({ name, ecIn, ec }, rank) => {
    const shown = rank < CHANGES_SHOWN;
    const id = shown
      ? `changes[${rank}]`
      : `changes.rest[${rank - CHANGES_SHOWN}]`;
    const said = atPath(
      (ec as { answer: unknown }).answer,
      'sentence'
    ) as Words;
    b.source(
      `${id}.change`,
      w(`Change in ${name}`, `Thay đổi của ${name}`),
      explainChangeTool,
      ecIn,
      ec,
      'change',
      () => w(said.en, said.vi)
    );
    if (!shown) {
      restIds.push(`${id}.change`);
      return;
    }
    changeIds.push(`${id}.change`);
    flagged.push({ id: `${id}.change`, size: size({ ec }) });
    const drivers =
      (atPath((ec as { answer: unknown }).answer, 'drivers') as unknown[]) ??
      [];
    drivers.forEach((_, d) => {
      const did = `${id}.driver[${d}]`;
      changeIds.push(did);
      b.source(
        did,
        w(`Driver ${d + 1}`, `Nguyên nhân ${d + 1}`),
        explainChangeTool,
        ecIn,
        ec,
        `drivers[${d}].change`,
        (v, dd) => {
          const flag =
            dd?.flag === 'new'
              ? w(' (new)', ' (mới)')
              : dd?.flag === 'gone'
              ? w(' (gone)', ' (không còn)')
              : w('', '');
          return w(
            `${String(dd?.label)}${flag.en}: ${en(v)}`,
            `${String(dd?.label)}${flag.vi}: ${vi(v)}`
          );
        },
        { path: `drivers[${d}]`, fields: ['key', 'label', 'flag'] }
      );
    });
  });
  if (restIds.length) {
    changeIds.push('changes.more');
    b.derived(
      'changes.more',
      w('More changes worth explaining', 'Các thay đổi khác cần giải thích'),
      'count',
      restIds,
      w(
        'how many more groups are worth explaining, beyond the largest 5',
        'số nhóm khác cần giải thích, ngoài 5 nhóm lớn nhất'
      ),
      (v) =>
        w(
          `${v} more change${
            v === '1' ? '' : 's'
          } worth explaining, smaller than these`,
          `Còn ${v} thay đổi khác cần giải thích, nhỏ hơn các thay đổi trên`
        )
    );
  }

  /* 5. Key figures ----------------------------------------------------- */
  const kIn = { asOf: toDate, months: 3 };
  const kpis = await b.read(getFinanceKpisTool, kIn);
  const days = (label: Words) => (v: unknown) =>
    w(
      `${label.en}: ${String(v)} days`,
      `${label.vi}: ${String(v).replace('.', ',')} ngày`
    );
  const figureIds = [
    'figures.operatingMargin',
    'figures.runway',
    'figures.dso',
    'figures.dpo',
    'figures.dio',
    'figures.ccc',
  ];
  const marginLabel = w('Operating margin', 'Biên lợi nhuận hoạt động');
  orReason(
    'figures.operatingMargin',
    marginLabel,
    getFinanceKpisTool,
    kIn,
    kpis,
    'operatingMargin.percent',
    'operatingMargin.reason',
    (v) =>
      w(
        `Operating margin, the last 3 months: ${pct(v, 'en')}%`,
        `Biên lợi nhuận hoạt động, 3 tháng qua: ${pct(v, 'vi')}%`
      )
  );
  b.source(
    'figures.runway',
    w('Runway', 'Thời gian tiền đủ dùng'),
    getFinanceKpisTool,
    kIn,
    kpis,
    'runway.status',
    (v, d) => {
      if (v === 'notBurning')
        return w(
          'Runway: not burning (cash is not running down)',
          'Thời gian tiền đủ dùng: không giảm (tiền không bị hao hụt)'
        );
      if (v === 'noCash')
        return w('Runway: no cash left', 'Thời gian tiền đủ dùng: đã hết tiền');
      return w(
        `Runway: ${String(d?.months)} months at the last 3 months' burn`,
        `Thời gian tiền đủ dùng: ${String(d?.months).replace(
          '.',
          ','
        )} tháng theo mức tiêu tiền 3 tháng qua`
      );
    },
    { path: 'runway', fields: ['months'] }
  );
  for (const [key, label] of [
    [
      'dso',
      w('Days sales outstanding (DSO)', 'Số ngày thu tiền bình quân (DSO)'),
    ],
    [
      'dpo',
      w('Days payables outstanding (DPO)', 'Số ngày trả tiền bình quân (DPO)'),
    ],
    [
      'dio',
      w('Days inventory outstanding (DIO)', 'Số ngày tồn kho bình quân (DIO)'),
    ],
    ['ccc', w('Cash conversion cycle', 'Chu kỳ chuyển đổi tiền')],
  ] as const)
    orReason(
      `figures.${key}`,
      label,
      getFinanceKpisTool,
      kIn,
      kpis,
      `${key}.days`,
      `${key}.reason`,
      days(label)
    );

  /* 6. Balance sheet --------------------------------------------------- */
  const bsIn = { date: toDate };
  const bs = await b.read(getBalanceSheetTool, bsIn);
  const balanceIds: string[] = [];
  for (const [key, label] of [
    ['totalAsset', w('Total assets', 'Tổng tài sản')],
    ['totalLiability', w('Total liabilities', 'Tổng nợ phải trả')],
    ['totalEquity', w('Total equity', 'Vốn chủ sở hữu')],
  ] as const) {
    balanceIds.push(`balance.${key}`);
    b.source(`balance.${key}`, label, getBalanceSheetTool, bsIn, bs, key, (v) =>
      w(`${label.en}: ${en(v)}`, `${label.vi}: ${vi(v)}`)
    );
  }
  balanceIds.push('balance.balanced');
  b.source(
    'balance.balanced',
    w('Balanced', 'Cân đối'),
    getBalanceSheetTool,
    bsIn,
    bs,
    'balanced',
    (v) =>
      v === true
        ? w(
            'Assets equal liabilities and equity.',
            'Tài sản bằng nợ phải trả và vốn chủ sở hữu.'
          )
        : w(
            'Assets do not equal liabilities and equity.',
            'Tài sản không bằng nợ phải trả và vốn chủ sở hữu.'
          )
  );

  /* 7. Covenants ------------------------------------------------------- */
  const covenants = await b.read(getCovenantsTool, {});
  const sets = setsOf(covenants);
  const covenantIds: string[] = [];
  let lenders: LenderResult[] = [];
  let engineUnknowns: Unknown[] = [];
  if (!covenants.ok) {
    covenantIds.push('covenants');
    b.unavailable('covenants', 'REFUSED', w('Covenants', 'Cam kết'), {
      code: covenants.code,
      source: { tool: getCovenantsTool.name, input: {} },
    });
  } else if (sets.length) {
    const e = await lenderEngine(
      ctx,
      b,
      'covenants.',
      toDate,
      sets.map((set, index) => ({ index, set })),
      covenants
    );
    lenders = e.lenders;
    engineUnknowns = [...e.quoted, ...e.limits];
    for (const l of lenders) {
      for (const c of l.covenants)
        covenantIds.push(
          ...new Set([
            c.threshold,
            ...(c.compares ?? []),
            ...(c.value ? [c.value] : []),
            ...(c.headroom?.percent ? [c.headroom.percent] : []),
            ...(c.headroom?.amounts ?? []),
          ])
        );
      covenantIds.push(...l.breachAhead);
    }
  }

  /* 8. Close and controls ---------------------------------------------- */
  const closeIn = { fromDate, toDate };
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
        : w(
            'The month is not closed: figures may still change.',
            'Tháng chưa khóa sổ: số liệu còn có thể thay đổi.'
          )
  );
  b.source(
    'close.drafts',
    w('Drafts in the month', 'Chứng từ nháp trong tháng'),
    getPeriodCloseCheckTool,
    closeIn,
    close,
    'drafts.count',
    (v) =>
      w(
        `Drafts in the month: ${String(v)}`,
        `Chứng từ nháp trong tháng: ${String(v)}`
      )
  );
  b.source(
    'close.lockDate',
    w('Books locked up to', 'Sổ đã khóa đến'),
    getPeriodCloseCheckTool,
    closeIn,
    close,
    'lock.lockDate',
    (v) =>
      v === null
        ? w('The books are not locked.', 'Sổ chưa khóa.')
        : w(
            `Books locked up to ${dateWords(String(v), 'en')}`,
            `Sổ đã khóa đến ${dateWords(String(v), 'vi')}`
          )
  );
  const findingsLabel = w(
    'Open control findings',
    'Phát hiện kiểm soát đang mở'
  );
  if (close.ok && atPath(close.answer, 'openControlFindings') === undefined)
    b.unavailable('close.openFindings', 'UNKNOWN', findingsLabel, {
      fact: 'the close check gives no openControlFindings',
    });
  else
    b.source(
      'close.openFindings',
      findingsLabel,
      getPeriodCloseCheckTool,
      closeIn,
      close,
      'openControlFindings.count',
      (v) =>
        w(
          `Open control findings: ${String(v)}`,
          `Phát hiện kiểm soát đang mở: ${String(v)}`
        )
    );
  b.unavailable(
    'close.controlsSignOff',
    'NOT_BUILT',
    w('The month’s controls review', 'Rà soát kiểm soát của tháng'),
    { issue: '#237' }
  );
  const closeIds = [
    'close.ready',
    'close.drafts',
    'close.lockDate',
    'close.openFindings',
    'close.controlsSignOff',
  ];

  /* 9. Ahead ----------------------------------------------------------- */
  const { taxIds, reviewIds } = await taxLines(b, toDate, country, quoted);
  const forecastIn = { asOf: toDate, horizon: '13weeks', timing: 'dueDate' };
  const forecast = await b.read(getCashForecastTool, forecastIn);
  weekLines(b, forecast, forecastIn);
  quoteList(
    quoted,
    getCashForecastTool.name,
    forecastIn,
    forecast,
    'cannotKnow'
  );
  const has = (id: string) => b.lines.some((l) => l.id === id);
  const aheadIds = [
    ...(has('tax.obligations')
      ? ['tax.obligations']
      : [...taxIds, ...reviewIds, 'tax.laterCount']),
    'cash.lowestWeek',
  ];

  /* The headline (4.4's rule, at most 5) ------------------------------- */
  const available = (id: string) => has(id) && b.get(id).status === 'available';
  const headline: Headline[] = [];
  if (
    available('results.month.netProfit') &&
    available('results.ytd.netProfit')
  ) {
    const mp = (b.get('results.month.netProfit') as SourceLine).value;
    const yp = (b.get('results.ytd.netProfit') as SourceLine).value;
    headline.push({
      rule: 1,
      lines: ['results.month.netProfit', 'results.ytd.netProfit'],
      sentence: w(
        `${monthEn}: ${profitWords(mp, 'en')}; the year to date: ${profitWords(
          yp,
          'en'
        )}.`,
        `${monthVi[0].toUpperCase()}${monthVi.slice(1)}: ${profitWords(
          mp,
          'vi'
        )}; lũy kế từ đầu năm: ${profitWords(yp, 'vi')}.`
      ),
    });
  }
  if (available('bridge.netChange'))
    headline.push({
      rule: 2,
      lines: ['bridge.netChange'],
      sentence: b.get('bridge.netChange').sentence,
    });
  if (flagged.length) {
    // The largest, first by rank.
    const top = flagged[0];
    headline.push({
      rule: 3,
      lines: [top.id],
      sentence: b.get(top.id).sentence,
    });
  }
  const breached: (CovenantTest & { lender: string })[] = lenders.flatMap((l) =>
    l.covenants
      .filter((c) => c.status === 'breached')
      .map((c) => ({ ...c, lender: l.lender }))
  );
  if (breached.length) {
    const c = breached[0];
    const more = breached.length - 1;
    const said = notMetWords(b, c, c.lender, toDate);
    headline.push({
      rule: 4,
      lines: [...new Set([c.threshold, ...(c.compares ?? [])])],
      sentence: more
        ? w(
            `${said.en} ${more} more covenant${
              more === 1 ? ' is' : 's are'
            } not met.`,
            `${said.vi} Còn ${more} cam kết khác không đạt.`
          )
        : said,
    });
  } else {
    const ahead = lenders.find((l) => l.breachAhead.length);
    if (ahead) {
      const shortfall = ahead.breachAhead[ahead.breachAhead.length - 1];
      const said = b.get(shortfall).sentence;
      headline.push({
        rule: 4,
        lines: ahead.breachAhead,
        sentence: w(
          `${ahead.lender}: ${said.en}.`,
          `${ahead.lender}: ${said.vi}.`
        ),
      });
    }
  }
  if (
    available('close.ready') &&
    (b.get('close.ready') as SourceLine).value === false
  ) {
    const drafts = available('close.drafts')
      ? Number((b.get('close.drafts') as SourceLine).value)
      : 0;
    headline.push({
      rule: 5,
      lines: [
        'close.ready',
        ...(available('close.drafts') ? ['close.drafts'] : []),
      ],
      sentence: w(
        `The month is not closed${
          drafts ? `: ${drafts} draft${drafts === 1 ? '' : 's'}` : ''
        }.`,
        `Tháng chưa khóa sổ${drafts ? `: ${drafts} chứng từ nháp` : ''}.`
      ),
    });
  }

  /* What we don't know (4.7) ------------------------------------------ */
  // The forecast is read twice (the lowest week, minimum cash ahead) and
  // both say what it leaves out: each thing we don't know is said once.
  const said = new Set<string>();
  const unknowns = (
    [
      ...b.lines
        .filter((l) => l.status === 'unavailable')
        .map((l) => ({
          from: 'line' as const,
          line: l.id,
          sentence: l.sentence,
        })),
      ...quoted,
      ...engineUnknowns,
      {
        from: 'pack',
        sentence: w(
          'Tax payments are not in the forecast weeks: the lowest week leaves them out.',
          'Các khoản nộp thuế chưa có trong các tuần dự báo: tuần thấp nhất chưa tính đến.'
        ),
      },
      {
        from: 'pack',
        sentence: w('The books are unaudited.', 'Sổ sách chưa được kiểm toán.'),
      },
    ] as Unknown[]
  ).filter((u) => !said.has(u.sentence.en) && !!said.add(u.sentence.en));

  const sections = [
    { id: 'results', title: w('Results', 'Kết quả'), lines: results },
    {
      id: 'budget',
      title: w('Against budget', 'So với ngân sách'),
      lines: budgetIds,
    },
    {
      id: 'bridge',
      title: w('Why cash moved', 'Vì sao tiền thay đổi'),
      lines: bridgeIds,
    },
    {
      id: 'changes',
      title: w('Changes worth explaining', 'Thay đổi cần giải thích'),
      lines: changeIds,
    },
    {
      id: 'figures',
      title: w('Key figures', 'Chỉ số chính'),
      lines: figureIds,
    },
    {
      id: 'balance',
      title: w('Balance sheet', 'Bảng cân đối kế toán'),
      lines: balanceIds,
    },
    {
      id: 'covenants',
      title: w('Covenants', 'Cam kết với ngân hàng'),
      lines: [...new Set(covenantIds)],
    },
    {
      id: 'close',
      title: w('Close and controls', 'Khóa sổ và kiểm soát'),
      lines: closeIds,
    },
    { id: 'ahead', title: w('Ahead', 'Sắp tới'), lines: aheadIds },
  ];

  const closed = available('close.ready')
    ? (b.get('close.ready') as SourceLine).value === true
    : null;
  return {
    pack: 'boardSummary' as const,
    month,
    fromDate,
    toDate,
    company: String(fyo.singles.AccountingSettings?.companyName ?? ''),
    currency: companyCurrency(fyo),
    country: country || null,
    headline,
    basis: {
      ytdFrom,
      closed,
      sentence: w(
        `${monthEn} (${dateWords(fromDate, 'en', { year: false })}–${dateWords(
          toDate,
          'en'
        )}); the year to date from ${dateWords(
          ytdFrom,
          'en'
        )}; balances at ${dateWords(toDate, 'en')}. ${
          closed === true
            ? 'The month is closed.'
            : closed === false
            ? 'The month is not closed: figures may still change.'
            : 'Whether the month is closed is not known.'
        } Unaudited.`,
        `${monthVi[0].toUpperCase()}${monthVi.slice(1)} (${dateWords(
          fromDate,
          'vi',
          {
            year: false,
          }
        )}–${dateWords(toDate, 'vi')}); lũy kế từ ${dateWords(
          ytdFrom,
          'vi'
        )}; số dư tại ${dateWords(toDate, 'vi')}. ${
          closed === true
            ? 'Tháng đã khóa sổ.'
            : closed === false
            ? 'Tháng chưa khóa sổ: số liệu còn có thể thay đổi.'
            : 'Chưa biết tháng đã khóa sổ hay chưa.'
        } Chưa kiểm toán.`
      ),
    },
    sections,
    covenants: lenders,
    lines: b.lines,
    unknowns,
    readOnly:
      'Read-only: every figure is read from a tool for the month; nothing is written, drafted or sent.',
  };
}
