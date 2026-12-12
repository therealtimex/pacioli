/**
 * Pacioli (#113 C5, task m113; plan-113 row C5, the lead's L-4; words:
 * team/task/m113/words-m113.md with Product/UX's answer): a Vietnamese
 * cooperative member's capital, drafted as ONE journal entry for approval.
 * - contributed: Dr the bank / Cr members' capital (the member);
 * - returned: Dr members' capital (the member) / Cr the bank, with Art. 90
 *   and the member's open receivables and payables on the day;
 * - transferred: Dr members' capital (the member) / Cr members' capital
 *   (the other member), no cash, with Q-113-C6 (no rule in the text read).
 * Every draft lists the caps of Art. 74 against capital contributed after
 * it: listed, never refused (L-4: the charter capital also counts capital
 * committed and not yet paid, which Pacioli doesn't know).
 * The core's journal rule (MEMBER_CAPITAL_PARTY) and the approval gate
 * apply as to any entry: nothing posts here.
 */
import type { Fyo } from 'fyo';
import { companyToday } from 'models/companyTimeZone';
import { isForeignCurrencyDoc } from 'models/baseModels/Invoice/foreignInvoice';
import {
  CAPITAL_KINDS,
  charterChanges,
  charterOn,
  CoopKind,
  memberRows,
  memberStatusOn,
  membersCapitalAccountOf,
  percentWords,
} from 'models/cooperative/cooperative';
import { ModelNameEnum } from 'models/types';
import { capitalHeld, requireCooperativeOn } from '../cooperative';
import { formatUnits, parseUnits, Units, ZERO } from '../decimal';
import { AgentToolError, FieldIssue, validationError } from '../errors';
import { resolveAccountRef } from '../imports/accounts';
import { moneyToString } from '../money';
import { InferShape, s, writeFields } from '../spec';
import { WriteTool } from '../types';
import { companyDecimals } from './imports';
import { createDraftJournalEntryTool } from './journal';

const NOTHING = 'Nothing was drafted.';
const KINDS = ['contributed', 'returned', 'transferred'] as const;
type Kind = typeof KINDS[number];

/** Art. 74.1–74.2: one member, or associates together; 74.3: foreign. */
export const CAP_PERCENT: Record<CoopKind, number> = {
  cooperative: 30,
  union: 40,
};
export const FOREIGN_CAP_PERCENT = 30;

const input = s.object({
  ...writeFields,
  kind: s.enum(
    KINDS,
    'contributed: the member pays capital in; returned: capital paid back to the member; transferred: capital moved from `party` to `toParty`, no cash.'
  ),
  party: s.string({
    max: 200,
    description:
      'The member whose capital this is (for transferred: the one giving it).',
  }),
  toParty: s.optional(
    s.string({
      max: 200,
      description: 'transferred only: the member receiving the capital.',
    })
  ),
  amount: s.money({
    description: 'The amount, in the company currency (above 0).',
  }),
  date: s.optional(
    s.date('The day, YYYY-MM-DD (default: the company’s today).')
  ),
  bankAccount: s.optional(
    s.string({
      max: 200,
      description:
        'contributed and returned: the Bank or Cash account the money moves through (a leaf, in the company currency). Not for transferred.',
    })
  ),
  userRemark: s.optional(s.string({ max: 500 })),
});
type Input = InferShape<typeof input.shape>;

const u = (v: unknown): Units => parseUnits(String(v ?? '0') || '0') ?? ZERO;

/** The app's money format for the company's currency. */
const money = (fyo: Fyo, v: Units) =>
  fyo.format(fyo.pesa(formatUnits(v, 2)), 'Currency');

/** A share in hundredths of a percent, rounded half up, exactly. */
export function shareHundredths(part: Units, total: Units): number {
  if (total <= ZERO) return 0;
  return Number((part * 20000n + total) / (2n * total));
}

/** words-m113 M1: the entry's remark. */
export function summaryLine(kind: Kind, party: string, toParty?: string) {
  return kind === 'contributed'
    ? `Capital contributed by ${party}`
    : kind === 'returned'
    ? `Capital returned to ${party}`
    : `Capital transferred from ${party} to ${toParty ?? ''}`;
}

export const TRANSFER_NOTE =
  'The Law on Cooperatives 2023, as read, has no rule on transferring capital from one member to another. Check that the charter allows it; your accountant can say how to treat it.';

export interface CapCheck {
  check: 'memberCap' | 'associatesCap' | 'foreignCap';
  status: 'clear' | 'listed' | 'notChecked';
  words: string;
  source: string;
  details: Record<string, string | number | null>;
}

/**
 * words-m113 M2: the caps of Art. 74 against capital contributed after the
 * draft (posted members' capital on `date`, plus `change`).
 */
export async function capChecks(
  fyo: Fyo,
  date: string,
  change: Map<string, Units>
): Promise<CapCheck[]> {
  const held = new Map<string, Units>();
  for (const [p, m] of await capitalHeld(fyo, date))
    held.set(p, u(moneyToString(m)));
  for (const [p, d] of change) held.set(p, (held.get(p) ?? ZERO) + d);
  const total = [...held.values()].reduce((a, b) => a + b, ZERO);
  const coopKind: CoopKind =
    charterOn(await charterChanges(fyo), date)?.coopKind ?? 'cooperative';
  const limit = CAP_PERCENT[coopKind];
  const over = (part: Units) => part * 100n > BigInt(limit) * total;
  const checks: CapCheck[] = [];
  for (const party of change.keys()) {
    const part = held.get(party) ?? ZERO;
    const pct = percentWords(shareHundredths(part, total));
    const above = over(part);
    checks.push({
      check: 'memberCap',
      status: above ? 'listed' : 'clear',
      words: above
        ? `${party} would hold ${pct} of the capital contributed, above the ${limit}% one member may hold in a ${
            coopKind === 'union' ? 'union of cooperatives' : 'cooperative'
          } (Law on Cooperatives 2023, Art. 74). The charter capital also counts capital committed and not yet paid, which Pacioli doesn't know, so this is a check, not a refusal.`
        : `${party} would hold ${pct} of the capital contributed. One member may hold at most ${limit}% (Law on Cooperatives 2023, Art. 74).`,
      source: 'Law on Cooperatives 2023, Art. 74.1',
      details: {
        party,
        capital: formatUnits(part, 2),
        capitalContributed: formatUnits(total, 2),
        percent: pct,
        limitPercent: limit,
      },
    });
  }
  const rows = await memberRows(fyo);
  let associates = ZERO;
  for (const [p, h] of held) {
    const st = memberStatusOn(rows, p, date);
    if (st && 'kind' in st && st.kind === 'associate-capital') associates += h;
  }
  const apct = percentWords(shareHundredths(associates, total));
  const aAbove = over(associates);
  checks.push({
    check: 'associatesCap',
    status: aAbove ? 'listed' : 'clear',
    words: aAbove
      ? `Associate members with capital would hold ${apct} together, above the ${limit}% they may hold together (Art. 74). This is a check, not a refusal.`
      : `Associate members with capital would hold ${apct} together. Together they may hold at most ${limit}% (Art. 74).`,
    source: 'Law on Cooperatives 2023, Art. 74.2',
    details: {
      capital: formatUnits(associates, 2),
      capitalContributed: formatUnits(total, 2),
      percent: apct,
      limitPercent: limit,
    },
  });
  checks.push({
    check: 'foreignCap',
    status: 'notChecked',
    words: `Members with foreign investment may hold at most ${FOREIGN_CAP_PERCENT}% together (Art. 74). Pacioli doesn't record which members have foreign investment, so this isn't checked.`,
    source: 'Law on Cooperatives 2023, Art. 74.3',
    details: { limitPercent: FOREIGN_CAP_PERCENT },
  });
  return checks;
}

/**
 * words-m113 M3: the member's open receivables and payables on `date`,
 * from the ledger rows naming them (reversed rows left out): receivable
 * accounts (debit less credit), payable accounts and payable to members
 * (credit less debit).
 */
export async function openWithMember(
  fyo: Fyo,
  party: string,
  date: string
): Promise<{ receivable: Units; payable: Units }> {
  const next = new Date(`${date}T00:00:00.000Z`);
  next.setUTCDate(next.getUTCDate() + 1);
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['account', 'debit', 'credit'],
    filters: {
      party,
      reverted: false,
      date: ['<', next.toISOString().slice(0, 10)],
    },
  })) as { account: string; debit: unknown; credit: unknown }[];
  const settings = await fyo.doc.getDoc(ModelNameEnum.CooperativeSettings);
  const toMembers = (settings.payableToMembersAccount as string) || '';
  const types = new Map<string, string>();
  for (const a of new Set(rows.map((r) => r.account)))
    types.set(
      a,
      String(
        (await fyo.getValue(ModelNameEnum.Account, a, 'accountType')) ?? ''
      )
    );
  let receivable = ZERO;
  let payable = ZERO;
  for (const r of rows) {
    const net = u(r.debit) - u(r.credit);
    const type = types.get(r.account);
    if (type === 'Receivable') receivable += net;
    else if (type === 'Payable' || r.account === toMembers) payable -= net;
  }
  return { receivable, payable };
}

async function bankIssue(
  fyo: Fyo,
  ref: string,
  issues: FieldIssue[]
): Promise<string | null> {
  const res = await resolveAccountRef(fyo, ref);
  if (!res.ok) {
    issues.push({ field: 'bankAccount', message: res.message });
    return null;
  }
  const row = (await fyo.db.get(ModelNameEnum.Account, res.name)) as Record<
    string,
    unknown
  >;
  let message: string | null = null;
  if (
    row.isGroup ||
    row.disabled ||
    !['Bank', 'Cash'].includes(String(row.accountType ?? ''))
  )
    message = `"${res.name}" is not an enabled Bank or Cash account that takes postings. Members' capital paid in or back moves through one`;
  else if (row.currency && isForeignCurrencyDoc(fyo, row.currency as string))
    message = `"${res.name}" is in ${String(
      row.currency
    )}; members' capital is drafted in the company currency. Use a Bank or Cash account in it`;
  if (message) {
    issues.push({ field: 'bankAccount', message });
    return null;
  }
  return res.name;
}

export const draftMemberCapitalTool: WriteTool = {
  name: 'draft_member_capital',
  kind: 'write',
  description: `Vietnamese cooperatives (#113, preview): DRAFT a member's capital as ONE journal entry for approval. \`kind\`: contributed (Dr \`bankAccount\` / Cr members' capital naming \`party\`), returned (Dr members' capital naming \`party\` / Cr \`bankAccount\`), or transferred (Dr members' capital naming \`party\` / Cr members' capital naming \`toParty\`; no cash, no bankAccount). Each member named must hold capital on \`date\` (an official member, or an associate member with capital): the core refuses otherwise (details.coreCode MEMBER_CAPITAL_PARTY, with the way out in words). Refused before drafting: a company that isn't a cooperative on \`date\` (reason NOT_A_COOPERATIVE); no members recorded yet, so no members' capital account (MEMBERS_NOT_RECORDED); returned or transferred beyond the capital \`party\` holds on \`date\` (MEMBER_CAPITAL_NOT_HELD, details held); a transfer to the same member (MEMBER_CAPITAL_SAME_MEMBER). Answers the draft, \`memberCapital\` {kind, party, toParty, amount, date, account, bankAccount}, \`checks\`: Art. 74's caps against capital contributed after this draft (posted members' capital on \`date\` plus this entry), each listed, never refused: memberCap per member named (30% in a cooperative, 40% in a union, by the charter's kind on \`date\`), associatesCap (associate members with capital together, the same limit) and foreignCap (30%, notChecked: Pacioli doesn't record foreign investment); and \`notes\`: for returned, Art. 90 with the member's open receivables and payables on \`date\` (details.open); for transferred, that the text read has no rule on transfers (Q-113-C6). \`words\`: one line for the owner. Posts nothing: request_approval, then submit_document.`,
  input,
  async run(ctx, args: Input, call) {
    const { fyo } = ctx;
    const kind = args.kind;
    const date = args.date ?? (await companyToday(fyo));
    const party = args.party.trim();
    const toParty = args.toParty?.trim() || undefined;
    const amount = u(args.amount);
    const issues: FieldIssue[] = [];
    if (amount <= ZERO)
      issues.push({ field: 'amount', message: 'must be above 0' });
    await requireCooperativeOn(fyo, date, 'date');
    const capital = await membersCapitalAccountOf(fyo);
    if (!capital)
      throw new AgentToolError(
        'BUSINESS_RULE_VIOLATION',
        `No members are recorded yet, so there is no members' capital account. The owner admits members on the Members card in Settings first. ${NOTHING}`,
        { field: 'party', reason: 'MEMBERS_NOT_RECORDED' }
      );
    for (const [field, p] of [
      ['party', party],
      ['toParty', toParty],
    ] as const)
      if (p && !(await fyo.db.exists(ModelNameEnum.Party, p)))
        issues.push({ field, message: `no party "${p}"` });
    let bank: string | null = null;
    if (kind === 'transferred') {
      if (!toParty)
        issues.push({
          field: 'toParty',
          message: 'name the member receiving the capital',
        });
      else if (toParty === party)
        throw new AgentToolError(
          'VALIDATION_ERROR',
          `A transfer moves capital from one member to another; ${party} is named on both sides. ${NOTHING}`,
          { field: 'toParty', reason: 'MEMBER_CAPITAL_SAME_MEMBER' }
        );
      if (args.bankAccount)
        issues.push({
          field: 'bankAccount',
          message: 'a transfer between members moves no cash: leave it out',
        });
    } else {
      if (toParty)
        issues.push({
          field: 'toParty',
          message: `only for transferred: leave it out`,
        });
      if (!args.bankAccount)
        issues.push({
          field: 'bankAccount',
          message: `name the Bank or Cash account the capital is ${
            kind === 'contributed' ? 'paid into' : 'paid back from'
          }`,
        });
      else bank = await bankIssue(fyo, args.bankAccount, issues);
    }
    if (issues.length) throw validationError(issues);

    // Capital going out of `party` is capped by what they hold, when they
    // are a member holding capital that day (otherwise the core's
    // MEMBER_CAPITAL_PARTY words say why, at the draft).
    if (kind !== 'contributed') {
      const st = memberStatusOn(await memberRows(fyo), party, date);
      if (st && 'kind' in st && CAPITAL_KINDS.includes(st.kind)) {
        const held = u(
          moneyToString(
            (await capitalHeld(fyo, date, party)).get(party) ?? fyo.pesa(0)
          )
        );
        if (amount > held)
          throw new AgentToolError(
            'BUSINESS_RULE_VIOLATION',
            `${party} holds ${money(
              fyo,
              held
            )} of members' capital on ${date}, so ${money(
              fyo,
              amount
            )} can't be ${
              kind === 'returned' ? 'returned to them' : 'transferred from them'
            }. ${NOTHING}`,
            {
              field: 'amount',
              reason: 'MEMBER_CAPITAL_NOT_HELD',
              party,
              date,
              held: formatUnits(held, 2),
            }
          );
      }
    }

    const d = companyDecimals(fyo);
    const value = formatUnits(amount, d);
    const remark = summaryLine(kind, party, toParty);
    const lines =
      kind === 'contributed'
        ? [
            { account: bank!, debit: value },
            { account: capital, credit: value, party },
          ]
        : kind === 'returned'
        ? [
            { account: capital, debit: value, party },
            { account: bank!, credit: value },
          ]
        : [
            { account: capital, debit: value, party },
            { account: capital, credit: value, party: toParty! },
          ];
    const drafted = await createDraftJournalEntryTool.run(
      ctx,
      {
        idempotencyKey: args.idempotencyKey,
        agentId: args.agentId,
        reason: args.reason,
        date,
        entryType: kind === 'transferred' ? 'Journal Entry' : 'Bank Entry',
        userRemark: args.userRemark ?? remark,
        lines,
      },
      call
    );

    const change = new Map<string, Units>();
    if (kind === 'contributed') change.set(party, amount);
    else if (kind === 'returned') change.set(party, -amount);
    else {
      change.set(party, -amount);
      change.set(toParty!, amount);
    }
    const notes: { note: string; words: string; details?: unknown }[] = [];
    if (kind === 'returned') {
      const open = await openWithMember(fyo, party, date);
      notes.push({
        note: 'art90',
        words: `Capital is returned to a member only after they have met their financial obligations to the cooperative (Law on Cooperatives 2023, Art. 90). On ${date}, ${
          open.receivable === ZERO && open.payable === ZERO
            ? `${party} has nothing open with the cooperative.`
            : `${party} owes the cooperative ${money(
                fyo,
                open.receivable
              )} and the cooperative owes them ${money(fyo, open.payable)}.`
        }`,
        details: {
          open: {
            receivable: formatUnits(open.receivable, 2),
            payable: formatUnits(open.payable, 2),
          },
        },
      });
    }
    if (kind === 'transferred')
      notes.push({ note: 'transferRule', words: TRANSFER_NOTE });
    return {
      ...drafted,
      result: {
        ...(drafted.result as Record<string, unknown>),
        memberCapital: {
          kind,
          party,
          toParty: toParty ?? null,
          amount: value,
          date,
          account: capital,
          bankAccount: bank,
        },
        checks: await capChecks(fyo, date, change),
        notes,
        words: `Drafted: ${remark}, ${money(
          fyo,
          amount
        )} on ${date}. Posts nothing until it is approved.`,
        note: 'Posts nothing: request_approval, then submit_document. A preview until a Vietnamese accountant has reviewed it.',
      },
    };
  },
};
