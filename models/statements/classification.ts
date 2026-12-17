/**
 * Pacioli (issues #28 and #29): how each account is classified for the cash
 * flow statement and the statement of changes in equity.
 *
 * The classification is data, shown with each report so a reader can see
 * its basis. For an account it is found by walking from the account up its
 * parents; at each account on the way, the first of these that matches wins:
 *
 *   1. the company's own setting (a `StatementClassification` row, written
 *      by the agent tool set_statement_classification);
 *   2. the chart's rule: by account number for the TT133 chart (the longest
 *      prefix), by group name for the Standard chart and the charts built on
 *      it (India's), and for Singapore's (#120 SG2);
 *   3. the account type (cash flow only).
 *
 * A setting or rule on a group covers every account under it, unless an
 * account nearer the leaf has its own.
 *
 * Cash flow: each balance-sheet account is cash, or falls in operating,
 * investing or financing, on a named line. An account with an equity
 * classification and no cash flow one is financing, on the line its equity
 * movement gives. Anything else is unclassified: the statement shows its
 * movement in an `unclassified` section and lists it, so totals still
 * reconcile and the gap is visible.
 *
 * Equity: an account is equity when it is under the Equity root, or a rule
 * or setting gives it a component (India's chart keeps capital under
 * Liabilities). Each has a component (the column) and the movement its rows
 * count as (contributions, distributions, other). Draws and dividends are
 * recognised by account only: the Standard chart's "Dividends Paid", or an
 * account the company marks as distributions.
 */
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import { reportingPack, US_HOA, US_NONPROFIT } from './packWords';

export const CASH_FLOW_SECTIONS = [
  'cash',
  'operating',
  'investing',
  'financing',
] as const;
export type CashFlowSection = typeof CASH_FLOW_SECTIONS[number];
export type ActivitySection = Exclude<CashFlowSection, 'cash'>;

export const EQUITY_COMPONENTS = [
  'capital',
  'sharePremium',
  'otherEquity',
  'retainedEarnings',
] as const;
export type EquityComponent = typeof EQUITY_COMPONENTS[number];

export const EQUITY_MOVEMENTS = [
  'contributions',
  'distributions',
  'other',
] as const;
export type EquityMovement = typeof EQUITY_MOVEMENTS[number];

export const COMPONENT_LABELS: Record<EquityComponent, string> = {
  capital: 'Capital',
  sharePremium: 'Additional paid-in capital',
  otherEquity: 'Other equity',
  retainedEarnings: 'Retained earnings',
};

/**
 * The known cash flow lines, in the order the statement shows them. An
 * operating line is an adjustment for a non-cash item or a working capital
 * change. A setting may name another line: it is shown under its own name,
 * after the known ones (in operating, as working capital).
 */
export const CASH_FLOW_LINES: {
  key: string;
  section: ActivitySection;
  kind?: 'adjustment' | 'workingCapital';
  label: string;
}[] = [
  {
    key: 'depreciation',
    section: 'operating',
    kind: 'adjustment',
    label: 'Depreciation and amortisation',
  },
  {
    key: 'provisions',
    section: 'operating',
    kind: 'adjustment',
    label: 'Provisions',
  },
  {
    key: 'unrealisedExchange',
    section: 'operating',
    kind: 'adjustment',
    label: 'Unrealised exchange differences',
  },
  {
    key: 'unrealisedExchangeOnCash',
    section: 'operating',
    kind: 'adjustment',
    label: 'Unrealised exchange differences on cash',
  },
  {
    // #78: moved off operating from the item's own line (cashFlow.ts).
    key: 'realisedExchange',
    section: 'operating',
    kind: 'adjustment',
    label: 'Realised exchange differences on loans and investments',
  },
  {
    // Lead r98: a cash account's own realised difference, onto the exchange
    // effect (cashFlow.ts).
    key: 'realisedExchangeOnCash',
    section: 'operating',
    kind: 'adjustment',
    label: 'Realised exchange differences on cash',
  },
  {
    key: 'disposalGainLoss',
    section: 'operating',
    kind: 'adjustment',
    label: 'Gain or loss on disposal of fixed assets',
  },
  {
    // #90 r117: moved off operating onto restrictedLongLivedReceipts
    // (cashFlow.ts); a US nonprofit pack company's only.
    key: 'restrictedLongLivedContributions',
    section: 'operating',
    kind: 'adjustment',
    label: 'Contributions restricted to long-lived assets',
  },
  {
    key: 'receivables',
    section: 'operating',
    kind: 'workingCapital',
    label: 'Trade receivables',
  },
  {
    key: 'otherReceivables',
    section: 'operating',
    kind: 'workingCapital',
    label: 'Other receivables, advances and deposits',
  },
  {
    key: 'inventories',
    section: 'operating',
    kind: 'workingCapital',
    label: 'Inventories',
  },
  {
    key: 'prepaid',
    section: 'operating',
    kind: 'workingCapital',
    label: 'Prepaid expenses',
  },
  {
    key: 'payables',
    section: 'operating',
    kind: 'workingCapital',
    label: 'Trade payables',
  },
  {
    key: 'taxes',
    section: 'operating',
    kind: 'workingCapital',
    label: 'Taxes',
  },
  {
    key: 'employees',
    section: 'operating',
    kind: 'workingCapital',
    label: 'Payable to employees',
  },
  {
    key: 'accruals',
    section: 'operating',
    kind: 'workingCapital',
    label: 'Accrued expenses',
  },
  {
    key: 'otherPayables',
    section: 'operating',
    kind: 'workingCapital',
    label: 'Other payables',
  },
  {
    key: 'temporary',
    section: 'operating',
    kind: 'workingCapital',
    label: 'Opening balance (temporary) accounts',
  },
  {
    key: 'fixedAssets',
    section: 'investing',
    label: 'Property, plant and equipment',
  },
  {
    key: 'fixedAssetDisposals',
    section: 'investing',
    label: 'Proceeds from disposal of fixed assets',
  },
  { key: 'investments', section: 'investing', label: 'Investments' },
  {
    key: 'loansGiven',
    section: 'investing',
    label: 'Loans and advances given',
  },
  {
    // #90 r117 (ASC 958-230-45): cash received with a donor restriction
    // for long-lived assets (cashFlow.ts).
    key: 'restrictedLongLivedReceipts',
    section: 'financing',
    label: 'Collections of contributions restricted to long-lived assets',
  },
  { key: 'borrowings', section: 'financing', label: 'Borrowings' },
  {
    key: 'ownerContributions',
    section: 'financing',
    label: 'Owner contributions',
  },
  {
    key: 'distributions',
    section: 'financing',
    label: 'Draws and dividends paid',
  },
  {
    key: 'otherEquity',
    section: 'financing',
    label: 'Other equity movements',
  },
];

export const lineInfo = (key: string) =>
  CASH_FLOW_LINES.find((l) => l.key === key);

export interface CashFlowClass {
  section: CashFlowSection;
  /** A line key (CASH_FLOW_LINES) or the setting's own line name; null for cash. */
  line: string | null;
}

export interface EquityClass {
  component: EquityComponent;
  movement: EquityMovement;
}

/** Where a classification came from. */
export type ClassSource =
  | 'company'
  | 'chart'
  | 'accountType'
  | 'equity'
  | 'equityRoot'
  | null;

export interface AccountClassification {
  account: string;
  rootType: string;
  accountType: string | null;
  accountNumber: string | null;
  parentAccount: string | null;
  isGroup: boolean;
  cashFlow: (CashFlowClass & { source: ClassSource; from: string }) | null;
  equity: (EquityClass & { source: ClassSource; from: string }) | null;
}

/* ------------------------------------------------------------------ */
/* Defaults                                                            */
/* ------------------------------------------------------------------ */

const cf = (section: CashFlowSection, line: string | null = null) => ({
  section,
  line,
});

/** By account type (any chart). */
const CASH_FLOW_BY_TYPE: Record<string, CashFlowClass> = {
  Cash: cf('cash'),
  Bank: cf('cash'),
  Receivable: cf('operating', 'receivables'),
  Payable: cf('operating', 'payables'),
  Stock: cf('operating', 'inventories'),
  'Stock Received But Not Billed': cf('operating', 'payables'),
  Tax: cf('operating', 'taxes'),
  'Fixed Asset': cf('investing', 'fixedAssets'),
  'Accumulated Depreciation': cf('operating', 'depreciation'),
  Temporary: cf('operating', 'temporary'),
};

/**
 * The Standard chart (setup/standardCOA.ts) and those built on it
 * (fixtures/verified/in.json): by the name of the account or a group above
 * it, as the chart names them.
 */
const CASH_FLOW_BY_NAME: Record<string, CashFlowClass> = {
  'Loans (Liabilities)': cf('financing', 'borrowings'),
  'Loans and Advances (Assets)': cf('investing', 'loansGiven'),
  Investments: cf('investing', 'investments'),
  'Securities and Deposits': cf('operating', 'otherReceivables'),
  'Tax Assets': cf('operating', 'taxes'),
  'Duties and Taxes': cf('operating', 'taxes'),
  'Accounts Receivable': cf('operating', 'receivables'),
  'Accounts Payable': cf('operating', 'payables'),
  'Payroll Payable': cf('operating', 'employees'),
  'Stock Liabilities': cf('operating', 'payables'),
  'Fixed Assets': cf('investing', 'fixedAssets'),
  'Current Assets': cf('operating', 'otherReceivables'),
  'Current Liabilities': cf('operating', 'otherPayables'),
  // #120 SG2: Singapore's chart (fixtures/verified/sg.json), by its own
  // names. No other chart has them. Its Prepayments (under Loans and
  // Advances-Assets) stay with Current assets, as other receivables.
  'Current assets': cf('operating', 'otherReceivables'),
  'Current liabilities': cf('operating', 'otherPayables'),
  'Loans-Current': cf('financing', 'borrowings'),
  'Loans-Non Current': cf('financing', 'borrowings'),
  Shares: cf('investing', 'investments'),
  'Non-Fixed Assets': cf('investing', 'investments'),
  'Provision and Accruals': cf('operating', 'accruals'),
  'Deferred Tax Liabilities': cf('operating', 'taxes'),
};

const eq = (
  component: EquityComponent,
  movement: EquityMovement
): EquityClass => ({ component, movement });

const EQUITY_BY_NAME: Record<string, EquityClass> = {
  // Standard chart, Equity root
  'Capital Stock': eq('capital', 'contributions'),
  'Dividends Paid': eq('retainedEarnings', 'distributions'),
  'Opening Balance Equity': eq('otherEquity', 'other'),
  'Retained Earnings': eq('retainedEarnings', 'other'),
  // #100 P1 (core r115): a partnership's (models/partnership/accounts.ts).
  // Drawings are in the capital component, as a sole proprietor's draws
  // (#49), so a close into the partners' capital closes them with it.
  "Partners' Capital": eq('capital', 'contributions'),
  "Partners' Drawings": eq('capital', 'distributions'),
  // India: capital is under Liabilities
  'Capital Account': eq('capital', 'contributions'),
  'Shareholders Funds': eq('capital', 'contributions'),
  'Reserves and Surplus': eq('retainedEarnings', 'other'),
  // #120 SG2: Singapore's chart, Equity root. Share Capital is also the
  // UAE chart's (fixtures/verified/ae.json), which it moves from Other
  // equity to Capital.
  'Share Capital': eq('capital', 'contributions'),
  'Proposed Dividends': eq('retainedEarnings', 'distributions'),
  'Current Year Earnings': eq('retainedEarnings', 'other'),
};

/** Circular 99's 343, bonds issued. */
export const BONDS_ISSUED = '343';
const isCircular99Only = (a: AccountInfo) =>
  [BONDS_ISSUED, '221', '222'].some((p) => a.accountNumber?.startsWith(p));

/** TT133 (fixtures/verified/vn.json), by account number prefix. */
const CASH_FLOW_BY_NUMBER: Record<string, CashFlowClass> = {
  '111': cf('cash'),
  '112': cf('cash'),
  '113': cf('cash'),
  '121': cf('investing', 'investments'),
  '128': cf('investing', 'investments'),
  '131': cf('operating', 'receivables'),
  '133': cf('operating', 'taxes'),
  '136': cf('operating', 'otherReceivables'),
  '138': cf('operating', 'otherReceivables'),
  '141': cf('operating', 'otherReceivables'),
  '15': cf('operating', 'inventories'),
  '211': cf('investing', 'fixedAssets'),
  '214': cf('operating', 'depreciation'),
  '217': cf('investing', 'investments'),
  '228': cf('investing', 'investments'),
  '229': cf('operating', 'provisions'),
  '241': cf('investing', 'fixedAssets'),
  '242': cf('operating', 'prepaid'),
  '331': cf('operating', 'payables'),
  '333': cf('operating', 'taxes'),
  '334': cf('operating', 'employees'),
  '335': cf('operating', 'accruals'),
  '336': cf('operating', 'otherPayables'),
  '338': cf('operating', 'otherPayables'),
  '341': cf('financing', 'borrowings'),
  // Circular 99's own accounts, as its B03-DN (Phụ lục IV) has them: bonds
  // issued on 33 and 34, stakes in subsidiaries, joint ventures and
  // associates on 25 and 26. Circular 133's chart has none of them.
  [BONDS_ISSUED]: cf('financing', 'borrowings'),
  '221': cf('investing', 'investments'),
  '222': cf('investing', 'investments'),
  '352': cf('operating', 'provisions'),
  '353': cf('operating', 'otherPayables'),
  '356': cf('operating', 'otherPayables'),
  '413': cf('operating', 'unrealisedExchange'),
};

const EQUITY_BY_NUMBER: Record<string, EquityClass> = {
  '411': eq('capital', 'contributions'),
  '4112': eq('sharePremium', 'contributions'),
  '413': eq('otherEquity', 'other'),
  '418': eq('otherEquity', 'other'),
  '419': eq('otherEquity', 'other'),
  '421': eq('retainedEarnings', 'other'),
  // The year-end summary account: TT133 closes income and expense to it,
  // then its balance to 4212, within retained earnings.
  '911': eq('retainedEarnings', 'other'),
};

/**
 * #89: the US nonprofit chart (fixtures/verified/us-nonprofit.json), by
 * account number prefix. Net assets without donor restrictions take the
 * year's result (the retained earnings column, worded by the pack); with
 * donor restrictions are other equity (#90 adds their releases).
 */
const US_NONPROFIT_CASH_FLOW_BY_NUMBER: Record<string, CashFlowClass> = {
  '10': cf('cash'),
  '11': cf('operating', 'receivables'),
  '12': cf('operating', 'prepaid'),
  '13': cf('operating', 'inventories'),
  '15': cf('investing', 'fixedAssets'),
  '159': cf('operating', 'depreciation'),
  '19': cf('operating', 'temporary'),
  '20': cf('operating', 'payables'),
  '21': cf('operating', 'accruals'),
  '22': cf('operating', 'employees'),
  '23': cf('operating', 'taxes'),
  '24': cf('operating', 'otherPayables'),
  '27': cf('financing', 'borrowings'),
};

const US_NONPROFIT_EQUITY_BY_NUMBER: Record<string, EquityClass> = {
  '31': eq('retainedEarnings', 'other'),
  '32': eq('otherEquity', 'other'),
};

/**
 * #104 P0: the US homeowners' association chart (fixtures/verified/
 * us-hoa.json), numbered as the nonprofit chart is, plus 14xx reserve
 * investments (investing). Its equity reads by the nonprofit's rules: the
 * operating fund balance (31xx) takes the year's result (the retained
 * earnings column); the reserve fund balance (32xx) is other equity, and
 * the transfers between funds (39xx), with no rule, are other equity as
 * the equity root's. P1 reads them by fund.
 */
const US_HOA_CASH_FLOW_BY_NUMBER: Record<string, CashFlowClass> = {
  ...US_NONPROFIT_CASH_FLOW_BY_NUMBER,
  '14': cf('investing', 'investments'),
};

/** The line an equity account's movements take in the cash flow statement. */
export const EQUITY_CASH_FLOW_LINE: Record<EquityMovement, string> = {
  contributions: 'ownerContributions',
  distributions: 'distributions',
  other: 'otherEquity',
};

/* ------------------------------------------------------------------ */
/* Resolution                                                          */
/* ------------------------------------------------------------------ */

interface AccountInfo {
  name: string;
  rootType: string;
  accountType: string | null;
  accountNumber: string | null;
  parentAccount: string | null;
  isGroup: boolean;
}

export interface CompanySetting {
  name: string;
  statement: 'cashFlow' | 'equity';
  account: string;
  section: CashFlowSection | null;
  line: string | null;
  component: EquityComponent | null;
  movement: EquityMovement | null;
}

export const settingName = (statement: string, account: string) =>
  `${statement}:${account}`;

export async function companySettings(fyo: Fyo): Promise<CompanySetting[]> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.StatementClassification, {
    fields: [
      'name',
      'statement',
      'account',
      'section',
      'line',
      'component',
      'movement',
    ],
    orderBy: 'name',
    order: 'asc',
  })) as Record<string, unknown>[];
  return rows.map((r) => ({
    name: String(r.name),
    statement: r.statement as CompanySetting['statement'],
    account: String(r.account),
    section: (r.section as CashFlowSection) || null,
    line: (r.line as string) || null,
    component: (r.component as EquityComponent) || null,
    movement: (r.movement as EquityMovement) || null,
  }));
}

/** TT133's chart: it has the year-end summary account 911 and 4212. */
function isTT133(accounts: AccountInfo[]): boolean {
  const numbers = new Set(accounts.map((a) => a.accountNumber));
  return numbers.has('911') && numbers.has('4212');
}

function byLongestPrefix<T>(
  table: Record<string, T>,
  number: string | null
): T | null {
  if (!number) return null;
  const digits = number.replace(/[^0-9]/g, '');
  for (let n = digits.length; n > 0; n--) {
    const hit = table[digits.slice(0, n)];
    if (hit) return hit;
  }
  return null;
}

export type ChartRules = 'TT133' | 'Standard' | 'US-Nonprofit' | 'US-HOA';

export interface Classification {
  accounts: Map<string, AccountClassification>;
  settings: CompanySetting[];
  chart: ChartRules;
}

/** Every account's cash flow and equity classification for this company. */
export async function loadClassification(fyo: Fyo): Promise<Classification> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.Account, {
    fields: [
      'name',
      'rootType',
      'accountType',
      'accountNumber',
      'parentAccount',
      'isGroup',
    ],
  })) as Record<string, unknown>[];
  const accounts: AccountInfo[] = rows.map((r) => ({
    name: String(r.name),
    rootType: String(r.rootType),
    accountType: (r.accountType as string) || null,
    accountNumber: (r.accountNumber as string) || null,
    parentAccount: (r.parentAccount as string) || null,
    isGroup: Boolean(r.isGroup),
  }));
  const byName = new Map(accounts.map((a) => [a.name, a]));
  const tt133 = isTT133(accounts);
  // #89: the pack stored at setup, not a guess from the accounts.
  const pack = await reportingPack(fyo);
  const chart: ChartRules =
    pack === US_NONPROFIT
      ? 'US-Nonprofit'
      : pack === US_HOA
      ? 'US-HOA'
      : tt133
      ? 'TT133'
      : 'Standard';
  const equityRule = (n: AccountInfo) =>
    chart === 'US-Nonprofit' || chart === 'US-HOA'
      ? byLongestPrefix(US_NONPROFIT_EQUITY_BY_NUMBER, n.accountNumber)
      : chart === 'TT133'
      ? byLongestPrefix(EQUITY_BY_NUMBER, n.accountNumber)
      : EQUITY_BY_NAME[n.name];
  const cashFlowRule = (n: AccountInfo) =>
    chart === 'US-Nonprofit'
      ? byLongestPrefix(US_NONPROFIT_CASH_FLOW_BY_NUMBER, n.accountNumber)
      : chart === 'US-HOA'
      ? byLongestPrefix(US_HOA_CASH_FLOW_BY_NUMBER, n.accountNumber)
      : chart === 'TT133'
      ? byLongestPrefix(CASH_FLOW_BY_NUMBER, n.accountNumber)
      : CASH_FLOW_BY_NAME[n.name];
  const settings = await companySettings(fyo);
  const cashSetting = new Map<string, CashFlowClass>();
  const equitySetting = new Map<string, EquityClass>();
  for (const s of settings) {
    if (s.statement === 'cashFlow' && s.section) {
      cashSetting.set(s.account, { section: s.section, line: s.line });
    }
    if (s.statement === 'equity' && s.component && s.movement) {
      equitySetting.set(s.account, {
        component: s.component,
        movement: s.movement,
      });
    }
  }

  /** The account and its parents, nearest first. */
  const chain = (a: AccountInfo) => {
    const out: AccountInfo[] = [];
    const seen = new Set<string>();
    let cur: AccountInfo | undefined = a;
    while (cur && !seen.has(cur.name)) {
      out.push(cur);
      seen.add(cur.name);
      cur = cur.parentAccount ? byName.get(cur.parentAccount) : undefined;
    }
    return out;
  };

  const equityOf = (a: AccountInfo) => {
    for (const n of chain(a)) {
      const own = equitySetting.get(n.name);
      if (own) return { ...own, source: 'company' as const, from: n.name };
      const rule = equityRule(n);
      if (rule) return { ...rule, source: 'chart' as const, from: n.name };
    }
    if (a.rootType === 'Equity') {
      return {
        ...eq('otherEquity', 'other'),
        source: 'equityRoot' as const,
        from: a.name,
      };
    }
    return null;
  };

  const cashFlowOf = (
    a: AccountInfo,
    equity: AccountClassification['equity']
  ): AccountClassification['cashFlow'] => {
    if (a.rootType === 'Income' || a.rootType === 'Expense') return null;
    for (const n of chain(a)) {
      const own = cashSetting.get(n.name);
      if (own) return { ...own, source: 'company', from: n.name };
      const rule = cashFlowRule(n);
      // These had no rule before: a choice the company made on a group
      // above one of them still counts for it.
      if (rule && chart === 'TT133' && isCircular99Only(n))
        for (const up of chain(n)) {
          const choice = cashSetting.get(up.name);
          if (choice) return { ...choice, source: 'company', from: up.name };
        }
      if (rule) return { ...rule, source: 'chart', from: n.name };
      const byType = n.accountType ? CASH_FLOW_BY_TYPE[n.accountType] : null;
      if (byType) return { ...byType, source: 'accountType', from: n.name };
    }
    if (equity) {
      return {
        section: 'financing',
        line: EQUITY_CASH_FLOW_LINE[equity.movement],
        source: 'equity',
        from: equity.from,
      };
    }
    return null;
  };

  const out = new Map<string, AccountClassification>();
  for (const a of accounts) {
    const isPL = a.rootType === 'Income' || a.rootType === 'Expense';
    const equity = isPL ? null : equityOf(a);
    out.set(a.name, {
      account: a.name,
      rootType: a.rootType,
      accountType: a.accountType,
      accountNumber: a.accountNumber,
      parentAccount: a.parentAccount,
      isGroup: a.isGroup,
      equity,
      cashFlow: cashFlowOf(a, equity),
    });
  }
  return { accounts: out, settings, chart };
}
