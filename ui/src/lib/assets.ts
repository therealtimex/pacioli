/**
 * r20: the fixed asset register (#37, GET /api/view/fixed-assets?asOf) and
 * the prepaid and deferred schedules (#38, GET /api/view/allocations?asOf),
 * as the views return them (agent-tools/tools/fixedAssets.ts registerView,
 * allocations.ts allocationsView). Pure: no Vue, no DOM (tested in
 * ui/tests/testApprovalUi.spec.ts).
 */
import { toUnits, unitsToString } from './money';

/**
 * The register's statuses, as models/fixedAssets/fixedAssets.ts
 * RegisterLine['status'] has them (a test compares the two).
 */
export const ASSET_STATUSES = [
  'Not in service',
  'In service',
  'Fully depreciated',
  'Disposed',
] as const;
export type AssetStatus = typeof ASSET_STATUSES[number];

/** Each status's words (i18n keys) and badge. */
export const ASSET_STATUS: Record<
  AssetStatus,
  { key: string; variant: 'info' | 'success' | 'default' | 'outline' }
> = {
  'Not in service': { key: 'assets.status.notInService', variant: 'info' },
  'In service': { key: 'assets.status.inService', variant: 'success' },
  'Fully depreciated': {
    key: 'assets.status.fullyDepreciated',
    variant: 'default',
  },
  Disposed: { key: 'assets.status.disposed', variant: 'outline' },
};

/**
 * The schedules' kinds, as models/allocations/allocations.ts AllocationKind
 * has them (a test compares the two).
 */
export const ALLOCATION_KINDS = [
  'Prepaid Expense',
  'Deferred Revenue',
] as const;
export type AllocationKind = typeof ALLOCATION_KINDS[number];
export const ALLOCATION_KIND_KEY: Record<AllocationKind, string> = {
  'Prepaid Expense': 'schedules.kind.prepaid',
  'Deferred Revenue': 'schedules.kind.deferred',
};

export interface RegisterAsset {
  asset: string;
  name: string;
  status: string;
  inServiceDate: string;
  cost: string;
  residualValue: string;
  usefulLifeMonths: number;
  firstMonthRule: string;
  accumulatedDepreciation: string;
  netBookValue: string;
  /** What the schedule reaches by the date (posted or not). */
  scheduledToDate: string;
  disposal: { entry: string; date: string } | null;
  /** Brought in part-way: as at that month end, depreciated so far. */
  opening: {
    date: string;
    accumulatedDepreciation: string;
    remainingLifeMonths: number;
  } | null;
  accounts: { asset: string; accumulated: string; expense: string };
  /** task k113 (issue 113 C3/C7): a cooperative's indivisible asset. */
  indivisible?: true;
  /** Where it came from (Art. 88), or null when not filled in. */
  fundingSource?: string | null;
}

/**
 * task k113 (issue 113 C7, c113 FU 10): GET /api/view/fixed-assets's
 * `indivisibleBook` (get_indivisible_book), for a cooperative only.
 */
export interface IndivisibleBookView {
  asOf: string;
  groups: {
    fundingSource: string | null;
    assets: string[];
    cost: string;
    bookValue: string;
  }[];
  total: { count: number; cost: string; bookValue: string };
  funds: { fund: string; account: string; balance: string }[];
  words: string[];
}

/** A "Came from" value's locale key ("state-land" → coop.source.stateLand). */
export function sourceKey(v: string | null | undefined): string | null {
  const k: Record<string, string> = {
    'state-land': 'coop.source.stateLand',
    'indivisible-fund': 'coop.source.indivisibleFund',
    'state-support': 'coop.source.stateSupport',
    gift: 'coop.source.gift',
    'community-works': 'coop.source.communityWorks',
    charter: 'coop.source.charter',
  };
  return v ? k[v] ?? null : null;
}

export interface LedgerTieRow {
  account: string;
  ledger: string;
  register: string;
}

/** Why an account is in `unregisteredAccounts` (models/fixedAssets/unregistered.ts). */
export type UnregisteredReason =
  | 'NO_REGISTERED_ASSET'
  | 'OPENING_LATER'
  | 'CREDIT_BALANCE'
  | 'WRONG_SIDE';

/**
 * Task fa4 (issue 246 round 4): a fixed asset or accumulated depreciation
 * account with a balance that no asset in this register view uses.
 */
export interface UnregisteredRow extends LedgerTieRow {
  kind: 'asset' | 'accumulated';
  reason: UnregisteredReason;
  /** The earliest later opening of an asset registered on it. */
  registeredFrom: string | null;
  registeredAssets: string[];
  /** pl since task fa6 (absent from an older server's answer). */
  words: { en: string; vi: string; pl?: string };
}

export interface FixedAssetRegister {
  asOf: string;
  assets: RegisterAsset[];
  /** Of the assets not disposed. */
  totals: {
    cost: string;
    accumulatedDepreciation: string;
    netBookValue: string;
  };
  ledger: {
    assetAccounts: LedgerTieRow[];
    accumulatedDepreciationAccounts: LedgerTieRow[];
    unregisteredAccounts?: UnregisteredRow[];
    ties: boolean;
  };
}

/** The accounts with a balance that no asset in this view uses. */
export const unregisteredRows = (r: FixedAssetRegister): UnregisteredRow[] =>
  r.ledger.unregisteredAccounts ?? [];

export interface AllocationSchedule {
  schedule: string;
  kind: string;
  source: { schemaName: string; name: string } | null;
  openingDate: string | null;
  total: string;
  startMonth: string;
  months: number;
  monthly: string;
  balanceAccount: string;
  targetAccount: string;
  monthsEnded: number;
  scheduledToDate: string;
  posted: string;
  remaining: string;
}

export interface AllocationsView {
  asOf: string;
  schedules: AllocationSchedule[];
  ledger: { account: string; ledger: string; remaining: string }[];
  ties: boolean;
  /** issue 255: balances in advance no schedule covers; absent when none. */
  accountsWithoutSchedule?: AccountWithoutSchedule[];
  /** issue 319: posted bills no schedule spreads; absent when none. */
  billsWithoutSchedule?: { name: string; account: string; words: ServerWords }[];
  /** issue 319: the same for invoices on income in advance. */
  invoicesWithoutSchedule?: {
    name: string;
    account: string;
    words: ServerWords;
  }[];
  /** issue 319, Vietnam: such income that customers haven't paid yet. */
  unpaidDeferred?: { invoice: string; account: string; words: ServerWords }[];
  /** issue 319: schedules spreading more than their source has. */
  aboveSource?: { schedules: string[]; words: ServerWords }[];
  /** issue 282: schedules whose source is cancelled; absent when none. */
  sourceCancelled?: { schedule: string; words: ServerWords }[];
  /** issue 283: schedules whose source was returned; absent when none. */
  returned?: { schedule: string; state: string; words: ServerWords }[];
}

/** The server's sentence; Polish only where it has one. */
export interface ServerWords {
  en: string;
  vi: string;
  pl?: string;
}

export interface AccountWithoutSchedule {
  account: string;
  kind: string;
  balance: string;
  reason: 'NO_SCHEDULE' | 'STARTS_LATER' | 'LATER_OTHER_AMOUNT' | 'WRONG_SIDE';
  words: ServerWords;
}

/** a − b, exactly; null when either is not an amount. */
function minus(a: string, b: string): bigint | null {
  const x = toUnits(a);
  const y = toUnits(b);
  return x === null || y === null ? null : x - y;
}

export interface TieRow {
  account: string;
  /** Which side of the register the account is on (an i18n key). */
  kindKey: string;
  ledger: string;
  /** The register's (or the schedules' remaining) amount. */
  expected: string;
  /** ledger − expected, exactly. */
  difference: string;
  ties: boolean;
}

function tieRow(
  account: string,
  kindKey: string,
  ledger: string,
  expected: string
): TieRow {
  const d = minus(ledger, expected);
  return {
    account,
    kindKey,
    ledger,
    expected,
    difference: d === null ? '' : unitsToString(d),
    ties: d === 0n,
  };
}

/**
 * The register next to the ledger, account by account, with each difference;
 * last, the accounts no asset in this view uses (task fa4).
 */
export function registerTie(r: FixedAssetRegister): TieRow[] {
  return [
    ...r.ledger.assetAccounts.map((a) =>
      tieRow(a.account, 'assets.tie.asset', a.ledger, a.register)
    ),
    ...r.ledger.accumulatedDepreciationAccounts.map((a) =>
      tieRow(a.account, 'assets.tie.accumulated', a.ledger, a.register)
    ),
    ...unregisteredRows(r).map((a) =>
      tieRow(a.account, `assets.tie.${a.kind}`, a.ledger, a.register)
    ),
  ];
}

/** The sentence in `lang`, or in English, with the language it is in. */
export function serverWords(
  words: ServerWords,
  lang: 'en' | 'vi' | 'pl'
): { text: string; lang: string } {
  const text = words[lang];
  return text ? { text, lang } : { text: words.en, lang: 'en' };
}

/** Whether every compared account agrees (`ties` also counts issue 255's). */
export const schedulesAgree = (v: AllocationsView): boolean =>
  scheduleTie(v).every((r) => r.ties);

/** A balance that a later schedule starts from needs nothing from anyone. */
export const needsLooking = (v: AllocationsView): boolean =>
  Boolean(v.billsWithoutSchedule?.length) ||
  Boolean(v.invoicesWithoutSchedule?.length) ||
  (v.accountsWithoutSchedule ?? []).some((x) => x.reason !== 'STARTS_LATER');

/** The schedules a cancelled or returned source stopped or changed. */
export const changedSchedules = (
  v: AllocationsView
): { schedule: string; words: ServerWords }[] => [
  ...(v.sourceCancelled ?? []),
  ...(v.returned ?? []),
];

/** The schedules' remaining next to each balance account's ledger balance. */
export function scheduleTie(v: AllocationsView): TieRow[] {
  return v.ledger.map((a) =>
    tieRow(a.account, 'schedules.tie.balance', a.ledger, a.remaining)
  );
}

/**
 * Depreciation the schedule has reached by the date but not yet posted
 * (scheduledToDate − accumulated), for an asset still on the books; null
 * when there is none (or the asset is disposed: its schedule ended).
 */
export function unpostedDepreciation(a: RegisterAsset): string | null {
  if (a.status === 'Disposed') return null;
  const d = minus(a.scheduledToDate, a.accumulatedDepreciation);
  return d !== null && d > 0n ? unitsToString(d) : null;
}

/** Allocations reached by the date but not yet posted; null when none. */
export function unpostedAllocation(s: AllocationSchedule): string | null {
  const d = minus(s.scheduledToDate, s.posted);
  return d !== null && d > 0n ? unitsToString(d) : null;
}

/** The status's words key and badge; an unknown status keeps its own text. */
export function assetStatus(status: string): {
  label: string;
  labelKey: boolean;
  variant: 'info' | 'success' | 'default' | 'outline';
} {
  const s = ASSET_STATUS[status as AssetStatus];
  return s
    ? { label: s.key, labelKey: true, variant: s.variant }
    : { label: status, labelKey: false, variant: 'outline' };
}

/** The kind's words key; an unknown kind keeps its own text. */
export function allocationKind(kind: string): {
  label: string;
  labelKey: boolean;
} {
  const k = ALLOCATION_KIND_KEY[kind as AllocationKind];
  return k ? { label: k, labelKey: true } : { label: kind, labelKey: false };
}

/** YYYY-MM plus n − 1 months: the schedule's last month. */
export function lastMonth(startMonth: string, months: number): string {
  const m = /^(\d{4})-(\d{2})$/.exec(startMonth);
  if (!m || months < 1) return '';
  const i = Number(m[1]) * 12 + Number(m[2]) - 1 + months - 1;
  return `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`;
}
