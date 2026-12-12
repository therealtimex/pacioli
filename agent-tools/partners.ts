/**
 * Pacioli (#100 P1, core r115; team/core-dev/plan-100-partnership.md §3,
 * the lead's L-2; words: team/core-dev/words-p1.md with Product/UX's notes):
 * a partnership's partners, written by the owner only (POST
 * /api/approvals/settings `partnerShares`, recorded as an approver action,
 * as the shareholding is). Agents read them (get_partners) and never write
 * them; nothing here posts.
 *
 * One change per request: every partner from `date`, with their share of
 * profit and of losses (percentages, at most two decimals) and their type.
 * A partner of the change before who isn't in it has left (their last day
 * is the day before). The shares add up to 100%, of profit and of losses.
 * The partnership's accounts are made with the first change
 * (models/partnership/accounts.ts).
 *
 * Refused in words, with nothing changed: a company that isn't a
 * partnership on `date`, a party that doesn't exist, a share that isn't a
 * percentage from 0 to 100 with at most two decimals, a type other than
 * general, limited or LLC member, a partner named twice, shares that don't
 * add up to 100%, and a change on or before the latest one's day (rows are
 * never rewritten: withdraw the later change first).
 */
import type { Fyo } from 'fyo';
import { withDbTransaction } from 'models/dbTransaction';
import {
  organizationTypeHistory,
  organizationTypeOn,
} from 'models/organizationType';
import {
  ensurePartnershipAccounts,
  PartnershipAccountError,
  PARTNERS_CAPITAL,
  PARTNERS_DRAWINGS,
} from 'models/partnership/accounts';
import {
  changeWords,
  PartnerChange,
  partnerChanges,
  PartnerLine,
  partnerLineWords,
  partnersLeaving,
  partnerShareHistory,
  partnersOn,
  PARTNER_SHARE,
  PARTNER_TYPES,
  PartnerType,
  percentWords,
  WHOLE,
  SPLIT_METHOD_NOTE,
} from 'models/partnership/partners';
import { ModelNameEnum } from 'models/types';
import {
  assertPartnersYearOpen,
  PartnershipCloseRefusal,
} from 'models/closing/partnershipClose';
import { storedCalendarDate } from 'utils/dates';
import { AgentToolError, fieldError } from './errors';
import {
  AllocationInForce,
  allocationsRecorded,
} from './partnershipAllocation';
import { recordApproverAction } from './selfApproval';
import { typeWords } from './shareholding';

const NOTHING = 'Nothing was changed.';
export const PARTNERSHIP = 'partnership';

/** L-1 (Product/UX words-p1 S3-1): said once in every read. */
export const PARTNER_ACCOUNTS_NOTE =
  "All partners share one Partners' Capital account and one Partners' Drawings account. Each row names its partner, so the ledger by partner shows each partner's own balance (book figures).";
/** Product/UX words-p1 Q2. */
export const GUARANTEED_PAYMENTS_NOTE =
  'Guaranteed payments are what the partnership pays a partner for work or for the use of their capital, whatever the profit (Schedule K-1 boxes 4a and 4b).';
/** Plan §3 (Q-100-P1 for the preparer). */
/** Moved to models/partnership/partners.ts, so the close (P2) reads it too. */
export { SPLIT_METHOD_NOTE };

/**
 * core2 r144 (#100 P2, core-dev's C-1): no change dated on or before a
 * posted partnership close's year end (PARTNERS_YEAR_CLOSED).
 */
async function requireYearOpen(
  fyo: Fyo,
  day: string,
  verb: 'record' | 'withdraw'
): Promise<void> {
  try {
    await assertPartnersYearOpen(fyo, day, verb);
  } catch (e) {
    if (e instanceof PartnershipCloseRefusal)
      throw new AgentToolError('BUSINESS_RULE_VIOLATION', e.message, e.more);
    throw e;
  }
}

/** The first day on or after `day` that the company is a partnership, else null. */
export async function partnershipFromOnOrAfter(
  fyo: Fyo,
  day: string
): Promise<string | null> {
  if ((await organizationTypeOn(fyo, day)) === PARTNERSHIP) return day;
  const days = [
    ...new Set(
      (await organizationTypeHistory(fyo))
        .map((h) => h.effectiveFrom)
        .filter((d) => d > day)
    ),
  ].sort();
  for (const d of days)
    if ((await organizationTypeOn(fyo, d)) === PARTNERSHIP) return d;
  return null;
}

async function requirePartnershipOn(fyo: Fyo, day: string): Promise<void> {
  const type = await organizationTypeOn(fyo, day);
  if (type === PARTNERSHIP) return;
  const from = await partnershipFromOnOrAfter(fyo, day);
  throw new AgentToolError(
    'BUSINESS_RULE_VIOLATION',
    `On ${day} this company is ${typeWords(
      type
    )}; partners are recorded for a partnership only. ${
      from
        ? `It is a partnership from ${from}: record the partners from that day or a later one.`
        : 'A company becomes a partnership while nothing is posted in it (its type, in Settings).'
    } ${NOTHING}`,
    {
      reason: 'NOT_A_PARTNERSHIP',
      organizationType: type,
      day,
      partnershipFrom: from,
    }
  );
}

/** Product/UX words-p1 S2-1: the way out is the agent, not the owner. */
async function requireParty(fyo: Fyo, i: number, name: unknown) {
  const field = `partnerShares.partners[${i}].party`;
  if (typeof name !== 'string' || !name.trim())
    throw fieldError(field, `name the partner (a party). ${NOTHING}`);
  if (!(await fyo.db.exists(ModelNameEnum.Party, name)))
    throw fieldError(
      field,
      `"${name}" is not a party in this company. A new partner is added as a party by your agent: ask it to add them (with this exact name), then record the shares again. ${NOTHING}`,
      'NOT_FOUND'
    );
  return name;
}

/** A percentage from 0 to 100 with at most two decimals, in hundredths. */
function requireShare(i: number, field: string, v: unknown): number {
  // A decimal string ("33.33"), as money is given, or a JSON number; read
  // by its digits, so 33.33 is 3333 exactly.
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
      `A partner's share is a percentage from 0 to 100, with at most two decimals (such as 33.33). ${NOTHING}`,
      {
        field: `partnerShares.partners[${i}].${field}`,
        reason: 'PARTNER_SHARE_INVALID',
      }
    );
  return h;
}

function requireType(i: number, v: unknown): PartnerType {
  if (!(PARTNER_TYPES as readonly unknown[]).includes(v))
    throw new AgentToolError(
      'VALIDATION_ERROR',
      `A partner is general, limited or an LLC member ("general", "limited" or "llc-member"). The type decides only what the Form 1065 preview says about self-employment, for a US preparer to check. ${NOTHING}`,
      {
        field: `partnerShares.partners[${i}].partnerType`,
        reason: 'PARTNER_TYPE_INVALID',
      }
    );
  return v as PartnerType;
}

/** Product/UX words-p1 S3-2: a hint for thirds. */
function requireWhole(
  date: string,
  lines: PartnerLine[],
  key: 'profitShare' | 'lossShare'
) {
  const sum = lines.reduce((s, p) => s + p[key], 0);
  if (sum === WHOLE) return;
  const of = key === 'profitShare' ? 'profit' : 'losses';
  // r115b (Product/UX as-built S3-2): the rounding hint only when the gap
  // is rounding, at most 0.01 per partner.
  // core-verify r79 S4: over 100%, only one share is rounded up.
  const rounding =
    Math.abs(WHOLE - sum) > lines.length
      ? ''
      : ` With two decimals, round ${
          sum > WHOLE ? 'only one share up' : 'one share up'
        }, such as 33.34%, 33.33% and 33.33%.`;
  throw new AgentToolError(
    'BUSINESS_RULE_VIOLATION',
    `From ${date} the partners' shares of ${of} add up to ${percentWords(
      sum
    )}, not 100% (${lines
      .map((p) => `${p.party} ${percentWords(p[key])}`)
      .join(
        ', '
      )}). Record every partner's share from that day, adding up to 100%.${rounding} ${NOTHING}`,
    {
      reason: 'PARTNER_SHARES_NOT_100',
      of,
      total: percentWords(sum),
      date,
    }
  );
}

export interface PartnerSharesInput {
  date: string;
  partners: {
    party: string;
    /** A decimal string, "60" or "33.33" (a JSON number is read too). */
    profitPercent: string | number;
    /** Losses, when they are shared otherwise than profit. */
    lossPercent?: string | number;
    partnerType: string;
  }[];
}

export interface PartnerSharesResult {
  date: string;
  partners: PartnerView[];
  left: { party: string; lastDay: string }[];
  changed: boolean;
  actionId: string | null;
  words: string;
}

interface PartnerView {
  party: string;
  partnerType: PartnerType;
  profitPercent: string;
  lossPercent: string;
}

const viewOf = (p: PartnerLine): PartnerView => ({
  party: p.party,
  partnerType: p.partnerType,
  profitPercent: percentWords(p.profitShare),
  lossPercent: percentWords(p.lossShare),
});

const sameTable = (a: PartnerLine[], b: PartnerLine[]) =>
  a.length === b.length &&
  a.every((p) =>
    b.some(
      (q) =>
        q.party === p.party &&
        q.profitShare === p.profitShare &&
        q.lossShare === p.lossShare &&
        q.partnerType === p.partnerType
    )
  );

/** Records one change: every partner from `date`. The owner's only. */
export async function setPartnerShares(
  fyo: Fyo,
  input: PartnerSharesInput & {
    approverId: string;
    approverKind: 'human' | 'delegate';
    reason: string;
  }
): Promise<PartnerSharesResult> {
  await requirePartnershipOn(fyo, input.date);
  if (!Array.isArray(input.partners) || !input.partners.length)
    throw fieldError(
      'partnerShares.partners',
      `give every partner from ${input.date}, with their shares and type. ${NOTHING}`
    );
  const lines: PartnerLine[] = [];
  for (const [i, p] of input.partners.entries()) {
    const party = await requireParty(fyo, i, p.party);
    if (lines.some((x) => x.party === party))
      throw new AgentToolError(
        'VALIDATION_ERROR',
        `${party} is named twice in this change: give each partner once. ${NOTHING}`,
        {
          field: `partnerShares.partners[${i}].party`,
          reason: 'PARTNER_NAMED_TWICE',
        }
      );
    const profitShare = requireShare(i, 'profitPercent', p.profitPercent);
    const lossShare =
      p.lossPercent === undefined
        ? profitShare
        : requireShare(i, 'lossPercent', p.lossPercent);
    lines.push({
      party,
      profitShare,
      lossShare,
      partnerType: requireType(i, p.partnerType),
    });
  }
  requireWhole(input.date, lines, 'profitShare');
  requireWhole(input.date, lines, 'lossShare');

  const changes = partnerChanges(await partnerShareHistory(fyo));
  const latest = changes[changes.length - 1] ?? null;
  const before = partnersOn(changes, input.date);
  if (before && sameTable(before.partners, lines))
    return {
      date: input.date,
      partners: lines.map(viewOf),
      left: [],
      changed: false,
      actionId: null,
      words: `Nothing changed: ${changeWords(
        { effectiveFrom: before.effectiveFrom, partners: before.partners },
        partnersOn(changes, dayBeforeOf(before.effectiveFrom))
      )}`,
    };
  await requireYearOpen(fyo, input.date, 'record');
  if (latest && latest.effectiveFrom >= input.date)
    throw new AgentToolError(
      'BUSINESS_RULE_VIOLATION',
      `A change is already recorded ${
        latest.effectiveFrom === input.date ? 'from the same day' : 'after it'
      }: ${changeWords(
        latest,
        partnersOn(changes, dayBeforeOf(latest.effectiveFrom))
      )} Rows are never rewritten: withdraw it, record the change of ${
        input.date
      }, then record it again. ${NOTHING}`,
      {
        reason: 'PARTNER_SHARES_OUT_OF_ORDER',
        latestFrom: latest.effectiveFrom,
        withdrawFirst: latest.change,
      }
    );

  const change = { effectiveFrom: input.date, partners: lines };
  const left = partnersLeaving(before, change);
  let accounts: { name: string; created: boolean }[] = [];
  const actionId = await withDbTransaction(fyo, async () => {
    try {
      accounts = await ensurePartnershipAccounts(fyo);
    } catch (e) {
      if (e instanceof PartnershipAccountError)
        throw new AgentToolError('BUSINESS_RULE_VIOLATION', e.message, {
          reason: e.code,
          account: e.account,
        });
      throw e;
    }
    const id = await recordApproverAction(fyo, {
      action: 'set_partner_shares',
      approverId: input.approverId,
      approverKind: input.approverKind,
      reason: input.reason,
      detail: {
        date: input.date,
        partners: lines,
        left,
      },
    });
    for (const p of lines)
      await fyo.doc
        .getNewDoc(PARTNER_SHARE, {
          ...p,
          effectiveFrom: input.date,
          approverId: input.approverId,
          reason: input.reason,
          actionId: id,
        })
        .sync();
    return id;
  });
  const made = accounts.filter((a) => a.created).map((a) => a.name);
  return {
    date: input.date,
    partners: lines.map(viewOf),
    left,
    changed: true,
    actionId,
    words: `Recorded. ${changeWords(change, before)}${
      made.length ? ` Made the accounts ${made.join(', ')}.` : ''
    }`,
  };
}

function dayBeforeOf(d: string): string {
  const x = new Date(`${d}T00:00:00.000Z`);
  x.setUTCDate(x.getUTCDate() - 1);
  return x.toISOString().slice(0, 10);
}

/**
 * Withdraws the latest change (named by its approver action id, as GET
 * shows it), recorded as `withdraw_partner_shares`; the rows stay, marked
 * withdrawn, and are no longer read. Only the latest can be withdrawn.
 */
export async function withdrawPartnerShares(
  fyo: Fyo,
  input: {
    change: string;
    approverId: string;
    approverKind: 'human' | 'delegate';
    reason: string;
  }
): Promise<{
  change: string;
  changed: boolean;
  actionId: string | null;
  words: string;
}> {
  const rows = await partnerShareHistory(fyo);
  const changes = partnerChanges(rows);
  const c = changes.find((x) => x.change === input.change);
  if (!c) {
    const all = await partnerShareHistory(fyo, true);
    if (all.some((r) => r.actionId === input.change && r.withdrawn))
      return {
        change: input.change,
        changed: false,
        actionId: null,
        words: 'Nothing changed: that change is already withdrawn.',
      };
    throw new AgentToolError(
      'VALIDATION_ERROR',
      `"${input.change}" is not a partners' change in force (GET settings partners.changes lists them, latest first). ${NOTHING}`,
      {
        field: 'withdrawPartnerShares.change',
        reason: 'PARTNER_CHANGE_UNKNOWN',
      }
    );
  }
  const latest = changes[changes.length - 1];
  const before = (x: PartnerChange) =>
    partnersOn(
      changes.filter((y) => y !== x),
      dayBeforeOf(x.effectiveFrom)
    );
  if (latest !== c)
    throw new AgentToolError(
      'BUSINESS_RULE_VIOLATION',
      `Changes are withdrawn latest first: the change from ${latest.effectiveFrom} came after the change from ${c.effectiveFrom}. Withdraw that first. ${NOTHING}`,
      {
        reason: 'PARTNER_SHARES_NOT_LATEST',
        change: c.change,
        withdrawFirst: latest.change,
      }
    );
  await requireYearOpen(fyo, c.effectiveFrom, 'withdraw');
  const words = changeWords(c, before(c));
  const actionId = await withDbTransaction(fyo, async () => {
    const id = await recordApproverAction(fyo, {
      action: 'withdraw_partner_shares',
      approverId: input.approverId,
      approverKind: input.approverKind,
      reason: input.reason,
      detail: {
        change: c.change,
        effectiveFrom: c.effectiveFrom,
        partners: c.partners,
      },
    });
    for (const r of rows.filter((x) => x.actionId === c.change))
      await fyo.db.update(PARTNER_SHARE, {
        name: r.name,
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
    words: `Withdrew the change ${words} The rows stay in the history, marked withdrawn.`,
  };
}

export interface PartnersView {
  asOf: string;
  partners: (PartnerView & { since: string })[];
  /** The latest change's departures, and any partner since gone. */
  left: { party: string; lastDay: string }[];
  changes: {
    change: string;
    effectiveFrom: string;
    words: string;
    withdrawable: boolean;
    /**
     * core r123 (words-r123, Product/UX OK): the change's partners, as
     * `partners` has them, and who it ended, so the owner's card words
     * each change in the owner's language; `words` stays the agent's.
     */
    partners: PartnerView[];
    left: { party: string; lastDay: string }[];
  }[];
  /**
   * #123: each year with a Form 1065 allocation method recorded, latest
   * year first; any other year uses an interim closing of the books.
   */
  allocation: AllocationInForce[];
  notes: { accounts: string; guaranteedPayments: string; split: string };
}

/** The partners on `today` and the changes, latest first. */
export async function partnersView(
  fyo: Fyo,
  today: string
): Promise<PartnersView> {
  const changes = partnerChanges(await partnerShareHistory(fyo));
  const now = partnersOn(changes, today);
  const since = (party: string) => {
    // The first day of this partner's current run of changes.
    let from = now?.effectiveFrom ?? today;
    for (let i = changes.indexOf(now!); i >= 0; i--) {
      if (!changes[i].partners.some((p) => p.party === party)) break;
      from = changes[i].effectiveFrom;
    }
    return from;
  };
  const left: { party: string; lastDay: string }[] = [];
  for (let i = 1; i < changes.length && changes[i].effectiveFrom <= today; i++)
    for (const l of partnersLeaving(changes[i - 1], changes[i]))
      if (!now?.partners.some((p) => p.party === l.party)) left.push(l);
  const withBefore = changes.map((c, i) => ({
    c,
    before: i ? changes[i - 1] : null,
  }));
  return {
    asOf: today,
    partners: (now?.partners ?? []).map((p) => ({
      ...viewOf(p),
      since: since(p.party),
    })),
    left: left.filter(
      (l, i) => left.findIndex((x) => x.party === l.party) === i
    ),
    changes: withBefore.reverse().map(({ c, before }, i) => ({
      change: c.change,
      effectiveFrom: c.effectiveFrom,
      words: changeWords(c, before),
      withdrawable: i === 0,
      partners: c.partners.map(viewOf),
      left: partnersLeaving(before, c),
    })),
    allocation: await allocationsRecorded(fyo),
    notes: {
      accounts: PARTNER_ACCOUNTS_NOTE,
      guaranteedPayments: GUARANTEED_PAYMENTS_NOTE,
      split: SPLIT_METHOD_NOTE,
    },
  };
}

/** For GET /api/approvals/settings: the partners (a partnership, or one with rows). */
export async function partnerSettings(
  fyo: Fyo,
  today: string
): Promise<{ partners?: PartnersView }> {
  const all = await partnerShareHistory(fyo, true);
  if (!all.length && (await organizationTypeOn(fyo, today)) !== PARTNERSHIP)
    return {};
  return { partners: await partnersView(fyo, today) };
}

/** Each partner's book balances today, by party, from the ledger. */
export async function partnerBalances(
  fyo: Fyo,
  today: string
): Promise<{ party: string; capital: string; drawings: string }[]> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['account', 'party', 'debit', 'credit', 'date'],
    filters: {
      account: ['in', [PARTNERS_CAPITAL, PARTNERS_DRAWINGS]],
      reverted: false,
    },
  })) as {
    account: string;
    party?: string;
    debit?: string;
    credit?: string;
    date?: unknown;
  }[];
  const by = new Map<
    string,
    { capital: ReturnType<Fyo['pesa']>; drawings: ReturnType<Fyo['pesa']> }
  >();
  for (const r of rows) {
    const day =
      r.date instanceof Date
        ? storedCalendarDate(r.date) ?? ''
        : String(r.date ?? '').slice(0, 10);
    if (day > today || !r.party) continue;
    const b = by.get(r.party) ?? {
      capital: fyo.pesa(0),
      drawings: fyo.pesa(0),
    };
    if (r.account === PARTNERS_CAPITAL)
      b.capital = b.capital.add(r.credit ?? 0).sub(r.debit ?? 0);
    else b.drawings = b.drawings.add(r.debit ?? 0).sub(r.credit ?? 0);
    by.set(r.party, b);
  }
  return [...by].map(([party, b]) => ({
    party,
    capital: b.capital.float.toFixed(2),
    drawings: b.drawings.float.toFixed(2),
  }));
}

export { partnerLineWords };
