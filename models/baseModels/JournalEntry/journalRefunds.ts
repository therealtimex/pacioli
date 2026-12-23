/**
 * Issue 317: a journal line against a credit or debit note (a *note* here: a
 * posted return). What a note owes is stored below zero, so its line is on
 * the other side than an invoice's: a debit on the receivable account for a
 * credit note, a credit on the payable account for a debit note.
 *
 * Two entries may have one:
 *
 * 1. **A tie.** The refund was posted on account, naming no note. The entry
 *    says afterwards which note it was for and moves no money: one line on
 *    account, one line against the note, the same account, party and amount,
 *    and one link (`links`, issue 231), the refund. The refund itself is
 *    never edited.
 * 2. **The refund itself,** where a Payment can't record it (a
 *    foreign-currency bank account): its other lines are bank or cash lines
 *    on the side that pays, for the whole of what the note's lines take.
 *
 * The generated lines (held tax, issue 229; the exchange difference) come on
 * top in both. Every other entry on a note stays refused: setting it off
 * against another invoice, or writing it off, needs rules of its own.
 *
 * A tied refund can't be cancelled before its tie (`JOURNAL_REFUND_TIED`):
 * the note would stay settled by money that never left.
 *
 * Nothing here throws but `assertRefundNotTied`; journalReference.ts turns a
 * problem into its refusal.
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import { ValidationError } from 'fyo/utils/errors';
import { AccountTypeEnum } from 'models/baseModels/Account/types';
import { calendarDateString } from 'models/posting/postingContent';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';

export type RefundRef = { schemaName: string; name: string };

/** The note a refund is looked at for: its account, party and side. */
export type RefundSide = { account: string; party: string; sales: boolean };

export interface PostedRefund extends RefundRef {
  /** Posting date, `YYYY-MM-DD`. */
  date: string;
  /** What of it names no invoice or note, on the party's account. */
  amount: Money;
  /** Less what posted ties already took of it. */
  left: Money;
}

export type RefundProblem = {
  code: string;
  message: string;
  /** What is left of the refund, less than the tie takes. */
  left?: { refund: string; amount: Money };
};

export const isRefundProblem = (
  value: PostedRefund | RefundProblem
): value is RefundProblem => 'code' in value;

type Row = Record<string, unknown>;

/** Entries that carry balances over: their bank lines paid nobody. */
export const NOT_A_PAYMENT = [
  'Opening Entry',
  'Closing Entry',
  'Exchange Rate Revaluation',
];

const pesaOf = (fyo: Fyo, value: unknown): Money =>
  fyo.pesa(value === null || value === undefined ? 0 : String(value));

export async function isCashAccount(fyo: Fyo, account: unknown) {
  if (!account) return false;
  const type = await fyo.getValue(
    ModelNameEnum.Account,
    String(account),
    'accountType'
  );
  return type === AccountTypeEnum.Bank || type === AccountTypeEnum.Cash;
}

async function liveEntries(fyo: Fyo, names: string[]): Promise<string[]> {
  if (!names.length) return [];
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.JournalEntry, {
    fields: ['name'],
    filters: { name: ['in', names], submitted: true, cancelled: false },
  })) as Row[];
  return rows.map((r) => String(r.name)).sort();
}

/**
 * The posted ties of a refund, with what each took of it. An entry may link a
 * payment for another reason (a reversal, a correction): only one with a line
 * against a note and none on a bank or cash account ties it.
 */
export async function tiesOf(
  fyo: Fyo,
  refund: RefundRef,
  except?: string
): Promise<{ name: string; notes: RefundRef[]; amount: Money }[]> {
  const links = (await fyo.db.getAllRaw(ModelNameEnum.JournalEntryLink, {
    fields: ['parent'],
    filters: {
      linkedType: refund.schemaName,
      linkedName: refund.name,
      parentSchemaName: ModelNameEnum.JournalEntry,
    },
  })) as Row[];
  const names = [...new Set(links.map((l) => String(l.parent)))].filter(
    (n) => n !== except
  );

  const ties: { name: string; notes: RefundRef[]; amount: Money }[] = [];
  for (const name of await liveEntries(fyo, names)) {
    const lines = (await fyo.db.getAllRaw(ModelNameEnum.JournalEntryAccount, {
      fields: ['account', 'debit', 'credit', 'referenceType', 'referenceName'],
      filters: { parent: name },
    })) as Row[];
    let cash = false;
    let amount = fyo.pesa(0);
    const notes: RefundRef[] = [];
    for (const line of lines) {
      cash ||= await isCashAccount(fyo, line.account);
      if (!line.referenceType || !line.referenceName) continue;
      const note = {
        schemaName: String(line.referenceType),
        name: String(line.referenceName),
      };
      if (!(await fyo.getValue(note.schemaName, note.name, 'returnAgainst')))
        continue;
      notes.push(note);
      amount = amount.add(
        pesaOf(fyo, line.debit).sub(pesaOf(fyo, line.credit)).abs()
      );
    }
    if (notes.length && !cash) ties.push({ name, notes, amount });
  }
  return ties;
}

/**
 * A posted payment or journal entry, read as a refund on account for the
 * note's party; or why it isn't one. `except`: a tie not counted (itself).
 */
export async function postedRefund(
  fyo: Fyo,
  refund: RefundRef,
  note: RefundSide,
  except?: string
): Promise<PostedRefund | RefundProblem> {
  const { schemaName, name } = refund;
  const payment = schemaName === ModelNameEnum.Payment;
  const [doc] = (await fyo.db.getAllRaw(schemaName, {
    fields: [
      'date',
      'submitted',
      'cancelled',
      ...(payment ? [] : ['entryType']),
    ],
    filters: { name },
  })) as Row[];
  if (!doc || !doc.submitted || doc.cancelled) {
    const state = !doc ? 'not found' : doc.cancelled ? 'cancelled' : 'a draft';
    return {
      code: 'JOURNAL_REFUND_NOT_POSTED',
      message: `${name} is ${state}; only a posted refund can be tied.`,
    };
  }

  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['account', 'party', 'debit', 'credit'],
    filters: {
      referenceType: schemaName,
      referenceName: name,
      reverted: false,
    },
  })) as Row[];
  const withParty = rows.filter((r) => r.party);
  const own = withParty.filter((r) => r.party === note.party);
  if (!own.length) {
    const parties = [...new Set(withParty.map((r) => String(r.party)))];
    return {
      code: 'JOURNAL_REFUND_PARTY',
      message: parties.length
        ? `${name} is ${parties.join(', ')}'s, not ${note.party}'s.`
        : `${name} names no party.`,
    };
  }
  const onAccount = own.filter((r) => r.account === note.account);
  if (!onAccount.length) {
    const accounts = [...new Set(own.map((r) => String(r.account)))];
    return {
      code: 'JOURNAL_REFUND_ACCOUNT',
      message: `${name} is on ${accounts.join(', ')}, and the note on ${
        note.account
      }.`,
    };
  }

  // Positive: paid out to a customer, or brought in from a supplier.
  const signed = (r: Row) => {
    const net = pesaOf(fyo, r.debit).sub(pesaOf(fyo, r.credit));
    return note.sales ? net : net.neg();
  };
  const zero = fyo.pesa(0);
  const net = onAccount.reduce((a, r) => a.add(signed(r)), zero);
  let cash = zero;
  for (const r of rows)
    if (await isCashAccount(fyo, r.account)) cash = cash.sub(signed(r));
  if (
    !net.isPositive() ||
    !cash.isPositive() ||
    NOT_A_PAYMENT.includes(String(doc.entryType ?? ''))
  ) {
    return {
      code: 'JOURNAL_REFUND_DIRECTION',
      message: note.sales
        ? `${name} paid nothing out to ${note.party}; an advance isn't a refund.`
        : `${name} brought nothing in from ${note.party}; a payment you made ` +
          `isn't a refund.`,
    };
  }

  const named = payment
    ? (
        (await fyo.db.getAllRaw(ModelNameEnum.PaymentFor, {
          fields: ['amount'],
          filters: { parent: name },
        })) as Row[]
      ).reduce((a, r) => a.add(pesaOf(fyo, r.amount).abs()), zero)
    : (
        (await fyo.db.getAllRaw(ModelNameEnum.JournalEntryAccount, {
          fields: ['debit', 'credit', 'referenceName'],
          filters: { parent: name, party: note.party, account: note.account },
        })) as Row[]
      )
        .filter((r) => r.referenceName)
        .reduce((a, r) => a.add(signed(r)), zero);
  const amount = net.sub(named);
  const tied = (await tiesOf(fyo, refund, except)).reduce(
    (a, tie) => a.add(tie.amount),
    zero
  );
  const left = amount.sub(tied);
  return {
    schemaName,
    name,
    date: calendarDateString(doc.date as string) ?? '',
    amount: amount.isPositive() ? amount : zero,
    left: left.isPositive() ? left : zero,
  };
}

/** The entry's lines without the generated ones. */
const writtenLines = (entry: Doc) =>
  ((entry.accounts ?? []) as Doc[]).filter(
    (l) => !l.heldTaxOf && !l.isExchangeDifference
  );

/** Whether the entry has bank or cash lines: not a tie, then. */
export async function movesCash(entry: Doc): Promise<boolean> {
  for (const line of writtenLines(entry))
    if (await isCashAccount(entry.fyo, line.account)) return true;
  return false;
}

const RETURN_REFUSED = 'JOURNAL_REFERENCE_RETURN';

function shapeRefused(note: string): RefundProblem {
  return {
    code: RETURN_REFUSED,
    message:
      `${note} is a credit or debit note. A journal entry can tie a posted ` +
      `refund to it (one line on account, one against the note for the same ` +
      `amount, and one link, the refund), or be the refund itself (bank or ` +
      `cash lines for the whole of it). Nothing else is possible yet.`,
  };
}

/** Whether an entry that moves money is a refund of notes and nothing else. */
export async function cashRefundProblem(
  entry: Doc,
  notes: Set<string>,
  note: { name: string; sales: boolean }
): Promise<RefundProblem | null> {
  const zero = entry.fyo.pesa(0);
  for (const line of writtenLines(entry)) {
    const own = notes.has(
      `${String(line.referenceType)}:${String(line.referenceName)}`
    );
    if (own) continue;
    const pays = (note.sales ? line.credit : line.debit) as Money | undefined;
    const other = (note.sales ? line.debit : line.credit) as Money | undefined;
    if (
      line.referenceName ||
      !(await isCashAccount(entry.fyo, line.account)) ||
      !(pays ?? zero).isPositive() ||
      !(other ?? zero).isZero()
    )
      return shapeRefused(note.name);
  }
  return null;
}

/**
 * The refund a tie names, once its shape is right; or what is wrong.
 * `amount`: what the note's line takes, above zero.
 */
export async function tiedRefund(
  entry: Doc,
  note: RefundSide & { name: string; date: string },
  amount: Money
): Promise<PostedRefund | RefundProblem> {
  const fyo = entry.fyo;
  const zero = fyo.pesa(0);
  const lines = writtenLines(entry);
  const onAccount = lines.filter((l) => !l.referenceName);
  const links = ((entry.links ?? []) as Doc[]).map((l) => ({
    schemaName: String(l.linkedType ?? ''),
    name: String(l.linkedName ?? ''),
  }));
  const [line] = onAccount;
  const takes = ((note.sales ? line?.credit : line?.debit) as Money) ?? zero;
  const other = ((note.sales ? line?.debit : line?.credit) as Money) ?? zero;
  if (
    lines.length !== 2 ||
    onAccount.length !== 1 ||
    line.account !== note.account ||
    line.party !== note.party ||
    !takes.eq(amount) ||
    !other.isZero() ||
    links.length !== 1 ||
    ![
      ModelNameEnum.Payment as string,
      ModelNameEnum.JournalEntry as string,
    ].includes(links[0].schemaName)
  )
    return shapeRefused(note.name);

  const refund = await postedRefund(fyo, links[0], note, entry.name);
  if (isRefundProblem(refund)) return refund;
  if (amount.gt(refund.left)) {
    return {
      code: 'JOURNAL_REFUND_LEFT',
      message: refund.left.isZero()
        ? `nothing of ${refund.name} is left to tie.`
        : `only ${fyo.format(refund.left, 'Currency')} of ${
            refund.name
          } isn't tied yet, less than ${fyo.format(amount, 'Currency')}.`,
      left: { refund: refund.name, amount: refund.left },
    };
  }

  const date = calendarDateString(entry.date as Date | string) ?? '';
  for (const [name, day] of [
    [note.name, note.date],
    [refund.name, refund.date],
  ])
    if (date < day)
      return {
        code: 'JOURNAL_REFUND_DATE',
        message: `the tie can't be dated before ${name} (${day}).`,
      };
  return refund;
}

export class RefundTiedError extends ValidationError {
  code = 'JOURNAL_REFUND_TIED';
  ties: string[];
  constructor(refund: string, ties: string[]) {
    const names = ties.join(', ');
    super(
      `${refund} is tied to its credit or debit note by ${names}. Cancel ` +
        `${names} first, then ${refund}. Nothing was cancelled.`
    );
    this.name = 'RefundTiedError';
    this.ties = ties;
  }
}

/** Refuses cancelling a payment or entry that a posted tie names. */
export async function assertRefundNotTied(refund: Doc): Promise<void> {
  if (!refund.name) return;
  const ties = await tiesOf(refund.fyo, {
    schemaName: refund.schemaName,
    name: refund.name,
  });
  if (ties.length)
    throw new RefundTiedError(
      refund.name,
      ties.map((t) => t.name)
    );
}
