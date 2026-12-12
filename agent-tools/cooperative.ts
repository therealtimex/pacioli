/**
 * Pacioli (#113 C1, core r139; plan-113 row C1, the lead's L-5; words:
 * team/core-dev/words-c1.md with Product/UX's notes): a cooperative's
 * charter and members, written by the owner only (POST
 * /api/approvals/settings `cooperativeCharter`, `cooperativeMember` and
 * their withdrawals), each recorded as an approver action. Admitting a
 * member is the cooperative's decision, not an agent's. Nothing here posts.
 *
 * Refused in words, with nothing saved: a company that isn't a cooperative
 * on the day (NOT_A_COOPERATIVE); a charter below the Law's floors
 * (CHARTER_USE_SHARE_LOW, CHARTER_INDIVISIBLE_LOW) or whose funds take
 * more than 100% (CHARTER_FUNDS_OVER); a charter day already taken
 * (CHARTER_DATE_TAKEN); a member change not later than that member's
 * latest (MEMBER_DATES_ORDER); a change or leaving for someone who isn't a
 * member (MEMBER_NOT_ADMITTED). The accounts are made on first use
 * (models/cooperative/accounts.ts).
 */
import type { Fyo } from 'fyo';
import { withDbTransaction } from 'models/dbTransaction';
import {
  organizationTypeOn,
  companyCountryCode,
} from 'models/organizationType';
import {
  CAPITAL_KINDS,
  charterChanges,
  charterChangeWords,
  CharterChange,
  CharterFund,
  charterOn,
  CharterRules,
  changedCharterFields,
  COOPERATIVE,
  COOPERATIVE_PREVIEW_NOTE,
  COOP_KINDS,
  COOP_KIND_LABELS,
  CoopKind,
  EXTERNAL_BASES,
  EXTERNAL_BASIS_LABELS,
  ExternalBasis,
  INDIVISIBLE_FLOOR,
  LEFT,
  MEMBER_KINDS,
  MEMBER_KIND_LABELS,
  MemberKind,
  MemberRow,
  membersCapitalAccountOf,
  memberRows,
  membersOn,
  memberStatusOn,
  NO_MEMBERS_NOTE,
  percentWords,
  rowsOf,
  USE_MEASURES,
  USE_MEASURE_LABELS,
  USE_SHARE_FLOOR,
  UseMeasure,
  WHOLE,
} from 'models/cooperative/cooperative';
import {
  CoopAccount,
  CooperativeAccountError,
  ensureFundAccount,
  ensureMemberAccounts,
} from 'models/cooperative/accounts';
import { ModelNameEnum } from 'models/types';
import { storedCalendarDate } from 'utils/dates';
import type { Money } from 'pesa';
import { AgentToolError, fieldError } from './errors';
import { moneyToString } from './money';
import { recordApproverAction } from './selfApproval';

const NOTHING = 'Nothing was saved.';

export interface Who {
  approverId: string;
  approverKind: 'human' | 'delegate';
  reason: string;
}

async function companyName(fyo: Fyo): Promise<string> {
  const v = await fyo.getValue(
    ModelNameEnum.AccountingSettings,
    ModelNameEnum.AccountingSettings,
    'companyName'
  );
  return (v as string) || 'This company';
}

/** words-c1 NOT_A_COOPERATIVE, with Product/UX's S4: the last sentence a step. */
export async function requireCooperativeOn(
  fyo: Fyo,
  day: string,
  field: string
): Promise<void> {
  const type = await organizationTypeOn(fyo, day);
  if (type === COOPERATIVE) return;
  const vn = (await companyCountryCode(fyo)) === 'vn';
  throw new AgentToolError(
    'BUSINESS_RULE_VIOLATION',
    `${await companyName(
      fyo
    )} isn't set up as a cooperative, so it has no charter or members. ${
      vn
        ? "To keep a cooperative's books, change its organization type to Cooperative in Settings."
        : "Pacioli keeps a cooperative's books only for a company in Vietnam: to keep them, set up a new company in Vietnam with Cooperative as its type."
    }`,
    { field, reason: 'NOT_A_COOPERATIVE', organizationType: type, day, vn }
  );
}

function accountRefusal(e: unknown): never {
  if (e instanceof CooperativeAccountError)
    throw new AgentToolError('BUSINESS_RULE_VIOLATION', e.message, {
      reason: e.code,
      ...e.facts,
    });
  throw e;
}

/** A percentage from 0 to 100 with at most two decimals, in hundredths. */
function requirePercent(field: string, v: unknown): number {
  const text =
    typeof v === 'number' && Number.isFinite(v)
      ? String(v)
      : typeof v === 'string'
      ? v.trim()
      : '';
  const m = /^(\d{1,3})(?:\.(\d{1,2}))?$/.exec(text);
  const h = m ? Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0')) : NaN;
  if (!m || h > WHOLE)
    throw new AgentToolError(
      'VALIDATION_ERROR',
      `A share is a percentage from 0 to 100, with at most two decimals (such as 5 or 12.5). ${NOTHING}`,
      { field, reason: 'CHARTER_PERCENT_INVALID' }
    );
  return h;
}

function requireOneOf<T extends string>(
  field: string,
  v: unknown,
  values: readonly T[]
): T {
  if (!(values as readonly unknown[]).includes(v))
    throw fieldError(
      field,
      `give one of ${values.map((x) => `"${x}"`).join(', ')}. ${NOTHING}`
    );
  return v as T;
}

const lines = (xs: string[]) => xs.join(' ');

const madeWords = (made: CoopAccount[]) =>
  lines(
    made
      .filter((a) => a.created)
      .map((a) => `Made the account ${a.name} for ${a.what}.`)
  );

// ---------------------------------------------------------------- charter

export interface CharterInput {
  date: string;
  kind: string;
  funds?: {
    name: string;
    /** Of income from members, a percentage string ("5", "12.5"). */
    fromMembersPercent: string | number;
    /** Of income from others. */
    fromOthersPercent: string | number;
    indivisible?: boolean;
  }[];
  useSharePercent: string | number;
  externalBasis: string;
  useMeasure: string;
  useMeasureItemGroup?: string | null;
  useMeasureAccount?: string | null;
  minInternalPercent?: string | number | null;
}

export interface CharterFundView {
  name: string;
  fromMembersPercent: string;
  fromOthersPercent: string;
  indivisible: boolean;
  account: string;
}

export interface CharterView {
  effectiveFrom: string;
  kind: CoopKind;
  kindLabel: string;
  funds: CharterFundView[];
  useSharePercent: string;
  externalBasis: ExternalBasis;
  externalBasisLabel: string;
  useMeasure: UseMeasure;
  useMeasureLabel: string;
  useMeasureItemGroup: string | null;
  useMeasureAccount: string | null;
  minInternalPercent: string | null;
  decidedBy: string;
}

const charterView = (c: CharterChange): CharterView => ({
  effectiveFrom: c.effectiveFrom,
  kind: c.coopKind,
  kindLabel: COOP_KIND_LABELS[c.coopKind],
  funds: c.funds.map((f) => ({
    name: f.name,
    fromMembersPercent: percentWords(f.internalShare),
    fromOthersPercent: percentWords(f.externalShare),
    indivisible: f.indivisible,
    account: f.account,
  })),
  useSharePercent: percentWords(c.useShare),
  externalBasis: c.externalBasis,
  externalBasisLabel: EXTERNAL_BASIS_LABELS[c.externalBasis],
  useMeasure: c.useMeasure,
  useMeasureLabel: USE_MEASURE_LABELS[c.useMeasure],
  useMeasureItemGroup: c.useMeasureItemGroup,
  useMeasureAccount: c.useMeasureAccount,
  minInternalPercent:
    c.minInternalRatio === null ? null : percentWords(c.minInternalRatio),
  decidedBy: c.approverId,
});

export interface CharterResult {
  date: string;
  changed: boolean;
  actionId: string | null;
  charter: CharterView | null;
  words: string;
}

async function rulesOf(
  fyo: Fyo,
  input: CharterInput
): Promise<
  Omit<CharterRules, 'funds'> & { funds: Omit<CharterFund, 'account'>[] }
> {
  const F = 'cooperativeCharter';
  const coopKind = requireOneOf(`${F}.kind`, input.kind, COOP_KINDS);
  const funds: Omit<CharterFund, 'account'>[] = [];
  for (const [i, f] of (input.funds ?? []).entries()) {
    const name = typeof f.name === 'string' ? f.name.trim() : '';
    if (!name)
      throw fieldError(`${F}.funds[${i}].name`, `name the fund. ${NOTHING}`);
    if (funds.some((x) => x.name === name))
      throw new AgentToolError(
        'VALIDATION_ERROR',
        `The fund ${name} is named twice: give each fund once. ${NOTHING}`,
        { field: `${F}.funds[${i}].name`, reason: 'CHARTER_FUND_TWICE', name }
      );
    funds.push({
      name,
      internalShare: requirePercent(
        `${F}.funds[${i}].fromMembersPercent`,
        f.fromMembersPercent
      ),
      externalShare: requirePercent(
        `${F}.funds[${i}].fromOthersPercent`,
        f.fromOthersPercent
      ),
      indivisible: Boolean(f.indivisible),
    });
  }
  const useShare = requirePercent(
    `${F}.useSharePercent`,
    input.useSharePercent
  );
  const externalBasis = requireOneOf(
    `${F}.externalBasis`,
    input.externalBasis,
    EXTERNAL_BASES
  );
  const useMeasure = requireOneOf(
    `${F}.useMeasure`,
    input.useMeasure,
    USE_MEASURES
  );
  const useMeasureItemGroup = input.useMeasureItemGroup?.trim() || null;
  if (
    useMeasureItemGroup &&
    !(await fyo.db.exists(ModelNameEnum.ItemGroup, useMeasureItemGroup))
  )
    throw fieldError(
      `${F}.useMeasureItemGroup`,
      `"${useMeasureItemGroup}" is not an item group in this company. ${NOTHING}`,
      'NOT_FOUND'
    );
  const useMeasureAccount = input.useMeasureAccount?.trim() || null;
  if (useMeasureAccount) {
    const isGroup = await fyo.getValue(
      ModelNameEnum.Account,
      useMeasureAccount,
      'isGroup'
    );
    if (
      !(await fyo.db.exists(ModelNameEnum.Account, useMeasureAccount)) ||
      isGroup
    )
      throw fieldError(
        `${F}.useMeasureAccount`,
        `"${useMeasureAccount}" is not an account that takes postings in this company. ${NOTHING}`,
        'NOT_FOUND'
      );
  }
  const minInternalRatio =
    input.minInternalPercent === undefined ||
    input.minInternalPercent === null ||
    input.minInternalPercent === ''
      ? null
      : requirePercent(`${F}.minInternalPercent`, input.minInternalPercent);

  // The Law's floors and the 100% ceiling.
  for (const [key, from] of [
    ['internalShare', 'from members'],
    ['externalShare', 'from others'],
  ] as const) {
    const n = funds.reduce((s, f) => s + f[key], 0);
    if (n > WHOLE)
      throw new AgentToolError(
        'BUSINESS_RULE_VIOLATION',
        `The funds take ${percentWords(
          n
        )} of income ${from}; together they can take at most 100%. ${NOTHING}`,
        {
          field: `${F}.funds`,
          reason: 'CHARTER_FUNDS_OVER',
          side: key === 'internalShare' ? 'members' : 'others',
          percent: n,
        }
      );
  }
  const indivisible = funds
    .filter((f) => f.indivisible)
    .reduce((s, f) => s + f.externalShare, 0);
  if (indivisible < INDIVISIBLE_FLOOR[coopKind])
    throw new AgentToolError(
      'BUSINESS_RULE_VIOLATION',
      `The indivisible funds take at least ${percentWords(
        INDIVISIBLE_FLOOR[coopKind]
      )} of income from others for a ${COOP_KIND_LABELS[
        coopKind
      ].toLowerCase()} (Law on Cooperatives 2023, Art. 84). ${percentWords(
        indivisible
      )} is below that. ${NOTHING}`,
      {
        field: `${F}.funds`,
        reason: 'CHARTER_INDIVISIBLE_LOW',
        coopKind,
        floor: INDIVISIBLE_FLOOR[coopKind],
        percent: indivisible,
      }
    );
  if (useShare < USE_SHARE_FLOOR)
    throw new AgentToolError(
      'BUSINESS_RULE_VIOLATION',
      `At least 51% of income from members, after the funds, is paid out by use (Law on Cooperatives 2023, Art. 86). ${percentWords(
        useShare
      )} is below that. ${NOTHING}`,
      {
        field: `${F}.useSharePercent`,
        reason: 'CHARTER_USE_SHARE_LOW',
        floor: USE_SHARE_FLOOR,
        percent: useShare,
      }
    );
  return {
    coopKind,
    funds,
    useShare,
    externalBasis,
    useMeasure,
    useMeasureItemGroup,
    useMeasureAccount,
    minInternalRatio,
  };
}

/** Records one change of the charter's rules from `date`. The owner's only. */
export async function setCooperativeCharter(
  fyo: Fyo,
  input: CharterInput & Who
): Promise<CharterResult> {
  await requireCooperativeOn(fyo, input.date, 'cooperativeCharter.date');
  const rules = await rulesOf(fyo, input);
  const changes = await charterChanges(fyo);
  const taken = changes.find((c) => c.effectiveFrom === input.date);
  if (taken) {
    const latest = changes[changes.length - 1] === taken;
    throw new AgentToolError(
      'BUSINESS_RULE_VIOLATION',
      `The charter already has rules taking effect from ${
        input.date
      }. Give a different date${
        latest ? ', or withdraw that change first' : ''
      }. ${NOTHING}`,
      {
        field: 'cooperativeCharter.date',
        reason: 'CHARTER_DATE_TAKEN',
        change: taken.change,
        date: input.date,
        latest,
      }
    );
  }
  const before = charterOn(changes, input.date);
  const withAccounts = {
    ...rules,
    funds: rules.funds.map((f) => ({ ...f, account: '' })),
  };
  if (before && !changedCharterFields(withAccounts, before).length)
    return {
      date: input.date,
      changed: false,
      actionId: null,
      charter: charterView(before),
      words: `Nothing changed: the charter's rules from ${before.effectiveFrom} are the same.`,
    };
  const made: CoopAccount[] = [];
  const actionId = await withDbTransaction(fyo, async () => {
    const funds: CharterFund[] = [];
    for (const f of rules.funds) {
      const a = await ensureFundAccount(fyo, f.name).catch(accountRefusal);
      made.push(a);
      funds.push({ ...f, account: a.name });
    }
    const id = await recordApproverAction(fyo, {
      action: 'set_cooperative_charter',
      approverId: input.approverId,
      approverKind: input.approverKind,
      reason: input.reason,
      detail: { date: input.date, ...rules, funds },
    });
    await fyo.doc
      .getNewDoc(ModelNameEnum.CooperativeCharter, {
        effectiveFrom: input.date,
        coopKind: rules.coopKind,
        funds: funds.map((f) => ({
          fundName: f.name,
          internalShare: f.internalShare,
          externalShare: f.externalShare,
          indivisible: f.indivisible,
          account: f.account,
        })),
        useShare: rules.useShare,
        externalBasis: rules.externalBasis,
        useMeasure: rules.useMeasure,
        useMeasureItemGroup: rules.useMeasureItemGroup,
        useMeasureAccount: rules.useMeasureAccount,
        minInternalRatio: rules.minInternalRatio,
        approverId: input.approverId,
        reason: input.reason,
        actionId: id,
      })
      .sync();
    return id;
  });
  const now = (await charterChanges(fyo)).find((c) => c.change === actionId)!;
  return {
    date: input.date,
    changed: true,
    actionId,
    charter: charterView(now),
    words: lines(
      [`Recorded. ${charterChangeWords(now, before)}`, madeWords(made)].filter(
        Boolean
      )
    ),
  };
}

/** Withdraws the charter's latest change (by day), recorded. */
export async function withdrawCooperativeCharter(
  fyo: Fyo,
  input: { change: string } & Who
): Promise<{
  change: string;
  changed: boolean;
  actionId: string | null;
  words: string;
}> {
  const changes = await charterChanges(fyo);
  const c = changes.find((x) => x.change === input.change);
  if (!c) {
    const withdrawn = (await fyo.db.getAllRaw(
      ModelNameEnum.CooperativeCharter,
      {
        fields: ['name'],
        filters: { actionId: input.change, withdrawn: true },
        limit: 1,
      }
    )) as unknown[];
    if (withdrawn.length)
      return {
        change: input.change,
        changed: false,
        actionId: null,
        words: 'Nothing changed: that change is already withdrawn.',
      };
    throw new AgentToolError(
      'VALIDATION_ERROR',
      `"${input.change}" is not a change of the charter in force (GET settings cooperative.charter.changes lists them, latest first). ${NOTHING}`,
      {
        field: 'withdrawCooperativeCharter.change',
        reason: 'CHARTER_CHANGE_UNKNOWN',
      }
    );
  }
  const latest = changes[changes.length - 1];
  if (latest !== c)
    throw new AgentToolError(
      'BUSINESS_RULE_VIOLATION',
      `Only the latest change can be withdrawn: the rules from ${latest.effectiveFrom} came after the ones from ${c.effectiveFrom}. Withdraw that first. ${NOTHING}`,
      {
        field: 'withdrawCooperativeCharter.change',
        reason: 'CHARTER_NOT_LATEST',
        withdrawFirst: latest.change,
        latestFrom: latest.effectiveFrom,
        from: c.effectiveFrom,
      }
    );
  const earlier = changes.length > 1 ? changes[changes.length - 2] : null;
  const actionId = await withDbTransaction(fyo, async () => {
    const id = await recordApproverAction(fyo, {
      action: 'withdraw_cooperative_charter',
      approverId: input.approverId,
      approverKind: input.approverKind,
      reason: input.reason,
      detail: { change: c.change, effectiveFrom: c.effectiveFrom },
    });
    await fyo.db.update(ModelNameEnum.CooperativeCharter, {
      name: c.name,
      withdrawn: true,
      withdrawnBy: input.approverId,
      withdrawnReason: input.reason,
      withdrawActionId: id,
    });
    return id;
  });
  return {
    change: c.change,
    changed: true,
    actionId,
    words: earlier
      ? `The change from ${c.effectiveFrom} was withdrawn; the rules from ${earlier.effectiveFrom} apply.`
      : `The change from ${c.effectiveFrom} was withdrawn; the charter has no rules recorded now.`,
  };
}

// ---------------------------------------------------------------- members

export interface MemberInput {
  action: 'admit' | 'change' | 'leave';
  party: string;
  /** For admit and change. */
  kind?: string;
  date: string;
}

export interface MemberResult {
  party: string;
  changed: boolean;
  actionId: string | null;
  words: string;
}

const kindWords = (k: MemberKind) => MEMBER_KIND_LABELS[k].toLowerCase();

/**
 * core r141 (core-verify r111 S3-1; words-c1f G1): refuses a member change
 * or withdrawal (given as the register after it) that would leave a posted
 * members' capital row naming `party` on a day they don't hold capital.
 */
async function assertCapitalRowsHold(
  fyo: Fyo,
  party: string,
  after: MemberRow[],
  what: string,
  way: (last: string) => string,
  /** task g113 (k113 FU 2): what was asked, as facts for a page's words. */
  asked: { action: 'leave' | 'change' | 'withdraw'; date: string }
): Promise<void> {
  const capital = await membersCapitalAccountOf(fyo);
  if (!capital) return;
  const posted = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['referenceName', 'date'],
    filters: { account: capital, party, reverted: false },
    orderBy: 'date',
    order: 'asc',
  })) as { referenceName: string; date: unknown }[];
  const broken = posted
    .map((r) => ({ entry: r.referenceName, day: calendarDay(r.date) }))
    .filter((r) => {
      const s = memberStatusOn(after, party, r.day);
      return !(s && 'kind' in s && CAPITAL_KINDS.includes(s.kind));
    });
  if (!broken.length) return;
  const first = broken[0].day;
  const last = broken[broken.length - 1].day;
  const entries = [...new Set(broken.map((r) => r.entry))];
  throw new AgentToolError(
    'BUSINESS_RULE_VIOLATION',
    // Product/UX words-c1f: the rows first; the likelier fix first.
    `Posted members' capital rows name ${party} ${
      first === last ? `on ${first}` : `from ${first} to ${last}`
    } (${entries.slice(0, 3).join(', ')}${
      entries.length > 3 ? ` and ${entries.length - 3} more` : ''
    }). ${what} would leave them naming someone who didn't hold capital on their dates. ${way(
      last
    )} ${NOTHING}`,
    {
      reason: 'MEMBER_CHANGE_UNDER_CAPITAL',
      entries,
      party,
      first,
      last,
      ...asked,
    }
  );
}

/**
 * core r141 (words-c1f Q1): members' capital held per party on `day`
 * (credit less debit on the stored members' capital account, reversed
 * entries left out). Parties with nothing posted are absent.
 */
export async function capitalHeld(
  fyo: Fyo,
  day: string,
  party?: string
): Promise<Map<string, Money>> {
  const held = new Map<string, Money>();
  const capital = await membersCapitalAccountOf(fyo);
  if (!capital) return held;
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['party', 'date', 'debit', 'credit'],
    filters: party
      ? { account: capital, party, reverted: false }
      : { account: capital, reverted: false },
  })) as { party: string; date: unknown; debit: unknown; credit: unknown }[];
  for (const r of rows) {
    if (!r.party || calendarDay(r.date) > day) continue;
    held.set(
      r.party,
      (held.get(r.party) ?? fyo.pesa(0))
        .add(fyo.pesa(String(r.credit ?? 0)))
        .sub(fyo.pesa(String(r.debit ?? 0)))
    );
  }
  return held;
}

/** words-c1f Q1: the fact and who answers, no rule of the Law's. */
const STILL_HOLDS =
  'Whether it must be returned first is a question for your accountant.';

const calendarDay = (v: unknown): string =>
  v instanceof Date
    ? storedCalendarDate(v) ?? ''
    : String(v ?? '').slice(0, 10);

/** words-c1 C1-3, the card lines. */
function memberLine(rows: MemberRow[], party: string, day: string): string {
  const s = memberStatusOn(rows, party, day);
  if (!s) return `${party}: not a member`;
  if ('left' in s) return `${party}: left on ${s.left}`;
  return `${party}: ${kindWords(s.kind)} since ${s.since}`;
}

/** Records one change of one member: admitted, a new kind, or leaving. The owner's only. */
export async function recordCooperativeMember(
  fyo: Fyo,
  input: MemberInput & Who
): Promise<MemberResult> {
  const F = 'cooperativeMember';
  const action = requireOneOf(`${F}.action`, input.action, [
    'admit',
    'change',
    'leave',
  ] as const);
  const party = typeof input.party === 'string' ? input.party.trim() : '';
  if (!party)
    throw fieldError(`${F}.party`, `name the member (a party). ${NOTHING}`);
  await requireCooperativeOn(fyo, input.date, `${F}.date`);
  if (!(await fyo.db.exists(ModelNameEnum.Party, party)))
    throw fieldError(
      `${F}.party`,
      `"${party}" is not a party in this company. A new member is added as a party by your agent: ask it to add them (with this exact name), then admit them again. ${NOTHING}`,
      'NOT_FOUND'
    );
  const kind =
    action === 'leave'
      ? LEFT
      : requireOneOf(`${F}.kind`, input.kind, MEMBER_KINDS);
  const rows = await memberRows(fyo);
  const own = rowsOf(rows, party);
  const latest = own[own.length - 1];
  const isMember = !!latest && latest.memberKind !== LEFT;
  if (action === 'admit' && isMember)
    throw new AgentToolError(
      'BUSINESS_RULE_VIOLATION',
      `${party} is already a member: ${kindWords(
        latest.memberKind as MemberKind
      )} since ${
        latest.effectiveFrom
      }. To change their kind, use Change kind. ${NOTHING}`,
      {
        field: `${F}.party`,
        reason: 'MEMBER_ALREADY',
        party,
        memberKind: latest.memberKind,
        since: latest.effectiveFrom,
      }
    );
  if (action !== 'admit' && !isMember)
    throw new AgentToolError(
      'BUSINESS_RULE_VIOLATION',
      `${party} isn't a member, so there's nothing to ${
        action === 'change' ? 'change' : 'record leaving'
      }. Admit them first. ${NOTHING}`,
      { field: `${F}.party`, reason: 'MEMBER_NOT_ADMITTED', party, action }
    );
  if (latest && input.date <= latest.effectiveFrom)
    throw new AgentToolError(
      'BUSINESS_RULE_VIOLATION',
      `${party}'s latest change is from ${latest.effectiveFrom}; a new one must be later. To correct the latest, withdraw it first. ${NOTHING}`,
      {
        field: `${F}.date`,
        reason: 'MEMBER_DATES_ORDER',
        party,
        latest: latest.effectiveFrom,
      }
    );
  if (action === 'change' && latest.memberKind === kind)
    return {
      party,
      changed: false,
      actionId: null,
      words: `Nothing changed: ${party} is already of the kind ${kindWords(
        kind as MemberKind
      )}.`,
    };
  // core r141 (r111 S3-1, words-c1f G1): never under posted capital rows.
  if (
    action === 'leave' ||
    (action === 'change' && !CAPITAL_KINDS.includes(kind as MemberKind))
  )
    await assertCapitalRowsHold(
      fyo,
      party,
      [
        ...rows,
        {
          name: '',
          seq: Number.MAX_SAFE_INTEGER,
          party,
          memberKind: kind,
          effectiveFrom: input.date,
          approverId: '',
          reason: '',
          change: '',
        },
      ],
      action === 'leave'
        ? `Recording ${input.date} as their last day`
        : `Changing their kind to associate member without capital from ${input.date}`,
      (last) =>
        `Give a date ${
          action === 'leave' ? 'on or after' : 'after'
        } ${last}, or, if those entries were wrong, ask your agent to reverse them first.`,
      { action: action === 'leave' ? 'leave' : 'change', date: input.date }
    );
  let made: CoopAccount[] = [];
  const actionId = await withDbTransaction(fyo, async () => {
    if (action === 'admit') {
      const a = await ensureMemberAccounts(fyo).catch(accountRefusal);
      made = [a.capital, a.payable];
    }
    const id = await recordApproverAction(fyo, {
      action: 'record_cooperative_member',
      approverId: input.approverId,
      approverKind: input.approverKind,
      reason: input.reason,
      detail: { action, party, kind, date: input.date },
    });
    await fyo.doc
      .getNewDoc(ModelNameEnum.CooperativeMember, {
        party,
        memberKind: kind,
        effectiveFrom: input.date,
        approverId: input.approverId,
        reason: input.reason,
        actionId: id,
      })
      .sync();
    return id;
  });
  const after = await memberRows(fyo);
  const held =
    action === 'change' && !CAPITAL_KINDS.includes(kind as MemberKind)
      ? (await capitalHeld(fyo, input.date, party)).get(party)
      : undefined;
  return {
    party,
    changed: true,
    actionId,
    words: lines(
      [
        `Recorded. ${
          action === 'leave'
            ? `${party}: left on ${input.date}`
            : memberLine(after, party, input.date)
        }.`,
        madeWords(made),
        held && !held.isZero()
          ? `${party} holds ${moneyToString(held)} of members' capital on ${
              input.date
            }. ${STILL_HOLDS}`
          : '',
      ].filter(Boolean)
    ),
  };
}

/** Withdraws a member's latest change (named by its approver action id), recorded. */
export async function withdrawCooperativeMember(
  fyo: Fyo,
  input: { change: string } & Who
): Promise<MemberResult> {
  const rows = await memberRows(fyo);
  const r = rows.find((x) => x.change === input.change);
  if (!r) {
    const withdrawn = (await fyo.db.getAllRaw(ModelNameEnum.CooperativeMember, {
      fields: ['party'],
      filters: { actionId: input.change, withdrawn: true },
      limit: 1,
    })) as { party: string }[];
    if (withdrawn.length)
      return {
        party: withdrawn[0].party,
        changed: false,
        actionId: null,
        words: 'Nothing changed: that change is already withdrawn.',
      };
    throw new AgentToolError(
      'VALIDATION_ERROR',
      `"${input.change}" is not a member change in force (GET settings cooperative.members.changes lists them, latest first). ${NOTHING}`,
      {
        field: 'withdrawCooperativeMember.change',
        reason: 'MEMBER_CHANGE_UNKNOWN',
      }
    );
  }
  const own = rowsOf(rows, r.party);
  const latest = own[own.length - 1];
  if (latest !== r)
    throw new AgentToolError(
      'BUSINESS_RULE_VIOLATION',
      `Only ${r.party}'s latest change can be withdrawn: the change from ${latest.effectiveFrom} came after the one from ${r.effectiveFrom}. Withdraw that first. ${NOTHING}`,
      {
        field: 'withdrawCooperativeMember.change',
        reason: 'MEMBER_CHANGE_NOT_LATEST',
        withdrawFirst: latest.change,
        party: r.party,
        latestFrom: latest.effectiveFrom,
        from: r.effectiveFrom,
      }
    );
  // core r141 (r111 S3-1, words-c1f G1).
  await assertCapitalRowsHold(
    fyo,
    r.party,
    rows.filter((x) => x !== r),
    `Withdrawing their change from ${r.effectiveFrom}`,
    // Product/UX words-c1f S3: only the latest is withdrawn and a new
    // change must be later, so the way is through the entries.
    () =>
      'If that change was wrong, ask your agent to reverse those entries first; then withdraw it, record the right change, and have the entries drafted again.',
    { action: 'withdraw', date: r.effectiveFrom }
  );
  const actionId = await withDbTransaction(fyo, async () => {
    const id = await recordApproverAction(fyo, {
      action: 'withdraw_cooperative_member',
      approverId: input.approverId,
      approverKind: input.approverKind,
      reason: input.reason,
      detail: {
        change: r.change,
        party: r.party,
        kind: r.memberKind,
        effectiveFrom: r.effectiveFrom,
      },
    });
    await fyo.db.update(ModelNameEnum.CooperativeMember, {
      name: r.name,
      withdrawn: true,
      withdrawnBy: input.approverId,
      withdrawnReason: input.reason,
      withdrawActionId: id,
    });
    return id;
  });
  const what = r.memberKind === LEFT ? 'leaving' : kindWords(r.memberKind);
  return {
    party: r.party,
    changed: true,
    actionId,
    words: `Withdrew ${r.party}'s change from ${r.effectiveFrom} (${what}). The row stays in the history, marked withdrawn.`,
  };
}

// ---------------------------------------------------------------- the view

export interface CooperativeView {
  asOf: string;
  charter: {
    inForce: CharterView | null;
    changes: {
      change: string;
      effectiveFrom: string;
      words: string;
      withdrawable: boolean;
      rules: CharterView;
    }[];
  };
  members: {
    members: {
      party: string;
      kind: MemberKind;
      kindLabel: string;
      since: string;
      holdsCapital: boolean;
      /** words-c1f Q1: an associate without capital who still holds some. */
      capitalNote: string | null;
      words: string;
      /**
       * task k113 (issue 113 C7, m113 FU 1): members' capital held on the
       * day, in the company's currency ("30000000.00"), and its share of
       * all capital contributed ("60%", "33.33%").
       */
      capital: string;
      capitalPercent: string;
    }[];
    left: {
      party: string;
      lastDay: string;
      words: string;
      capital: string;
      capitalPercent: string;
    }[];
    /** task k113: all members' capital on the day (left members' too). */
    capitalContributed: string;
    changes: {
      change: string;
      party: string;
      kind: MemberKind | typeof LEFT;
      effectiveFrom: string;
      decidedBy: string;
      withdrawable: boolean;
    }[];
  };
  accounts: {
    membersCapital: string | null;
    payableToMembers: string | null;
  };
  notes: { preview: string; noMembers: string | null };
}

export async function cooperativeView(
  fyo: Fyo,
  today: string
): Promise<CooperativeView> {
  const changes = await charterChanges(fyo);
  const rows = await memberRows(fyo);
  const now = charterOn(changes, today);
  const members = membersOn(rows, today);
  const held = await capitalHeld(fyo, today);
  const total = [...held.values()].reduce((a, b) => a.add(b), fyo.pesa(0));
  const capitalOf = (party: string) => {
    const h = held.get(party) ?? fyo.pesa(0);
    return {
      capital: moneyToString(h),
      capitalPercent: percentWords(
        total.isZero() ? 0 : Math.round((h.float / total.float) * 10000)
      ),
    };
  };
  const left: CooperativeView['members']['left'] = [];
  for (const party of new Set(rows.map((r) => r.party))) {
    const s = memberStatusOn(rows, party, today);
    if (s && 'left' in s)
      left.push({
        party,
        lastDay: s.left,
        words: `${party}: left on ${s.left}`,
        ...capitalOf(party),
      });
  }
  const settings = await fyo.doc.getDoc(ModelNameEnum.CooperativeSettings);
  return {
    asOf: today,
    charter: {
      inForce: now ? charterView(now) : null,
      changes: changes
        .map((c, i) => ({
          change: c.change,
          effectiveFrom: c.effectiveFrom,
          words: charterChangeWords(c, i ? changes[i - 1] : null),
          withdrawable: i === changes.length - 1,
          rules: charterView(c),
        }))
        .reverse(),
    },
    members: {
      members: members.map((m) => ({
        ...m,
        kindLabel: MEMBER_KIND_LABELS[m.kind],
        holdsCapital: CAPITAL_KINDS.includes(m.kind),
        capitalNote: (() => {
          const h = held.get(m.party);
          return !CAPITAL_KINDS.includes(m.kind) && h && !h.isZero()
            ? `${m.party} still holds ${moneyToString(
                h
              )} of members' capital, though an ${kindWords(m.kind)} since ${
                m.since
              }.`
            : null;
        })(),
        words: `${m.party}: ${kindWords(m.kind)} since ${m.since}`,
        ...capitalOf(m.party),
      })),
      left,
      capitalContributed: moneyToString(total),
      changes: [...rows].reverse().map((r) => {
        const own = rowsOf(rows, r.party);
        return {
          change: r.change,
          party: r.party,
          kind: r.memberKind,
          effectiveFrom: r.effectiveFrom,
          decidedBy: r.approverId,
          withdrawable: own[own.length - 1] === r,
        };
      }),
    },
    accounts: {
      membersCapital: (settings.membersCapitalAccount as string) || null,
      payableToMembers: (settings.payableToMembersAccount as string) || null,
    },
    notes: {
      preview: COOPERATIVE_PREVIEW_NOTE,
      noMembers: rows.length ? null : NO_MEMBERS_NOTE,
    },
  };
}

/** For GET /api/approvals/settings: a cooperative's (or one with rows). */
export async function cooperativeSettings(
  fyo: Fyo,
  today: string
): Promise<{ cooperative?: CooperativeView }> {
  if (!fyo.schemaMap[ModelNameEnum.CooperativeCharter]) return {};
  const any =
    (
      (await fyo.db.getAllRaw(ModelNameEnum.CooperativeMember, {
        fields: ['name'],
        limit: 1,
      })) as unknown[]
    ).length ||
    (
      (await fyo.db.getAllRaw(ModelNameEnum.CooperativeCharter, {
        fields: ['name'],
        limit: 1,
      })) as unknown[]
    ).length;
  if (!any && (await organizationTypeOn(fyo, today)) !== COOPERATIVE) return {};
  return { cooperative: await cooperativeView(fyo, today) };
}
