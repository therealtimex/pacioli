/**
 * #74 A1 part 1 (agent r200; plan team/agent-dev/plan-74-card-clearing.md):
 * card takings held on a clearing account (cash in transit) until the card
 * processor's payout reaches the bank.
 *
 * - get_card_clearing: the clearing account's balance on a day, the sale
 *   days still waiting (first in, first out on gross) and the oldest's age.
 *   A read.
 * - draft_card_payout: one DRAFT journal entry (Bank Entry) for a payout:
 *   Dr the bank (net) + Dr the fees (fees) = Cr the clearing account
 *   (gross), through create_draft_journal_entry. Posts nothing: it goes
 *   through request_approval and submit_document like any other draft.
 *
 * The clearing account is any Bank-type leaf in the company's currency, or
 * the account of a Bank-type payment method (`method`). Nothing about the
 * approval gate changes.
 */
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import { getBankLine } from 'models/bank/bankStatement';
import { companyToday } from 'models/companyTimeZone';
import { withDbTransaction } from 'models/dbTransaction';
import { isForeignCurrencyDoc } from 'models/baseModels/Invoice/foreignInvoice';
import {
  companyCountryCode,
  typeOfCompanyChart,
} from 'models/organizationType';
import { linkLineDraft } from '../asking/questions';
import { formatUnits, parseUnits, Units, ZERO } from '../decimal';
import { AgentToolError, FieldIssue, validationError } from '../errors';
import { resolveAccountRef } from '../imports/accounts';
import { ledgerDateToISO } from '../money';
import { InferShape, s, writeFields } from '../spec';
import { ReadTool, WriteTool } from '../types';
import { companyDecimals } from './imports';
import { createDraftJournalEntryTool } from './journal';
import { remarkPair } from 'utils/remarks';
import { REMARK_WORDS } from 'utils/remarkWords';

const JOURNAL_ENTRY = 'JournalEntry';
const BANK_LINE = 'BankStatementLine';

const u = (v: unknown): Units => parseUnits(v ?? '0') ?? ZERO;

type AccountRow = {
  name: string;
  accountType: string | null;
  rootType: string | null;
  isGroup: unknown;
  disabled: unknown;
};

async function accountRow(fyo: Fyo, name: string): Promise<AccountRow | null> {
  const [row] = (await fyo.db.getAllRaw(ModelNameEnum.Account, {
    fields: ['name', 'accountType', 'rootType', 'isGroup', 'disabled'],
    filters: { name },
  })) as AccountRow[];
  return row ?? null;
}

/** The account's currency when it isn't the company's, else null. */
async function foreignCurrencyOf(
  fyo: Fyo,
  account: string
): Promise<string | null> {
  const [row] = (await fyo.db.getAllRaw(ModelNameEnum.Account, {
    fields: ['currency'],
    filters: { name: account },
  })) as { currency?: string | null }[];
  const c = row?.currency || null;
  return c && isForeignCurrencyDoc(fyo, c) ? c : null;
}

/**
 * A Bank-type leaf in the company's currency, by code or name, for `field`;
 * an issue otherwise.
 */
async function bankLeaf(
  fyo: Fyo,
  value: string,
  field: string,
  what: string,
  issues: FieldIssue[]
): Promise<string | null> {
  const res = await resolveAccountRef(fyo, value);
  if (!res.ok) {
    issues.push({ field, message: res.message });
    return null;
  }
  const row = await accountRow(fyo, res.name);
  if (!row || row.isGroup || row.disabled || row.accountType !== 'Bank') {
    issues.push({
      field,
      message: `"${res.name}" is not an enabled Bank-type account that takes postings: ${what} must be one`,
    });
    return null;
  }
  const foreign = await foreignCurrencyOf(fyo, res.name);
  if (foreign) {
    issues.push({
      field,
      message: `"${res.name}" is in ${foreign}: card clearing is in the company's currency only`,
    });
    return null;
  }
  return res.name;
}

/** The clearing account from `clearingAccount` or a Bank-type `method`. */
async function clearingOf(
  fyo: Fyo,
  args: { clearingAccount?: string; method?: string },
  issues: FieldIssue[]
): Promise<string | null> {
  if (!!args.clearingAccount === !!args.method) {
    issues.push({
      field: 'clearingAccount',
      message: 'give exactly one of clearingAccount or method',
    });
    return null;
  }
  if (args.clearingAccount)
    return bankLeaf(
      fyo,
      args.clearingAccount,
      'clearingAccount',
      'the clearing account',
      issues
    );
  const [m] = (await fyo.db.getAllRaw(ModelNameEnum.PaymentMethod, {
    fields: ['name', 'type', 'account'],
    filters: { name: args.method! },
  })) as { name: string; type: string; account: string | null }[];
  if (!m) {
    issues.push({
      field: 'method',
      message: `payment method "${args.method!}" does not exist`,
    });
    return null;
  }
  if (m.type === 'Cash' || !m.account) {
    issues.push({
      field: 'method',
      message: `payment method "${m.name}" ${
        m.type === 'Cash' ? 'is a cash method' : 'has no account'
      }: card clearing needs a Bank-type method with its own account`,
    });
    return null;
  }
  return bankLeaf(
    fyo,
    m.account,
    'method',
    `payment method "${m.name}"'s account`,
    issues
  );
}

/**
 * agent r203c: the fee account card clearing uses for the company's chart
 * (models/cardClearing/accounts.ts), when it is there; null otherwise.
 */
async function cardFeeAccount(fyo: Fyo): Promise<string | null> {
  const country = await companyCountryCode(fyo);
  const type = await typeOfCompanyChart(fyo);
  const number =
    country === 'vn' && type === 'tt99'
      ? '6417'
      : country === 'vn' && type === 'tt133'
      ? '6421'
      : country === 'us' && (type === 'nonprofit' || type === 'hoa')
      ? '6210'
      : null;
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.Account, {
    fields: ['name'],
    filters: number ? { accountNumber: number } : { name: 'Merchant Fees' },
  })) as { name: string }[];
  return rows[0]?.name ?? null;
}

type Movement = { date: string; debit: Units; credit: Units };

/** Posted, live movements on `account`, every date, by date. */
async function postedMovements(fyo: Fyo, account: string): Promise<Movement[]> {
  const rows = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: ['date', 'debit', 'credit'],
    filters: { account, reverted: false },
  })) as { date: unknown; debit: unknown; credit: unknown }[];
  return rows
    .map((r) => ({
      date: ledgerDateToISO(r.date) ?? '',
      debit: u(r.debit),
      credit: u(r.credit),
    }))
    .filter((m) => m.date)
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

/**
 * Draft (not posted, not cancelled) journal entries crediting `account`,
 * other than `except`: payouts already drafted and waiting for approval.
 */
async function draftPayouts(
  fyo: Fyo,
  account: string,
  except: string | null
): Promise<{ name: string; date: string; gross: Units }[]> {
  const lines = (await fyo.db.getAllRaw('JournalEntryAccount', {
    fields: ['parent', 'debit', 'credit'],
    filters: { account },
  })) as { parent: string; debit: unknown; credit: unknown }[];
  const byParent = new Map<string, Units>();
  for (const l of lines) {
    if (l.parent === except) continue;
    byParent.set(
      l.parent,
      (byParent.get(l.parent) ?? ZERO) + u(l.credit) - u(l.debit)
    );
  }
  const out: { name: string; date: string; gross: Units }[] = [];
  for (const [name, gross] of byParent) {
    if (gross <= ZERO) continue;
    const [je] = (await fyo.db.getAllRaw(JOURNAL_ENTRY, {
      fields: ['name', 'date', 'submitted', 'cancelled'],
      filters: { name },
    })) as {
      name: string;
      date: unknown;
      submitted: unknown;
      cancelled: unknown;
    }[];
    // Posted or cancelled: not a draft (Doc.cancel needs a submitted
    // document and keeps `submitted`, so a cancelled one is submitted too;
    // its posting is reversed and the balance has the money back).
    if (!je || je.submitted) continue;
    out.push({ name, date: ledgerDateToISO(je.date) ?? '', gross });
  }
  return out.sort((a, b) => (a.name < b.name ? -1 : 1));
}

/**
 * agent r208 (ui r119 S3-1, verifier-2): a drafted payout's latest approval
 * to post it, so a page can say "approved: post it" per payout. `status` as
 * decided; `effectiveStatus` as get_approval reads it now (a draft changed
 * after approval reads stale, so "post it" is never offered for it). Null:
 * never asked.
 */
async function payoutApproval(
  fyo: Fyo,
  name: string
): Promise<{ id: string; status: string; effectiveStatus: string } | null> {
  // Imported here, not at the top: approvals reaches the journal tools,
  // which this module imports.
  const { describeApproval, listApprovalRecords } = await import(
    '../approvals'
  );
  const [latest] = (
    await listApprovalRecords(fyo, { schemaName: JOURNAL_ENTRY, name })
  ).filter((a) => (a.action ?? 'submit') === 'submit');
  if (!latest) return null;
  const v = (await describeApproval(fyo, latest)) as {
    effectiveStatus: string;
  };
  return {
    id: latest.id,
    status: latest.status,
    effectiveStatus: v.effectiveStatus,
  };
}

type Day = { date: string; taken: Units; waiting: Units };

/**
 * The days money was taken on (debits by day), each with what is still
 * waiting after `paidOut` is taken off the oldest first.
 */
function waitingDays(moves: Movement[], paidOut: Units): Day[] {
  const byDay = new Map<string, Units>();
  for (const m of moves)
    if (m.debit > ZERO)
      byDay.set(m.date, (byDay.get(m.date) ?? ZERO) + m.debit);
  let left = paidOut;
  const out: Day[] = [];
  for (const [date, taken] of [...byDay.entries()].sort((a, b) =>
    a[0] < b[0] ? -1 : 1
  )) {
    const used = left >= taken ? taken : left > ZERO ? left : ZERO;
    left -= used;
    out.push({ date, taken, waiting: taken - used });
  }
  return out;
}

function daysBetween(from: string, to: string): number {
  const a = Date.UTC(
    +from.slice(0, 4),
    +from.slice(5, 7) - 1,
    +from.slice(8, 10)
  );
  const b = Date.UTC(+to.slice(0, 4), +to.slice(5, 7) - 1, +to.slice(8, 10));
  return Math.round((b - a) / 86_400_000);
}

async function clearingState(
  fyo: Fyo,
  account: string,
  asOf: string,
  exceptDraft: string | null
) {
  const all = await postedMovements(fyo, account);
  const moves = all.filter((m) => m.date <= asOf);
  const debit = moves.reduce((a, m) => a + m.debit, ZERO);
  const credit = moves.reduce((a, m) => a + m.credit, ZERO);
  const balance = debit - credit;
  // agent r201 (verifier agent-verify r144 S3-1): what can still come out on
  // asOf is the lowest the balance reaches from asOf onward, so money paid
  // out by a payout dated later isn't paid out again by one dated earlier.
  // At each later day's end, not row by row: a day's rows come in any
  // order, and its payout may be listed before its takings.
  const byDay = new Map<string, Units>();
  for (const m of all)
    if (m.date > asOf)
      byDay.set(m.date, (byDay.get(m.date) ?? ZERO) + m.debit - m.credit);
  let lowest = balance;
  let lowestOn = asOf;
  let running = balance;
  for (const [day, net] of [...byDay.entries()].sort((a, b) =>
    a[0] < b[0] ? -1 : 1
  )) {
    running += net;
    if (running < lowest) {
      lowest = running;
      lowestOn = day;
    }
  }
  const drafts = await draftPayouts(fyo, account, exceptDraft);
  const drafted = drafts.reduce((a, d) => a + d.gross, ZERO);
  return { moves, balance, lowest, lowestOn, credit, drafts, drafted };
}

/* ------------------------------------------------------------------ */
/* get_card_clearing                                                   */
/* ------------------------------------------------------------------ */

const readInput = s.object({
  clearingAccount: s.optional(
    s.string({
      max: 200,
      description:
        'The clearing account (a Bank-type leaf), by code or name. Or give method.',
    })
  ),
  method: s.optional(
    s.string({
      max: 140,
      description:
        'A Bank-type payment method (e.g. a card method): its account is the clearing account.',
    })
  ),
  asOf: s.optional(
    s.date("The day to read, YYYY-MM-DD; default the company's today.")
  ),
});
type ReadInput = InferShape<typeof readInput.shape>;

export const getCardClearingTool: ReadTool = {
  name: 'get_card_clearing',
  kind: 'read',
  description:
    "#74 (agent r200): card takings waiting on a clearing account (a Bank-type account holding card money until the processor's payout reaches the bank). Give `clearingAccount` or a Bank-type payment `method`, and optionally `asOf` (default the company's today). Returns `balance` (posted, on asOf), `days`: each day money was taken on the account (posted debits), oldest first, with `taken` and `waiting` once the posted payouts and refunds (credits) are taken off the oldest days first; `oldestWaiting` and `oldestWaitingDays` (its age on asOf, null when nothing waits); and `draftPayouts`: payouts drafted on it, not yet posted (name, date, gross, and `approval`: its latest approval to post it, {id, status, effectiveStatus} as get_approval reads it, or null when never asked; agent r208), with `availableForPayout`: the lowest balance from asOf onward (a payout dated later has already taken its money), less them, never below 0 (agent r201). Reads the ledger only; posts nothing.",
  input: readInput,
  async run(ctx, args: ReadInput) {
    const { fyo } = ctx;
    const issues: FieldIssue[] = [];
    const account = await clearingOf(fyo, args, issues);
    if (issues.length || !account) throw validationError(issues);
    const asOf = args.asOf ?? (await companyToday(fyo));
    const d = companyDecimals(fyo);
    const st = await clearingState(fyo, account, asOf, null);
    const days = waitingDays(st.moves, st.credit);
    const oldest = days.find((x) => x.waiting > ZERO) ?? null;
    return {
      clearingAccount: account,
      asOf,
      balance: formatUnits(st.balance, d),
      days: days.map((x) => ({
        date: x.date,
        taken: formatUnits(x.taken, d),
        waiting: formatUnits(x.waiting, d),
      })),
      oldestWaiting: oldest?.date ?? null,
      oldestWaitingDays: oldest ? daysBetween(oldest.date, asOf) : null,
      draftPayouts: await Promise.all(
        st.drafts.map(async (x) => ({
          name: x.name,
          date: x.date,
          gross: formatUnits(x.gross, d),
          approval: await payoutApproval(fyo, x.name),
        }))
      ),
      availableForPayout: formatUnits(
        st.lowest - st.drafted > ZERO ? st.lowest - st.drafted : ZERO,
        d
      ),
    };
  },
};

/* ------------------------------------------------------------------ */
/* draft_card_payout                                                   */
/* ------------------------------------------------------------------ */

const writeInput = s.object({
  ...writeFields,
  clearingAccount: readInput.shape.clearingAccount,
  method: readInput.shape.method,
  bankAccount: s.optional(
    s.string({
      max: 200,
      description:
        'The bank the payout reached (a Bank-type leaf). From bankLine when given.',
    })
  ),
  feeAccount: s.optional(
    s.string({
      max: 200,
      description:
        "The expense account for the processor's fees, when fees isn't 0. Default: card clearing's fee account for the chart (Circular 99: 6417, Circular 133: 6421, US nonprofit: 6210, otherwise \"Merchant Fees\"), when it is there.",
    })
  ),
  date: s.optional(
    s.date('The payout day, YYYY-MM-DD. From bankLine when given.')
  ),
  net: s.optional(
    s.money({
      positive: true,
      description: 'What reached the bank. From bankLine when given.',
    })
  ),
  fees: s.optional(
    s.money({
      description: "The processor's fees taken from this payout; default 0.",
    })
  ),
  bankLine: s.optional(
    s.string({
      max: 140,
      description:
        'An unreconciled bank statement line for the payout (money in): its date, account and amount are used, and the line is marked Drafted with this entry; once it posts, reconcile_bank_line { line, journalEntry }.',
    })
  ),
  userRemark: s.optional(
    s.string({
      max: 2000,
      description: "The entry's remark; default names the clearing account.",
    })
  ),
});
type WriteInput = InferShape<typeof writeInput.shape>;

export const draftCardPayoutTool: WriteTool = {
  name: 'draft_card_payout',
  kind: 'write',
  description:
    "#74 (agent r200): DRAFT the journal entry (Bank Entry) for a card processor's payout: Dr `bankAccount` (net) + Dr `feeAccount` (fees) = Cr the clearing account (gross = net + fees). The clearing account is `clearingAccount` (a Bank-type leaf in the company's currency) or the account of a Bank-type payment `method`. With `bankLine` (an Unreconciled statement line, money in) the date, bank and net come from the line (given ones must agree) and the line becomes Drafted with the entry. A payout may be partial or cover several days: the clearing account is a balance. A gross above what the clearing account can still pay out on `date` (the lowest its posted balance reaches from `date` onward, so money a later-dated payout took can't come out again, less payouts already drafted on it; agent r201) is refused: CONFLICT, reason PAYOUT_ABOVE_CLEARING, naming the balance and `lowest`/`lowestOn`; a chargeback or a reserve is its own journal entry. Returns the draft, `balanceBefore` and `balanceAfter` (posted balance on date, then less this gross), `draftedBefore` (other drafted payouts) and `covers`: the sale days this gross pays out, oldest first, with the amount of each. Posts nothing: request_approval, then submit_document; nothing about the approval gate changes.",
  input: writeInput,
  async run(ctx, args: WriteInput, call) {
    const { fyo } = ctx;
    const issues: FieldIssue[] = [];
    const clearing = await clearingOf(fyo, args, issues);

    let date = args.date ?? null;
    let bankValue = args.bankAccount ?? null;
    let net = args.net ? u(args.net) : null;
    const own =
      call.reference?.schemaName === JOURNAL_ENTRY ? call.reference.name : null;
    if (args.bankLine) {
      const [stored] = (await fyo.db.getAllRaw(BANK_LINE, {
        fields: ['name'],
        filters: { name: args.bankLine },
      })) as { name: string }[];
      if (!stored) {
        issues.push({
          field: 'bankLine',
          message: `bank line "${args.bankLine}" does not exist`,
        });
      } else {
        const line = await getBankLine(fyo, args.bankLine);
        const ownLine =
          line.status === 'Drafted' &&
          own !== null &&
          line.journalEntry === own;
        if (line.status !== 'Unreconciled' && !ownLine)
          throw new AgentToolError(
            'CONFLICT',
            `Bank line ${line.name} is ${line.status}${
              line.journalEntry || line.payment
                ? ` (${String(line.journalEntry ?? line.payment)})`
                : ''
            }: a payout drafts from an Unreconciled line only. Nothing was drafted.`,
            {
              field: 'bankLine',
              reason: 'BANK_LINE_NOT_OPEN',
              status: line.status,
            }
          );
        const amount = u(line.amount.toString());
        if (line.currency || amount <= ZERO) {
          issues.push({
            field: 'bankLine',
            message: line.currency
              ? `bank line ${line.name} is in ${line.currency}: card clearing is in the company's currency only`
              : `bank line ${
                  line.name
                } is money out (${line.amount.toString()}): a payout is money in`,
          });
        }
        const agree = (
          field: string,
          given: string | null,
          fromLine: string
        ) => {
          if (given !== null && given !== fromLine)
            issues.push({
              field,
              message: `${given} isn't bank line ${line.name}'s (${fromLine})`,
            });
        };
        agree('date', date, line.date);
        agree(
          'net',
          net === null ? null : formatUnits(net, companyDecimals(fyo)),
          formatUnits(amount, companyDecimals(fyo))
        );
        date = line.date;
        net = amount;
        if (bankValue !== null) {
          const res = await resolveAccountRef(fyo, bankValue);
          if (res.ok && res.name !== line.account)
            issues.push({
              field: 'bankAccount',
              message: `${res.name} isn't bank line ${line.name}'s account (${line.account})`,
            });
        }
        bankValue = line.account;
      }
    }
    if (!date)
      issues.push({ field: 'date', message: 'is required (or give bankLine)' });
    if (net === null)
      issues.push({ field: 'net', message: 'is required (or give bankLine)' });
    if (!bankValue)
      issues.push({
        field: 'bankAccount',
        message: 'is required (or give bankLine)',
      });
    const bank = bankValue
      ? await bankLeaf(fyo, bankValue, 'bankAccount', 'the bank', issues)
      : null;
    if (bank && clearing && bank === clearing)
      issues.push({
        field: 'bankAccount',
        message: 'is the clearing account itself',
      });

    const fees = args.fees ? u(args.fees) : ZERO;
    let feeAccount: string | null = null;
    if (fees > ZERO) {
      // agent r203c: no feeAccount: the one card clearing set up for the
      // company's chart, when it is there.
      const feeRef = args.feeAccount ?? (await cardFeeAccount(fyo));
      if (!feeRef)
        issues.push({
          field: 'feeAccount',
          message:
            "is required when fees is above 0 (card clearing's fee account isn't there: turn card clearing on, or name an expense account)",
        });
      else {
        const res = await resolveAccountRef(fyo, feeRef);
        const row = res.ok ? await accountRow(fyo, res.name) : null;
        if (!res.ok) issues.push({ field: 'feeAccount', message: res.message });
        else if (
          !row ||
          row.isGroup ||
          row.disabled ||
          row.rootType !== 'Expense'
        )
          issues.push({
            field: 'feeAccount',
            message: `"${res.name}" is not an enabled expense account that takes postings`,
          });
        else feeAccount = res.name;
      }
    }
    if (issues.length || !clearing || !bank || !date || net === null)
      throw validationError(issues);

    const d = companyDecimals(fyo);
    const gross = net + fees;
    const st = await clearingState(fyo, clearing, date, own);
    const available = st.lowest - st.drafted;
    if (gross > available)
      throw new AgentToolError(
        'CONFLICT',
        `The payout's gross ${formatUnits(gross, d)} (net ${formatUnits(
          net,
          d
        )} + fees ${formatUnits(
          fees,
          d
        )}) is more than ${clearing} can pay out on ${date}: its balance is ${formatUnits(
          st.balance,
          d
        )}${
          st.lowest < st.balance
            ? `, and ${formatUnits(st.lowest, d)} on ${
                st.lowestOn
              } after later payouts`
            : ''
        }${
          st.drafted > ZERO
            ? `, less ${formatUnits(
                st.drafted,
                d
              )} already drafted as payouts (${st.drafts
                .map((x) => x.name)
                .join(', ')})`
            : ''
        }. More can't come out than was taken; a chargeback or a reserve is its own journal entry. Nothing was drafted.`,
        {
          field: 'net',
          reason: 'PAYOUT_ABOVE_CLEARING',
          clearingAccount: clearing,
          lowest: formatUnits(st.lowest, d),
          lowestOn: st.lowestOn,
          date,
          gross: formatUnits(gross, d),
          balance: formatUnits(st.balance, d),
          drafted: formatUnits(st.drafted, d),
          available: formatUnits(available, d),
        }
      );

    const before = waitingDays(st.moves, st.credit + st.drafted);
    const after = waitingDays(st.moves, st.credit + st.drafted + gross);
    const covers = before
      .map((b, i) => ({ date: b.date, amount: b.waiting - after[i].waiting }))
      .filter((c) => c.amount > ZERO)
      .map((c) => ({ date: c.date, amount: formatUnits(c.amount, d) }));

    const lines = [
      { account: bank, debit: formatUnits(net, d) },
      ...(feeAccount
        ? [{ account: feeAccount, debit: formatUnits(fees, d) }]
        : []),
      { account: clearing, credit: formatUnits(gross, d) },
    ];
    // agent r201 (verifier r144 S4-1): the draft and the line's status in
    // one transaction: neither without the other.
    const out = await withDbTransaction(fyo, async () => {
      const drafted = await createDraftJournalEntryTool.run(
        ctx,
        {
          idempotencyKey: args.idempotencyKey,
          agentId: args.agentId,
          reason: args.reason,
          date,
          entryType: 'Bank Entry',
          // Task lr1: the remark in the company's language; en1: and its
          // English copy. The agent's own remark is passed through.
          ...(args.userRemark != null
            ? { userRemark: args.userRemark }
            : remarkPair(fyo, (language) =>
                language === 'en'
                  ? `Card payout from ${clearing}`
                  : REMARK_WORDS.cardPayout[language](clearing)
              )),
          lines,
        },
        call
      );
      const je =
        (drafted.result as { name?: string }).name ??
        drafted.reference?.name ??
        null;
      if (args.bankLine && je) {
        const doc = await fyo.doc.getDoc(BANK_LINE, args.bankLine, {
          skipDocumentCache: true,
        });
        if (doc.status === 'Unreconciled')
          await doc.setAndSync({
            status: 'Drafted',
            payment: null,
            journalEntry: je,
          });
        await linkLineDraft(fyo, args.bankLine, {
          type: JOURNAL_ENTRY,
          name: je,
        });
      }
      return drafted;
    });
    return {
      ...out,
      result: {
        ...(out.result as Record<string, unknown>),
        payout: {
          clearingAccount: clearing,
          bankAccount: bank,
          feeAccount,
          date,
          net: formatUnits(net, d),
          fees: formatUnits(fees, d),
          gross: formatUnits(gross, d),
          balanceBefore: formatUnits(st.balance, d),
          balanceAfter: formatUnits(st.balance - gross, d),
          draftedBefore: formatUnits(st.drafted, d),
          covers,
          bankLine: args.bankLine ?? null,
        },
      },
    };
  },
};
