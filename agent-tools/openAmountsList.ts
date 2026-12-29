/**
 * Issue 416: the invoices and bills from Frappe Books that showed another
 * amount open than was owed, until the owner has looked at each. Those that the
 * server put right (server/openAmountsOnOpen.ts), with what it can't know: how
 * much money really moved. And those that it left, as nothing explains them.
 * Reads only.
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import { formatUnits, ZERO } from './decimal';
import { invoiceSettlements } from './invoiceSettlements';
import { ledgerDateToISO } from './money';
import { notesInDoubt, notesToLookAt } from './noteTotals';
import {
  byDate,
  firstOpened,
  OpenAmount,
  OPEN_AMOUNTS,
  readOpenAmounts,
} from './openAmounts';
import { companyDecimals } from './tools/imports';
import { onAccount } from './tools/settlement';
import type {
  NoteSchema,
  OpenAmountOnList,
  OpenAmountsInDoubt,
  WaitingSettlementView,
} from './viewTypes';

export type { OpenAmountOnList };

type Row = Record<string, unknown>;

/** The owner's word on one: the source of its record. */
export const OPEN_AMOUNT_ANSWERED = 'answer_open_amount';
/** What the owner can say of one, by its state; `open` takes it back. */
export const OPEN_AMOUNT_ANSWERS = {
  putRight: ['seen'],
  paidTooLittle: ['cameIn', 'stillOwed', 'letGo'],
  paidTooMuch: ['cameIn', 'lessCameIn'],
  unclear: ['seen'],
} as const;
export type OpenAmountAnswer =
  | typeof OPEN_AMOUNT_ANSWERS[keyof typeof OPEN_AMOUNT_ANSWERS][number]
  | 'open';
/** With these something is left to do, so the invoice stays until it is done. */
const TO_DO: Record<string, OpenAmountAnswer[]> = {
  paidTooLittle: ['cameIn', 'letGo'],
  paidTooMuch: ['lessCameIn'],
};

interface Invoice {
  schemaName: NoteSchema;
  name: string;
  /** What it showed before it was put right; null: it wasn't. */
  before: Money | null;
  /** What was owed then, and the payment that had settled it last. */
  then?: { owed: Money; last: string | null; on: number };
  live?: OpenAmount;
}

export async function openAmountsToLookAt(
  fyo: Fyo,
  { party, answered = false }: { party?: string; answered?: boolean } = {}
): Promise<OpenAmountOnList[]> {
  const found = new Map<string, Invoice>();
  for (const {
    targetType,
    targetName,
    before,
    note,
    created,
  } of (await fyo.db.getAllRaw(ModelNameEnum.AuditRecord, {
    fields: ['targetType', 'targetName', 'before', 'note', 'created'],
    filters: {
      source: OPEN_AMOUNTS,
      targetType: ['in', ['SalesInvoice', 'PurchaseInvoice']],
    },
    orderBy: 'created',
    order: 'asc',
  })) as Row[]) {
    const key = `${String(targetType)}:${String(targetName)}`;
    const { outstandingAmount } = JSON.parse(String(before)) as Row;
    // The first is what Frappe Books showed; a later one is about a payment
    // that was cancelled since.
    if (!found.has(key)) {
      const { owed, last } = JSON.parse(String(note)) as {
        owed: string;
        last: string | null;
      };
      found.set(key, {
        schemaName: targetType as NoteSchema,
        name: String(targetName),
        before: fyo.pesa(String(outstandingAmount)),
        then: { owed: fyo.pesa(owed), last, on: timeOf(created) },
      });
    }
  }
  for (const live of await readOpenAmounts(fyo, party)) {
    const key = `${live.schemaName}:${live.name}`;
    const its = found.get(key) ?? {
      schemaName: live.schemaName as NoteSchema,
      name: live.name,
      before: null,
    };
    found.set(key, { ...its, live });
  }
  if (!found.size) return [];

  // A note with a wrong total is asked about on its own page, once.
  const withNote = new Set(
    (await notesToLookAt(fyo, { party }))
      .filter(({ state }) => state !== 'mended')
      .map(({ schemaName, invoice }) => `${schemaName}:${invoice}`)
  );
  const answers = await answersTo(fyo);
  const opened = await firstOpened(fyo);
  const out: OpenAmountOnList[] = [];
  for (const [key, its] of found) {
    if (withNote.has(key)) continue;
    const looked = await lookAt(fyo, its, opened, party);
    if (!looked) continue;
    let one = looked();
    const answer = answers.get(key);
    // Said of another state or amount: what is asked now wasn't answered. But where
    // nothing is asked any more, that word was enough.
    if (
      !answer ||
      (one.state !== 'putRight' &&
        (answer.state !== one.state || answer.about !== aboutOf(one)))
    ) {
      out.push(one);
      continue;
    }
    const { answer: word, by, reason, on } = answer;
    // Nothing asked: that word was about what is put right since.
    if (one.state !== 'putRight') one = looked(word);
    const toDo = TO_DO[one.state]?.includes(word) ? nextStep(one, word) : null;
    if (toDo || answered)
      out.push({
        ...one,
        toDo,
        words: [one.words, toDo].filter(Boolean).join(' '),
        answer: { answer: word, by, reason, on },
      });
  }
  return out.sort(
    (a, b) =>
      Number(a.state === 'putRight') - Number(b.state === 'putRight') ||
      a.date.localeCompare(b.date) ||
      a.name.localeCompare(b.name)
  );
}

/**
 * The amount that an answer is about: with another one it is asked again. Not
 * so when a part of the rest is paid later: the question is about one payment.
 */
export const aboutOf = (its: OpenAmountOnList) =>
  its.over ??
  its.owed ??
  (its.state === 'paidTooLittle' ? its.asks?.other : null) ??
  its.open;

interface Said {
  state: string;
  about: string;
  answer: OpenAmountAnswer;
  by: string;
  reason: string;
  on: string;
}

function nextStep(its: OpenAmountOnList, answer: OpenAmountAnswer): string {
  const sale = its.schemaName === ModelNameEnum.SalesInvoice;
  const open = `${its.open} ${its.currency}`;
  if (its.settling)
    return `Nothing more to enter: ${its.settling[0].name} settles it once it is posted.`;
  if (answer === 'letGo')
    return `${
      sale ? 'The owner' : 'The supplier, as the owner says,'
    } lets ${open} go: the owner asks the accountant first which account it goes to, and about its tax. Then draft the entry that clears it.`;
  if (answer === 'lessCameIn')
    return `The owner says that less ${
      sale ? 'came in' : 'went out'
    }: ask the accountant how to correct ${
      its.settledBy.at(-1)?.name ?? 'the payment'
    }.`;
  const says = `The owner says that the other ${open} ${
    sale ? 'came in' : 'went out'
  } too.`;
  const [nameless] = its.withoutParty;
  if (its.onAccount?.entry)
    return `${says} It is most likely ${its.onAccount.entry.name}, which is in the books already. Don't enter it a second time: offer to settle from there.`;
  if (nameless)
    return `${says} It is most likely ${nameless.name} of ${
      nameless.date
    }, which is in the books already, only without the ${
      sale ? 'customer' : 'supplier'
    }'s name. Don't enter it a second time: the owner shows it to the accountant.`;
  return `${says} It is missing in the books, unless it was entered as something else, as ${
    sale ? 'income' : 'an expense'
  } for example: look there first, and don't enter it again if it is there. If not, draft it with its real date. If that year is closed, the owner asks the accountant.`;
}

/** The owner's last word on each, without those taken back. */
async function answersTo(fyo: Fyo): Promise<Map<string, Said>> {
  const out = new Map<string, Said>();
  for (const {
    targetType,
    targetName,
    after,
    created,
  } of (await fyo.db.getAllRaw(ModelNameEnum.AuditRecord, {
    fields: ['targetType', 'targetName', 'after', 'created'],
    filters: { source: OPEN_AMOUNT_ANSWERED },
    orderBy: 'created',
    order: 'asc',
  })) as Row[]) {
    const key = `${String(targetType)}:${String(targetName)}`;
    const its = JSON.parse(String(after)) as Said;
    if (its.answer === 'open') out.delete(key);
    else out.set(key, { ...its, on: String(created) });
  }
  return out;
}

const timeOf = (created: unknown) => new Date(String(created)).getTime();

interface PostedHere {
  name: string;
  amount: Money;
  on: number;
}

/**
 * The invoice's payments that were posted in Pacioli while it still showed the
 * wrong amount of Frappe Books, in that order. By when their entries were
 * written: a draft of Frappe Books can be posted here.
 */
async function postedHere(
  fyo: Fyo,
  { schemaName, name, then, live }: Invoice,
  opened: number | null
): Promise<PostedHere[]> {
  // Paid too much, down to 0: nothing was put right, so it has no record.
  const until = then?.on ?? (live?.state === 'paidTooMuch' ? Infinity : null);
  if (opened === null || until === null) return [];
  const rows = (await fyo.db.getAllRaw('PaymentFor', {
    fields: ['parent', 'amount'],
    filters: { referenceType: schemaName, referenceName: name },
  })) as Row[];
  const out: PostedHere[] = [];
  for (const { parent, amount } of rows) {
    const entries = (await fyo.db.getAllRaw(
      ModelNameEnum.AccountingLedgerEntry,
      {
        fields: ['created', 'reverts'],
        filters: {
          referenceType: ModelNameEnum.Payment,
          referenceName: String(parent),
        },
      }
    )) as Row[];
    const first = (undone: boolean) =>
      Math.min(
        ...entries
          .filter(({ reverts }) => !!reverts === undone)
          .map(({ created }) => timeOf(created))
      );
    const on = first(false);
    if (on >= opened && on < until && first(true) >= until)
      out.push({
        name: String(parent),
        amount: fyo.pesa(String(amount || 0)),
        on,
      });
  }
  return out.sort((a, b) => a.on - b.on);
}

async function lookAt(
  fyo: Fyo,
  its: Invoice,
  opened: number | null,
  only?: string
): Promise<((said?: string) => OpenAmountOnList) | null> {
  const { schemaName, name, before, then, live } = its;
  const [inv] = (await fyo.db.getAllRaw(schemaName, {
    fields: [
      'party',
      'date',
      'account',
      'submitted',
      'cancelled',
      'outstandingAmount',
    ],
    filters: { name },
  })) as Row[];
  if (!inv?.submitted || inv.cancelled) return null;
  const party = String(inv.party);
  if (only && party !== only) return null;
  const money = (value: unknown) => fyo.pesa(String(value || 0));
  const currency = String(fyo.singles.SystemSettings!.currency);
  const digits = companyDecimals(fyo);
  const show = (value: Money) => value.round(digits);
  const say = (value: Money) => `${show(value)} ${currency}`;
  const sale = schemaName === ModelNameEnum.SalesInvoice;
  const open = money(inv.outstandingAmount);
  const nothing = (value: Money) => Number(show(value.abs())) === 0;
  const { settlements, waitingPayments } = await invoiceSettlements(
    fyo,
    schemaName,
    name
  );
  const settledBy = byDate(
    settlements.map((one) => ({
      schemaName: one.schemaName ?? '',
      name: one.name ?? '',
      date: one.date ?? '',
      amount: money(one.amount),
    }))
  );
  // Finding CK: with v0.4.75 the owner paid here what Frappe Books showed.
  const here = await postedHere(fyo, its, opened);
  const lastThen = here.at(-1)?.name ?? then?.last;
  // The payment that it showed 0 after. Cancelled, there is nothing to ask any
  // more.
  const tooSmall =
    before && nothing(before)
      ? settledBy.find(
          (one) =>
            one.schemaName === ModelNameEnum.Payment && one.name === lastThen
        )
      : undefined;

  const state: OpenAmountOnList['state'] = live
    ? live.state === 'paidTooMuch'
      ? 'paidTooMuch'
      : 'unclear'
    : tooSmall && !nothing(open)
    ? 'paidTooLittle'
    : 'putRight';
  const over = state === 'paidTooMuch' ? live!.owed.neg() : null;
  const last = state === 'paidTooLittle' ? tooSmall : settledBy.at(-1);
  const other =
    state === 'paidTooLittle'
      ? last?.amount.add(then!.owed)
      : over
      ? last?.amount.sub(over)
      : undefined;
  const asks =
    last && other?.isPositive()
      ? {
          payment: last.name,
          recorded: show(last.amount),
          other: show(other),
        }
      : null;
  const drafts =
    (state === 'putRight' || state === 'paidTooLittle') && !nothing(open)
      ? await draftsFor(fyo, name, inv, open, waitingPayments)
      : [];
  const theirs =
    state === 'putRight' || state === 'paidTooLittle'
      ? await alreadyThere(
          fyo,
          schemaName,
          inv,
          open,
          show,
          drafts.filter((one) => one.rejected).map((one) => one.name)
        )
      : { onAccount: null, withoutParty: [] };
  const base = {
    schemaName,
    name,
    party,
    date: ledgerDateToISO(inv.date) ?? '',
    currency,
    state,
    shown: show(
      here.reduce(
        (all, { amount }) => all.add(amount),
        before ?? live?.shown ?? open
      )
    ),
    open: show(open),
    over: over && show(over),
    owed: state === 'unclear' ? show(live!.owed) : null,
    asks,
    postedHere: !!last && here.some((one) => one.name === last.name),
    atNextStart: live?.state === 'provable',
    settledBy: settledBy.map((one) => ({ ...one, amount: show(one.amount) })),
    waiting: waitingPayments
      .filter(
        (one) =>
          one.schemaName === ModelNameEnum.Payment &&
          !money(one.amount).eq(open)
      )
      .map((one) => ({
        schemaName: one.schemaName,
        name: one.name,
        amount: show(money(one.amount)),
      })),
    ...theirs,
    toDo: null,
  };
  return (said) => {
    const all = { ...base, ...byAnswer(drafts, show(open), state, said) };
    return {
      ...all,
      words: wordsOf(all, { sale, say, open, over, last, other, live }),
    };
  };
}

interface DraftForAll {
  schemaName: string;
  name: string;
  /** Whether it brings the money or lets it go; null: some of both. */
  brings: boolean | null;
  rejected: boolean;
}

/** The drafts that would settle exactly what is open. */
async function draftsFor(
  fyo: Fyo,
  invoice: string,
  inv: Row,
  open: Money,
  waiting: WaitingSettlementView[]
): Promise<DraftForAll[]> {
  const out: DraftForAll[] = [];
  for (const { kind, schemaName, name, amount, approval } of waiting) {
    if (kind !== 'payment' && kind !== 'journal') continue;
    if (!fyo.pesa(amount).eq(open)) continue;
    out.push({
      schemaName,
      name,
      brings:
        kind === 'payment' || (await bringsMoney(fyo, invoice, inv, name)),
      rejected: approval?.effectiveStatus === 'rejected',
    });
  }
  return out;
}

/** An entry's other side: money, or on account; a rounding is neither. */
async function bringsMoney(
  fyo: Fyo,
  invoice: string,
  inv: Row,
  entry: string
): Promise<boolean | null> {
  const lines = (await fyo.db.getAllRaw('JournalEntryAccount', {
    fields: ['account', 'debit', 'credit', 'referenceName'],
    filters: { parent: entry },
  })) as Row[];
  const net = (line: Row) =>
    fyo.pesa(String(line.debit || 0)).sub(fyo.pesa(String(line.credit || 0)));
  const mine = lines
    .filter((line) => line.referenceName === invoice)
    .reduce((sum, line) => sum.add(net(line)), fyo.pesa(0));
  let [money, rest] = [fyo.pesa(0), fyo.pesa(0)];
  for (const line of lines) {
    // Only what stands against it: an entry can settle several.
    if (net(line).isZero() || net(line).isPositive() === mine.isPositive())
      continue;
    const account = String(line.account);
    const type = await fyo.getValue(
      ModelNameEnum.Account,
      account,
      'accountType'
    );
    if (account === inv.account || type === 'Cash' || type === 'Bank')
      money = money.add(net(line).abs());
    else rest = rest.add(net(line).abs());
  }
  const cent = 1 / 10 ** companyDecimals(fyo);
  if (rest.lt(cent)) return true;
  return money.lt(cent) ? false : null;
}

/**
 * Finding CO: a draft from the entry on account takes it off there, so without
 * its name the old question came back, and the money in twice. But a draft
 * that does the opposite of what the owner said answers nothing.
 */
function byAnswer(
  drafts: DraftForAll[],
  amount: string,
  state: OpenAmountOnList['state'],
  said?: string
): Pick<OpenAmountOnList, 'settling' | 'otherDrafts'> {
  const settling: NonNullable<OpenAmountOnList['settling']> = [];
  const otherDrafts: NonNullable<OpenAmountOnList['otherDrafts']> = [];
  for (const { schemaName, name, brings, rejected } of drafts) {
    const one = { schemaName, name, amount };
    if (rejected) otherDrafts.push({ ...one, why: 'rejected' });
    else if (brings === (said !== 'letGo'))
      if (settling.length) otherDrafts.push({ ...one, why: 'second' });
      else settling.push(one);
    else if (brings !== null && said)
      otherDrafts.push({ ...one, why: 'answer' });
    else if (brings === false && state === 'paidTooLittle')
      otherDrafts.push({ ...one, why: 'writeOff' });
  }
  return {
    ...(settling.length ? { settling } : {}),
    ...(otherDrafts.length ? { otherDrafts } : {}),
  };
}

/** Money that may be for it already: on account, or under nobody's name. */
async function alreadyThere(
  fyo: Fyo,
  schemaName: NoteSchema,
  inv: Row,
  open: Money,
  show: (value: Money) => string,
  /** Rejected drafts, which take nothing from the amount on account. */
  without: string[]
): Promise<Pick<OpenAmountOnList, 'onAccount' | 'withoutParty'>> {
  if (Number(show(open)) === 0) return { onAccount: null, withoutParty: [] };
  const sale = schemaName === ModelNameEnum.SalesInvoice;
  const account = String(inv.account);
  const since = ledgerDateToISO(inv.date) ?? '';
  const lines = (await fyo.db.getAllRaw('JournalEntryAccount', {
    fields: ['parent', 'party', 'referenceName', 'debit', 'credit'],
    filters: { account },
  })) as Row[];
  const exact = lines.filter(
    (line) =>
      !line.referenceName &&
      show(fyo.pesa(String((sale ? line.credit : line.debit) || 0))) ===
        show(open)
  );
  const entries = exact.length
    ? ((await fyo.db.getAllRaw(ModelNameEnum.JournalEntry, {
        fields: ['name', 'date'],
        filters: {
          name: ['in', [...new Set(exact.map(({ parent }) => String(parent)))]],
          submitted: true,
          cancelled: false,
        },
      })) as Row[])
    : [];
  const dates = new Map(
    entries.map(({ name, date }) => [String(name), ledgerDateToISO(date) ?? ''])
  );
  const of = (party: string | null) =>
    exact
      .filter((line) => (line.party || null) === party)
      .map(({ parent }) => ({
        name: String(parent),
        date: dates.get(String(parent)) ?? '',
      }))
      .filter(({ date }) => date && date >= since);
  const { available } = await onAccount(
    fyo,
    String(inv.party),
    account,
    schemaName,
    ...without
  );
  const named = of(String(inv.party));
  return {
    onAccount:
      available > ZERO
        ? {
            amount: show(fyo.pesa(formatUnits(available))),
            // One of several is never guessed.
            entry: named.length === 1 ? named[0] : null,
          }
        : null,
    withoutParty: of(null).map((one) => ({ ...one, account })),
  };
}

function wordsOf(
  its: Omit<OpenAmountOnList, 'words'>,
  {
    sale,
    say,
    open,
    over,
    last,
    other,
    live,
  }: {
    sale: boolean;
    say: (value: Money) => string;
    open: Money;
    over: Money | null;
    last?: { name: string; amount: Money };
    other?: Money;
    live?: OpenAmount;
  }
): string {
  const { name, party, state, shown, currency } = its;
  const what = `${sale ? 'Invoice' : 'Bill'} ${name}`;
  const which = `${sale ? 'invoice' : 'bill'} ${name}`;
  const moved = sale ? 'come in' : 'go out';
  const out: string[] = [];
  if (state === 'unclear') {
    out.push(
      its.atNextStart
        ? `${what} shows ${say(live!.shown)} open, but ${say(
            live!.owed
          )} is right. Pacioli puts it right the next time it starts. Until then, enter no payment of the amount shown.`
        : `${what} shows ${say(
            live!.shown
          )} open, but its total less what settled it leaves ${say(
            live!.owed
          )}. Pacioli can't tell why, so nothing has been changed. The statement of ${party} goes by its entries.`
    );
    const others = its.settledBy.filter(
      ({ schemaName }) => schemaName !== ModelNameEnum.Payment
    );
    if (others.length)
      out.push(
        `${others
          .map((one) => `${one.name} (${one.amount} ${currency})`)
          .join(
            ', '
          )} settled part of it. Was that for goods or a discount, or only to clear the ${
          sale ? 'invoice' : 'bill'
        }? If only to clear it, ask your accountant.`
      );
  } else if (state === 'paidTooMuch') {
    out.push(
      its.postedHere
        ? `Frappe Books showed ${shown} ${currency} open on ${which}, which was too much. After ${
            last!.name
          }, posted in Pacioli, it is recorded as paid ${say(over!)} too much.`
        : `${what} is recorded as paid ${say(
            over!
          )} too much, because Frappe Books proposed more than was owed.`,
      other?.isPositive()
        ? `Did ${say(last!.amount)} ${moved} with ${last!.name}, or ${say(
            other
          )}? Compare it with your bank or cash.`
        : `Compare its payments with your bank or cash.`,
      sale
        ? `If all of it came in, ${say(
            over!
          )} belongs to ${party}. If less came in, ask your accountant how to correct the payment.`
        : `If all of it went out, ${party} owes you ${say(
            over!
          )}. If less went out, ask your accountant how to correct the payment.`
    );
  } else if (state === 'paidTooLittle' && its.postedHere) {
    out.push(
      `Frappe Books showed ${shown} ${currency} open on ${which}, which was too little. After ${
        last!.name
      }, posted in Pacioli, it counted as paid, but ${say(
        open
      )} is still open, as its entries and payments say.`
    );
    // Where the rest was entered on account, that is all there is to ask.
    if (!its.onAccount?.entry && !its.settling)
      out.push(
        `Did only ${say(last!.amount)} ${moved} with ${last!.name}, or ${say(
          other!
        )}? Pacioli took no more than was shown then. Compare it with your bank or cash before you ${
          sale ? `ask ${party} for money` : 'pay'
        }.`
      );
  } else {
    out.push(
      `Frappe Books showed ${shown} ${currency} open on ${which}. ${say(
        open
      )} is open now, as its entries and payments say.`
    );
    if (state === 'paidTooLittle' && !its.settling)
      out.push(
        `Did ${say(last!.amount)} ${moved} with ${last!.name}, or ${say(
          other!
        )}? Compare it with your bank or cash before you ${
          sale ? `ask ${party} for money` : 'pay'
        }.`
      );
  }
  if (its.onAccount)
    out.push(
      its.onAccount.entry
        ? `${say(open)} stands on account for ${party} since ${
            its.onAccount.entry.date
          } (${its.onAccount.entry.name}). Is it for this ${
            sale ? 'invoice' : 'bill'
          }? Then settle it from there.`
        : `${party} has ${its.onAccount.amount} ${currency} on account.`
    );
  for (const one of its.withoutParty)
    out.push(
      `An entry of ${say(open)} that names no ${
        sale ? 'customer' : 'supplier'
      } is on ${one.account} since ${one.date} (${one.name}). Was it for this ${
        sale ? 'invoice' : 'bill'
      }?`
    );
  for (const one of its.settling ?? [])
    out.push(
      `${one.name} waits with ${one.amount} ${currency} and settles this ${
        sale ? 'invoice' : 'bill'
      } once it is posted. Don't enter that money again. If ${
        one.name
      } isn't right, discard it.`
    );
  for (const one of its.otherDrafts ?? []) {
    const waits = `${one.name} waits with ${one.amount} ${currency}`;
    out.push(
      {
        rejected: `${one.name} of ${one.amount} ${currency} was rejected, but is still there: discard it.`,
        answer: `${waits}, but doesn't fit what the owner said. It should not be posted: tell the Human, and discard it unless they take the answer back.`,
        writeOff: `${waits} and lets that amount go, which the owner hasn't said. Ask the question first.`,
        second: `${waits} too. Only one of them can settle it: ask the Human which is right, and discard the other.`,
      }[one.why]
    );
  }
  for (const one of its.waiting)
    out.push(
      `${one.name} waits with ${
        one.amount
      } ${currency}. If that is what really ${
        sale ? 'came in' : 'went out'
      }, leave it as it is. If it was another amount, or nothing has yet, draft it again.`
    );
  return out.join(' ');
}

/**
 * What tells the agent not to ask for money, pay or give back by these open
 * amounts yet; {} where nothing does.
 */
export async function openAmountsInDoubt(
  fyo: Fyo,
  asOf: string,
  party?: string,
  side?: 'receivable' | 'payable'
): Promise<{ openAmountsInDoubt?: OpenAmountsInDoubt }> {
  const schema =
    side && (side === 'payable' ? 'PurchaseInvoice' : 'SalesInvoice');
  const invoices = (await openAmountsToLookAt(fyo, { party })).filter(
    ({ state, schemaName, date }) =>
      state !== 'putRight' && date <= asOf && (!schema || schema === schemaName)
  );
  if (!invoices.length) return {};
  return {
    openAmountsInDoubt: {
      invoices: invoices.map(
        ({ schemaName, name, party: who, state, words }) => ({
          schemaName,
          name,
          party: who,
          state,
          words,
        })
      ),
      note: "Frappe Books proposed a wrong amount for these, so it isn't certain how much money really moved. Tell the Human their words, and ask nobody for that money, pay nothing and give nothing back before each is settled (get_open_amounts).",
    },
  };
}

/** The same for one invoice, beside its open amount. */
export async function invoiceInDoubt(
  fyo: Fyo,
  { schemaName, name, party, submitted }: Doc
): Promise<{ openAmountsInDoubt?: OpenAmountsInDoubt }> {
  if (!submitted) return {};
  const { openAmountsInDoubt: doubt } = await openAmountsInDoubt(
    fyo,
    '9999-12-31',
    party as string
  );
  const invoices = (doubt?.invoices ?? []).filter(
    (one) => one.schemaName === schemaName && one.name === name
  );
  return invoices.length ? { openAmountsInDoubt: { ...doubt!, invoices } } : {};
}

/** Both, for whatever gives a balance: notes (issue 413) and open amounts. */
export async function balancesInDoubt(
  ...of: Parameters<typeof notesInDoubt>
): Promise<
  Awaited<ReturnType<typeof notesInDoubt>> &
    Awaited<ReturnType<typeof openAmountsInDoubt>>
> {
  return {
    ...(await notesInDoubt(...of)),
    ...(await openAmountsInDoubt(...of)),
  };
}

/**
 * For a list that shows each invoice's own open amount: those that still show
 * another one than their payments leave, with what is owed. Pacioli couldn't
 * put them right. Also after the owner has seen them, as the amount stays.
 */
export async function amountsShownWrong(
  fyo: Fyo,
  schemaName: NoteSchema,
  party?: string
) {
  const digits = companyDecimals(fyo);
  const invoices = (await readOpenAmounts(fyo, party))
    .filter((one) => one.schemaName === schemaName)
    .map(({ name, party: who, shown, owed }) => ({
      name,
      party: who,
      shown: shown.round(digits),
      owed: owed.round(digits),
    }))
    .filter(({ shown, owed }) => shown !== owed);
  if (!invoices.length) return {};
  return {
    shownWrong: {
      invoices,
      note: "These invoices from Frappe Books show another amount open than their payments leave, so totalOutstanding is off by the difference too. `owed` is the invoice's total less what settled it; below zero, more was paid. One that shows 0.00 isn't among `invoices` above. Don't ask for the amount shown and don't pay it: go by get_party_statement.",
    },
  };
}
