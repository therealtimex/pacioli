/**
 * #105 piece 105-2b (core-dev, moved from agent-dev by the lead; plan-105
 * §2; words team/core-dev/words-105-2b.md): a private foundation's three
 * grant drafts, on 105-2a's model (models/foundation/grants.ts). Each drafts
 * ONE journal entry and never posts it; the Grant record and its link to
 * the entry are saved with the draft, or not at all (the model's refusals
 * roll both back).
 * - `draft_grant`: records the Grant and drafts its commitment, Dr 5500 /
 *   Cr 2500 naming the grantee, dated the board's day; with `bookPayable`
 *   false, a grant to be paid on approval: the record only.
 * - `draft_grant_payment`: Dr 2500 naming the grantee (or Dr 5500 for a
 *   grant paid on approval) / Cr the bank.
 * - `draft_grant_reduction`: Dr 2500 naming the grantee / Cr 5500 in the
 *   commitment's own fiscal year, else Cr 4920, so a closed year isn't
 *   touched.
 */
import type { Fyo } from 'fyo';
import { companyToday } from 'models/companyTimeZone';
import { isForeignCurrencyDoc } from 'models/baseModels/Invoice/foreignInvoice';
import { withDbTransaction } from 'models/dbTransaction';
import { fiscalYearOf } from 'models/fiscalYear';
import {
  amountWords,
  grantHistoryWords,
  GRANTS_EXPENSE,
  GRANTS_PAYABLE,
  grantStates,
  GrantState,
  MISCELLANEOUS_INCOME,
  RECIPIENT_STATUSES,
  RELATIONSHIPS,
} from 'models/foundation/grants';
import { accountRows } from 'models/foundation/valuations';
import { ModelNameEnum } from 'models/types';
import { storedCalendarDate } from 'utils/dates';
import { listApprovalRecords } from '../approvals';
import { AgentToolError, FieldIssue, validationError } from '../errors';
import { resolveAccountRef } from '../imports/accounts';
import { InferShape, s, writeFields } from '../spec';
import { WriteTool } from '../types';
import { companyDecimals } from './imports';
import { createDraftJournalEntryTool } from './journal';
import { formatUnits, parseUnits, Units, ZERO } from '../decimal';
import { RemarkPair, remarkPair } from 'utils/remarks';
import { REMARK_WORDS } from 'utils/remarkWords';

// Product/UX words-105-2b Q1: the record and the draft are saved together
// or not at all, so every refusal in these tools says "saved".
const NOTHING = 'Nothing was saved.';
/** words-105-2b: said once in every answer. */
export const GRANT_DRAFT_NOTE =
  'Posts nothing: request_approval, then submit_document. Form 990-PF figures here are a preview for a US preparer to check; Pacioli files nothing.';

const u = (v: unknown): Units => parseUnits(String(v ?? '0') || '0') ?? ZERO;

type Ctx = Parameters<WriteTool['run']>[0];
type Call = Parameters<WriteTool['run']>[2];

/** The leaf numbered `code` (the foundation's own accounts, 105-1). */
async function accountByNumber(fyo: Fyo, code: string): Promise<string> {
  const row = (await accountRows(fyo)).find(
    (r) => r.accountNumber === code && !r.isGroup
  );
  if (!row)
    throw new AgentToolError(
      'BUSINESS_RULE_VIOLATION',
      `This company has no account ${code}: grants are drafted on a private foundation's chart (its accounts are made when it becomes one). ${NOTHING}`,
      { reason: 'GRANT_ACCOUNT_MISSING', account: code }
    );
  return row.name;
}

async function firstBank(fyo: Fyo): Promise<string | null> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.Account, {
    fields: ['name', 'currency'],
    filters: { accountType: 'Bank', isGroup: false, disabled: false },
    orderBy: 'name',
    order: 'asc',
  })) as { name: string; currency?: string | null }[];
  return (
    rows.find((r) => !r.currency || !isForeignCurrencyDoc(fyo, r.currency))
      ?.name ?? null
  );
}

/** words-105-2b: the bank account, as the partner drafts' (words-r208-p4). */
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
  const example = await firstBank(fyo);
  const such = example ? `, such as ${example}` : '';
  let message: string | null = null;
  if (row.rootType === 'Expense')
    message = `"${res.name}" is an expense account. A grant payment moves money: pick a bank or cash account${such}. ${NOTHING}`;
  else if (
    row.isGroup ||
    row.disabled ||
    !['Bank', 'Cash'].includes(String(row.accountType ?? ''))
  )
    message = `"${res.name}" is not an enabled Bank or Cash account that takes postings. Use a Bank or Cash account${such}.`;
  else if (row.currency && isForeignCurrencyDoc(fyo, row.currency as string))
    message = `"${res.name}" is in ${String(
      row.currency
    )}; bankAccount must be a Bank or Cash account in the company's currency${such}.`;
  if (message) {
    issues.push({ field: 'bankAccount', message });
    return null;
  }
  return res.name;
}

async function stateOf(fyo: Fyo, grant: string): Promise<GrantState | null> {
  return (await grantStates(fyo)).find((g) => g.name === grant) ?? null;
}

async function requireGrant(fyo: Fyo, grant: string): Promise<GrantState> {
  const g = await stateOf(fyo, grant);
  if (!g)
    throw new AgentToolError(
      'NOT_FOUND',
      `There's no grant '${grant}'. ${NOTHING}`,
      { field: 'grant', reason: 'GRANT_UNKNOWN' }
    );
  return g;
}

/** The grant whose entries hold `entry` (a replay finds its grant by it). */
async function grantOfEntry(fyo: Fyo, entry: string): Promise<string | null> {
  const [row] = (await fyo.db.getAllRaw(ModelNameEnum.GrantEntry, {
    fields: ['parent'],
    filters: { journalEntry: entry },
  })) as { parent: string }[];
  return row?.parent ?? null;
}

async function entryDate(fyo: Fyo, entry: string): Promise<string> {
  const [head] = (await fyo.db.getAllRaw(ModelNameEnum.JournalEntry, {
    fields: ['date'],
    filters: { name: entry },
  })) as { date: unknown }[];
  const v = head?.date;
  return v instanceof Date
    ? storedCalendarDate(v) ?? ''
    : String(v ?? '').slice(0, 10);
}

/** Links `entry` to the grant as `kind`; the model's refusals roll back. */
async function link(fyo: Fyo, grant: string, kind: string, entry: string) {
  const doc = await fyo.doc.getDoc(ModelNameEnum.Grant, grant);
  await doc.load();
  await doc.append('entries', { kind, journalEntry: entry });
  await doc.sync();
}

/**
 * Task lr1: a grant entry's remark, en as before, else vi or pl; task en1:
 * with its English copy.
 */
function grantRemark(
  fyo: Fyo,
  grant: string,
  grantee: string,
  what: 'commitment' | 'payment' | 'reduction',
  en: string
): RemarkPair {
  return remarkPair(fyo, (language) =>
    language === 'en' ? en : REMARK_WORDS.grant[language](grant, grantee, what)
  );
}

/** Drafts the entry through create_draft_journal_entry (its idempotency). */
async function draftEntry(
  ctx: Ctx,
  args: { idempotencyKey: string; agentId: string; reason: string },
  call: Call,
  date: string,
  remark: RemarkPair,
  lines: { account: string; debit?: string; credit?: string; party?: string }[]
): Promise<{ name: string; result: Record<string, unknown> }> {
  const drafted = await createDraftJournalEntryTool.run(
    ctx,
    {
      idempotencyKey: args.idempotencyKey,
      agentId: args.agentId,
      reason: args.reason,
      date,
      entryType: 'Journal Entry',
      ...remark,
      lines,
    },
    call
  );
  const result = drafted.result as Record<string, unknown>;
  return { name: String(result.name), result };
}

/**
 * Product/UX words-105-2b Q2 and gap 1: where a commitment not yet posted
 * stands: waiting under a pending approval, rejected, or not asked yet.
 */
export async function commitmentApproval(
  fyo: Fyo,
  g: GrantState
): Promise<{ pending: string | null; rejected: boolean }> {
  if (!g.commitment || !g.awaiting) return { pending: null, rejected: false };
  const all = await listApprovalRecords(fyo, {
    schemaName: ModelNameEnum.JournalEntry,
    name: g.commitment,
  });
  const pending = all.find((a) => a.status === 'pending')?.id ?? null;
  const rejected =
    !pending &&
    all.some((a) => a.status === 'rejected') &&
    !all.some((a) => a.status === 'approved' && !a.consumedAt);
  return { pending, rejected };
}

const grantView = (g: GrantState, rejected = false) => ({
  grant: g.name,
  grantee: g.grantee,
  recipientStatus: g.recipientStatus,
  relationship: g.relationship,
  purpose: g.purpose,
  approvedOn: g.approvedOn,
  amount: g.amount.round(2),
  commitment: g.commitment,
  awaiting: g.awaiting,
  paid: g.paid.round(2),
  reduced: g.reduced.round(2),
  left: g.left.round(2),
  waiting: g.waiting.round(2),
  history: grantHistoryWords(g, { rejected }),
});

/* ------------------------------------------------------------------ */
/* draft_grant                                                          */
/* ------------------------------------------------------------------ */

const grantInput = s.object({
  ...writeFields,
  grantee: s.string({
    max: 200,
    description: 'The grantee: a party (an organization or an individual).',
  }),
  recipientStatus: s.enum(
    RECIPIENT_STATUSES,
    "The recipient's foundation status, Form 990-PF Part XIV's code: PC (public charity), PF, POF, EOF, GOV, SO I, SO II, SO III FI, SO III NFI, SO-DP, TPS, NC, or I (an individual)."
  ),
  relationship: s.optional(
    s.enum(
      RELATIONSHIPS,
      "The recipient's relationship to a disqualified person of the foundation (default None)."
    )
  ),
  purpose: s.string({
    max: 500,
    description:
      "What the grant is for, in detail (Form 990-PF lists it): not just 'grant', 'contribution', 'gift', 'charitable', 'educational', 'religious' or 'scientific'.",
  }),
  approvedOn: s.optional(
    s.date("The board's approval day (default: the company's today).")
  ),
  amount: s.money({
    description: 'The amount, in the company currency (above 0).',
  }),
  unconditional: s.optional(
    s.boolean(
      'Default true. A grant with conditions not yet met is refused: record it when they are met.'
    )
  ),
  bookPayable: s.optional(
    s.boolean(
      'Default true: draft the commitment (Dr 5500 / Cr 2500). false: a grant paid on approval, nothing booked as payable; its payments go to 5500.'
    )
  ),
  notes: s.optional(s.string({ max: 2000 })),
});
type GrantInput = InferShape<typeof grantInput.shape>;

async function grantAnswer(
  fyo: Fyo,
  grant: string,
  drafted: Record<string, unknown> | null
) {
  const g = (await stateOf(fyo, grant))!;
  const head = `grant ${g.name} to ${g.grantee}, ${amountWords(
    g.amount
  )}, approved by the board ${g.approvedOn}`;
  return {
    ...(drafted ?? {}),
    grant: grantView(g, (await commitmentApproval(fyo, g)).rejected),
    // Product/UX words-105-2b S4: "is drafted", not "waits for approval".
    words: g.commitment
      ? `Drafted: ${head}, for '${g.purpose}'. Its commitment (${g.commitment}, Dr 5500 Grants / Cr 2500 Grants payable) is drafted; until it's approved and posted, the grant isn't counted anywhere.`
      : `Recorded: ${head}, to be paid on approval, so nothing is booked as payable. Draft its payment with draft_grant_payment.`,
    note: GRANT_DRAFT_NOTE,
  };
}

export const draftGrantTool: WriteTool = {
  name: 'draft_grant',
  kind: 'write',
  description: `United States private foundations (#105 105-2b): RECORD a grant the board approved (a Grant: grantee, recipientStatus, relationship, purpose, approvedOn, amount) and DRAFT its commitment as ONE journal entry dated approvedOn: Dr ${GRANTS_EXPENSE} Grants / Cr ${GRANTS_PAYABLE} Grants payable naming the grantee. With bookPayable false, a grant to be paid on approval: the record only, and its payments go to ${GRANTS_EXPENSE}. Refused in words (details.reason): NOT_A_FOUNDATION, GRANT_PURPOSE_VAGUE, GRANT_CONDITIONAL, GRANT_AMOUNT, GRANT_STATUS_UNKNOWN. The grant isn't counted anywhere (what's left, Part XIV) until its commitment is posted. Answers the draft, \`grant\` and \`words\`. Posts nothing: request_approval, then submit_document.`,
  input: grantInput,
  async run(ctx, args: GrantInput, call) {
    const { fyo } = ctx;
    if (call.reference?.schemaName === ModelNameEnum.Grant)
      return {
        result: await grantAnswer(fyo, call.reference.name, null),
        reference: call.reference,
      };
    if (call.reference?.schemaName === ModelNameEnum.JournalEntry) {
      const grant = await grantOfEntry(fyo, call.reference.name);
      if (grant)
        return {
          result: await grantAnswer(fyo, grant, null),
          reference: call.reference,
        };
    }
    const issues: FieldIssue[] = [];
    const amount = u(args.amount);
    if (amount <= ZERO)
      issues.push({ field: 'amount', message: 'must be above 0' });
    const grantee = args.grantee.trim();
    if (!(await fyo.db.exists(ModelNameEnum.Party, grantee)))
      issues.push({ field: 'grantee', message: `no party "${grantee}".` });
    if (issues.length) throw validationError(issues);
    const approvedOn = args.approvedOn ?? (await companyToday(fyo));
    const money = formatUnits(amount, companyDecimals(fyo));
    const payable = args.bookPayable !== false;
    const out = await withDbTransaction(fyo, async () => {
      const g = fyo.doc.getNewDoc(ModelNameEnum.Grant, {
        grantee,
        recipientStatus: args.recipientStatus,
        relationship: args.relationship ?? 'None',
        purpose: args.purpose,
        approvedOn,
        amount: fyo.pesa(money),
        unconditional: args.unconditional !== false,
        notes: args.notes ?? null,
      });
      await g.sync();
      const grant = g.name as string;
      if (!payable) {
        await call.attach(ModelNameEnum.Grant, grant);
        return { grant, drafted: null };
      }
      const drafted = await draftEntry(
        ctx,
        args,
        call,
        approvedOn,
        grantRemark(
          fyo,
          grant,
          grantee,
          'commitment',
          `Grant ${grant} to ${grantee}: the board's commitment`
        ),
        [
          { account: await accountByNumber(fyo, GRANTS_EXPENSE), debit: money },
          {
            account: await accountByNumber(fyo, GRANTS_PAYABLE),
            credit: money,
            party: grantee,
          },
        ]
      );
      await link(fyo, grant, 'commitment', drafted.name);
      return { grant, drafted: drafted.result };
    });
    return {
      result: await grantAnswer(fyo, out.grant, out.drafted),
      reference: call.reference ?? {
        schemaName: payable ? ModelNameEnum.JournalEntry : ModelNameEnum.Grant,
        name: payable ? String(out.drafted?.name) : out.grant,
      },
    };
  },
};

/* ------------------------------------------------------------------ */
/* draft_grant_payment, draft_grant_reduction                           */
/* ------------------------------------------------------------------ */

const moveFields = {
  ...writeFields,
  grant: s.string({ max: 50, description: "The grant's name (its number)." }),
  amount: s.money({
    description: 'The amount, in the company currency (above 0).',
  }),
  date: s.optional(s.date("The day (default: the company's today).")),
};
const paymentInput = s.object({
  ...moveFields,
  bankAccount: s.string({
    max: 200,
    description:
      'The Bank or Cash account the money leaves (a leaf, in the company currency).',
  }),
});
const reductionInput = s.object(moveFields);
type PaymentInput = InferShape<typeof paymentInput.shape>;
type ReductionInput = InferShape<typeof reductionInput.shape>;

/** The checks before drafting a payment or a reduction. */
async function beforeMove(
  fyo: Fyo,
  args: { grant: string; amount: string; date?: string },
  kind: 'payment' | 'reduction',
  issues: FieldIssue[]
) {
  const g = await requireGrant(fyo, args.grant.trim());
  const amount = u(args.amount);
  if (amount <= ZERO)
    issues.push({ field: 'amount', message: 'must be above 0' });
  const date = args.date ?? (await companyToday(fyo));
  if (date < g.approvedOn)
    throw new AgentToolError(
      'BUSINESS_RULE_VIOLATION',
      `Grant ${g.name} was approved by the board on ${g.approvedOn}; a payment or reduction can't come before it. ${NOTHING}`,
      { field: 'date', reason: 'GRANT_BEFORE_APPROVAL' }
    );
  if (g.commitment && g.awaiting) {
    // Product/UX words-105-2b Q2: say whether to ask or to wait.
    const { pending } = await commitmentApproval(fyo, g);
    const what = kind === 'payment' ? 'pay from' : 'reduce';
    throw new AgentToolError(
      'BUSINESS_RULE_VIOLATION',
      pending
        ? `Grant ${g.name}'s commitment (${g.commitment}) is waiting for approval (${pending}), so there's nothing payable to ${what} yet. Draft the ${kind} once it's posted. ${NOTHING}`
        : `Grant ${g.name}'s commitment (${g.commitment}) isn't posted yet, so there's nothing payable to ${what}. Ask for its approval, and draft the ${kind} once it's posted. ${NOTHING}`,
      {
        field: 'grant',
        reason: 'GRANT_COMMITMENT_NOT_POSTED',
        commitment: g.commitment,
        ...(pending ? { approval: pending } : {}),
      }
    );
  }
  // Product/UX words-105-2b gap 2: refused only when nothing is left.
  if (kind === 'reduction' && !g.left.sub(g.waiting).gt(0))
    throw new AgentToolError(
      'BUSINESS_RULE_VIOLATION',
      `Grant ${g.name} has nothing left to reduce: ${[
        `${amountWords(g.amount)} approved`,
        `${amountWords(g.paid)} paid`,
        ...(g.reduced.gt(0) ? [`${amountWords(g.reduced)} reduced`] : []),
        ...(g.waiting.gt(0)
          ? [`${amountWords(g.waiting)} waiting for approval`]
          : []),
      ].join(', ')}. ${NOTHING}`,
      { field: 'grant', reason: 'GRANT_NOTHING_TO_REDUCE' }
    );
  return { g, amount, date };
}

async function moveAnswer(
  fyo: Fyo,
  grant: string,
  entry: string,
  drafted: Record<string, unknown> | null,
  kind: 'payment' | 'reduction',
  extra: { amount: string; date: string; bank?: string; back?: string }
) {
  const g = (await stateOf(fyo, grant))!;
  const after = amountWords(g.left.sub(g.waiting));
  return {
    ...(drafted ?? {}),
    grant: grantView(g),
    [kind]: { entry, amount: extra.amount, date: extra.date },
    words:
      kind === 'payment'
        ? `Drafted: a payment of ${amountWords(
            fyo.pesa(extra.amount)
          )} on grant ${g.name} to ${g.grantee}, ${extra.date}, from ${
            extra.bank ?? ''
          }. Once it's posted, ${after} is left on the grant.`
        : `Drafted: a reduction of ${amountWords(
            fyo.pesa(extra.amount)
          )} on grant ${g.name} (${g.grantee}), ${extra.date}, back on ${
            extra.back ?? ''
          }. Once it's posted, ${after} is left on the grant.`,
    note: GRANT_DRAFT_NOTE,
  };
}

export const draftGrantPaymentTool: WriteTool = {
  name: 'draft_grant_payment',
  kind: 'write',
  description: `United States private foundations (#105 105-2b): DRAFT a payment on a grant (draft_grant) as ONE journal entry, linked to the grant: Dr ${GRANTS_PAYABLE} Grants payable naming the grantee / Cr \`bankAccount\`; for a grant paid on approval (no commitment), Dr ${GRANTS_EXPENSE} / Cr \`bankAccount\`. Refused in words (details.reason): GRANT_UNKNOWN, GRANT_BEFORE_APPROVAL, GRANT_COMMITMENT_NOT_POSTED (ask for the commitment's approval first), GRANT_OVERPAID (drafts waiting for approval count). Answers the draft, \`grant\`, \`payment\` and \`words\`. Posts nothing: request_approval, then submit_document.`,
  input: paymentInput,
  async run(ctx, args: PaymentInput, call) {
    const { fyo } = ctx;
    const d = companyDecimals(fyo);
    if (call.reference?.schemaName === ModelNameEnum.JournalEntry) {
      const grant = await grantOfEntry(fyo, call.reference.name);
      if (grant)
        return {
          result: await moveAnswer(
            fyo,
            grant,
            call.reference.name,
            null,
            'payment',
            {
              amount: formatUnits(u(args.amount), d),
              date: await entryDate(fyo, call.reference.name),
              bank: args.bankAccount,
            }
          ),
          reference: call.reference,
        };
    }
    const issues: FieldIssue[] = [];
    const { g, amount, date } = await beforeMove(fyo, args, 'payment', issues);
    const bank = await bankIssue(fyo, args.bankAccount, issues);
    if (issues.length || !bank) throw validationError(issues);
    const money = formatUnits(amount, d);
    const debit = g.commitment
      ? {
          account: await accountByNumber(fyo, GRANTS_PAYABLE),
          debit: money,
          party: g.grantee,
        }
      : { account: await accountByNumber(fyo, GRANTS_EXPENSE), debit: money };
    const drafted = await withDbTransaction(fyo, async () => {
      const e = await draftEntry(
        ctx,
        args,
        call,
        date,
        grantRemark(
          fyo,
          g.name,
          g.grantee,
          'payment',
          `Grant ${g.name} to ${g.grantee}: payment`
        ),
        [debit, { account: bank, credit: money }]
      );
      await link(fyo, g.name, 'payment', e.name);
      return e;
    });
    return {
      result: await moveAnswer(
        fyo,
        g.name,
        drafted.name,
        drafted.result,
        'payment',
        {
          amount: money,
          date,
          bank,
        }
      ),
      reference: { schemaName: ModelNameEnum.JournalEntry, name: drafted.name },
    };
  },
};

/** Product/UX words-105-2b gap 2: a reduction with no entry, in words. */
async function recordedAnswer(
  fyo: Fyo,
  grant: string,
  money: string,
  date: string
) {
  const g = (await stateOf(fyo, grant))!;
  return {
    grant: grantView(g),
    reduction: { entry: null, amount: money, date },
    words: `Recorded: a reduction of ${amountWords(fyo.pesa(money))} on grant ${
      g.name
    } (${
      g.grantee
    }). Nothing was booked as payable, so there's no entry; ${amountWords(
      g.left.sub(g.waiting)
    )} is left on the grant.`,
    note: GRANT_DRAFT_NOTE,
  };
}

export const draftGrantReductionTool: WriteTool = {
  name: 'draft_grant_reduction',
  kind: 'write',
  description: `United States private foundations (#105 105-2b): DRAFT a reduction of a grant (the board withdraws part or all of it) as ONE journal entry, linked to the grant: Dr ${GRANTS_PAYABLE} Grants payable naming the grantee / Cr ${GRANTS_EXPENSE} Grants in the fiscal year of the grant's commitment, or Cr ${MISCELLANEOUS_INCOME} Miscellaneous income in a later year, so a closed year isn't touched. For a grant paid on approval (nothing booked as payable) the reduction is RECORDED on the grant at once, with no entry (reduction.entry null). Refused in words (details.reason): GRANT_UNKNOWN, GRANT_BEFORE_APPROVAL, GRANT_COMMITMENT_NOT_POSTED, GRANT_NOTHING_TO_REDUCE (nothing left), GRANT_REDUCTION_OVER (drafts waiting for approval count). Answers the draft, \`grant\`, \`reduction\` and \`words\`. Posts nothing: request_approval, then submit_document.`,
  input: reductionInput,
  async run(ctx, args: ReductionInput, call) {
    const { fyo } = ctx;
    const d = companyDecimals(fyo);
    const backOf = async (date: string, approvedOn: string) =>
      (await fiscalYearOf(fyo, date)).start ===
      (await fiscalYearOf(fyo, approvedOn)).start
        ? GRANTS_EXPENSE
        : MISCELLANEOUS_INCOME;
    const laterWords = async (back: string, approvedOn: string) =>
      back === (await accountByNumber(fyo, GRANTS_EXPENSE))
        ? `back on ${back}.`
        : `back on ${back}: the grant was booked in ${(
            await fiscalYearOf(fyo, approvedOn)
          ).start.slice(0, 4)}, so that year isn't touched.`;
    // A replay answers from what was saved.
    if (call.reference?.schemaName === ModelNameEnum.Grant)
      return {
        result: await recordedAnswer(
          fyo,
          call.reference.name,
          formatUnits(u(args.amount), d),
          args.date ?? ''
        ),
        reference: call.reference,
      };
    if (call.reference?.schemaName === ModelNameEnum.JournalEntry) {
      const grant = await grantOfEntry(fyo, call.reference.name);
      if (grant) {
        const g = (await stateOf(fyo, grant))!;
        const date = await entryDate(fyo, call.reference.name);
        const back = await accountByNumber(
          fyo,
          await backOf(date, g.approvedOn)
        );
        const answer = await moveAnswer(
          fyo,
          grant,
          call.reference.name,
          null,
          'reduction',
          { amount: formatUnits(u(args.amount), d), date, back }
        );
        answer.words = answer.words.replace(
          `back on ${back}.`,
          await laterWords(back, g.approvedOn)
        );
        return { result: answer, reference: call.reference };
      }
    }
    const issues: FieldIssue[] = [];
    const { g, amount, date } = await beforeMove(
      fyo,
      args,
      'reduction',
      issues
    );
    if (issues.length) throw validationError(issues);
    const money = formatUnits(amount, d);
    if (!g.commitment) {
      // A grant paid on approval: nothing payable, so no entry.
      await withDbTransaction(fyo, async () => {
        const doc = await fyo.doc.getDoc(ModelNameEnum.Grant, g.name);
        await doc.load();
        await doc.append('entries', {
          kind: 'reduction',
          journalEntry: null,
          amount: fyo.pesa(money),
          date,
        });
        await doc.sync();
        await call.attach(ModelNameEnum.Grant, g.name);
      });
      return {
        result: await recordedAnswer(fyo, g.name, money, date),
        reference: { schemaName: ModelNameEnum.Grant, name: g.name },
      };
    }
    const back = await accountByNumber(fyo, await backOf(date, g.approvedOn));
    const drafted = await withDbTransaction(fyo, async () => {
      const e = await draftEntry(
        ctx,
        args,
        call,
        date,
        grantRemark(
          fyo,
          g.name,
          g.grantee,
          'reduction',
          `Grant ${g.name} to ${g.grantee}: reduction`
        ),
        [
          {
            account: await accountByNumber(fyo, GRANTS_PAYABLE),
            debit: money,
            party: g.grantee,
          },
          { account: back, credit: money },
        ]
      );
      await link(fyo, g.name, 'reduction', e.name);
      return e;
    });
    const answer = await moveAnswer(
      fyo,
      g.name,
      drafted.name,
      drafted.result,
      'reduction',
      { amount: money, date, back }
    );
    answer.words = answer.words.replace(
      `back on ${back}.`,
      await laterWords(back, g.approvedOn)
    );
    return {
      result: answer,
      reference: { schemaName: ModelNameEnum.JournalEntry, name: drafted.name },
    };
  },
};
