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
  then?: { owed: Money; last: string | null };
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
  } of (await fyo.db.getAllRaw(ModelNameEnum.AuditRecord, {
    fields: ['targetType', 'targetName', 'before', 'note'],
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
        then: { owed: fyo.pesa(owed), last },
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
  const out: OpenAmountOnList[] = [];
  for (const [key, its] of found) {
    if (withNote.has(key)) continue;
    const one = await lookAt(fyo, its, party);
    if (!one) continue;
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

async function lookAt(
  fyo: Fyo,
  { schemaName, name, before, then, live }: Invoice,
  only?: string
): Promise<OpenAmountOnList | null> {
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
  // The payment that Frappe Books proposed 0 after. Cancelled, there is nothing
  // to ask any more.
  const tooSmall =
    before && nothing(before)
      ? settledBy.find(
          (one) =>
            one.schemaName === ModelNameEnum.Payment && one.name === then?.last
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
  const theirs =
    state === 'putRight' || state === 'paidTooLittle'
      ? await alreadyThere(fyo, schemaName, inv, open, show)
      : { onAccount: null, withoutParty: [] };
  const base = {
    schemaName,
    name,
    party,
    date: ledgerDateToISO(inv.date) ?? '',
    currency,
    state,
    shown: show(before ?? live?.shown ?? open),
    open: show(open),
    over: over && show(over),
    owed: state === 'unclear' ? show(live!.owed) : null,
    asks,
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
  return {
    ...base,
    words: wordsOf(base, { sale, say, open, over, last, other, live }),
  };
}

/** Money that may be for it already: on account, or under nobody's name. */
async function alreadyThere(
  fyo: Fyo,
  schemaName: NoteSchema,
  inv: Row,
  open: Money,
  show: (value: Money) => string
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
    schemaName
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
      `${what} is recorded as paid ${say(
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
  } else {
    out.push(
      `Frappe Books showed ${shown} ${currency} open on ${what[0].toLowerCase()}${what.slice(
        1
      )}. ${say(open)} is open now, as its entries and payments say.`
    );
    if (state === 'paidTooLittle')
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
