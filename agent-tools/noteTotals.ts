/**
 * Issue 413: the credit and debit notes from Frappe Books whose total it worked
 * out wrongly (models/posting/noteTotal.ts), until a person has looked at each.
 * Read only: an entry is only proposed, for create_draft_journal_entry and the
 * usual approval, and what is posted never changes by itself.
 *
 * Which notes: those that the repair at the first opening gave other rows. That
 * is every posted note that Frappe Books made, and none that was made here.
 */
import type { Fyo } from 'fyo';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { companyToday } from 'models/companyTimeZone';
import { NoteTotal, noteTotal } from 'models/posting/noteTotal';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import { ledgerDateToISO } from './money';
import type {
  NoteEntry,
  NoteOnList,
  NotesInDoubt,
  NoteSchema,
} from './viewTypes';

export type { NoteOnList };

const REPAIR = 'repairReturnPostings';
/** The agent can't take the owner's word on a note: only the page can. */
const ON_PAGE = 'in Pacioli, on the page "Notes from Frappe Books"';
/** The owner's word on a note: the source of its record (kind NoteTotal). */
export const NOTE_ANSWERED = 'answer_note_total';
/** What the owner can say of one, by its state; `open` takes it back. */
export const NOTE_ANSWERS = {
  mended: ['seen'],
  toCorrect: ['corrected'],
  gaveTooMuch: ['kept', 'corrected'],
  unproven: ['right', 'corrected'],
  discountsCancel: ['seen'],
} as const;
export type NoteAnswer =
  | typeof NOTE_ANSWERS[keyof typeof NOTE_ANSWERS][number]
  | 'open';

/**
 * The notes that are right, by company: a posted note doesn't change, so each
 * is worked out once while Pacioli runs, and not at every statement.
 */
const known = new WeakMap<Fyo, Set<string>>();

type LedgerRow = {
  account: string;
  debit: string;
  credit: string;
  date: string;
};

/**
 * `answered`: those that the owner has answered too. `asOf`: those too whose
 * correction was posted after that day, with `correctedOn`: the balance as at
 * that day doesn't have it.
 */
export async function notesToLookAt(
  fyo: Fyo,
  {
    party,
    answered = false,
    asOf,
  }: { party?: string; answered?: boolean; asOf?: string } = {}
): Promise<NoteOnList[]> {
  const kinds: NoteSchema[] = ['SalesInvoice', 'PurchaseInvoice'];
  const repaired = (await fyo.db.getAllRaw(ModelNameEnum.AuditRecord, {
    fields: ['kind', 'referenceType', 'referenceName', 'before'],
    filters: { source: REPAIR, referenceType: ['in', kinds] },
  })) as {
    kind: string;
    referenceType: NoteSchema;
    referenceName: string;
    before: string | null;
  }[];
  if (!repaired.length) return [];
  /** By note, its total on paper where the repair put it right. */
  const notes = new Map<string, string | undefined>();
  for (const { kind, referenceType, referenceName, before } of repaired) {
    const key = `${referenceType}:${referenceName}`;
    if (kind === 'NoteTotal' && before)
      notes.set(key, (JSON.parse(before) as { grandTotal: string }).grandTotal);
    else if (!notes.has(key)) notes.set(key, undefined);
  }
  const answers = await answersTo(fyo);
  const right = known.get(fyo) ?? new Set<string>();
  known.set(fyo, right);

  const out: NoteOnList[] = [];
  for (const schemaName of kinds) {
    const posted = (await fyo.db.getAllRaw(schemaName, {
      fields: ['name', 'returnAgainst'],
      filters: {
        submitted: true,
        cancelled: false,
        ...(party ? { party } : {}),
      },
    })) as { name: string; returnAgainst: string | null }[];
    for (const { name, returnAgainst } of posted) {
      const key = `${schemaName}:${name}`;
      const answer = answers.get(key);
      if (!returnAgainst || !notes.has(key) || right.has(key)) continue;
      if (answer && !answered) continue;
      const note = (await fyo.doc.getDoc(schemaName, name)) as Invoice;
      const paper = notes.get(key);
      const total = await noteTotal(note);
      if (!total || (total.kind === 'right' && !paper)) {
        right.add(key);
        continue;
      }
      const its = await lookAt(fyo, note, total, paper, asOf);
      if (its) out.push(answer ? { ...its, answer } : its);
    }
  }
  return out.sort(
    (a, b) =>
      Number(b.raisesBalance) - Number(a.raisesBalance) ||
      a.date.localeCompare(b.date) ||
      a.note.localeCompare(b.note)
  );
}

/** The owner's last word on each note, without those taken back. */
async function answersTo(fyo: Fyo) {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AuditRecord, {
    fields: ['referenceName', 'targetType', 'targetName', 'after', 'created'],
    filters: { source: NOTE_ANSWERED, kind: 'NoteTotal' },
  })) as {
    referenceName: string;
    targetType: string;
    targetName: string;
    after: string;
    created: string;
  }[];
  const out = new Map<string, NonNullable<NoteOnList['answer']>>();
  // By the number of the approver action, not `created`: a clock can go back.
  const act = (r: { referenceName: string }) =>
    Number(/(\d+)$/.exec(r.referenceName)?.[1]);
  rows.sort((a, b) => act(a) - act(b));
  for (const { targetType, targetName, after, created } of rows) {
    const key = `${targetType}:${targetName}`;
    const its = JSON.parse(after) as Omit<
      NonNullable<NoteOnList['answer']>,
      'on'
    >;
    if (its.answer === 'open') out.delete(key);
    else out.set(key, { ...its, on: created });
  }
  return out;
}

async function lookAt(
  fyo: Fyo,
  note: Invoice,
  its: NoteTotal,
  mendedFrom?: string,
  asOf?: string
): Promise<NoteOnList | null> {
  const sale = note.schemaName === ModelNameEnum.SalesInvoice;
  const total = note.grandTotal!;
  const schemaName = note.schemaName as NoteSchema;
  const what = `${sale ? 'credit' : 'debit'} note ${note.name!}`;
  const What = what[0].toUpperCase() + what.slice(1);
  const who = note.party!;
  const say = (amount: Money) =>
    `${amount.abs().round(note.minorUnitDecimals ?? 2)} ${note.currency!}`;
  const show = (amount: Money) =>
    amount.abs().round(note.minorUnitDecimals ?? 2);
  const rows = await ledgerOf(fyo, note.schemaName, note.name!);
  const booked = on(fyo, rows, note.account!);
  const base = {
    schemaName,
    note: note.name!,
    invoice: note.returnAgainst!,
    party: who,
    date: ledgerDateToISO(note.date) ?? '',
    currency: note.currency!,
    balanceOff: null,
    change: null,
    invoiceShort: null,
    account: null,
    raisesBalance: sale ? booked.isPositive() : booked.isNegative(),
    left: null,
    clearedBefore: [],
    entry: null,
  };

  if (its.kind === 'right') {
    if (!mendedFrom) return null;
    const paper = fyo.pesa(mendedFrom);
    const more = total.abs().sub(paper.abs());
    const left = await leftOf(
      fyo,
      note,
      paper.abs(),
      total.abs(),
      who,
      say,
      sale
    );
    return {
      ...base,
      state: 'mended',
      paper: show(paper),
      right: show(total),
      difference: show(more),
      change: more.abs().lt(note.minorUnit)
        ? 'same'
        : more.isPositive()
        ? 'more'
        : 'less',
      left,
      words: [
        `Frappe Books worked out the total of ${what} wrongly: it says ${say(
          paper
        )}. Its goods and taxes less its discount come to ${say(
          total
        )}, and your books now have that.`,
        more.abs().lt(note.minorUnit)
          ? 'The paper has the right amount, but the wrong way round.'
          : sale
          ? `${who} gets ${say(more)} ${
              more.isPositive() ? 'more' : 'less'
            } than the paper says: tell them, and show this to your accountant.`
          : `You owe ${who} ${say(more)} ${
              more.isPositive() ? 'less' : 'more'
            } than the paper says: tell them, and show this to your accountant.`,
      ].join(' '),
    };
  }

  if (its.kind === 'discountsCancel')
    return {
      ...base,
      state: 'discountsCancel',
      paper: show(total),
      right: null,
      difference: show(its.diff),
      invoiceShort: show(its.invoiceShort),
      words: sale
        ? `${What} gave back ${say(
            its.diff
          )} more than its share of what invoice ${note.returnAgainst!} charged. But the invoice took ${say(
            its.invoiceShort
          )} less discount than its percentages give, so ${who} may have paid too much. Nothing has been changed. Look at both with your accountant before you ask for money back.`
        : `${What} took back ${say(
            its.diff
          )} more than its share of what bill ${note.returnAgainst!} charged. But the bill took ${say(
            its.invoiceShort
          )} less discount than its percentages give, so you may have paid ${who} too much. Nothing has been changed. Look at both with your accountant before you pay or settle.`,
    };

  const diff = its.right.sub(total);
  const inBooks = (amount: Money) => amount.mul(note.exchangeRate ?? 1);
  // What the party's account should have, less what it has: debit is above 0.
  const right = sale ? inBooks(its.right) : inBooks(its.right).neg();
  const made = await corrections(fyo, note);
  const move = right.sub(booked).sub(sumOf(fyo, made));
  if (its.kind === 'wrong' && move.abs().lt(0.01)) {
    const later = made.filter(({ date }) => asOf && date > asOf);
    if (sumOf(fyo, later).abs().lt(0.01)) return null;
    const correctedOn = later[later.length - 1].date;
    return {
      ...base,
      state: its.gaveTooMuch ? 'gaveTooMuch' : 'toCorrect',
      paper: show(total),
      right: show(its.right),
      difference: show(diff),
      correctedOn,
      words: `This balance doesn't include the correction of ${correctedOn} for ${note.name!}.`,
    };
  }
  const account = differenceAccount(fyo, note, rows, move);

  if (its.kind === 'unproven')
    return {
      ...base,
      state: 'unproven',
      account,
      paper: show(total),
      right: show(its.right),
      difference: show(diff),
      words: `The balance of ${who} may be wrong by ${say(
        diff
      )}. ${What} says ${say(
        total
      )}, but its goods and taxes less its discount come to ${say(
        its.right
      )}. It was probably changed by hand in Frappe Books, so Pacioli can't tell which is right. The difference is on ${
        account ?? 'another account'
      }. Compare it with the paper and with what you agreed, before you send a reminder or a statement, or pay. Is the total right? Say so ${ON_PAGE}. If not, ask your accountant for a correcting entry, and don't cancel the note.`,
    };

  const clearedBefore = await clearedAfter(fyo, note);
  const off = `${move.abs().round()} ${
    fyo.singles.SystemSettings!.currency as string
  }`;
  const entry = account
    ? await entryFor(
        fyo,
        note,
        account,
        move,
        its.gaveTooMuch,
        what,
        its.right.abs().sub(total.abs())
      )
    : null;
  if (its.gaveTooMuch)
    return {
      ...base,
      state: 'gaveTooMuch',
      account,
      paper: show(total),
      right: show(its.right),
      difference: show(diff),
      clearedBefore,
      entry,
      words: sale
        ? `${What} gives back ${say(
            diff
          )} too much, because Frappe Books worked out its discount wrongly. Your books go by the paper. Does ${who} keep it? Then say so ${ON_PAGE}. If not, tell them first; after that your agent can draft the entry.`
        : `${What} takes back ${say(
            diff
          )} too much, because Frappe Books worked out its discount wrongly. Your books go by the paper. Did ${who} agree to it? Then say so ${ON_PAGE}. If not, tell them first; after that your agent can draft the entry.`,
    };

  const profit = sale
    ? 'and so is your profit'
    : 'and your profit is too low by the same amount';
  const given = total.abs();
  return {
    ...base,
    state: 'toCorrect',
    account,
    paper: show(total),
    right: show(its.right),
    difference: show(its.right.abs().sub(given)),
    balanceOff: move.abs().round(),
    clearedBefore,
    left: await leftOf(fyo, note, given, its.right.abs(), who, say, sale),
    entry,
    words: `${What} counts wrongly: ${
      sale ? `the balance of ${who}` : `the balance you owe ${who}`
    } is ${off} too high, ${profit}. Nothing has been changed. Your agent can draft the entry that puts it right, and you approve it. Don't cancel the note, and don't make a second one. If it was corrected already, say so ${ON_PAGE}.`,
  };
}

async function ledgerOf(
  fyo: Fyo,
  referenceType: string,
  referenceName: string
): Promise<LedgerRow[]> {
  return (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['account', 'debit', 'credit', 'date'],
    filters: { referenceType, referenceName, reverted: false },
  })) as LedgerRow[];
}

/** Debits less credits on `account`. */
function on(fyo: Fyo, rows: LedgerRow[], account: string): Money {
  return rows
    .filter((row) => row.account === account)
    .reduce(
      (sum, row) => sum.add(row.debit ?? 0).sub(row.credit ?? 0),
      fyo.pesa(0)
    );
}

/**
 * Where the difference stands: on Rounded Off, or on the discount account for
 * a discount after tax, whose row took what was left.
 */
function differenceAccount(
  fyo: Fyo,
  note: Invoice,
  rows: LedgerRow[],
  move: Money
): string | null {
  const { roundOffAccount, discountAccount } = fyo.singles.AccountingSettings!;
  const rounded = roundOffAccount
    ? on(fyo, rows, roundOffAccount as string)
    : fyo.pesa(0);
  const holds =
    rounded.isNegative() === move.isNegative() &&
    rounded.abs().mul(2).gte(move.abs());
  if (holds) return roundOffAccount as string;
  return rows.some((row) => row.account === discountAccount)
    ? (discountAccount as string)
    : null;
}

/** What posted entries that are linked to the note put on its account. */
async function corrections(
  fyo: Fyo,
  note: Invoice
): Promise<{ date: string; amount: Money }[]> {
  const links = (await fyo.db.getAllRaw(ModelNameEnum.JournalEntryLink, {
    fields: ['parent'],
    filters: { linkedType: note.schemaName, linkedName: note.name! },
  })) as { parent: string }[];
  const out = [];
  for (const name of new Set(links.map(({ parent }) => parent))) {
    const rows = await ledgerOf(fyo, ModelNameEnum.JournalEntry, name);
    if (rows.length)
      out.push({
        date: ledgerDateToISO(rows[0].date) ?? '',
        amount: on(fyo, rows, note.account!),
      });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

const sumOf = (fyo: Fyo, parts: { amount: Money }[]) =>
  parts.reduce((sum, { amount }) => sum.add(amount), fyo.pesa(0));

/**
 * Posted entries and payments' write-offs of this party since the note, on an
 * account where the difference may have been cleared by hand.
 */
async function clearedAfter(
  fyo: Fyo,
  note: Invoice
): Promise<NoteOnList['clearedBefore']> {
  const { roundOffAccount, writeOffAccount, discountAccount } =
    fyo.singles.AccountingSettings!;
  const accounts = [roundOffAccount, writeOffAccount, discountAccount].filter(
    Boolean
  ) as string[];
  if (!accounts.length) return [];
  const kinds = [ModelNameEnum.JournalEntry, ModelNameEnum.Payment];
  const read = async (filters: Record<string, unknown>) =>
    (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
      fields: ['referenceType', 'referenceName', 'date'],
      filters: {
        ...filters,
        referenceType: ['in', kinds],
        reverted: false,
      } as never,
    })) as { referenceType: string; referenceName: string; date: string }[];
  const key = (row: { referenceType: string; referenceName: string }) =>
    `${row.referenceType}:${row.referenceName}`;
  const theirs = new Set((await read({ party: note.party! })).map(key));
  const since = ledgerDateToISO(note.date) ?? '';
  const linked = new Set(
    (
      (await fyo.db.getAllRaw(ModelNameEnum.JournalEntryLink, {
        fields: ['parent'],
        filters: { linkedType: note.schemaName, linkedName: note.name! },
      })) as { parent: string }[]
    ).map(({ parent }) => `${ModelNameEnum.JournalEntry}:${parent}`)
  );
  const found = new Map<string, NoteOnList['clearedBefore'][0]>();
  for (const row of await read({ account: ['in', accounts] })) {
    const date = ledgerDateToISO(row.date) ?? '';
    if (date >= since && theirs.has(key(row)) && !linked.has(key(row)))
      found.set(key(row), {
        schemaName: row.referenceType,
        name: row.referenceName,
        date,
      });
  }
  return [...found.values()].sort((a, b) => a.date.localeCompare(b.date));
}

/**
 * What is still the other side's (or ours) where the paper's total was given
 * back or taken off: it was charged and paid by the paper, and the note is over
 * more. Worked out from the documents, as what is open was stored by the paper.
 */
async function leftOf(
  fyo: Fyo,
  note: Invoice,
  given: Money,
  right: Money,
  who: string,
  say: (amount: Money) => string,
  sale: boolean
): Promise<NoteOnList['left']> {
  const left = right.sub(given);
  if (left.lt(note.minorUnit)) return null;
  const rate = String(note.exchangeRate ?? 1);
  const near = (amount: Money) =>
    amount.div(rate).sub(left).abs().lt(note.minorUnit);
  const open = (note.outstandingAmount ?? fyo.pesa(0)).abs();
  const mended = note.grandTotal!.abs().sub(right).abs().lt(note.minorUnit);
  if (!(mended && near(open)) && !near(await overpaid(fyo, note, right, sale)))
    return null;
  const digits = note.minorUnitDecimals ?? 2;
  return {
    given: given.round(digits),
    right: right.round(digits),
    left: left.round(digits),
    words: sale
      ? `You gave back ${say(given)}, and ${say(right)} was right. ${say(
          left
        )} still belongs to ${who}: pay it, or take it off their next invoice. If you agreed on something else, ask your accountant.`
      : `${who} gave back ${say(given)}, and ${say(right)} was right. ${say(
          left
        )} still belongs to you: ask for it, or take it off their next bill. If you agreed on something else, ask your accountant.`,
  };
}

/**
 * In the books' currency, by how much the invoice's notes and payments are over
 * the invoice, with this note over `right`.
 */
async function overpaid(
  fyo: Fyo,
  note: Invoice,
  right: Money,
  sale: boolean
): Promise<Money> {
  const documents = (await fyo.db.getAllRaw(note.schemaName, {
    fields: ['name', 'grandTotal', 'exchangeRate', 'returnAgainst'],
    filters: { submitted: true, cancelled: false, party: note.party! },
  })) as {
    name: string;
    grandTotal: string;
    exchangeRate: string | number | null;
    returnAgainst: string | null;
  }[];
  let over = fyo.pesa(0);
  const names: string[] = [];
  for (const { name, grandTotal, exchangeRate, returnAgainst } of documents) {
    const isNote = returnAgainst === note.returnAgainst;
    if (!isNote && name !== note.returnAgainst) continue;
    names.push(name);
    const total = name === note.name ? right : fyo.pesa(grandTotal).abs();
    const booked = total.mul(String(exchangeRate ?? 1));
    over = isNote ? over.add(booked) : over.sub(booked);
  }
  const parts = (await fyo.db.getAllRaw('PaymentFor', {
    fields: ['parent', 'amount'],
    filters: { referenceType: note.schemaName, referenceName: ['in', names] },
  })) as { parent: string; amount: string }[];
  if (!parts.length) return over;
  const payments = (await fyo.db.getAllRaw(ModelNameEnum.Payment, {
    fields: ['name', 'paymentType'],
    filters: {
      name: ['in', [...new Set(parts.map(({ parent }) => parent))]],
      submitted: true,
      cancelled: false,
    },
  })) as { name: string; paymentType: string }[];
  const types = new Map(payments.map((p) => [p.name, p.paymentType]));
  for (const { parent, amount } of parts) {
    const type = types.get(parent);
    if (!type) continue;
    // Paid on the invoice, or given back.
    const paid = (type === 'Receive') === sale;
    over = paid ? over.add(amount) : over.sub(amount);
  }
  return over;
}

/**
 * After the entry the invoice's own open amount still goes by the paper. What
 * the paper is short of is on account then, and a settlement takes it off. What
 * it gave too much isn't open on the invoice, though the balance has it.
 */
async function stillOpen(
  fyo: Fyo,
  note: Invoice,
  short: Money,
  gaveTooMuch: boolean
): Promise<{ remark: string; advice: string } | null> {
  const open = fyo.pesa(
    String(
      (await fyo.getValue(
        note.schemaName,
        note.returnAgainst!,
        'outstandingAmount'
      )) ?? 0
    )
  );
  const its = note.returnAgainst!;
  const digits = short.abs().round(note.minorUnitDecimals ?? 2);
  const amount = `${digits} ${note.currency!}`;
  if (short.neg().gte(note.minorUnit)) {
    const money = (value: Money) =>
      `${value.round(note.minorUnitDecimals ?? 2)} ${note.currency!}`;
    const paper = note.grandTotal!.abs();
    const them =
      note.schemaName === ModelNameEnum.SalesInvoice ? 'customer' : 'supplier';
    const pay = them === 'customer' ? 'they pay' : 'it is paid';
    const link = `with \`links\` to ${its} and not to the note`;
    let how = `Tell the owner: a payment of what the invoice shows leaves that much owed. Ask the accountant how to book the rest when it comes in.`;
    if (note.currency === fyo.singles.SystemSettings!.currency)
      how = open.lt(note.minorUnit)
        ? `When ${pay} the ${digits}, book it on account with create_draft_journal_entry, ${link}.`
        : `When ${pay}, book only what really came in: up to what the invoice shows open with create_draft_payment, and what comes in above that, ${digits} at most, on account with create_draft_journal_entry, ${link}.`;
    return {
      remark: `Its paper gives ${money(paper)}, and ${money(
        paper.add(short)
      )} is right: tell the ${them}. After this entry the statement is right; invoice ${its} itself shows ${amount} less open than is owed.`,
      advice: [
        // Where the note only gave too much, the owner has answered this.
        !gaveTooMuch &&
          `The note's paper gives ${amount} too much. Before you draft this, tell the owner: ${note.party!} will expect to owe that much less, so they should be told first. If the owner lets them keep it, ask the accountant how to book the ${amount}, and don't ask ${note.party!} for it.`,
        `Once it is posted, ${its} itself shows ${amount} less open than is owed, as it went by the paper. The statement has the right balance: go by that.`,
        how,
      ]
        .filter(Boolean)
        .join(' '),
    };
  }
  if (short.lt(note.minorUnit) || open.lt(short)) return null;
  const says = `Once it is posted, ${its} still shows ${amount} too much open, as it went by the paper, and that much is on account.`;
  return {
    // The owner reads it with the approval, and it is still there afterwards.
    remark: `${amount} of it stays on account for invoice ${its}, which still shows that much too much open.`,
    advice:
      note.currency === fyo.singles.SystemSettings!.currency
        ? `${says} Once it is posted, look at what is on account. If that covers all that the invoice shows open, offer create_draft_settlement for the whole invoice, without \`amount\`. If not, and partial payments are on, offer it with amount "${digits}". If they are off, wait until they pay: book the money that really came in on account with create_draft_journal_entry (create_draft_payment refuses it), never the full open amount, then settle the whole invoice.`
        : `${says} Tell the owner: a payment of what is right leaves it open.`,
  };
}

async function entryFor(
  fyo: Fyo,
  note: Invoice,
  account: string,
  move: Money,
  gaveTooMuch: boolean,
  what: string,
  short: Money
): Promise<NoteEntry> {
  const amount = move.abs().round();
  const [debit, credit] = [{ debit: amount }, { credit: amount }];
  const theirs = { account: note.account!, party: note.party! };
  const up = move.isPositive();
  const rest = await stillOpen(fyo, note, short, gaveTooMuch);
  return {
    tool: 'create_draft_journal_entry',
    input: {
      date: await companyToday(fyo),
      userRemark: [
        `Correction of ${what}: Frappe Books worked out its total wrongly.`,
        rest?.remark,
      ]
        .filter(Boolean)
        .join(' '),
      links: [{ schemaName: note.schemaName as NoteSchema, name: note.name! }],
      lines: [
        { ...theirs, ...(up ? debit : credit) },
        { account, ...(up ? credit : debit) },
      ],
    },
    note: [
      gaveTooMuch
        ? "Only after the owner said that the other side doesn't keep the difference, and has told them."
        : 'Only when the owner asks for it.',
      `Is \`clearedBefore\` not empty? Then show each to the owner first and ask: "Was this for the note?" If so, draft nothing, and have a person say so ${ON_PAGE}: the correction would count twice.`,
      "Pass it on unchanged; it is posted by the usual approval. Don't name the note or its invoice on a line: it would count as a payment of it.",
      rest?.advice,
    ]
      .filter(Boolean)
      .join(' '),
  };
}

/**
 * What tells the agent not to go by the balance as at this day; {} where
 * nothing does. A note dated later isn't in that balance.
 */
export async function notesInDoubt(
  fyo: Fyo,
  asOf: string,
  party?: string,
  side?: 'receivable' | 'payable'
): Promise<{ notesInDoubt?: NotesInDoubt }> {
  const schema =
    side && (side === 'payable' ? 'PurchaseInvoice' : 'SalesInvoice');
  const notes = (await notesToLookAt(fyo, { party, asOf })).filter(
    ({ state, schemaName, date }) =>
      state !== 'mended' && date <= asOf && (!schema || schema === schemaName)
  );
  if (!notes.length) return {};
  const open = notes.some(({ correctedOn }) => !correctedOn);
  const later = notes.some(({ correctedOn }) => correctedOn);
  return {
    notesInDoubt: {
      notes: notes.map(
        ({ schemaName, note, party, state, words, correctedOn }) => ({
          schemaName,
          note,
          party,
          state,
          words,
          ...(correctedOn ? { correctedOn } : {}),
        })
      ),
      note: [
        open &&
          "This balance may be wrong: Frappe Books worked out the total of these notes wrongly, or it can't be told. Tell the Human their words, and send no reminder and no statement and pay nothing by this balance before each is settled (get_note_totals).",
        later &&
          'A note with `correctedOn` was corrected after the day of this balance, so the balance is still wrong by it. Say its words with the balance, or give the balance as at that day or later.',
      ]
        .filter(Boolean)
        .join(' '),
    },
  };
}
