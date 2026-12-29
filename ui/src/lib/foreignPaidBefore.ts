import { amt, day } from './format';
import type { ForeignPaidBefore } from './view';

type T = (key: string, params?: Record<string, string>) => string;
type LeftOut = ForeignPaidBefore['leftOut'][number];
type TooMuch = ForeignPaidBefore['tooMuch'][number];
type Rounding = NonNullable<ForeignPaidBefore['rounding']>[number];
type First = NonNullable<ForeignPaidBefore['first']>[number];
type ByHand = NonNullable<ForeignPaidBefore['byHand']>;
interface Line {
  text: string;
  documents: { schemaName: string; name: string }[];
}

type Named = { schemaName: string; name: string };
const documents = (one: Named & { payments: string[] }) => [
  { schemaName: one.schemaName, name: one.name },
  ...one.payments.map((name) => ({ schemaName: 'Payment', name })),
];
/** `loss` for a figure below 0, which is then shown without its minus. */
const result = (figure: string, currency: string) => ({
  way: figure.startsWith('-') ? 'loss' : 'gain',
  amount: `${amt(figure.replace('-', ''), currency)} ${currency}`,
});

/** Issue 432: an entry that pays more than about what is left. */
export const tooMuchLine = (one: TooMuch, t: T): Line => ({
  text: t('foreignPaidBefore.tooMuch.line', {
    left: `${amt(one.left, one.currency)} ${one.currency}`,
    more: `${amt(one.more, one.currency)} ${one.currency}`,
    invoice: one.name,
    payments: one.payments.join(', '),
    currency: one.currency,
  }),
  documents: documents(one),
});

/** One that year-end rates leave out as it was posted at a rate of 1. */
function atRateOneLine(one: LeftOut, currency: string, t: T): Line {
  const lines = [
    t('foreignPaidBefore.atRateOne', {
      invoice: one.name,
      currency: one.currency,
      books: currency,
      owed: `${amt(one.owed, one.currency)} ${one.currency}`,
    }),
  ];
  if (one.booked) {
    const { way, amount } = result(one.booked.gain, currency);
    const dates = one.booked.dates.map((date) => day(date)).join(', ');
    lines.push(t(`foreignPaidBefore.booked.${way}`, { dates, amount }));
  }
  return { text: lines.join(' '), documents: documents(one) };
}

/** Issue 432: the last payment, whose exchange line is only a rounding. */
export function roundingLine(one: Rounding, currency: string, t: T): Line {
  const { way, amount } = result(one.amount, currency);
  return {
    text: t(`foreignPaidBefore.rounding.${way}`, {
      invoice: one.name,
      amount,
      unit: `${amt(one.unit, one.currency)} ${one.currency}`,
      payments: one.payments.join(', '),
      currency: one.currency,
    }),
    documents: documents(one),
  };
}

/** Issue 432: an invoice that rates leave out, with a payment after them. */
export const leftOutLine = (one: LeftOut, currency: string, t: T): Line =>
  one.atOne
    ? atRateOneLine(one, currency, t)
    : {
        text: t('foreignPaidBefore.leftOut.line', {
          invoice: one.name,
          payments: one.payments.join(', '),
          left: `${amt(one.owed, one.currency)} ${one.currency}`,
          bookValue: `${amt(one.bookValue, currency)} ${currency}`,
        }),
        documents: documents(one),
      };

/** Issue 432: one that rates count for the first time by what is open. */
export function firstLine(one: First, currency: string, t: T): Line {
  const { earlier } = one;
  const paid = !Number(one.owed);
  const payments = one.payments.join(', ');
  const say = (key: string, params: Record<string, string> = {}) =>
    t(`foreignPaidBefore.first.${key}`, params);
  const figure = (key: string, value: string, more = {}) => {
    const { way, amount } = result(value, currency);
    return say(`${key}.${way}`, { amount, ...more });
  };
  const lines = [
    say(one.cancelled ? 'cancelled' : paid ? 'paid' : 'open', {
      payments,
      invoice: one.name,
      left: `${amt(one.owed, one.currency)} ${one.currency}`,
    }),
  ];
  if (one.cancelled) {
    // Said already.
  } else if (!earlier)
    lines.push(say('recorded', { payments, currency: one.currency }));
  else
    lines.push(
      figure(earlier.paid === 'before' ? 'counted' : 'still', earlier.gain, {
        dates: earlier.dates.map((date) => day(date)).join(', '),
        counted: `${amt(earlier.counted, one.currency)} ${one.currency}`,
      })
    );
  if (one.right && !paid)
    lines.push(figure('right', one.right, { on: day(one.on ?? '') }));
  if (one.gain) lines.push(figure('books', one.gain));
  if (earlier?.years) lines.push(say('years', earlier.years));
  if (earlier?.paid === 'after') lines.push(say('after', { payments }));
  if (earlier?.paid === 'mixed') lines.push(say('mixed'));
  return { text: lines.join(' '), documents: documents(one) };
}

/**
 * Issue 432 (Product/UX): several of them, said briefly: which ones, and what
 * to do before approving. How each is worked out is in its own line.
 */
export function firstBrief(all: First[], t: T): Line[] {
  const say = (key: string, params: Record<string, string>) =>
    t(`foreignPaidBefore.first.${key}`, params);
  const named = all.slice(0, 5);
  const names = named.map(({ name }) => name).join(', ');
  const more = all.length - named.length;
  const invoices = more
    ? say('more', { invoices: names, count: String(more) })
    : names;
  const payments = [
    ...new Set(all.flatMap((one) => (one.cancelled ? one.payments : []))),
  ];
  const years = new Map(
    all.flatMap(({ earlier }) =>
      earlier?.years
        ? [[JSON.stringify(earlier.years), earlier.years] as const]
        : []
    )
  );
  return [
    {
      text: say('brief', { invoices }),
      documents: named.map(({ schemaName, name }) => ({ schemaName, name })),
    },
    ...(payments.length
      ? [
          {
            text: say('enterAgain', { payments: payments.join(', ') }),
            documents: payments.map((name) => ({
              schemaName: 'Payment',
              name,
            })),
          },
        ]
      : []),
    ...[...years.values()].map((one) => ({
      text: say('years', one),
      documents: [],
    })),
  ];
}

/** Issue 432: entries that rates would count twice, or that none is found. */
export function byHandLines({ entries }: ByHand, t: T): Line[] {
  const say = (key: string, params?: Record<string, string>) =>
    t(`foreignPaidBefore.byHand.${key}`, params);
  if (!entries.length) return [{ text: say('none'), documents: [] }];
  return entries.map(({ name, date, when, takenBackBy, alsoOn, invoices }) => ({
    text: [
      say(
        when === 'before'
          ? when
          : alsoOn
          ? 'sameDayPart'
          : takenBackBy
          ? 'sameDayBack'
          : when,
        {
          entry: name,
          date: day(date),
          invoices: invoices.map((i) => i.name).join(', '),
          back: takenBackBy?.name ?? '',
        }
      ),
      ...(alsoOn ? [say('leave', { accounts: alsoOn.join(', ') })] : []),
      ...(alsoOn && takenBackBy
        ? [say('backToo', { back: takenBackBy.name })]
        : []),
      say('closed'),
    ].join(' '),
    documents: [
      { schemaName: 'JournalEntry', name },
      ...invoices,
      ...(takenBackBy
        ? [{ schemaName: 'JournalEntry', name: takenBackBy.name }]
        : []),
    ],
  }));
}
