/**
 * Issue 432: Frappe Books recorded a payment on a foreign invoice without the
 * foreign amount, so what is left of it is an estimate, at the invoice's rate.
 * - An entry that pays more than that is said, not refused: the true rest can
 *   be a little more.
 * - The last payment at the invoice's own rate can leave a rounding of less
 *   than a cent on the exchange line, which is no change of a rate.
 * - Year-end rates that have the invoice for the first time say so, with what
 *   earlier ones booked and the entries that can be such a line made by hand;
 *   and they leave out one that such a payment settles after their day.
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
  currencyDecimals,
  FirstInRates,
  LeftOutInvoice,
  oldPaidInRates,
  RevaluationInput,
} from 'models/baseModels/JournalEntry/foreignCurrency';
import { fiscalYearOf } from 'models/fiscalYear';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import { companyCurrency } from './helpers';
import { moneyToString } from './money';
import { ratesByHand } from './ratesByHand';
import type { ForeignPaidBeforeView } from './viewTypes';

type Row = Record<string, unknown>;
type TooMuch = ForeignPaidBeforeView['tooMuch'][number];

const listed = (names: string[]) => names.join(', ');

const tooMuchNote = (x: TooMuch) =>
  `About ${x.left} ${x.currency} is open on ${x.name}, at the invoice's ` +
  `rate: Frappe Books recorded ${listed(x.payments)} without the amount in ` +
  `${x.currency}. This pays ${x.more} ${x.currency} more. Approve it only if ` +
  `the bank or the other side shows that so much is still owed.`;

/** `366.34 INR of gain`; a figure below 0 is a loss. */
const resultIn = (base: string) => (amount: string) =>
  `${amount.replace('-', '')} ${base} of ${
    amount.startsWith('-') ? 'loss' : 'gain'
  }`;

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

const leftOutNote = (fyo: Fyo, one: LeftOutInvoice) =>
  one.atOne
    ? atRateOneNote(fyo, one)
    : `${one.name} is left out of these rates: ${listed(one.payments)}, that ` +
      `Frappe Books recorded, is dated after them. About ${one.owed} ` +
      `${one.currency} was open on their day; its book value is ` +
      `${one.bookValue} ${companyCurrency(
        fyo
      )}. Ask the accountant whether it ` +
      `needs a line.`;

/** What a first line does with what earlier rates booked. */
function firstNote(fyo: Fyo, one: First): string {
  const base = companyCurrency(fyo);
  const result = resultIn(base);
  const { earlier, gain, right, owed, name } = one;
  const paid = !Number(owed);
  const open = `about ${owed} ${one.currency} is open`;
  if (one.cancelled)
    return (
      `${name}: ${owed} ${one.currency} is open${
        gain ? `; ${result(gain)}` : ''
      }. Cancelled since: ${listed(one.payments)}, which Frappe Books ` +
      'recorded on it. So it counts like any other now. If that money was ' +
      'paid all the same, have it entered again first.'
    );
  if (!earlier)
    return paid
      ? `${name} is paid${
          gain
            ? `; ${result(gain)} is a rounding that was left in its books`
            : ''
        }.`
      : `${name}: ${open}, at the invoice's rate${
          gain ? `; ${result(gain)}` : ''
        }. Frappe Books recorded ${listed(one.payments)} without the amount ` +
          `in ${one.currency}.`;
  const rates = `rates of ${listed(earlier.dates)}`;
  const takes = gain
    ? right && !paid
      ? ` On ${String(one.on)}, ${result(right)} is right, so this books ` +
        `${result(gain)}.`
      : ` This books ${result(gain)}.`
    : '';
  if (earlier.paid === 'before')
    return [
      `${name} ${paid ? 'is paid.' : `: ${open}.`}`.replace(' :', ':') +
        ` The ${rates} counted all ${earlier.counted} ${one.currency} as ` +
        `open, ${result(earlier.gain)}.${takes}`,
      ...(earlier.years
        ? [
            `That was booked in ${earlier.years.booked} and is put right in ` +
              `${earlier.years.now}. If ${earlier.years.booked} isn't closed ` +
              `or filed, ask your accountant whether to correct it there.`,
          ]
        : []),
    ].join(' ');
  return (
    `${name} ${paid ? 'is paid.' : `: ${open}.`}`.replace(' :', ':') +
    ` ${result(earlier.gain)} from the ${rates} is still in the books.` +
    takes +
    (earlier.paid === 'after'
      ? ` What ${listed(
          one.payments
        )} paid belongs in the year of that payment.`
      : ' Compare the dates of the payments: it can belong in more than one year.')
  );
}

type First = NonNullable<ForeignPaidBeforeView['first']>[number];

/** Rates booked by hand that these would count twice, or that none is found. */
function byHandNote(
  entries: NonNullable<ForeignPaidBeforeView['byHand']>['entries']
): string {
  if (!entries.length)
    return (
      'Rates left these invoices out before. If your accountant booked a gain ' +
      'or loss for them by hand, these rates count it twice. Pacioli found no ' +
      "such entry, but it can't tell for sure: it may not find one on another " +
      'account, without a party, or in one entry with other things, such as a ' +
      "payment or the bank's rates."
    );
  return [
    ...entries.map(
      ({ name, date, when, takenBackBy, alsoOn, invoices }) =>
        `${name} of ${date} can be a gain or loss booked by hand for ` +
        `${listed(invoices.map((i) => i.name))}. ` +
        (when === 'before'
          ? 'If it is, have it taken back first, with what moved it on to ' +
            'income or expense, on the day after it or on the first open day ' +
            'before these rates: else it counts twice.'
          : alsoOn
          ? 'If it is, the gain or loss of this day is in your books already. ' +
            'Have it taken back first, with an entry of the same day, or ' +
            "don't post these rates: else it counts twice."
          : `If it is, the gain or loss of this day is in your books already. ` +
            `Have that entry cancelled first${
              takenBackBy
                ? `, and ${takenBackBy.name}, which took it back,`
                : ''
            } or don't post these rates: else it counts twice.`) +
        (alsoOn
          ? ` This entry also has lines on ${listed(alsoOn)}. Leave those: ` +
            "don't cancel the entry as a whole, but have your accountant take " +
            'back only what it books on customers and suppliers.' +
            (takenBackBy
              ? ` ${takenBackBy.name} took it back later: have that undone ` +
                'in the same way, on its own day.'
              : '')
          : '')
    ),
    'If its year is closed, ask your accountant.',
  ].join(' ');
}

/** `2026`, or `2026-2027` for a fiscal year over two. */
async function yearName(fyo: Fyo, day: string) {
  const { start, end } = await fiscalYearOf(fyo, day);
  const [from, to] = [start.slice(0, 4), end.slice(0, 4)];
  return from === to ? from : `${from}-${to}`;
}

/** The view of what rates leave out, or have for the first time. */
export async function ratesViews(
  fyo: Fyo,
  date: string,
  {
    leftOut = [],
    first = [],
  }: { leftOut?: LeftOutInvoice[]; first?: FirstInRates[] }
): Promise<
  Pick<ForeignPaidBeforeView, 'first' | 'byHand'> & {
    leftOut?: ForeignPaidBeforeView['leftOut'];
  }
> {
  const views: First[] = [];
  for (const one of first) {
    const last = one.earlier?.dates[one.earlier.dates.length - 1];
    const booked = last ? await yearName(fyo, last) : '';
    const now = await yearName(fyo, date);
    const view = {
      ...one,
      ...(one.right ? { on: date } : {}),
      ...(one.earlier
        ? {
            earlier: {
              ...one.earlier,
              ...(booked !== now && one.earlier.paid === 'before'
                ? { years: { booked, now } }
                : {}),
            },
          }
        : {}),
    };
    views.push({ ...view, note: firstNote(fyo, { ...view, note: '' }) });
  }
  // Only one that is open can have had a line by hand (it was left out).
  const found = views.length ? await ratesByHand(fyo, views, date) : [];
  const entries = found.map(
    ({ name, date, when, takenBackBy, alsoOn, invoices }) => ({
      name,
      date,
      when,
      ...(takenBackBy ? { takenBackBy } : {}),
      ...(alsoOn.length ? { alsoOn } : {}),
      invoices,
    })
  );
  return {
    ...(leftOut.length
      ? {
          leftOut: leftOut.map((x) => ({ ...x, note: leftOutNote(fyo, x) })),
        }
      : {}),
    ...(views.length
      ? {
          first: views,
          byHand: {
            entries,
            note: byHandNote(entries),
          },
        }
      : {}),
  };
}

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
      ...['foreignDebit', 'foreignCredit', 'fxAdjustment', 'exchangeRate'],
      ...['isExchangeDifference', 'debit', 'credit'],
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
    const rates = entry.revaluationBasis
      ? await ratesOf(fyo, entry.revaluationBasis)
      : {};
    const rounding = await roundingOf(
      fyo,
      lines.filter((line) => line.parent === name),
      [...takes.values()].map(({ type, of }) => ({
        schemaName: type,
        name: of,
      }))
    );
    if (
      tooMuch.length ||
      rounding.length ||
      rates.leftOut?.length ||
      rates.first?.length
    )
      found.push({
        schemaName: ModelNameEnum.JournalEntry as string,
        name,
        foreignPaidBefore: {
          tooMuch,
          leftOut: [],
          ...(rounding.length ? { rounding } : {}),
          ...rates,
        } as ForeignPaidBeforeView,
      });
  }
  return found;
}

async function ratesOf(fyo: Fyo, basis: string) {
  try {
    const input = JSON.parse(basis) as RevaluationInput;
    return input.invoices
      ? await ratesViews(fyo, input.date, await oldPaidInRates(fyo, input))
      : {};
  } catch {
    // Posting refuses a basis that can't be read; this only shows.
    return {};
  }
}

/**
 * The exchange line of an entry that settles one invoice with an old payment
 * at the invoice's own rate: less than a cent of its currency, a rounding.
 */
async function roundingOf(
  fyo: Fyo,
  lines: Row[],
  invoices: { schemaName: string; name: string }[]
): Promise<NonNullable<ForeignPaidBeforeView['rounding']>> {
  const exchange = lines.find(
    (line) => line.isExchangeDifference && !line.fxAdjustment
  );
  if (!exchange || invoices.length !== 1) return [];
  const [{ schemaName, name }] = invoices;
  const position = await foreignInvoicePosition(fyo, schemaName, name);
  const paying = lines.filter((line) => line.currency);
  if (
    !position?.old ||
    !paying.every(
      (line) =>
        line.referenceName === name &&
        Number(line.exchangeRate) === position.rate
    )
  )
    return [];
  const money = (v: unknown) => fyo.pesa(String(v || 0));
  const gain = money(exchange.credit).sub(money(exchange.debit));
  const { currency } = position;
  const cent = position.rate / 10 ** currencyDecimals(currency);
  const amount = moneyToString(gain);
  if (gain.isZero() || gain.abs().gt(cent)) return [];
  const base = companyCurrency(fyo);
  return [
    {
      schemaName,
      name,
      currency,
      payments: position.old.payments,
      amount,
      unit: String(1 / 10 ** currencyDecimals(currency)),
      note:
        `This settles ${name}. ${resultIn(base)(
          amount
        )} on the exchange line ` +
        `is a rounding of less than a cent of ${currency}, not a change of the ` +
        `rate: Frappe Books recorded ${listed(position.old.payments)} in ` +
        `${base} only.`,
    },
  ];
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
