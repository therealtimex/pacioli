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
import { companyCurrency } from 'models/baseModels/JournalEntry/foreignCurrency';
import {
  remarkAmount,
  remarkDate,
  remarkLanguage,
  remarkPair,
  remarkPercent,
} from 'utils/remarks';
import { REMARK_WORDS } from 'utils/remarkWords';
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

/** The app's date format, for the remark (Product/UX S4-5). */
const dateWords = (fyo: Fyo, day: string) => fyo.format(day, 'Date');

/** The app's money format for the company's currency. */
const money = (fyo: Fyo, v: Units) =>
  fyo.format(fyo.pesa(formatUnits(v, 2)), 'Currency');

/**
 * A share in hundredths of a percent, exactly. Product/UX S4-2: rounded
 * away from the cap, up when above it and down when within, so a share
 * just above never prints as the cap itself; half up otherwise.
 */
export function shareHundredths(
  part: Units,
  total: Units,
  round: 'half' | 'up' | 'down' = 'half'
): number {
  if (total <= ZERO) return 0;
  const n = part * 10000n;
  return Number(
    round === 'down'
      ? n / total
      : round === 'up'
      ? (n + total - 1n) / total
      : (part * 20000n + total) / (2n * total)
  );
}

/** words-m113 M1: the entry's summary line. */
export function summaryLine(kind: Kind, party: string, toParty?: string) {
  return kind === 'contributed'
    ? `Capital contributed by ${party}`
    : kind === 'returned'
    ? `Capital returned to ${party}`
    : `Capital transferred from ${party} to ${toParty ?? ''}`;
}

/** words-m113 M4 (Product/UX S4-4: Art. 1–98 were read, Q-113-C6). */
export const TRANSFER_NOTE =
  'Pacioli found no rule in the Law on Cooperatives 2023 on transferring capital from one member to another. Check that the charter allows it, and ask your accountant how to treat it.';
/** Product/UX S2-1: the remark's ending when a cap is above. */
export const CAP_REMARK_ENDING =
  "The charter capital also counts capital committed and not yet paid, which Pacioli doesn't know: check the share against it before approving.";
const NOT_A_REFUSAL =
  "The charter capital also counts capital committed and not yet paid, which Pacioli doesn't know, so this is a check, not a refusal.";

export interface CapCheck {
  check: 'memberCap' | 'associatesCap' | 'foreignCap';
  status: 'clear' | 'listed' | 'notChecked';
  words: string;
  source: string;
  details: Record<string, string | number | null>;
}

export interface CapChecks {
  checks: CapCheck[];
  /** The above-cap sentences that go in the remark (Product/UX S2-1). */
  remarkLines: string[];
  /** Task en1: the same sentences in en, for the remark's English copy. */
  remarkLinesEn: string[];
}

/**
 * words-m113 M2: the caps of Art. 74 against capital contributed after the
 * draft (posted members' capital on `date`, plus `change`). Each member
 * named on the draft is listed, within or above; any other member the
 * draft puts above the cap (a return raises the others' shares, Product/UX
 * S3-2) is listed too. The associates' line only when the company has
 * associate members with capital that day.
 */
export async function capChecks(
  fyo: Fyo,
  date: string,
  change: Map<string, Units>
): Promise<CapChecks> {
  const held = new Map<string, Units>();
  for (const [p, m] of await capitalHeld(fyo, date))
    held.set(p, u(moneyToString(m)));
  for (const [p, d] of change) held.set(p, (held.get(p) ?? ZERO) + d);
  const total = [...held.values()].reduce((a, b) => a + b, ZERO);
  const coopKind: CoopKind =
    charterOn(await charterChanges(fyo), date)?.coopKind ?? 'cooperative';
  const limit = CAP_PERCENT[coopKind];
  const over = (part: Units) => part * 100n > BigInt(limit) * total;
  const pctOf = (part: Units) =>
    percentWords(shareHundredths(part, total, over(part) ? 'up' : 'down'));
  const checks: CapCheck[] = [];
  // Task lr1: the remark's lines in the company's language.
  const language = remarkLanguage(fyo);
  const remarkLines: string[] = [];
  const remarkLinesEn: string[] = [];
  const parties = [
    ...change.keys(),
    ...[...held.keys()]
      .filter((p) => !change.has(p) && over(held.get(p)!))
      .sort(),
  ];
  for (const party of parties) {
    const part = held.get(party) ?? ZERO;
    const pct = pctOf(part);
    const above = over(part);
    const line = `${party} would hold ${pct} of the capital contributed, above the ${limit}% one member may hold in a ${
      coopKind === 'union' ? 'union of cooperatives' : 'cooperative'
    } (Law on Cooperatives 2023, Art. 74).`;
    if (above) {
      remarkLines.push(
        language === 'en'
          ? line
          : REMARK_WORDS.memberCap[language](
              party,
              remarkPercent(language, pct),
              limit,
              coopKind === 'union'
            )
      );
      remarkLinesEn.push(line);
    }
    checks.push({
      check: 'memberCap',
      status: above ? 'listed' : 'clear',
      words: above
        ? `${line} ${NOT_A_REFUSAL}`
        : `${party} would hold ${pct} of the capital contributed. One member may hold at most ${limit}% (Law on Cooperatives 2023, Art. 74).`,
      source: 'Law on Cooperatives 2023, Art. 74.1',
      details: {
        party,
        named: change.has(party) ? 1 : 0,
        capital: formatUnits(part, 2),
        capitalContributed: formatUnits(total, 2),
        percent: pct,
        limitPercent: limit,
      },
    });
  }
  const rows = await memberRows(fyo);
  const associateParties = new Set(
    rows
      .map((r) => r.party)
      .filter((p) => {
        const st = memberStatusOn(rows, p, date);
        return !!st && 'kind' in st && st.kind === 'associate-capital';
      })
  );
  if (associateParties.size) {
    let associates = ZERO;
    for (const p of associateParties) associates += held.get(p) ?? ZERO;
    const apct = pctOf(associates);
    const aAbove = over(associates);
    const line = `Associate members with capital would hold ${apct} together, above the ${limit}% they may hold together (Art. 74).`;
    if (aAbove) {
      remarkLines.push(
        language === 'en'
          ? line
          : REMARK_WORDS.associatesCap[language](
              remarkPercent(language, apct),
              limit
            )
      );
      remarkLinesEn.push(line);
    }
    checks.push({
      check: 'associatesCap',
      status: aAbove ? 'listed' : 'clear',
      words: aAbove
        ? `${line} This is a check, not a refusal.`
        : `Associate members with capital would hold ${apct} together. Together they may hold at most ${limit}% (Art. 74).`,
      source: 'Law on Cooperatives 2023, Art. 74.2',
      details: {
        capital: formatUnits(associates, 2),
        capitalContributed: formatUnits(total, 2),
        percent: apct,
        limitPercent: limit,
      },
    });
  }
  checks.push({
    check: 'foreignCap',
    status: 'notChecked',
    words: `Members with foreign investment may hold at most ${FOREIGN_CAP_PERCENT}% together (Art. 74). Pacioli doesn't record which members have foreign investment, so this isn't checked. If any member has foreign investment, ask your accountant to check this.`,
    source: 'Law on Cooperatives 2023, Art. 74.3',
    details: { limitPercent: FOREIGN_CAP_PERCENT },
  });
  if (remarkLines.length) {
    remarkLines.push(
      language === 'en' ? CAP_REMARK_ENDING : REMARK_WORDS.capEnding[language]
    );
    remarkLinesEn.push(CAP_REMARK_ENDING);
  }
  return { checks, remarkLines, remarkLinesEn };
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
  description: `Vietnamese cooperatives (#113, preview): DRAFT a member's capital as ONE journal entry for approval. \`kind\`: contributed (Dr \`bankAccount\` / Cr members' capital naming \`party\`), returned (Dr members' capital naming \`party\` / Cr \`bankAccount\`), or transferred (Dr members' capital naming \`party\` / Cr members' capital naming \`toParty\`; no cash, no bankAccount). Each member named must hold capital on \`date\` (an official member, or an associate member with capital): the core refuses otherwise (details.reason MEMBER_CAPITAL_PARTY, with the way out in words). After a member's leaving day, their capital can still be returned (or moved out), up to what they held on the leaving day less what was returned since, from posted entries only (beyond it: the core's MEMBER_CAPITAL_RETURN_OVER, at the draft or at posting); new capital for them stays MEMBER_CAPITAL_PARTY. Refused before drafting: a company that isn't a cooperative on \`date\` (reason NOT_A_COOPERATIVE); no members recorded yet, so no members' capital account (MEMBERS_NOT_RECORDED); returned or transferred beyond the capital \`party\` holds on \`date\` (MEMBER_CAPITAL_NOT_HELD, details held); a transfer to the same member (MEMBER_CAPITAL_SAME_MEMBER). Answers the draft, \`memberCapital\` {kind, party, toParty, amount, date, account, bankAccount}, \`checks\`: Art. 74's caps against capital contributed after this draft (posted members' capital on \`date\` plus this entry), each listed, never refused: memberCap per member named, within or above, and for any other member the draft puts above (a return raises the others' shares) (30% in a cooperative, 40% in a union, by the charter's kind on \`date\`; details.named), associatesCap (associate members with capital together, the same limit; only when the company has any that day) and foreignCap (30%, notChecked: Pacioli doesn't record foreign investment); and \`notes\`: for returned, Art. 90 with the member's open receivables and payables on \`date\` (details.open); for transferred, that the text read has no rule on transfers (Q-113-C6). The entry's remark (your \`userRemark\`, else the summary line) carries what the approver must weigh: on a return, Art. 90's condition and any amount the member still owes; on a transfer, that the charter must allow it; and any cap above. \`words\`: one line for the owner. Posts nothing: request_approval, then submit_document.`,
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
        `No members are recorded yet, so there is no members' capital account. The owner admits members on the Members page, under Lists, first. ${NOTHING}`,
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
    // are a member holding capital that day. Otherwise the core's words
    // say why, at the draft: MEMBER_CAPITAL_PARTY, or for a member who
    // left, MEMBER_CAPITAL_RETURN_OVER beyond what they held on leaving
    // (task r113).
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
    const summary = summaryLine(kind, party, toParty);
    const change = new Map<string, Units>();
    if (kind === 'contributed') change.set(party, amount);
    else if (kind === 'returned') change.set(party, -amount);
    else {
      change.set(party, -amount);
      change.set(toParty!, amount);
    }
    const caps = await capChecks(fyo, date, change);
    const open =
      kind === 'returned' ? await openWithMember(fyo, party, date) : null;
    // Product/UX S2-1, S2-2, S3-3: what the approver must weigh is in the
    // remark, the agent's own remark or the summary line first.
    // Task en1: with its English copy, whose amount and date are in en
    // form (an en company keeps the app's formats, as before). The agent's
    // own remark heads both as written.
    const remark = remarkPair(fyo, (language, enCopy) =>
      (language === 'en'
        ? [
            `${args.userRemark?.trim() || summary}.`,
            ...(kind === 'returned'
              ? [
                  `Approve it only once they have met their financial obligations to the cooperative (Law on Cooperatives 2023, Art. 90).${
                    open!.receivable > ZERO
                      ? ` On ${
                          enCopy ? remarkDate('en', date) : dateWords(fyo, date)
                        } they still owe it ${
                          enCopy
                            ? remarkAmount(
                                'en',
                                formatUnits(open!.receivable, 2),
                                companyCurrency(fyo)
                              )
                            : money(fyo, open!.receivable)
                        } in unpaid invoices and other open items.`
                      : ''
                  }`,
                ]
              : kind === 'transferred'
              ? [
                  'Approve it only if the charter allows members to transfer capital to each other.',
                ]
              : []),
            ...caps.remarkLinesEn,
          ]
        : [
            // Task lr1: vi or pl, amounts and dates in its format.
            `${
              args.userRemark?.trim() ||
              REMARK_WORDS.memberCapitalSummary[language](kind, party, toParty)
            }.`,
            ...(kind === 'returned'
              ? [
                  REMARK_WORDS.memberCapitalArt90[language](
                    open!.receivable > ZERO
                      ? {
                          date: remarkDate(language, date),
                          amount: remarkAmount(
                            language,
                            formatUnits(open!.receivable, 2),
                            companyCurrency(fyo)
                          ),
                        }
                      : null
                  ),
                ]
              : kind === 'transferred'
              ? [REMARK_WORDS.memberCapitalTransfer[language]]
              : []),
            ...caps.remarkLines,
          ]
      ).join(' ')
    );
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
        ...remark,
        lines,
      },
      call
    );

    const notes: { note: string; words: string; details?: unknown }[] = [];
    if (open) {
      const sides = [
        open.receivable !== ZERO
          ? `${party} owes the cooperative ${money(
              fyo,
              open.receivable
            )} in unpaid invoices and other open items`
          : '',
        open.payable !== ZERO
          ? `the cooperative owes ${party} ${money(fyo, open.payable)}`
          : '',
      ].filter(Boolean);
      notes.push({
        note: 'art90',
        words: `Capital is returned to a member only after they have met their financial obligations to the cooperative (Law on Cooperatives 2023, Art. 90). On ${date}, ${
          sides.length
            ? `${sides.join(', and ')}.`
            : `nothing is open between ${party} and the cooperative on its receivable and payable accounts.`
        } Pacioli sees only those accounts, so ask your accountant about any other obligation, such as a loan.`,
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
        checks: caps.checks,
        notes,
        words: `Drafted: ${summary}, ${money(
          fyo,
          amount
        )} on ${date}. Nothing posts until it is approved.`,
        note: 'Posts nothing: request_approval, then submit_document. A preview until a Vietnamese accountant has reviewed it.',
      },
    };
  },
};
