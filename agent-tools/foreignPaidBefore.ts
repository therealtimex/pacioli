/**
 * Issue 432: Frappe Books recorded a payment on a foreign invoice without the
 * foreign amount, so what is left of it is an estimate, at the invoice's rate.
 * - An entry that pays more than that is said, not refused: the true rest can
 *   be a little more.
 * - Year-end rates leave the invoice out; its figures are for the accountant.
 * One posted at a rate of 1 is left out too (`atOne`, atRateOneNote): 222,739
 * đồng drafted as 222,739 dollars would book billions of loss.
 * Read live beside the draft and its approval, for display only: not in what
 * is signed, never a refusal.
 */
import type { Fyo } from 'fyo';
import {
  foreignInvoicePosition,
  isForeignCurrencyDoc,
} from 'models/baseModels/Invoice/foreignInvoice';
import { leftBesideOldPayments } from 'models/baseModels/Invoice/oldForeignPayments';
import {
  LeftOutInvoice,
  notInRates,
} from 'models/baseModels/JournalEntry/foreignCurrency';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import { companyCurrency } from './helpers';
import { moneyToString } from './money';
import type { ForeignPaidBeforeView } from './viewTypes';

type Row = Record<string, unknown>;
type TooMuch = ForeignPaidBeforeView['tooMuch'][number];

const listed = (names: string[]) => names.join(', ');

const tooMuchNote = (x: TooMuch) =>
  `About ${x.left} ${x.currency} is open on ${x.name}, at the invoice's ` +
  `rate: Frappe Books recorded ${listed(x.payments)} without the amount in ` +
  `${x.currency}. This pays ${x.more} ${x.currency} more. Approve it only if ` +
  `the bank or the other side shows that so much is still owed.`;

/** The gain or loss of earlier rates on what Frappe Books' payments paid. */
function stillInBooks(
  { dates, paid, payments }: NonNullable<LeftOutInvoice['countedBefore']>,
  amount: string,
  all: boolean
) {
  const where = all ? 'in the books' : 'in that book value';
  const rates = `the rates of ${listed(dates)}`;
  if (paid === 'before')
    return (
      `T${rates.slice(1)} counted what was already paid as open, so about ` +
      `${amount} too much is ${where}.`
    );
  return (
    `About ${amount} from ${rates} is still ${where} for what ` +
    `${listed(payments)} paid${paid === 'after' ? ' later' : ''}. ` +
    (paid === 'after'
      ? 'It belongs in the year in which that was paid.'
      : 'Compare the dates: it can belong in more than one year.')
  );
}

/** One that rates leave out as it was posted at a rate of 1. */
function atRateOneNote(fyo: Fyo, one: LeftOutInvoice): string {
  const base = companyCurrency(fyo);
  const { name, currency, booked } = one;
  return [
    `${name} was posted at an exchange rate of 1: the books have ` +
      `${one.owed} ${currency} open for it, each as 1 ${base}. That is right ` +
      `only if ${currency} and ${base} always have the same value; then give ` +
      `1 as the rate of ${currency}. Otherwise its amount in ${currency} is ` +
      `wrong, and rates leave it out.`,
    ...(booked
      ? [
          `The rates of ${listed(booked.dates)} have booked ` +
            `${booked.gain.replace('-', '')} ${base} of ` +
            `${booked.gain.startsWith('-') ? 'loss' : 'gain'} on it.`,
        ]
      : []),
    'Show the accountant before it is paid or cancelled, and before the year ' +
      'is closed.',
  ].join(' ');
}

export function leftOutNote(fyo: Fyo, one: LeftOutInvoice): string {
  if (one.atOne) return atRateOneNote(fyo, one);
  const base = companyCurrency(fyo);
  const result = (amount: string) =>
    `${amount.replace('-', '')} ${base} of ${
      amount.startsWith('-') ? 'loss' : 'gain'
    }`;
  const { countedBefore: before } = one;
  const paid = !Number(one.owed);
  return [
    paid
      ? `${one.name} is paid.`
      : `${one.name} is left out of the rates: Frappe Books recorded ` +
        `${listed(one.payments)} without the amount in ${one.currency}. ` +
        `About ${one.owed} ${one.currency} is open, at the invoice's rate; ` +
        `its book value is ${one.bookValue} ${base}.`,
    ...(before ? [stillInBooks(before, result(before.tooMuchGain), paid)] : []),
    one.gain
      ? `At the rate given, ${
          before ? 'with that put right, ' : ''
        }it is about ${result(one.gain)} in all. Ask the accountant whether ` +
        `it has to be booked. If it is booked by hand, it has to be taken ` +
        `back on the next day, or a later version of Pacioli counts it twice.`
      : paid
      ? 'Show the accountant.'
      : 'Ask the accountant whether it needs a line.',
  ].join(' ');
}

export const leftOutViews = (fyo: Fyo, all: LeftOutInvoice[] | undefined) =>
  all?.length
    ? { leftOut: all.map((one) => ({ ...one, note: leftOutNote(fyo, one) })) }
    : {};

interface Asked {
  schemaName: string;
  name: string;
  action?: string;
  status?: string;
}

/** Of these, in their order, the unposted entries with something to say. */
async function entriesPaidBefore(fyo: Fyo, asked: Asked[]) {
  const names = asked
    .filter(
      ({ schemaName, action, status }) =>
        schemaName === ModelNameEnum.JournalEntry &&
        (!action || action === 'submit') &&
        status !== 'rejected' &&
        status !== 'superseded'
    )
    .map((doc) => doc.name);
  if (!names.length) return [];
  const entries = (await fyo.db.getAllRaw(ModelNameEnum.JournalEntry, {
    fields: ['name', 'revaluationBasis'],
    filters: { name: ['in', names], submitted: false, cancelled: false },
  })) as { name: string; revaluationBasis?: string | null }[];
  const lines = (await fyo.db.getAllRaw(ModelNameEnum.JournalEntryAccount, {
    fields: [
      ...['parent', 'referenceType', 'referenceName', 'currency'],
      ...['foreignDebit', 'foreignCredit', 'fxAdjustment'],
    ],
    filters: { parent: ['in', entries.map((entry) => entry.name)] },
  })) as Row[];
  const money = (v: unknown) => fyo.pesa(String(v || 0));
  /** What the entries before one in a batch take of an invoice. */
  const taken = new Map<string, Money>();
  const found = [];
  for (const name of names) {
    const entry = entries.find((one) => one.name === name);
    if (!entry) continue;
    const takes = new Map<string, { type: string; of: string; sum: Money }>();
    for (const line of lines) {
      if (
        line.parent !== name ||
        !line.referenceName ||
        line.fxAdjustment ||
        !isForeignCurrencyDoc(fyo, line.currency)
      )
        continue;
      const [type, of] = [
        String(line.referenceType),
        String(line.referenceName),
      ];
      const net = money(line.foreignCredit).sub(money(line.foreignDebit));
      const sum = type === ModelNameEnum.SalesInvoice ? net : net.neg();
      const key = `${type}:${of}`;
      takes.set(key, {
        type,
        of,
        sum: (takes.get(key)?.sum ?? money(0)).add(sum),
      });
    }
    const tooMuch: TooMuch[] = [];
    for (const [key, { type, of, sum }] of takes) {
      const position = await foreignInvoicePosition(fyo, type, of);
      const left = await leftBesideOldPayments(fyo, type, of, position);
      if (!left) continue;
      const before = taken.get(key) ?? money(0);
      taken.set(key, before.add(sum));
      const rest = left.foreign.sub(before);
      const open = rest.isPositive() ? rest : money(0);
      if (!sum.gt(open)) continue;
      const view = {
        schemaName: type,
        name: of,
        currency: position!.currency,
        payments: left.payments,
        left: moneyToString(open),
        more: moneyToString(sum.sub(open)),
      };
      tooMuch.push({ ...view, note: tooMuchNote(view as TooMuch) });
    }
    const leftOut = entry.revaluationBasis
      ? leftOutViews(fyo, await leftOutOf(fyo, entry.revaluationBasis)).leftOut
      : undefined;
    if (tooMuch.length || leftOut)
      found.push({
        schemaName: ModelNameEnum.JournalEntry as string,
        name,
        foreignPaidBefore: {
          tooMuch,
          leftOut: leftOut ?? [],
        } as ForeignPaidBeforeView,
      });
  }
  return found;
}

async function leftOutOf(fyo: Fyo, basis: string): Promise<LeftOutInvoice[]> {
  try {
    const input = JSON.parse(basis) as Parameters<typeof notInRates>[1] & {
      invoices?: boolean;
    };
    return input.invoices ? (await notInRates(fyo, input)).told : [];
  } catch {
    // Posting refuses a basis that can't be read; this only shows.
    return [];
  }
}

/** Beside one draft or its approval. */
export async function withForeignPaidBefore(
  fyo: Fyo,
  doc: Asked
): Promise<{ foreignPaidBefore?: ForeignPaidBeforeView }> {
  const [found] = await entriesPaidBefore(fyo, [doc]);
  return found ? { foreignPaidBefore: found.foreignPaidBefore } : {};
}

/** Beside a batch of approvals, until it is decided. */
export async function batchForeignPaidBefore(
  fyo: Fyo,
  items: { schemaName: string; name: string }[],
  status?: string
) {
  if (status !== 'pending') return {};
  const found = await entriesPaidBefore(
    fyo,
    items.map(({ schemaName, name }) => ({ schemaName, name }))
  );
  return found.length ? { foreignPaidBefores: found } : {};
}
