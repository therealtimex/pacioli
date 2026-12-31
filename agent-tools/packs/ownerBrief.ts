/**
 * Issue 241 round 1 (spec 06, 4.3): the weekly owner brief, read-only.
 *
 * Every figure is a line (lines.ts) read from a tool on master at one
 * asOf: the cash forecast (13 weeks, due dates), the key figures
 * (3 months), the chase list (3), the tax calendar (Vietnam, the United
 * States and Singapore: #235 r1, r2; its spendable block: r3), pending
 * approvals and batches. What is not built yet is NOT_BUILT with its
 * issue, and nothing stands in for it: covenants (#241 round 2). Control findings are
 * #237's (round 1: duplicate bills and payments), over the 365 days ending
 * asOf.
 *
 * The decisions D1–D6 are fixed rules over the lines, each naming the lines
 * it rests on. Nothing is written.
 */
import { companyTodaySync } from 'models/companyTimeZone';
import { statedFiscalYear } from 'models/fiscalYear';
import { fieldError } from '../errors';
import { companyCurrency } from '../helpers';
import { listApprovals } from '../tools/approvals';
import { listBatchApprovalsTool } from '../tools/batches';
import { getControlFindingsTool } from '../tools/controls';
import { getCovenantsTool } from '../tools/covenants';
import {
  aheadLines,
  CovenantTest,
  lastTestDate,
  lenderEngine,
  MEASURE_WORDS,
  SetRead,
  setsOf,
} from './lenderPack';
import {
  getCashForecastTool,
  getChaseListTool,
  getFinanceKpisTool,
  getTaxCalendarTool,
} from '../tools/finance';
import type { ToolContext } from '../types';
import {
  addDays,
  amountWords,
  Answer,
  atPath,
  compareExact,
  dateWords,
  DerivedLine,
  PackBuilder,
  quotedNote,
  SourceLine,
  Words,
} from './lines';

export interface OwnerBriefArgs {
  asOf?: string;
}

/** Countries whose tax calendar is built (#235 r1, r2); the rest have none. */
const TAX_CALENDAR_BUILT = new Set(['vn', 'us', 'sg']);
const TAX_CALENDAR_NEXT: Record<string, string> = {};

/** A list call's cap: a full list means "at least" (spec 7.17). */
const LIST_LIMIT = 1000;

export interface Decision {
  rule: 'D1' | 'D2' | 'D3' | 'D4' | 'D5' | 'D6';
  lines: string[];
  sentence: Words;
}

export interface Unknown {
  /** A pack line (its reason), a source's own list (quoted), or the pack. */
  from: 'line' | 'source' | 'pack';
  line?: string;
  source?: { tool: string; input: Record<string, unknown>; path: string };
  /** The source's code at `path`, when the sentence says it in words. */
  code?: string;
  /** The source's own text at `path`, when the sentence says it in the owner's words. */
  quote?: string;
  sentence: Words;
}

const w = (en: string, vi: string): Words => ({ en, vi });
const en = (v: unknown) => amountWords(String(v), 'en');
const vi = (v: unknown) => amountWords(String(v), 'vi');

function listWords(xs: string[], lang: 'en' | 'vi'): string {
  if (xs.length <= 1) return xs.join('');
  const and = lang === 'vi' ? 'và' : 'and';
  return `${xs.slice(0, -1).join(', ')} ${and} ${xs[xs.length - 1]}`;
}

function weekWords(d: Record<string, unknown> | undefined, lang: 'en' | 'vi') {
  const from = String(d?.fromDate);
  const to = String(d?.toDate);
  const sameYear = from.slice(0, 4) === to.slice(0, 4);
  return `${dateWords(from, lang, { year: !sameYear })}–${dateWords(to, lang)}`;
}

export async function ownerBrief(ctx: ToolContext, args: OwnerBriefArgs) {
  const { fyo } = ctx;
  if (!(await statedFiscalYear(fyo)))
    throw fieldError(
      'asOf',
      'the company has no fiscal year set, so its books have no year to be read in; set it in the company settings first',
      'BUSINESS_RULE_VIOLATION',
      { sourceCode: 'NO_FISCAL_YEAR' }
    );
  const asOf = args.asOf ?? companyTodaySync(fyo);
  const country = String(fyo.singles.SystemSettings?.countryCode ?? '');
  const b = new PackBuilder(ctx);
  const quoted: Unknown[] = [];
  const quote = (
    tool: string,
    input: Record<string, unknown>,
    answer: Answer,
    list: string
  ) => quoteList(quoted, tool, input, answer, list);

  /* 1. Cash ---------------------------------------------------------- */
  const forecastIn = { asOf, horizon: '13weeks', timing: 'dueDate' };
  const forecast = await b.read(getCashForecastTool, forecastIn);
  b.source(
    'cash.now',
    w('Cash now', 'Tiền hiện có'),
    getCashForecastTool,
    forecastIn,
    forecast,
    'openingCash',
    (v) => w(`Cash now: ${en(v)}`, `Tiền hiện có: ${vi(v)}`)
  );
  // #235 r3: spendable from the tax calendar's block (the same read as
  // the tax section's).
  const spendLabel = w(
    'Spendable after tax set aside',
    'Số tiền có thể chi sau khi để riêng tiền thuế'
  );
  if (TAX_CALENDAR_BUILT.has(country)) {
    const spendIn = { asOf, horizon: '13weeks' };
    const spendRead = await b.read(getTaxCalendarTool, spendIn);
    // Lead r3 S4 (b): read without the owner's facts, so it says how many
    // items can't be sized, and that spendable may be lower by them.
    const notSized = spendRead.ok
      ? ((atPath(spendRead.answer, 'spendable.unknown') as unknown[]) ?? [])
          .length
      : 0;
    // Issue 393: dollars and đồng aren't added, so there is no figure.
    const inTwo =
      spendRead.ok && atPath(spendRead.answer, 'spendable.spendable') === null;
    if (inTwo)
      b.unavailable('cash.spendable', 'UNKNOWN', spendLabel, {
        fact:
          atPath(spendRead.answer, 'spendable.why') === 'TAX_NOT_KNOWN'
            ? "some tax in đồng isn't known yet, so what is left to spend isn't worked out"
            : "the tax is in đồng and the cash isn't, so what is left to spend isn't worked out",
        source: { tool: getTaxCalendarTool.name, input: spendIn },
      });
    else
      b.source(
        'cash.spendable',
        spendLabel,
        getTaxCalendarTool,
        spendIn,
        spendRead,
        'spendable.spendable',
        (v) =>
          notSized
            ? w(
                `Spendable after tax set aside: ${en(v)}; ${notSized} tax ${
                  notSized === 1 ? 'item' : 'items'
                } can't be sized yet, so it may be lower by ${
                  notSized === 1 ? 'it' : 'them'
                }`,
                `Có thể chi sau khi để riêng tiền thuế: ${vi(
                  v
                )}; ${notSized} khoản thuế chưa xác định được số tiền, nên số này có thể thấp hơn`
              )
            : w(
                `Spendable after tax set aside: ${en(v)}`,
                `Có thể chi sau khi để riêng tiền thuế: ${vi(v)}`
              ),
        {
          path: 'spendable',
          fields: ['cash', 'total', 'dueWithin30', 'unknown'],
        }
      );
  } else
    b.unavailable('cash.spendable', 'NOT_BUILT', spendLabel, {
      issue: '#235, no tax calendar for this country',
    });
  weekLines(b, forecast, forecastIn);
  quote(getCashForecastTool.name, forecastIn, forecast, 'cannotKnow');

  const kpiIn = { asOf, months: 3 };
  const kpis = await b.read(getFinanceKpisTool, kpiIn);
  b.source(
    'cash.runway',
    w('Runway', 'Thời gian tiền đủ dùng'),
    getFinanceKpisTool,
    kpiIn,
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

  /* 2. Chase --------------------------------------------------------- */
  const chaseIn = { asOf, limit: 3 };
  const chase = await b.read(getChaseListTool, chaseIn);
  const chaseIds: string[] = [];
  if (chase.ok) {
    const list = (atPath(chase.answer, 'list') as unknown[]) ?? [];
    list.forEach((_, i) => {
      const id = `chase.item[${i}]`;
      chaseIds.push(id);
      b.source(
        id,
        w(`Invoice to chase ${i + 1}`, `Hoá đơn cần đòi ${i + 1}`),
        getChaseListTool,
        chaseIn,
        chase,
        `list[${i}].outstanding`,
        (v, d) => chaseWords(String(v), d ?? {}),
        {
          path: `list[${i}]`,
          fields: [
            'party',
            'invoice',
            'dueDate',
            'daysOverdue',
            'group',
            'laterThanUsual',
          ],
        }
      );
    });
    b.source(
      'chase.more',
      w('More to chase', 'Hoá đơn khác cần đòi'),
      getChaseListTool,
      chaseIn,
      chase,
      'more',
      (v) =>
        Number(v) > 0
          ? w(`and ${String(v)} more`, `và ${String(v)} hoá đơn khác`)
          : list.length
          ? w('no more to chase', 'không còn hoá đơn khác cần đòi')
          : w('Nothing to chase this week', 'Tuần này không có hoá đơn cần đòi')
    );
    if (chaseIds.length)
      b.derived(
        'chase.total',
        w('Total to chase', 'Tổng cần đòi'),
        'sum',
        chaseIds,
        w(
          "the listed invoices' outstanding, added",
          'cộng số còn phải thu của các hoá đơn trong danh sách'
        ),
        (v) => w(`total ${en(v)}`, `tổng ${vi(v)}`)
      );
  } else {
    b.unavailable(
      'chase.list',
      'REFUSED',
      w('Invoices to chase', 'Hoá đơn cần đòi'),
      {
        code: chase.code,
        source: { tool: getChaseListTool.name, input: chaseIn },
      }
    );
  }

  /* 3. Tax ----------------------------------------------------------- */
  const { taxIds, reviewIds } = await taxLines(b, asOf, country, quoted);

  /* 4. Findings ------------------------------------------------------ */
  // The open findings of the 365 days ending asOf, as #236 reads payment
  // behaviour: a duplicate stays worth a look until someone resolves it.
  const findingsIn = {
    fromDate: addDays(asOf, -364),
    toDate: asOf,
    status: 'open',
  };
  const findings = await b.read(getControlFindingsTool, findingsIn);
  const findingRules: string[] = [];
  const findingIds: string[] = [];
  if (findings.ok) {
    const counts = (atPath(findings.answer, 'counts') ?? {}) as Record<
      string,
      unknown
    >;
    for (const rule of Object.keys(counts)) {
      const id = `findings.open.${rule}`;
      findingRules.push(id);
      const name = RULE_WORDS[rule] ?? w(rule, rule);
      b.source(
        id,
        w(`Open findings: ${name.en}`, `Phát hiện đang mở: ${name.vi}`),
        getControlFindingsTool,
        findingsIn,
        findings,
        `counts.${rule}.open`,
        (v) =>
          w(`${String(v)} open: ${name.en}`, `${String(v)} đang mở: ${name.vi}`)
      );
    }
    const list = (atPath(findings.answer, 'findings') as unknown[]) ?? [];
    list.slice(0, 3).forEach((_, i) => {
      const id = `findings.item[${i}]`;
      findingIds.push(id);
      b.source(
        id,
        w(`Finding ${i + 1}`, `Phát hiện ${i + 1}`),
        getControlFindingsTool,
        findingsIn,
        findings,
        `findings[${i}].fingerprint`,
        (_v, d) => findingWords(d ?? {}),
        { path: `findings[${i}]`, fields: ['rule', 'strength', 'subject'] }
      );
    });
    const cannot = (atPath(findings.answer, 'cannotCheck') ?? {}) as Record<
      string,
      { reason: string; count: number }[]
    >;
    for (const [rule, xs] of Object.entries(cannot))
      xs.forEach((x, i) =>
        quoted.push({
          from: 'source',
          source: {
            tool: getControlFindingsTool.name,
            input: findingsIn,
            path: `cannotCheck.${rule}[${i}].reason`,
          },
          code: x.reason,
          sentence: cannotCheckWords(x.count, x.reason, rule),
        })
      );
  } else {
    b.unavailable(
      'findings.open',
      'REFUSED',
      w('Control findings', 'Phát hiện kiểm soát'),
      {
        code: findings.code,
        source: { tool: getControlFindingsTool.name, input: findingsIn },
      }
    );
  }
  if (findingRules.length)
    b.derived(
      'findings.total',
      w('Open control findings', 'Phát hiện kiểm soát đang mở'),
      'sum',
      findingRules,
      w(
        'the open findings of every rule, added',
        'cộng các phát hiện đang mở của mọi quy tắc'
      ),
      (v) =>
        w(
          `${v} open control finding${
            v === '1' ? '' : 's'
          } in the 365 days to ${dateWords(asOf, 'en')}`,
          `${v} phát hiện kiểm soát đang mở trong 365 ngày đến ${dateWords(
            asOf,
            'vi'
          )}`
        )
    );

  /* 5. Waiting for you ----------------------------------------------- */
  const apIn = { status: 'pending', limit: LIST_LIMIT };
  const ap = await b.read(listApprovals, apIn);
  const batchIn = { status: 'pending', limit: LIST_LIMIT };
  const bt = await b.read(listBatchApprovalsTool, batchIn);
  const full = (v: unknown) => Number(v) >= LIST_LIMIT;
  const atLeast = (v: unknown, lang: 'en' | 'vi') =>
    full(v) ? (lang === 'en' ? 'at least ' : 'ít nhất ') : '';
  b.source(
    'waiting.approvals',
    w('Approvals waiting', 'Yêu cầu duyệt đang chờ'),
    listApprovals,
    apIn,
    ap,
    'count',
    (v) =>
      w(
        `${atLeast(v, 'en')}${String(v)} approvals waiting`,
        `${atLeast(v, 'vi')}${String(v)} yêu cầu duyệt đang chờ`
      )
  );
  const named: string[] = [];
  if (ap.ok)
    ((atPath(ap.answer, 'approvals') as unknown[]) ?? [])
      .slice(0, 3)
      .forEach((_, i) => {
        const id = `waiting.approval[${i}]`;
        named.push(id);
        b.source(
          id,
          w(`Approval ${i + 1}`, `Yêu cầu duyệt ${i + 1}`),
          listApprovals,
          apIn,
          ap,
          `approvals[${i}].name`,
          (v, d) => approvalWords(String(v), d ?? {}),
          { path: `approvals[${i}]`, fields: ['id', 'schemaName', 'action'] }
        );
      });
  b.source(
    'waiting.batches',
    w('Batches waiting', 'Lô đang chờ duyệt'),
    listBatchApprovalsTool,
    batchIn,
    bt,
    'count',
    (v) =>
      w(
        `${atLeast(v, 'en')}${String(v)} batches waiting`,
        `${atLeast(v, 'vi')}${String(v)} lô chứng từ đang chờ duyệt`
      )
  );
  if (bt.ok)
    ((atPath(bt.answer, 'batches') as unknown[]) ?? [])
      .slice(0, 3)
      .forEach((_, i) => {
        const id = `waiting.batch[${i}]`;
        named.push(id);
        b.source(
          id,
          w(`Batch ${i + 1}`, `Lô ${i + 1}`),
          listBatchApprovalsTool,
          batchIn,
          bt,
          `batches[${i}].id`,
          (v, d) =>
            w(
              `batch ${String(v)} (${String(d?.documents)} documents)`,
              `lô ${String(v)} (${String(d?.documents)} chứng từ)`
            ),
          { path: `batches[${i}]`, fields: ['documents'] }
        );
      });
  const counts = ['waiting.approvals', 'waiting.batches'].map((id) =>
    b.get(id)
  );
  const capped = counts.some((l) => l.status === 'available' && full(l.value));
  b.derived(
    'waiting.total',
    w('Waiting for your approval', 'Đang chờ bạn duyệt'),
    'sum',
    ['waiting.approvals', 'waiting.batches'],
    w(
      'approvals waiting + batches waiting',
      'yêu cầu duyệt đang chờ + lô đang chờ duyệt'
    ),
    (v) =>
      w(
        `${capped ? 'at least ' : ''}${v} items wait for your approval`,
        `${capped ? 'ít nhất ' : ''}${v} mục đang chờ bạn duyệt`
      )
  );

  /* 6. Covenants ------------------------------------------------------ */
  // Round 2a: the owner's saved minimum cash, one line per lender that has
  // one, for D1. The tests at the last test date come with the lender
  // engine (round 2b).
  const covenantSets = await b.read(getCovenantsTool, {});
  const minimumIds: string[] = [];
  if (covenantSets.ok) {
    const sets =
      (atPath(covenantSets.answer, 'sets') as {
        lender: string;
        covenants: { measure: string; comparator: string }[];
      }[]) ?? [];
    sets.forEach((set, i) =>
      set.covenants.forEach((c, j) => {
        if (c.measure !== 'minimumCash' || c.comparator !== '>=') return;
        const id = `covenants.minimumCash[${minimumIds.length}]`;
        minimumIds.push(id);
        b.source(
          id,
          w(
            `${set.lender}'s minimum cash`,
            `Mức tiền tối thiểu của ${set.lender}`
          ),
          getCovenantsTool,
          {},
          covenantSets,
          `sets[${i}].covenants[${j}].threshold`,
          (v) =>
            w(
              `${set.lender}'s minimum cash: ${en(v)}`,
              `Mức tiền tối thiểu của ${set.lender}: ${vi(v)}`
            ),
          { path: `sets[${i}]`, fields: ['lender', 'actionId', 'savedOn'] }
        );
      })
    );
  } else
    b.unavailable(
      'covenants.minimumCash',
      'REFUSED',
      w('Minimum cash with your bank', 'Mức tiền tối thiểu với ngân hàng'),
      {
        code: covenantSets.code,
        source: { tool: getCovenantsTool.name, input: {} },
      }
    );
  // Round 2b: each covenant at its last test (the latest month end on or
  // before asOf that is one of its test dates), by the lender engine; and
  // minimum cash breached ahead, from this brief's own forecast.
  const fy = await statedFiscalYear(fyo);
  const fyStartMonth = Number(fy?.start.slice(5, 7) ?? 1);
  const sets = setsOf(covenantSets);
  const byDate = new Map<
    string,
    { index: number; set: SetRead; only: number[] }[]
  >();
  sets.forEach((set, index) =>
    set.covenants.forEach((c, j) => {
      const at = lastTestDate(c.testFrequency, asOf, fyStartMonth);
      const list = byDate.get(at) ?? [];
      const entry = list.find((x) => x.index === index);
      if (entry) entry.only.push(j);
      else list.push({ index, set, only: [j] });
      byDate.set(at, list);
    })
  );
  const tested: (CovenantTest & { lender: string; lastTest: string })[] = [];
  for (const [at, chosen] of [...byDate].sort(([x], [y]) => (x < y ? -1 : 1))) {
    const e = await lenderEngine(
      ctx,
      b,
      `covenants.at[${at}].`,
      at,
      chosen,
      covenantSets,
      { ahead: false }
    );
    for (const l of e.lenders)
      for (const c of l.covenants)
        tested.push({ ...c, lender: l.lender, lastTest: at });
  }
  const breached = tested.filter((c) => c.status === 'breached');
  const notKnown = tested.filter((c) => c.status === 'unknown');
  if (tested.length) {
    b.derived(
      'covenants.breached',
      w(
        'Covenants breached at their last test',
        'Cam kết không đạt ở lần kiểm tra gần nhất'
      ),
      'count',
      breached.map((c) => c.threshold),
      w(
        'the covenants breached at their last test',
        'các cam kết không đạt ở lần kiểm tra gần nhất'
      ),
      (v) =>
        v === '0'
          ? w(
              `No covenant is breached at its last test${
                notKnown.length ? ` (${notKnown.length} not known)` : ''
              }.`,
              `Không cam kết nào bị vi phạm ở lần kiểm tra gần nhất${
                notKnown.length ? ` (${notKnown.length} chưa biết)` : ''
              }.`
            )
          : w(
              `${v} covenant${v === '1' ? '' : 's'} breached at the last test.`,
              `${v} cam kết không đạt ở lần kiểm tra gần nhất.`
            )
    );
  }
  const aheadIds: string[] = [];
  minimumIds.forEach((id, k) => {
    const l = b.get(id);
    if (l.status !== 'available') return;
    aheadIds.push(
      ...aheadLines(
        b,
        `covenants.ahead[${k}]`,
        id,
        String(l.value),
        forecast,
        forecastIn
      )
    );
  });

  /* Decisions --------------------------------------------------------- */
  const decisions: Decision[] = [];
  const lowest = b.get('cash.lowestWeek');
  // The highest saved minimum (the earliest saved, on a tie) is the one
  // to stay above; below it, the decision names it rather than 0.
  const minimum = minimumIds
    .map((id) => b.get(id))
    .filter((l): l is SourceLine => l.status === 'available')
    .reduce<SourceLine | null>(
      (m, l) =>
        !m || compareExact(String(l.value), String(m.value)) > 0 ? l : m,
      null
    );
  if (lowest.status === 'available') {
    const value = String(lowest.value);
    // Below 0 is said first (check 7: L2 at −14,000 against a 100,000
    // minimum is "below 0"); else below the highest saved minimum.
    const belowZero = compareExact(value, '0') < 0;
    const belowMinimum =
      !belowZero && minimum && compareExact(value, String(minimum.value)) < 0;
    if (belowMinimum || belowZero) {
      const from = String(lowest.detail?.fromDate);
      const week = (lang: 'en' | 'vi') =>
        dateWords(from, lang, { year: false });
      decisions.push({
        rule: 'D1',
        lines: belowMinimum
          ? ['cash.lowestWeek', minimum.id]
          : ['cash.lowestWeek'],
        sentence: belowMinimum
          ? w(
              `Cash falls to ${en(value)} in the week of ${week(
                'en'
              )}, below your bank's minimum of ${en(minimum.value)}: plan now.`,
              `Tiền giảm còn ${vi(value)} trong tuần từ ${week(
                'vi'
              )}, dưới mức tối thiểu ngân hàng yêu cầu là ${vi(
                minimum.value
              )}: cần lên kế hoạch ngay.`
            )
          : w(
              `Cash falls to ${en(value)} in the week of ${week(
                'en'
              )}, below 0: plan now.`,
              `Tiền giảm còn ${vi(value)} trong tuần từ ${week(
                'vi'
              )}, dưới 0: cần lên kế hoạch ngay.`
            ),
      });
    }
  }
  const chaseTotal = chaseIds.length ? b.get('chase.total') : null;
  if (chaseTotal?.status === 'available') {
    const parties = [
      ...new Set(
        chaseIds.map((id) => String((b.get(id) as SourceLine).detail?.party))
      ),
    ];
    decisions.push({
      rule: 'D2',
      lines: [...chaseIds, 'chase.total'],
      sentence: w(
        `Chase ${listWords(parties, 'en')} (total ${en(chaseTotal.value)}).`,
        `Đòi nợ ${listWords(parties, 'vi')} (tổng ${vi(chaseTotal.value)}).`
      ),
    });
  }
  const in7 = addDays(asOf, 7);
  for (const id of taxIds) {
    const l = b.get(id) as SourceLine;
    const due = String((l.detail?.date as { used: string }).used);
    if (due > in7) continue;
    const name = obligationName(l.detail ?? {});
    // An overdue obligation is late, not due "by" a past day.
    const late = l.detail?.status === 'overdue';
    const day = (lang: 'en' | 'vi') => dateWords(due, lang, { weekday: true });
    decisions.push({
      rule: 'D3',
      lines: [id],
      sentence: late
        ? w(
            `Pay ${name.en} ${en(l.value)}, overdue since ${day('en')}.`,
            `Nộp ${name.vi} ${vi(l.value)}, quá hạn từ ${day('vi')}.`
          )
        : w(
            `Pay ${name.en} ${en(l.value)} by ${day('en')}.`,
            `Nộp ${name.vi} ${vi(l.value)} trước ${day('vi')}.`
          ),
    });
  }
  const found = findingRules.length ? b.get('findings.total') : null;
  if (found?.status === 'available' && Number(found.value) > 0)
    decisions.push({
      rule: 'D4',
      lines: ['findings.total'],
      sentence: w(
        `Review ${String(found.value)} control finding${
          found.value === '1' ? '' : 's'
        }.`,
        `Xem lại ${String(found.value)} phát hiện kiểm soát.`
      ),
    });
  const total = b.get('waiting.total') as DerivedLine;
  if (total.status === 'available' && Number(total.value) > 0)
    decisions.push({
      rule: 'D5',
      lines: ['waiting.total'],
      sentence: w(
        `${capped ? 'At least ' : ''}${
          total.value
        } items wait for your approval.`,
        `${capped ? 'Ít nhất ' : ''}${total.value} mục đang chờ bạn duyệt.`
      ),
    });

  for (const c of breached)
    decisions.push({
      rule: 'D6',
      lines: [
        ...new Set([
          c.threshold,
          ...(c.compares ?? []),
          ...(c.value ? [c.value] : []),
        ]),
      ],
      sentence: notMetWords(b, c, c.lender, c.lastTest),
    });

  /* What we don't know (4.7) ------------------------------------------ */
  const unknowns: Unknown[] = [
    ...b.lines
      .filter((l) => l.status === 'unavailable')
      .map((l) => ({
        from: 'line' as const,
        line: l.id,
        sentence: l.sentence,
      })),
    ...quoted,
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
  ];

  const has = (id: string) => b.lines.some((l) => l.id === id);
  const sections = [
    {
      id: 'cash',
      title: w('Cash', 'Tiền'),
      lines: ['cash.now', 'cash.spendable', 'cash.lowestWeek', 'cash.runway'],
    },
    {
      id: 'chase',
      title: w('Chase', 'Đòi nợ'),
      lines: has('chase.list')
        ? ['chase.list']
        : [
            ...chaseIds,
            'chase.more',
            ...(has('chase.total') ? ['chase.total'] : []),
          ],
    },
    {
      id: 'tax',
      title: w('Tax', 'Thuế'),
      lines: has('tax.obligations')
        ? ['tax.obligations']
        : [...taxIds, ...reviewIds, 'tax.laterCount'],
    },
    {
      id: 'findings',
      title: w('Findings', 'Phát hiện kiểm soát'),
      lines: has('findings.open')
        ? ['findings.open']
        : ['findings.total', ...findingRules, ...findingIds],
    },
    {
      id: 'waiting',
      title: w('Waiting for you', 'Đang chờ bạn'),
      lines: [
        'waiting.total',
        'waiting.approvals',
        'waiting.batches',
        ...named,
      ],
    },
    {
      id: 'covenants',
      title: w('Covenants', 'Cam kết với ngân hàng'),
      lines: [
        ...(has('covenants.minimumCash') ? ['covenants.minimumCash'] : []),
        ...minimumIds,
        ...(has('covenants.breached') ? ['covenants.breached'] : []),
        ...breached.flatMap((c) => [c.threshold, ...(c.compares ?? [])]),
        ...aheadIds,
      ],
    },
  ];

  return {
    pack: 'ownerBrief' as const,
    asOf,
    company: String(fyo.singles.AccountingSettings?.companyName ?? ''),
    currency: companyCurrency(fyo),
    country: country || null,
    decisions,
    ...(decisions.length
      ? {}
      : {
          nothingToDecide: w(
            'Nothing needs a decision this week.',
            'Tuần này không có việc gì cần quyết định.'
          ),
        }),
    sections,
    covenants: tested,
    lines: b.lines,
    unknowns,
    readOnly:
      'Read-only: every figure is read from a tool at asOf; nothing is written, drafted or sent.',
  };
}

/**
 * A covenant not met, in D6's words (the brief's, and the board summary's
 * headline): "Bank D: Minimum cash is not met at 31 Dec 2026 (actual
 * 70,000, required at least 100,000)."
 */
export function notMetWords(
  b: PackBuilder,
  c: CovenantTest,
  lender: string,
  at: string
): Words {
  const name = MEASURE_WORDS[c.measure];
  const cash = c.measure === 'minimumCash';
  const limit = String((b.get(c.threshold) as SourceLine).value);
  const said = (v: string, lang: 'en' | 'vi') =>
    cash ? amountWords(v, lang) : lang === 'vi' ? v.replace('.', ',') : v;
  const side = (lang: 'en' | 'vi') =>
    c.comparator === '>='
      ? lang === 'en'
        ? 'at least'
        : 'ít nhất'
      : lang === 'en'
      ? 'at most'
      : 'tối đa';
  return w(
    `${lender}: ${name.en} is not met at ${dateWords(at, 'en')} (actual ${said(
      String(c.shown),
      'en'
    )}, required ${side('en')} ${said(limit, 'en')}).`,
    `${lender}: ${name.vi} không đạt tại ngày ${dateWords(
      at,
      'vi'
    )} (thực tế ${said(String(c.shown), 'vi')}, yêu cầu ${side('vi')} ${said(
      limit,
      'vi'
    )}).`
  );
}

/** A source's own list of sentences, quoted as unknowns. */
export function quoteList(
  quoted: Unknown[],
  tool: string,
  input: Record<string, unknown>,
  answer: Answer,
  list: string
) {
  if (!answer.ok) return;
  const xs = atPath(answer.answer, list);
  if (!Array.isArray(xs)) return;
  xs.forEach((text, i) =>
    quoted.push({
      from: 'source',
      source: { tool, input, path: `${list}[${i}]` },
      ...quotedNote(String(text)),
    })
  );
}

/**
 * The 13 forecast weeks (cash.week[i]) and the lowest (cash.lowestWeek),
 * as the forecast gives them: the brief's and the board summary's.
 */
export function weekLines(
  b: PackBuilder,
  forecast: Answer,
  forecastIn: Record<string, unknown>
) {
  const lowestLabel = w('Lowest week ahead', 'Tuần thấp nhất sắp tới');
  if (forecast.ok) {
    const rows = (atPath(forecast.answer, 'rows') as unknown[]) ?? [];
    const weeks = rows.map((_, i) => {
      const id = `cash.week[${i}]`;
      b.source(
        id,
        w(`Week ${i + 1}`, `Tuần ${i + 1}`),
        getCashForecastTool,
        forecastIn,
        forecast,
        `rows[${i}].closingCash`,
        (v, d) =>
          w(
            `Week ${weekWords(d, 'en')}: closing cash ${en(v)}`,
            `Tuần ${weekWords(d, 'vi')}: tiền cuối tuần ${vi(v)}`
          ),
        { path: `rows[${i}]`, fields: ['fromDate', 'toDate'] }
      );
      return id;
    });
    b.derived(
      'cash.lowestWeek',
      lowestLabel,
      'minEarliest',
      weeks,
      w(
        'the forecast week with the smallest closing cash (the earliest on a tie), as the forecast gives it',
        'tuần dự báo có tiền cuối tuần thấp nhất (tuần sớm nhất nếu bằng nhau), đúng như bảng dự báo'
      ),
      (v, d) =>
        w(
          `Lowest week ahead: ${weekWords(d, 'en')}, closing cash ${en(
            v
          )} (tax payments are not included)`,
          `Tuần thấp nhất sắp tới: ${weekWords(d, 'vi')}, tiền cuối tuần ${vi(
            v
          )} (chưa gồm các khoản nộp thuế)`
        )
    );
  } else {
    b.unavailable('cash.lowestWeek', 'REFUSED', lowestLabel, {
      code: forecast.code,
      kind: 'derived',
      source: { tool: getCashForecastTool.name, input: forecastIn },
    });
  }
}

/**
 * Tax due in the next 30 days from asOf (tax.due[i]), the rest later
 * (tax.later[i], tax.laterCount), from the tax calendar where it is built
 * (#235 r1, Vietnam); elsewhere one NOT_BUILT line naming its round.
 */
export async function taxLines(
  b: PackBuilder,
  asOf: string,
  country: string,
  quoted: Unknown[]
) {
  const quote = (
    tool: string,
    input: Record<string, unknown>,
    answer: Answer,
    list: string
  ) => quoteList(quoted, tool, input, answer, list);
  const taxLabel = w(
    'Tax due in the next 30 days',
    'Thuế đến hạn trong 30 ngày tới'
  );
  const taxIds: string[] = [];
  const laterIds: string[] = [];
  const reviewIds: string[] = [];
  const in30 = addDays(asOf, 30);
  if (TAX_CALENDAR_BUILT.has(country)) {
    const taxIn = { asOf, horizon: '13weeks' };
    const tax = await b.read(getTaxCalendarTool, taxIn);
    if (tax.ok) {
      const books = atPath(tax.answer, 'currency');
      const saidAtLine = new Set<string>();
      const obligations =
        (atPath(tax.answer, 'obligations') as Record<string, unknown>[]) ?? [];
      obligations.forEach((o, k) => {
        // Issue 455: nothing to pay of the amount, but an open question on the
        // return. No tax of 0 to pay, then, and not silent either (below).
        if (o.status === 'paid' || o.status === 'toCheck') return;
        const due = (o.date as { used?: string | null } | undefined)?.used;
        const soon = !!due && due <= in30;
        const id = soon
          ? `tax.due[${taxIds.length}]`
          : `tax.later[${laterIds.length}]`;
        (soon ? taxIds : laterIds).push(id);
        if (soon) saidAtLine.add(String(o.id));
        b.source(
          id,
          obligationName(o),
          getTaxCalendarTool,
          taxIn,
          tax,
          `obligations[${k}].unpaid`,
          (v, d) => taxWords(String(v), d ?? {}),
          {
            path: `obligations[${k}]`,
            fields: [
              'id',
              'kind',
              'label',
              'period',
              'date',
              'status',
              ...(o.currency === books ? [] : ['currency']),
              ...(o.filed ? ['filed'] : []),
              ...((o.toReview as { flags: boolean } | undefined)?.flags
                ? ['toReview']
                : []),
            ],
          }
        );
      });
      // Issue 482: a VAT return to check that has no line of its own above, as
      // it is a credit, due later or with nothing to pay.
      for (const list of ['obligations', 'credits'])
        ((atPath(tax.answer, list) as Record<string, unknown>[]) ?? []).forEach(
          (o, k) => {
            const its = o.toReview as { flags: boolean } | undefined;
            if (!its?.flags || saidAtLine.has(String(o.id))) return;
            const id = `tax.review[${reviewIds.length}]`;
            reviewIds.push(id);
            b.source(
              id,
              obligationName(o),
              getTaxCalendarTool,
              taxIn,
              tax,
              `${list}[${k}].toReview.period`,
              (_v, d) => reviewWords(d ?? {}),
              {
                path: `${list}[${k}]`,
                fields: ['id', 'kind', 'label', 'period', 'status', 'toReview'],
              }
            );
          }
        );
      b.derived(
        'tax.laterCount',
        w('Tax due later', 'Thuế đến hạn sau'),
        'count',
        laterIds,
        w(
          'how many unpaid obligations are due after 30 days, or have no date',
          'số nghĩa vụ chưa nộp đến hạn sau 30 ngày hoặc chưa có hạn'
        ),
        (v) =>
          w(
            `${v} more due later or with no date`,
            `${v} khoản khác đến hạn sau hoặc chưa có hạn`
          )
      );
      quote(getTaxCalendarTool.name, taxIn, tax, 'cannotKnow');
      for (const list of ['obligations', 'credits'])
        ((atPath(tax.answer, list) as Record<string, unknown>[]) ?? []).forEach(
          (o, k) => {
            // Issue 482: and what the VAT return's page names beside it.
            for (const from of ['toReview', 'toCheck']) {
              const words = (o[from] as { words?: Words } | undefined)?.words;
              if (!words) continue;
              const name = obligationName(o);
              quoted.push({
                from: 'source',
                source: {
                  tool: getTaxCalendarTool.name,
                  input: taxIn,
                  path: `${list}[${k}].${from}.words`,
                },
                sentence: w(
                  `${name.en}: ${words.en}`,
                  `${name.vi}: ${words.vi}`
                ),
              });
            }
          }
        );
      const unknownItems =
        (atPath(tax.answer, 'unknown') as Record<string, unknown>[]) ?? [];
      unknownItems.forEach((u, i) =>
        quoted.push({
          from: 'source',
          source: {
            tool: getTaxCalendarTool.name,
            input: taxIn,
            path: `unknown[${i}].label`,
          },
          sentence: w(
            `${String(u.label)}: not known (${String(
              u.fact ?? u.reason ?? ''
            )})`,
            `${String(u.label)}: chưa biết (${String(
              u.fact ?? u.reason ?? ''
            )})`
          ),
        })
      );
    } else {
      b.unavailable('tax.obligations', 'REFUSED', taxLabel, {
        code: tax.code,
        source: { tool: getTaxCalendarTool.name, input: taxIn },
      });
    }
  } else {
    b.unavailable('tax.obligations', 'NOT_BUILT', taxLabel, {
      issue:
        TAX_CALENDAR_NEXT[country] ?? '#235, no tax calendar for this country',
    });
  }

  return { taxIds, laterIds, reviewIds };
}

function chaseWords(v: string, d: Record<string, unknown>): Words {
  const note = chaseNote(d);
  return w(
    `${String(d.party)} ${en(v)} (${note.en})`,
    `${String(d.party)} ${vi(v)} (${note.vi})`
  );
}

/** A chased invoice in words, without its amount: the print's table. */
export function chaseNote(d: Record<string, unknown>): Words {
  const days = Number(d.daysOverdue);
  const due = String(d.dueDate);
  const why = (lang: 'en' | 'vi') => {
    if (d.group === 'A')
      return lang === 'en'
        ? `${days} days overdue, later than usual`
        : `quá hạn ${days} ngày, trễ hơn thường lệ`;
    if (d.group === 'B')
      return lang === 'en'
        ? `${days} days overdue, within the usual delay`
        : `quá hạn ${days} ngày, trong mức trễ thường lệ`;
    return lang === 'en'
      ? `due ${dateWords(due, 'en', {
          weekday: true,
          year: false,
        })}, usually paid late`
      : `đến hạn ${dateWords(due, 'vi', {
          weekday: true,
          year: false,
        })}, thường trả trễ`;
  };
  return w(
    `${String(d.invoice)}, group ${String(d.group)}, ${why('en')}`,
    `${String(d.invoice)}, nhóm ${String(d.group)}, ${why('vi')}`
  );
}

/** The tax calendar's kinds in the owner's words (its labels are the tool's). */
const KIND_WORDS: Record<string, Words> = {
  VAT: w('VAT', 'thuế GTGT'),
  FCT: w('foreign contractor tax', 'thuế nhà thầu'),
  CIT: w('corporate income tax', 'thuế TNDN'),
  'CIT provisional': w('provisional corporate income tax', 'thuế TNDN tạm nộp'),
  'CIT final': w(
    'corporate income tax, final remainder',
    'thuế TNDN còn phải nộp khi quyết toán'
  ),
  'PIT withheld': w('personal income tax withheld', 'thuế TNCN đã khấu trừ'),
  insurance: w('social, health and unemployment insurance', 'BHXH, BHYT, BHTN'),
  'trade-union fee': w('trade-union fee', 'kinh phí công đoàn'),
  // #235 r2: the US and Singapore. Sales tax and state payroll keep their
  // labels, which name the account or the state.
  'Form 941 deposit': w(
    'Form 941 payroll tax deposit',
    'khoản nộp thuế lương Form 941'
  ),
  FUTA: w(
    'federal unemployment tax (FUTA)',
    'thuế thất nghiệp liên bang (FUTA)'
  ),
  'corporate estimated tax': w(
    'corporate estimated tax',
    'thuế TNDN tạm nộp (Mỹ)'
  ),
  'corporate balance due': w(
    'corporate income tax balance due',
    'thuế TNDN còn phải nộp theo tờ khai (Mỹ)'
  ),
  GST: w('GST', 'thuế GST'),
  CPF: w('CPF contributions', 'đóng góp CPF'),
};

function periodWords(p: unknown, lang: 'en' | 'vi'): string {
  const span = p as { from?: string; to?: string } | null;
  if (!span?.from || !span.to) return '';
  const [fy, fm] = span.from.split('-').map(Number);
  const [ty, tm] = span.to.split('-').map(Number);
  const months = (ty - fy) * 12 + (tm - fm) + 1;
  if (months === 1)
    return lang === 'en'
      ? ` for ${dateWords(span.from, 'en').split(' ').slice(1).join(' ')}`
      : ` tháng ${fm}/${fy}`;
  if (months === 3 && fm % 3 === 1)
    return lang === 'en'
      ? ` for Q${(fm + 2) / 3} ${fy}`
      : ` quý ${(fm + 2) / 3}/${fy}`;
  if (months === 12 && fm === 1)
    return lang === 'en' ? ` for ${fy}` : ` năm ${fy}`;
  return lang === 'en'
    ? ` for ${dateWords(span.from, 'en')}–${dateWords(span.to, 'en')}`
    : ` từ ${dateWords(span.from, 'vi')} đến ${dateWords(span.to, 'vi')}`;
}

function obligationName(o: Record<string, unknown>): Words {
  const kind = KIND_WORDS[String(o.kind)];
  if (!kind) return w(String(o.label), String(o.label));
  return w(
    `${kind.en}${periodWords(o.period, 'en')}`,
    `${kind.vi}${periodWords(o.period, 'vi')}`
  );
}

/** Points to the notice that stands at the end of the pack. */
function reviewWords(d: Record<string, unknown>): Words {
  const { documents, onlyBefore } = d.toReview as {
    documents: string[];
    onlyBefore?: string;
  };
  const name = obligationName(d);
  if (onlyBefore)
    return w(
      `${name.en}: check the VAT return for ${onlyBefore} first. It can change the credit brought into this one: see “What we don’t know”`,
      `${name.vi}: hãy kiểm tra tờ khai GTGT kỳ ${onlyBefore} trước. Tờ khai đó có thể làm thay đổi số thuế được khấu trừ chuyển sang kỳ này: xem “Những điều chưa biết”`
    );
  const some = documents.slice(0, 3).join(', ');
  const more = documents.length - 3;
  const which = {
    en: some ? ` (${some}${more > 0 ? ` and ${more} more` : ''})` : '',
    vi: some ? ` (${some}${more > 0 ? ` và ${more} chứng từ khác` : ''})` : '',
  };
  return w(
    `${name.en}: check the VAT return before filing or paying. It flags items${which.en}: see “What we don’t know”`,
    `${name.vi}: hãy kiểm tra tờ khai thuế GTGT trước khi nộp tờ khai hoặc nộp thuế. Tờ khai nêu những khoản cần xem lại${which.vi}: xem “Những điều chưa biết”`
  );
}

function taxWords(v: string, d: Record<string, unknown>): Words {
  const due = (d.date as { used?: string | null } | undefined)?.used;
  const overdue = d.status === 'overdue';
  const name = obligationName(d);
  // Issue 393: only an amount that isn't in the books' currency says so.
  const dong = d.currency ? ' đồng' : '';
  // Issue 455: by a return recorded as filed, not by the books. The amount is
  // what is unpaid of it. A corrected record takes the place of the first one,
  // so `first` is there beside a supplementary return only.
  const filed = d.filed as { filedOn: string; first?: unknown } | undefined;
  const by = (lang: 'en' | 'vi') => {
    if (!filed) return '';
    const day = dateWords(filed.filedOn, lang);
    return lang === 'en'
      ? ` (by the ${filed.first ? 'supplementary ' : ''}return filed on ${day})`
      : ` (theo tờ khai ${filed.first ? 'bổ sung ' : ''}nộp ngày ${day})`;
  };
  return w(
    `${name.en}: ${en(v)}${dong}${
      due
        ? `, ${overdue ? 'overdue since' : 'due'} ${dateWords(due, 'en', {
            weekday: true,
          })}`
        : ', no due date'
    }${by('en')}${d.toReview ? '. Check it before paying' : ''}`,
    `${name.vi}: ${vi(v)}${dong}${
      due
        ? `, ${overdue ? 'quá hạn từ' : 'hạn'} ${dateWords(due, 'vi', {
            weekday: true,
          })}`
        : ', chưa có hạn'
    }${by('vi')}${d.toReview ? '. Hãy kiểm tra trước khi nộp thuế' : ''}`
  );
}

const DOC_WORDS: Record<string, Words> = {
  SalesInvoice: w('sales invoice', 'hoá đơn bán ra'),
  PurchaseInvoice: w('bill', 'hoá đơn mua vào'),
  Payment: w('payment', 'phiếu thanh toán'),
  JournalEntry: w('journal entry', 'bút toán'),
  PurchaseOrder: w('purchase order', 'đơn đặt hàng'),
  Budget: w('budget', 'ngân sách'),
};
const ACTION_WORDS: Record<string, Words> = {
  submit: w('to post', 'chờ ghi sổ'),
  cancel: w('to cancel', 'chờ huỷ'),
  confirm: w('to confirm', 'chờ xác nhận'),
};

function approvalWords(name: string, d: Record<string, unknown>): Words {
  const doc =
    DOC_WORDS[String(d.schemaName)] ??
    w(String(d.schemaName), String(d.schemaName));
  const act =
    ACTION_WORDS[String(d.action)] ?? w(String(d.action), String(d.action));
  return w(`${doc.en} ${name}, ${act.en}`, `${doc.vi} ${name}, ${act.vi}`);
}

/** #237's rules in the owner's words; a rule not named here says its code. */
const RULE_WORDS: Record<string, Words> = {
  DUPLICATE_BILL: w('duplicate bills', 'hoá đơn mua vào trùng'),
  DUPLICATE_PAYMENT: w('duplicate payments', 'thanh toán trùng'),
  UNSUPPORTED_MANUAL_JE: w(
    'manual entries with nothing attached',
    'bút toán thủ công không có chứng từ kèm theo'
  ),
  UNUSUAL_PAIR: w(
    'entries with an unusual account pair',
    'bút toán có cặp tài khoản bất thường'
  ),
  PRICE_CREEP: w('supplier price rises', 'giá nhà cung cấp tăng'),
};

/** Issue 237 round 2: a finding on one document, in the owner's words. */
const ONE_DOCUMENT_WORDS: Record<string, Words> = {
  UNSUPPORTED_MANUAL_JE: w(
    'Manual entry with nothing attached:',
    'Bút toán thủ công không có chứng từ kèm theo:'
  ),
  UNUSUAL_PAIR: w(
    'Entry with an account pair not used in the past year:',
    'Bút toán có cặp tài khoản chưa dùng trong một năm qua:'
  ),
  PRICE_CREEP: w('Supplier price rise:', 'Giá nhà cung cấp tăng:'),
};

/** The documents a finding names, in the owner's words. */
const FINDING_NOUN: Record<string, Words> = {
  DUPLICATE_BILL: w('bills', 'hoá đơn mua vào'),
  DUPLICATE_PAYMENT: w('payments', 'khoản thanh toán'),
};

function findingWords(d: Record<string, unknown>): Words {
  const subject =
    (d.subject as { name: string; party: string; amount: string }[]) ?? [];
  const names = subject.map((x) => x.name);
  const parties = [...new Set(subject.map((x) => x.party))];
  const amounts = [...new Set(subject.map((x) => x.amount))];
  const one = ONE_DOCUMENT_WORDS[String(d.rule)];
  if (one) {
    const party = parties.filter(Boolean);
    return w(
      `${one.en} ${listWords(names, 'en')}${
        party.length ? ` from ${listWords(party, 'en')}` : ''
      }, ${en(amounts[0] ?? '0')}`,
      `${one.vi} ${listWords(names, 'vi')}${
        party.length ? ` của ${listWords(party, 'vi')}` : ''
      }, ${vi(amounts[0] ?? '0')}`
    );
  }
  const noun =
    FINDING_NOUN[String(d.rule)] ?? w(String(d.rule), String(d.rule));
  const likely = d.strength === 'likely';
  const each =
    amounts.length === 1
      ? w(`, ${en(amounts[0])} each`, `, mỗi chứng từ ${vi(amounts[0])}`)
      : w('', '');
  return w(
    `${likely ? 'Likely duplicate' : 'Duplicate'} ${noun.en}: ${listWords(
      names,
      'en'
    )} from ${listWords(parties, 'en')}${each.en}`,
    `${likely ? 'Nghi trùng' : 'Trùng'} ${noun.vi}: ${listWords(
      names,
      'vi'
    )} của ${listWords(parties, 'vi')}${each.vi}`
  );
}

/** Why #237 could not check bills for an exact duplicate, in words. */
const CANNOT_CHECK_WORDS: Record<string, Words> = {
  noSeriesOrNumber: w(
    'the e-invoice has no series or number',
    'hoá đơn điện tử thiếu ký hiệu hoặc số'
  ),
  noSupplierTaxCode: w(
    "the supplier's tax code is missing",
    'thiếu mã số thuế của nhà cung cấp'
  ),
  noSupplierBillNumber: w(
    "the supplier's bill number is missing",
    'thiếu số hoá đơn của nhà cung cấp'
  ),
};

/** Issue 237 round 2: the other rules' reasons, each a whole sentence. */
const CANNOT_CHECK_SENTENCES: Record<string, (count: number) => Words> = {
  tooLittleHistory: (n) =>
    w(
      `${n} journal entr${
        n === 1 ? 'y' : 'ies'
      } could not be checked for an unusual account pair: the books hold less than 90 days before ${
        n === 1 ? 'it' : 'them'
      }`,
      `${n} bút toán không kiểm tra được cặp tài khoản bất thường: sổ sách trước đó chưa đủ 90 ngày`
    ),
  noPostingTime: (n) =>
    w(
      `${n} manual entr${
        n === 1 ? 'y' : 'ies'
      } could not be checked for late posting: when ${
        n === 1 ? 'it was' : 'they were'
      } posted is not recorded`,
      `${n} bút toán thủ công không kiểm tra được ghi sổ muộn: không có thời điểm ghi sổ`
    ),
  genericItem: (n) =>
    w(
      `${n} bill line${
        n === 1 ? '' : 's'
      } could not be checked for price rises: on the generic item of imported e-invoices`,
      `${n} dòng hoá đơn mua vào không kiểm tra được tăng giá: dùng mặt hàng chung của hoá đơn điện tử nhập vào`
    ),
};

function cannotCheckWords(count: number, reason: string, rule = ''): Words {
  const sentence = CANNOT_CHECK_SENTENCES[reason];
  if (sentence && rule !== 'DUPLICATE_BILL') return sentence(count);
  // A reason with no words of its own yet is said as the source gives it.
  const why = CANNOT_CHECK_WORDS[reason] ?? w(reason, reason);
  return w(
    `${count} bill${
      count === 1 ? '' : 's'
    } could not be checked for an exact duplicate: ${why.en}`,
    `${count} hoá đơn không kiểm tra trùng chính xác được: ${why.vi}`
  );
}
