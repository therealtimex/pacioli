/**
 * Pacioli (#113 C1, core r139; team/agent-dev/plan-113.md row C1, the
 * lead's L-1 and L-5; words: team/core-dev/words-c1.md with Product/UX's
 * notes in PRODUCTUX-words-c1.md): a Vietnamese cooperative's charter and
 * its members, by day. A preview until a Vietnamese accountant has
 * reviewed it.
 *
 * - **The charter's rules** (CooperativeCharter): each change is a whole
 *   set of rules from its day (`effectiveFrom`), one per day. The rules on
 *   a day are the latest change on or before it. Rows are never
 *   rewritten; the owner withdraws the latest (agent-tools/cooperative.ts).
 * - **The members** (CooperativeMember): one row per change of one member
 *   from its day: admitted or changed to a kind (official, associate with
 *   capital, associate without), or left. A member's changes are in day
 *   order, each later than the one before. **Leaving on a day** keeps the
 *   member's kind through that day (their capital is settled on it), and
 *   they are no member from the next.
 * - **The Law's floors** the charter is held to: the Law on Cooperatives
 *   2023 (17/2023/QH15), Art. 84 (the indivisible funds) and Art. 86 (at
 *   least 51% paid out by use). Circular 71/2024 isn't read yet and isn't
 *   cited.
 */
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import { storedCalendarDate } from 'utils/dates';

export const COOPERATIVE = 'cooperative';
/** 100% in hundredths of a percent. */
export const WHOLE = 10000;

export const COOP_KINDS = ['cooperative', 'union'] as const;
export type CoopKind = typeof COOP_KINDS[number];
export const COOP_KIND_LABELS: Record<CoopKind, string> = {
  cooperative: 'Cooperative',
  union: 'Union of cooperatives',
};
/** Art. 84: the indivisible funds' least share of income from others. */
export const INDIVISIBLE_FLOOR: Record<CoopKind, number> = {
  cooperative: 500,
  union: 1000,
};
/** Art. 86: the least share of income from members paid out by use. */
export const USE_SHARE_FLOOR = 5100;

export const EXTERNAL_BASES = ['capital', 'use'] as const;
export type ExternalBasis = typeof EXTERNAL_BASES[number];
export const EXTERNAL_BASIS_LABELS: Record<ExternalBasis, string> = {
  capital: 'by capital',
  use: 'by use',
};
export const USE_MEASURES = ['sales', 'purchases'] as const;
export type UseMeasure = typeof USE_MEASURES[number];
export const USE_MEASURE_LABELS: Record<UseMeasure, string> = {
  sales: 'Sales to members',
  purchases: 'Purchases from members',
};

export const MEMBER_KINDS = [
  'official',
  'associate-capital',
  'associate',
] as const;
export type MemberKind = typeof MEMBER_KINDS[number];
export const MEMBER_KIND_LABELS: Record<MemberKind, string> = {
  official: 'Official member',
  'associate-capital': 'Associate member with capital',
  associate: 'Associate member without capital',
};
/** The kinds that hold capital (members' capital rows name them). */
export const CAPITAL_KINDS: readonly MemberKind[] = [
  'official',
  'associate-capital',
];
export const LEFT = 'left';
export type MemberRowKind = MemberKind | typeof LEFT;

/** The card's labels, said once (words-c1 C1-2, Product/UX S4-1). */
export const CHARTER_FIELD_LABELS = {
  coopKind: 'Kind',
  funds: 'Funds',
  useShare: 'Share paid out by use',
  externalBasis: 'Income from others is paid out',
  useMeasure: 'Use is measured by',
  minInternalRatio: 'Lowest share of business with members',
} as const;
export type CharterField = keyof typeof CHARTER_FIELD_LABELS;

/** words-c1 C1-1: the setup note. */
export const COOPERATIVE_PREVIEW_NOTE =
  "Pacioli keeps a cooperative's members, their capital, business with members and the year's income distribution. Circular 71/2024's own statements come later. Until a Vietnamese accountant has reviewed it, every figure is a preview.";
/** Product/UX words-c1 Q1: the empty Members card. */
export const NO_MEMBERS_NOTE =
  "No members yet. Admitting the first one adds the account for members' capital.";

export interface CharterFund {
  name: string;
  /** Hundredths of a percent of income from members. */
  internalShare: number;
  /** Hundredths of a percent of income from others. */
  externalShare: number;
  indivisible: boolean;
  /** Its account (models/cooperative/accounts.ts). */
  account: string;
}

export interface CharterRules {
  coopKind: CoopKind;
  funds: CharterFund[];
  useShare: number;
  externalBasis: ExternalBasis;
  useMeasure: UseMeasure;
  useMeasureItemGroup: string | null;
  useMeasureAccount: string | null;
  minInternalRatio: number | null;
}

export interface CharterChange extends CharterRules {
  /** The row's name. */
  name: string;
  seq: number;
  /** Its approver action id (how the owner names it to withdraw it). */
  change: string;
  effectiveFrom: string;
  approverId: string;
  reason: string;
}

export interface MemberRow {
  name: string;
  seq: number;
  party: string;
  memberKind: MemberRowKind;
  effectiveFrom: string;
  approverId: string;
  reason: string;
  /** Its approver action id (how the owner names it to withdraw it). */
  change: string;
}

const isoOf = (v: unknown): string =>
  v instanceof Date
    ? storedCalendarDate(v) ?? ''
    : String(v ?? '').slice(0, 10);

const intOrNull = (v: unknown): number | null =>
  v === null || v === undefined || v === '' ? null : Number(v);

/** The charter's changes in force (not withdrawn), oldest day first. */
export async function charterChanges(fyo: Fyo): Promise<CharterChange[]> {
  if (!fyo.schemaMap[ModelNameEnum.CooperativeCharter]) return [];
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.CooperativeCharter, {
    fields: ['name'],
    filters: { withdrawn: false },
  })) as { name: string }[];
  const out: CharterChange[] = [];
  for (const { name } of rows) {
    const d = await fyo.doc.getDoc(ModelNameEnum.CooperativeCharter, name);
    out.push({
      name: String(d.name),
      seq: Number(d.name),
      change: String(d.actionId ?? ''),
      effectiveFrom: isoOf(d.effectiveFrom),
      approverId: String(d.approverId ?? ''),
      reason: String(d.reason ?? ''),
      coopKind: String(d.coopKind) as CoopKind,
      funds: ((d.funds ?? []) as Record<string, unknown>[]).map((f) => ({
        name: String(f.fundName ?? ''),
        internalShare: Number(f.internalShare ?? 0),
        externalShare: Number(f.externalShare ?? 0),
        indivisible: Boolean(f.indivisible),
        account: String(f.account ?? ''),
      })),
      useShare: Number(d.useShare ?? 0),
      externalBasis: String(d.externalBasis) as ExternalBasis,
      useMeasure: String(d.useMeasure) as UseMeasure,
      useMeasureItemGroup: (d.useMeasureItemGroup as string) || null,
      useMeasureAccount: (d.useMeasureAccount as string) || null,
      minInternalRatio: intOrNull(d.minInternalRatio),
    });
  }
  return out.sort((a, b) =>
    a.effectiveFrom === b.effectiveFrom
      ? a.seq - b.seq
      : a.effectiveFrom < b.effectiveFrom
      ? -1
      : 1
  );
}

/** The charter's rules on `day`, or null when none are recorded by then. */
export function charterOn(
  changes: CharterChange[],
  day: string
): CharterChange | null {
  let found: CharterChange | null = null;
  for (const c of changes) if (c.effectiveFrom <= day) found = c;
  return found;
}

const sameFunds = (a: CharterFund[], b: CharterFund[]) =>
  a.length === b.length &&
  a.every(
    (f, i) =>
      f.name === b[i].name &&
      f.internalShare === b[i].internalShare &&
      f.externalShare === b[i].externalShare &&
      f.indivisible === b[i].indivisible
  );

/** The fields a change sets differently from the rules before it. */
export function changedCharterFields(
  rules: CharterRules,
  before: CharterRules | null
): CharterField[] {
  const all = Object.keys(CHARTER_FIELD_LABELS) as CharterField[];
  if (!before)
    return all.filter(
      (f) => f !== 'minInternalRatio' || rules.minInternalRatio !== null
    );
  return all.filter((f) => {
    if (f === 'funds') return !sameFunds(rules.funds, before.funds);
    if (f === 'useMeasure')
      return (
        rules.useMeasure !== before.useMeasure ||
        rules.useMeasureItemGroup !== before.useMeasureItemGroup ||
        rules.useMeasureAccount !== before.useMeasureAccount
      );
    return rules[f] !== before[f];
  });
}

const listWords = (xs: string[]) =>
  xs.length < 2
    ? xs.join('')
    : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`;

/** words-c1: "From {date}: {changed fields}, decided by {approver}." */
export function charterChangeWords(
  change: CharterChange,
  before: CharterRules | null
): string {
  const fields = changedCharterFields(change, before).map(
    (f) => CHARTER_FIELD_LABELS[f]
  );
  return `From ${change.effectiveFrom}: ${listWords(fields)}, decided by ${
    change.approverId
  }.`;
}

/** The member register's rows in force (not withdrawn), as recorded. */
export async function memberRows(fyo: Fyo): Promise<MemberRow[]> {
  if (!fyo.schemaMap[ModelNameEnum.CooperativeMember]) return [];
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.CooperativeMember, {
    fields: [
      'name',
      'party',
      'memberKind',
      'effectiveFrom',
      'approverId',
      'reason',
      'actionId',
    ],
    filters: { withdrawn: false },
  })) as Record<string, unknown>[];
  return rows
    .map(
      (r): MemberRow => ({
        name: String(r.name),
        seq: Number(r.name),
        party: String(r.party),
        memberKind: String(r.memberKind) as MemberRowKind,
        effectiveFrom: isoOf(r.effectiveFrom),
        approverId: String(r.approverId ?? ''),
        reason: String(r.reason ?? ''),
        change: String(r.actionId ?? ''),
      })
    )
    .sort((a, b) =>
      a.effectiveFrom === b.effectiveFrom
        ? a.seq - b.seq
        : a.effectiveFrom < b.effectiveFrom
        ? -1
        : 1
    );
}

/** One member's rows, in day order. */
export const rowsOf = (rows: MemberRow[], party: string) =>
  rows.filter((r) => r.party === party);

export type MemberStatus =
  | { kind: MemberKind; since: string }
  | { left: string }
  | null;

/**
 * A party's standing on `day`: their kind (since the change that set it),
 * `left` with their last day when they left before `day`, or null when
 * they weren't admitted by then.
 */
export function memberStatusOn(
  rows: MemberRow[],
  party: string,
  day: string
): MemberStatus {
  let status: MemberStatus = null;
  for (const r of rowsOf(rows, party)) {
    if (r.memberKind === LEFT) {
      // The leaving day is their last as a member.
      if (r.effectiveFrom < day) status = { left: r.effectiveFrom };
      else break;
    } else if (r.effectiveFrom <= day)
      status = { kind: r.memberKind, since: r.effectiveFrom };
    else break;
  }
  return status;
}

/** An official member on `day`: only business with one is with members (Art. 4). */
export function isOfficialOn(
  rows: MemberRow[],
  party: string,
  day: string
): boolean {
  const status = memberStatusOn(rows, party, day);
  return !!status && 'kind' in status && status.kind === 'official';
}

/** The members on `day`, in the order first admitted. */
export function membersOn(
  rows: MemberRow[],
  day: string
): { party: string; kind: MemberKind; since: string }[] {
  const parties = [...new Set(rows.map((r) => r.party))];
  const out: { party: string; kind: MemberKind; since: string }[] = [];
  for (const party of parties) {
    const s = memberStatusOn(rows, party, day);
    if (s && 'kind' in s) out.push({ party, ...s });
  }
  return out;
}

/** The stored members' capital account, or null before the first member. */
export async function membersCapitalAccountOf(
  fyo: Fyo
): Promise<string | null> {
  if (!fyo.schemaMap[ModelNameEnum.CooperativeSettings]) return null;
  const v = await fyo.getValue(
    ModelNameEnum.CooperativeSettings,
    ModelNameEnum.CooperativeSettings,
    'membersCapitalAccount'
  );
  return (v as string) || null;
}

/**
 * #113 task r113 (lead's decision): what a member who left on `left` held
 * of members' capital on that day (credit less debit of their posted rows
 * dated on or before it), and the debits naming them dated after it (what
 * has been returned or moved out since). Credits after leaving never count:
 * after leaving, their capital can only go down, by at most `held`.
 * Posted, not reversed rows only: drafts hold nothing back.
 */
export async function capitalAtLeaving(
  fyo: Fyo,
  party: string,
  left: string
): Promise<{ held: Money; returned: Money }> {
  let held = fyo.pesa(0);
  let returned = fyo.pesa(0);
  const capital = await membersCapitalAccountOf(fyo);
  if (!capital || !party) return { held, returned };
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['date', 'debit', 'credit'],
    filters: { account: capital, party, reverted: false },
  })) as { date: unknown; debit: unknown; credit: unknown }[];
  for (const r of rows) {
    const debit = fyo.pesa(String(r.debit ?? 0));
    if (isoOf(r.date) <= left)
      held = held.add(fyo.pesa(String(r.credit ?? 0))).sub(debit);
    else returned = returned.add(debit);
  }
  return { held, returned };
}

/** A share in words: 5100 → "51%", 1250 → "12.5%". */
export function percentWords(hundredths: number): string {
  const whole = Math.floor(hundredths / 100);
  const rest = hundredths % 100;
  if (!rest) return `${whole}%`;
  return `${whole}.${String(rest).padStart(2, '0').replace(/0$/, '')}%`;
}
