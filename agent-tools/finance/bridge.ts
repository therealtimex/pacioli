/**
 * Issue 239 round 1: the cash bridge, from profit to the change in cash.
 *
 * Read-only. Every figure is get_cash_flow_statement's for the same dates
 * (one column, periodicity "none"), under the company's own classification:
 * nothing is recomputed, so the bridge and the statement can't disagree.
 *
 * Steps, in the statement's order: the start (operating.netProfit); each
 * adjustment line; each working capital line; the operating subtotal; each
 * investing line, then each financing line; the movement no rule classifies
 * (`unclassified`, never folded into another step); the exchange effect on
 * cash; the end (netChange). Then the cash: openingCash, openingBalances
 * (when not 0) and closingCash. Each amount is a cash effect: positive adds
 * cash. The ties are stated, never forced: start + steps = end, and
 * opening + openingBalances + end = closing (the statement's `reconciles`).
 *
 * `view: "b03"` (Vietnam) adds the filed form's own lines, from
 * get_statutory_form for the same dates (VN-B03-DNN on Circular 133,
 * VN-B03-DN on Circular 99), each with its trace.
 *
 * The owner's sentence names the start and the end, the four largest steps
 * (subtotals left out; ties by order) in fixed words per line key and sign,
 * and the other steps together, so it adds up. A line a company setting or
 * a reporting pack labels its own way is said as "label: −X".
 */
import { organizationTypeOn } from 'models/organizationType';
import { CASH_FLOW_LINES } from 'models/statements/classification';
import {
  packText,
  reportingPack,
  US_NONPROFIT,
} from 'models/statements/packWords';
import { formatAmount } from 'utils/numberFormat';
import { formatUnits, parseUnits, Units } from '../decimal';
import { AgentToolError } from '../errors';
import { companyCurrency } from '../helpers';
import { getCashFlowStatementTool } from '../tools/cashFlowEquity';
import { readStatutoryForm } from '../tools/forms';
import { getProfitAndLossTool } from '../tools/statements';
import { ToolContext } from '../types';

/** How many steps the sentence names. */
export const SENTENCE_STEPS = 4;

export type BridgeView = 'statement' | 'b03';

export interface BridgeArgs {
  fromDate: string;
  toDate: string;
  view?: BridgeView;
}

type Section =
  | 'adjustments'
  | 'workingCapital'
  | 'investing'
  | 'financing'
  | 'unclassified'
  | 'exchangeEffect';

export interface BridgeAccount {
  account: string;
  label: string;
  amount: string;
}

export interface BridgeStep {
  kind: 'step' | 'subtotal';
  section: Section | 'operating';
  line: string;
  label: string;
  amount: string;
  accounts: BridgeAccount[];
}

interface Figures {
  total: string;
}
interface StatementLine extends Figures {
  line: string;
  label: string;
  accounts: { account: string; label: string; total: string }[];
}
export interface CashFlowOut {
  currency: string;
  operating: {
    netProfit: Figures;
    adjustments: StatementLine[];
    workingCapital: StatementLine[];
    total: Figures;
  };
  investing: { lines: StatementLine[]; total: Figures };
  financing: { lines: StatementLine[]; total: Figures };
  unclassified: {
    accounts: { account: string; label: string; total: string }[];
    total: Figures;
  };
  netCashFromActivities: Figures;
  exchangeEffect: Figures;
  netChange: Figures;
  openingCash: Figures;
  openingBalances: Figures;
  closingCash: Figures;
  reconciles: boolean;
  tiesOut: { amounts: boolean[]; total: boolean };
  basis: {
    closingEntries?: { name: string }[];
    revaluationEntries?: string[];
    openingEntries?: string[];
    openingEntryDetails?: {
      entry: string;
      date: string;
      comparative: boolean;
      cash: string;
      countedIn: string;
    }[];
  };
}

const u = (v: string): Units => parseUnits(v) ?? 0n;
const s = (v: Units): string => formatUnits(v, 2);
const isZero = (v: string) => u(v) === 0n;

/* ------------------------------------------------------------ words */

/** [cash in (+), cash out (−)] per language, for a standard line key. */
type Pair = [string, string];
const STEP_WORDS: Record<string, { en: Pair; vi: Pair }> = {
  depreciation: {
    en: ['depreciation added back', 'depreciation taken back'],
    vi: ['cộng lại khấu hao', 'trừ lại khấu hao'],
  },
  provisions: {
    en: ['provisions added back', 'provisions released'],
    vi: ['cộng lại dự phòng', 'hoàn nhập dự phòng'],
  },
  unrealisedExchange: {
    en: [
      'unrealised exchange losses added back',
      'unrealised exchange gains taken out',
    ],
    vi: ['cộng lại lỗ tỷ giá chưa thực hiện', 'trừ lãi tỷ giá chưa thực hiện'],
  },
  unrealisedExchangeOnCash: {
    en: [
      'unrealised exchange losses on cash added back',
      'unrealised exchange gains on cash taken out',
    ],
    vi: [
      'cộng lại lỗ tỷ giá chưa thực hiện trên tiền',
      'trừ lãi tỷ giá chưa thực hiện trên tiền',
    ],
  },
  realisedExchange: {
    en: [
      'exchange losses on loans and investments added back',
      'exchange gains on loans and investments taken out',
    ],
    vi: [
      'cộng lại lỗ tỷ giá của khoản vay, đầu tư',
      'trừ lãi tỷ giá của khoản vay, đầu tư',
    ],
  },
  realisedExchangeOnCash: {
    en: [
      'realised exchange losses on cash added back',
      'realised exchange gains on cash taken out',
    ],
    vi: [
      'cộng lại lỗ tỷ giá đã thực hiện trên tiền',
      'trừ lãi tỷ giá đã thực hiện trên tiền',
    ],
  },
  disposalGainLoss: {
    en: ['loss on assets sold added back', 'gain on assets sold taken out'],
    vi: ['cộng lại lỗ thanh lý tài sản', 'trừ lãi thanh lý tài sản'],
  },
  restrictedLongLivedContributions: {
    en: [
      'gifts for long-lived assets added back',
      'gifts for long-lived assets moved to financing',
    ],
    vi: [
      'cộng lại tài trợ cho tài sản dài hạn',
      'chuyển tài trợ cho tài sản dài hạn sang hoạt động tài chính',
    ],
  },
  receivables: {
    en: ['customers paid down', 'customers owe {X} more'],
    vi: ['khách hàng trả bớt nợ', 'khách hàng nợ thêm'],
  },
  otherReceivables: {
    en: [
      'other receivables and advances fell',
      'other receivables and advances rose',
    ],
    vi: ['phải thu khác và tạm ứng giảm', 'phải thu khác và tạm ứng tăng'],
  },
  inventories: {
    en: ['stock fell', 'stock rose'],
    vi: ['hàng tồn kho giảm', 'hàng tồn kho tăng'],
  },
  prepaid: {
    en: ['prepaid expenses fell', 'prepaid expenses rose'],
    vi: ['chi phí trả trước giảm', 'chi phí trả trước tăng'],
  },
  payables: {
    en: ['suppliers waited for {X} more', 'suppliers were paid down'],
    vi: ['nhà cung cấp chờ thêm', 'trả bớt nợ nhà cung cấp'],
  },
  taxes: {
    en: ['taxes owed rose', 'taxes owed fell'],
    vi: ['thuế phải nộp tăng', 'thuế phải nộp giảm'],
  },
  employees: {
    en: ['staff were owed {X} more', 'staff were paid down'],
    vi: ['nợ người lao động tăng', 'trả bớt nợ người lao động'],
  },
  accruals: {
    en: ['accrued expenses rose', 'accrued expenses fell'],
    vi: ['chi phí phải trả tăng', 'chi phí phải trả giảm'],
  },
  otherPayables: {
    en: ['other payables rose', 'other payables fell'],
    vi: ['phải trả khác tăng', 'phải trả khác giảm'],
  },
  temporary: {
    en: ['opening balance accounts gave', 'opening balance accounts took'],
    vi: ['tài khoản số dư đầu kỳ tạm cộng', 'tài khoản số dư đầu kỳ tạm trừ'],
  },
  fixedAssets: {
    en: ['cash back from fixed assets', 'equipment bought'],
    vi: ['tiền thu lại từ tài sản cố định', 'mua tài sản cố định'],
  },
  fixedAssetDisposals: {
    en: ['assets sold for', 'asset sales cost'],
    vi: ['thu thanh lý tài sản', 'chi thanh lý tài sản'],
  },
  investments: {
    en: ['investments recovered', 'investments made'],
    vi: ['thu hồi đầu tư', 'đầu tư thêm'],
  },
  loansGiven: {
    en: ['loans given were repaid', 'loans given'],
    vi: ['thu hồi cho vay', 'cho vay'],
  },
  restrictedLongLivedReceipts: {
    en: [
      'gifts for long-lived assets received',
      'gifts for long-lived assets returned',
    ],
    vi: [
      'nhận tài trợ cho tài sản dài hạn',
      'hoàn trả tài trợ cho tài sản dài hạn',
    ],
  },
  borrowings: {
    en: ['loans brought in', 'loans repaid'],
    vi: ['vay thêm', 'trả nợ vay'],
  },
  ownerContributions: {
    en: ['owners put in', 'capital returned to owners'],
    vi: ['chủ sở hữu góp thêm', 'trả lại vốn góp'],
  },
  distributions: {
    en: ['distributions came back', 'owners took'],
    vi: ['hoàn lại phần đã chia', 'chủ sở hữu rút'],
  },
  otherEquity: {
    en: ['other equity movements brought in', 'other equity movements took'],
    vi: ['biến động vốn chủ khác mang vào', 'biến động vốn chủ khác lấy đi'],
  },
  exchangeEffect: {
    en: ['exchange rates added to cash', 'exchange rates took off cash'],
    vi: ['tỷ giá làm tiền tăng', 'tỷ giá làm tiền giảm'],
  },
};

/** The two steps that are no CASH_FLOW_LINES line: their own labels. */
const OWN_LABELS: Record<string, { en: string; vi: string }> = {
  unclassified: { en: 'Not classified', vi: 'Chưa phân loại' },
  exchangeEffect: {
    en: 'Effect of exchange rate changes on cash',
    vi: 'Ảnh hưởng của thay đổi tỷ giá đến tiền',
  },
};

const STANDARD_LABELS = new Map<string, string>(
  CASH_FLOW_LINES.map((l) => [l.key, l.label])
);

const LOCALES = { en: 'en-US', vi: 'vi-VN' } as const;
export type Lang = keyof typeof LOCALES;

/** An amount as said: grouped, without trailing zero decimals. */
export function sayAmount(value: Units, lang: Lang): string {
  return formatAmount(s(value < 0n ? -value : value), {
    locale: LOCALES[lang],
    decimals: 0,
  });
}
export const signed = (value: Units, lang: Lang) =>
  value === 0n
    ? sayAmount(0n, lang)
    : `${value < 0n ? '−' : '+'}${sayAmount(value, lang)}`;

/**
 * The word key of a step: its line and sign, or "label" when the words
 * are the line's own label (a line a setting or pack names its own way).
 */
function wordKeyOf(step: BridgeStep): string {
  const sign = u(step.amount) < 0n ? '-' : '+';
  const standard =
    step.line === 'exchangeEffect'
      ? true
      : STANDARD_LABELS.get(step.line) === step.label;
  return standard && STEP_WORDS[step.line] ? `${step.line}:${sign}` : 'label';
}

function sayStep(step: BridgeStep, lang: Lang): string {
  const amount = u(step.amount);
  const key = wordKeyOf(step);
  if (key === 'label') {
    const label =
      lang === 'vi' && OWN_LABELS[step.line]
        ? OWN_LABELS[step.line].vi
        : step.label;
    return `${label}: ${signed(amount, lang)}`;
  }
  const words = STEP_WORDS[step.line][lang][amount < 0n ? 1 : 0];
  const x = sayAmount(amount, lang);
  return words.includes('{X}') ? words.replace('{X}', x) : `${words} ${x}`;
}

export interface SentencePart {
  kind: 'notTied' | 'start' | 'end' | 'step' | 'rest';
  amount: string;
  line?: string;
  wordKey?: string;
  count?: number;
}

/** The sentence's parts and words, from the bridge's own figures only. */
export function bridgeSentence(b: {
  start: string;
  end: string;
  steps: BridgeStep[];
  reconciles: boolean;
  difference: string;
  /** A US nonprofit pack company: its result is the change in net assets. */
  netAssets?: boolean;
}): { parts: SentencePart[]; en: string; vi: string } {
  const steps = b.steps.filter((x) => x.kind === 'step');
  const ranked = steps
    .map((step, order) => ({ step, order, size: u(step.amount) }))
    .sort((x, y) => {
      const ax = x.size < 0n ? -x.size : x.size;
      const ay = y.size < 0n ? -y.size : y.size;
      return ax === ay ? x.order - y.order : ay > ax ? 1 : -1;
    });
  const named = ranked.slice(0, SENTENCE_STEPS).map((r) => r.step);
  const rest = ranked.slice(SENTENCE_STEPS);
  const restAmount = rest.reduce((a, r) => a + r.size, 0n);
  const start = u(b.start);
  const end = u(b.end);
  const parts: SentencePart[] = [];
  if (!b.reconciles) parts.push({ kind: 'notTied', amount: b.difference });
  parts.push(
    { kind: 'start', amount: b.start },
    { kind: 'end', amount: b.end }
  );
  for (const step of named)
    parts.push({
      kind: 'step',
      line: step.line,
      amount: step.amount,
      wordKey: wordKeyOf(step),
    });
  if (rest.length)
    parts.push({ kind: 'rest', amount: s(restAmount), count: rest.length });

  const say = (lang: Lang) => {
    const en = lang === 'en';
    const lead = b.reconciles
      ? ''
      : en
      ? `The cash flow statement does not tie out (difference ${signed(
          u(b.difference),
          lang
        )}), so these steps do not explain all of the cash. `
      : `Báo cáo lưu chuyển tiền tệ không khớp (chênh lệch ${signed(
          u(b.difference),
          lang
        )}), nên các bước này chưa giải thích hết biến động tiền. `;
    const profit = b.netAssets
      ? start === 0n
        ? en
          ? 'Net assets did not change'
          : 'Tài sản thuần không đổi'
        : `${
            en
              ? start < 0n
                ? 'Net assets fell'
                : 'Net assets grew'
              : start < 0n
              ? 'Tài sản thuần giảm'
              : 'Tài sản thuần tăng'
          } ${sayAmount(start, lang)}`
      : start < 0n
      ? en
        ? `There was a loss of ${sayAmount(start, lang)}`
        : `Lỗ ${sayAmount(start, lang)}`
      : en
      ? `Profit was ${sayAmount(start, lang)}`
      : `Lợi nhuận ${sayAmount(start, lang)}`;
    const against = (start > 0n && end < 0n) || (start < 0n && end > 0n);
    const cash =
      end === 0n
        ? en
          ? 'and cash did not change'
          : 'và tiền không đổi'
        : `${en ? (against ? 'but' : 'and') : against ? 'nhưng' : 'và'} ${
            en
              ? end < 0n
                ? 'cash fell'
                : 'cash rose'
              : end < 0n
              ? 'tiền giảm'
              : 'tiền tăng'
          } ${sayAmount(end, lang)}`;
    const said = named.map((step) => sayStep(step, lang));
    if (rest.length)
      said.push(
        `${en ? 'other steps together' : 'các bước khác cộng lại'} ${signed(
          restAmount,
          lang
        )}`
      );
    return `${lead}${profit}, ${cash}${
      said.length ? `: ${said.join('; ')}` : ''
    }.`;
  };
  return { parts, en: say('en'), vi: say('vi') };
}

/* ------------------------------------------------------------ steps */

function lineStep(section: Section, l: StatementLine): BridgeStep {
  return {
    kind: 'step',
    section,
    line: l.line,
    label: l.label,
    amount: l.total,
    accounts: l.accounts.map((a) => ({
      account: a.account,
      label: a.label,
      amount: a.total,
    })),
  };
}

export function bridgeSteps(cf: CashFlowOut): BridgeStep[] {
  const steps: BridgeStep[] = [
    ...cf.operating.adjustments.map((l) => lineStep('adjustments', l)),
    ...cf.operating.workingCapital.map((l) => lineStep('workingCapital', l)),
    {
      kind: 'subtotal',
      section: 'operating',
      line: 'operating',
      label: 'Net cash from operating activities',
      amount: cf.operating.total.total,
      accounts: [],
    },
    ...cf.investing.lines.map((l) => lineStep('investing', l)),
    ...cf.financing.lines.map((l) => lineStep('financing', l)),
  ];
  if (!isZero(cf.unclassified.total.total))
    steps.push({
      kind: 'step',
      section: 'unclassified',
      line: 'unclassified',
      label: OWN_LABELS.unclassified.en,
      amount: cf.unclassified.total.total,
      accounts: cf.unclassified.accounts.map((a) => ({
        account: a.account,
        label: a.label,
        amount: a.total,
      })),
    });
  if (!isZero(cf.exchangeEffect.total))
    steps.push({
      kind: 'step',
      section: 'exchangeEffect',
      line: 'exchangeEffect',
      label: OWN_LABELS.exchangeEffect.en,
      amount: cf.exchangeEffect.total,
      accounts: [],
    });
  return steps;
}

/* ------------------------------------------------------------- b03 */

interface FormLine {
  code: string;
  label: { local: string; en: string };
  level?: number;
  checkOnly?: boolean;
  source?: { kind: string };
  amounts: Record<string, string | null>;
  trace?: { column: string }[];
}

const B03_DIFFERENCES = {
  en: 'B03 starts from profit before tax (code 01), not net profit, and shows corporate income tax paid on its own line (16 on B03-DNN). Its working capital lines group accounts by number: Trade payables and Taxes, apart in the statement view, can share one code. Every code is the cash flow statement re-sorted (21 to 36 show cash that moved); 50, 60, 61 and 70 are the same totals.',
  vi: 'B03 bắt đầu từ lợi nhuận trước thuế (mã số 01), không phải lợi nhuận sau thuế, và trình bày thuế TNDN đã nộp ở dòng riêng (mã 16 trên B03-DNN). Các dòng vốn lưu động nhóm tài khoản theo số hiệu: phải trả người bán và thuế, tách riêng ở báo cáo lưu chuyển tiền tệ, có thể chung một mã số. Mỗi mã số là báo cáo lưu chuyển tiền tệ sắp xếp lại (21 đến 36 là tiền thực chi, thực thu); 50, 60, 61 và 70 là cùng các tổng.',
};

async function b03View(ctx: ToolContext, args: BridgeArgs, cf: CashFlowOut) {
  const { fyo } = ctx;
  const country = (await fyo.getValue('AccountingSettings', 'country')) as
    | string
    | undefined;
  if (country !== 'Vietnam')
    throw new AgentToolError(
      'BUSINESS_RULE_VIOLATION',
      `view "b03" is Vietnam's cash flow form (B03-DNN or B03-DN); this company is in ${
        country ?? 'no country'
      }. Ask for view "statement". Nothing was read.`,
      { field: 'view', reason: 'NOT_VN', country: country ?? null }
    );
  const type = await organizationTypeOn(fyo, args.toDate);
  const formId = type === 'tt99' ? 'VN-B03-DN' : 'VN-B03-DNN';
  let read: Awaited<ReturnType<typeof readStatutoryForm>>;
  try {
    read = await readStatutoryForm(ctx, {
      form: formId,
      fromDate: args.fromDate,
      toDate: args.toDate,
    });
  } catch (e) {
    const details = (e as AgentToolError).details;
    if (details?.reason !== 'FORM_NOT_FOR_ORGANIZATION_TYPE') throw e;
    throw new AgentToolError(
      'BUSINESS_RULE_VIOLATION',
      `view "b03": this company's organization type (${String(
        details.organizationType ?? type ?? 'not set'
      )}) files no B03 cash flow form (get_statutory_form refuses ${formId}: FORM_NOT_FOR_ORGANIZATION_TYPE). Ask for view "statement". Nothing was read.`,
      {
        field: 'view',
        reason: 'NO_B03_FORM',
        form: formId,
        formReason: 'FORM_NOT_FOR_ORGANIZATION_TYPE',
        organizationType: details.organizationType ?? type ?? null,
      }
    );
  }
  const out = read.out as unknown as {
    form: {
      id: string;
      name: { local: string; en: string };
      status: string;
      statusNote: string;
      basis: string;
    };
    lines: FormLine[];
    checks: { id: string; ties: boolean; difference: string }[];
  };
  const lines = out.lines
    .filter((l) => !l.checkOnly)
    .map((l) => ({
      code: l.code,
      label: l.label,
      level: l.level ?? null,
      source: l.source?.kind ?? null,
      amount: l.amounts.current,
      trace: (l.trace ?? [])
        .filter((t) => t.column === 'current')
        .map((t) => {
          const rest: Record<string, unknown> = { ...t };
          delete rest.column;
          return rest;
        }),
    }));
  const broughtIn = u(cf.openingBalances.total);
  const code = (c: string) => u(lines.find((l) => l.code === c)?.amount ?? '0');
  const [l50, l60, l61, l70] = ['50', '60', '61', '70'].map(code);
  const ties = {
    netCashFromActivities: {
      ties: l50 === u(cf.netCashFromActivities.total),
      words: '50 = the statement’s netCashFromActivities',
    },
    netChange: {
      ties: l50 + l61 === u(cf.netChange.total),
      words: '50 + 61 = netChange',
    },
    openingCash: {
      ties: l60 === u(cf.openingCash.total) + u(cf.openingBalances.total),
      words: '60 = openingCash + openingBalances',
    },
    closingCash: {
      ties: l70 === l50 + l60 + l61,
      words: '70 = 50 + 60 + 61',
    },
  };
  return {
    form: {
      id: out.form.id,
      name: out.form.name,
      basis: out.form.basis,
      status: out.form.status,
      statusNote: out.form.statusNote,
      words: {
        en: `${out.form.id} is a preview of the form, not the form as filed: a local accountant has not reviewed its mapping yet.`,
        vi: `${out.form.id} là bản xem trước, không phải mẫu đã nộp: kế toán chưa rà soát cách lập.`,
      },
    },
    lines,
    checks: out.checks.map((c) => ({
      id: c.id,
      ties: c.ties,
      difference: c.difference,
      // v48 S4-2 (lead 12-19): 60 holds the cash an opening entry inside
      // the range brought in; B01's opening balance, read at the range's
      // start, doesn't yet, so the form's own check is off by exactly it.
      explained: openingExplains(c, broughtIn),
    })),
    ties,
    differences: B03_DIFFERENCES,
  };
}

/**
 * v48 S4-2: why B03's own opening-cash check is false, when it is so only
 * because an opening entry inside the range brought cash in (line 60
 * counts it; B01's opening balance at the range's start does not). Else
 * null: a difference with any other cause is left unexplained.
 */
export function openingExplains(
  check: { id: string; ties: boolean; difference: string },
  broughtIn: Units
) {
  if (check.ties || !check.id.startsWith('opening-cash-equals-b01'))
    return null;
  const difference = u(check.difference);
  if (
    broughtIn === 0n ||
    (difference !== broughtIn && difference !== -broughtIn)
  )
    return null;
  return {
    reason: 'OPENING_INSIDE_RANGE',
    amount: s(broughtIn),
    sentence: {
      en: `Opening cash (60) includes ${sayAmount(
        broughtIn,
        'en'
      )} brought in by an opening entry inside the range; the opening balance sheet at the range's start does not hold it yet, so this check is off by that amount. That is expected, not an error.`,
      vi: `Tiền đầu kỳ (60) gồm ${sayAmount(
        broughtIn,
        'vi'
      )} do bút toán số dư đầu kỳ nằm trong kỳ báo cáo đưa vào; bảng cân đối kế toán đầu kỳ chưa có khoản này, nên kiểm tra lệch đúng số đó. Đây là điều bình thường, không phải lỗi.`,
      parts: [{ part: 'openingBalances', amount: s(broughtIn), code: '60' }],
    },
  };
}

/* ------------------------------------------------------------ bridge */

export async function cashBridge(ctx: ToolContext, args: BridgeArgs) {
  const view: BridgeView = args.view ?? 'statement';
  const cf = (await getCashFlowStatementTool.run(ctx, {
    fromDate: args.fromDate,
    toDate: args.toDate,
    periodicity: 'none',
  })) as CashFlowOut;
  const steps = bridgeSteps(cf);
  const start = cf.operating.netProfit.total;
  const end = cf.netChange.total;
  const opening = u(cf.openingCash.total);
  const broughtIn = u(cf.openingBalances.total);
  const closing = u(cf.closingCash.total);
  const stepSum = steps
    .filter((x) => x.kind === 'step')
    .reduce((a, x) => a + u(x.amount), u(start));
  const difference = closing - opening - broughtIn - u(end);
  const pack = await reportingPack(ctx.fyo);
  const sentence = bridgeSentence({
    start,
    end,
    steps,
    reconciles: cf.reconciles,
    difference: s(difference),
    netAssets: pack === US_NONPROFIT,
  });

  // A book-start opening inside the range that brings in income or
  // expense: the start leaves it out (as the statement does),
  // get_profit_and_loss counts it.
  const openings = (cf.basis.openingEntryDetails ?? []).filter(
    (o) => !o.comparative && o.date >= args.fromDate && o.date <= args.toDate
  );
  let startDiffers = null;
  const pl = openings.length
    ? ((await getProfitAndLossTool.run(ctx, {
        fromDate: args.fromDate,
        toDate: args.toDate,
        periodicity: 'none',
      })) as { netProfit: Figures })
    : null;
  if (pl && u(pl.netProfit.total) !== u(start)) {
    const names = openings.map((o) => `${o.entry} (${o.date})`).join(', ');
    startDiffers = {
      openingEntries: openings.map((o) => ({ entry: o.entry, date: o.date })),
      profitAndLossNetProfit: pl.netProfit.total,
      bridgeStart: start,
      words: {
        en: `The books start inside this range (${names}). The start is the cash flow statement's net profit, which leaves out what that opening brings in; get_profit_and_loss counts it, so its net profit is ${pl.netProfit.total}, against ${start} here.`,
        vi: `Sổ sách bắt đầu trong kỳ này (${names}). Điểm xuất phát là lợi nhuận của báo cáo lưu chuyển tiền tệ, không tính số liệu bút toán mở sổ mang vào; báo cáo kết quả kinh doanh có tính, nên lợi nhuận ở đó là ${pl.netProfit.total}, so với ${start} ở đây.`,
      },
    };
  }

  return {
    fromDate: args.fromDate,
    toDate: args.toDate,
    currency: cf.currency ?? companyCurrency(ctx.fyo),
    view,
    source:
      'get_cash_flow_statement for the same dates, periodicity "none": every figure is the statement\'s, never recomputed. Amounts are cash effects (credit − debit): positive adds cash.',
    start: {
      line: 'netProfit',
      label: packText(pack, 'Net profit'),
      amount: start,
    },
    steps,
    end: { line: 'netChange', label: 'Net change in cash', amount: end },
    cash: {
      opening: cf.openingCash.total,
      openingBalances: isZero(cf.openingBalances.total)
        ? null
        : cf.openingBalances.total,
      closing: cf.closingCash.total,
    },
    ties: {
      steps: stepSum === u(end),
      stepsWords: 'start + every step but the subtotal = end',
      cash: difference === 0n,
      cashWords: 'opening + openingBalances + end = closing',
      difference: s(difference),
    },
    reconciles: cf.reconciles,
    tiesOut: cf.tiesOut,
    startDiffers,
    sentence,
    ...(view === 'b03' ? { b03: await b03View(ctx, args, cf) } : {}),
  };
}

export type CashBridge = Awaited<ReturnType<typeof cashBridge>>;
