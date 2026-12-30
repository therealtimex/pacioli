import { h } from 'vue';
import ReturnForm from '../../../src/components/till/ReturnForm.vue';
import type {
  ReturnPreview,
  ReturnSource,
  TillMethod,
} from '../../../src/lib/till';
import { as, SIGNED_IN, steps } from '../../as';
import { answered, refused, WAITING } from '../../sampleApi';
import type { Answers } from '../../sampleApi';
import { defineEntry } from '../../types';

const METHODS: TillMethod[] = [
  { name: 'Cash', type: 'Cash', account: '1000 · Cash (sample)' },
  { name: 'Card', type: 'Bank', account: '1010 · Card clearing (sample)' },
];
const SOURCE: ReturnSource = {
  invoice: 'SINV-0884',
  customer: 'Walk-in customer',
  sameSession: false,
  posted: true,
  lines: [
    {
      line: 1,
      item: 'BEANS-HOUSE',
      itemName: 'House blend beans, 1 lb (sample)',
      unit: 'bag',
      sold: 2,
      returnable: 2,
      rate: '16.50',
    },
    {
      line: 2,
      item: 'MUG-12',
      itemName: 'Stoneware mug, 12 oz (sample)',
      unit: 'each',
      sold: 1,
      returnable: 1,
      rate: '14.00',
    },
  ],
};
/** Issue 464: the mug on two lines, one at a discount. */
const TWO_LINES: Partial<ReturnSource> = {
  lines: [
    { ...SOURCE.lines[1], line: 1, discountPercent: '50' },
    { ...SOURCE.lines[1], line: 2, sold: 3, returnable: 3 },
  ],
};
/** Goods in batches: the lines differ only by it. */
const TWO_BATCHES: Partial<ReturnSource> = {
  lines: [
    { ...SOURCE.lines[1], line: 1, batch: 'L-2026-08' },
    { ...SOURCE.lines[1], line: 2, batch: 'L-2026-11' },
  ],
};
const ONE_MUG: ReturnPreview = {
  returnAgainst: 'SINV-0884',
  total: '14.00',
  refund: { method: 'Cash', amount: '14.00' },
  creditedToAccount: '0.00',
  pointsBack: null,
};
const found = (o: Partial<ReturnSource> = {}): Answers => ({
  view: { source: { ...SOURCE, ...o } },
});
const FIND: [string, string] = ['[data-test=till-return-invoice]', 'SINV-0884'];
const SUBMIT = '[data-test=till-return] form button[type=submit]';
type FormOptions = {
  sending?: boolean;
  lang?: 'vi';
  /** Issue 201: the page's figures for a sale paid with points. */
  figures?: ReturnPreview | null;
  figuresChanged?: boolean;
  checking?: boolean;
  checkError?: string;
  /** Steps after the lookup, such as a quantity typed. */
  then?: (string | [string, string])[];
};
const form =
  (a: Answers, look = true, o: FormOptions = {}) =>
  () =>
    as({ ...SIGNED_IN.cashier, lang: o.lang }, () =>
      answered(a, () =>
        steps(look ? [FIND, SUBMIT, ...(o.then ?? [])] : [], () =>
          h(ReturnForm, {
            session: 'POS-2026-0412',
            currency: 'USD',
            methods: METHODS,
            sending: o.sending ?? false,
            figures: o.figures ?? null,
            figuresChanged: o.figuresChanged ?? false,
            checking: o.checking ?? false,
            checkError: o.checkError ?? '',
          })
        )
      )
    );
/** Issue 201: one bag back of a sale paid 16.50 in cash and 16.50 in points. */
const QTY: [string, string] = ['[data-test=till-return-qty]', '1'];
const SECOND: [string, string] = [
  'tr:nth-child(2) [data-test=till-return-qty]',
  '1',
];
const FIGURES: ReturnPreview = {
  returnAgainst: 'SINV-0884',
  total: '8.25',
  refund: { method: 'Cash', amount: '8.25' },
  creditedToAccount: '0.00',
  pointsBack: { points: 825, value: '8.25' },
};

export default defineEntry({
  id: 'till-return-form',
  title: 'Till: a return',
  group: 'Till',
  source: 'till/ReturnForm.vue',
  about:
    'A return at the till: the cashier finds the sale by its invoice number, then picks how many of each item come back and how the money goes back. Pacioli works the refund out from the original sale; a sale of this session is discarded instead, and one not posted yet can’t be returned. The cashier first sees what comes back and what to pay back (and, for a sale paid with loyalty points, issue 201, how many points go back), and records the return on those figures (in Singapore it can’t be returned yet). Here the lookup is answered from sample data.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Found: the items, how many, and how the money goes back',
      render: form(found()),
    },
    {
      id: 'two-lines',
      kind: 'other',
      label: 'Issue 464: one item on two lines, each with its own box',
      render: form(found(TWO_LINES), true, { then: [SECOND] }),
    },
    {
      id: 'two-lines-figures',
      kind: 'other',
      label: 'What comes back and the refund, before it is recorded',
      render: form(found(TWO_LINES), true, {
        then: [SECOND],
        figures: ONE_MUG,
      }),
    },
    {
      id: 'two-lines-vi',
      kind: 'other',
      label: 'The same, in Vietnamese',
      alone: true,
      render: form(found(TWO_LINES), true, {
        then: [SECOND],
        figures: ONE_MUG,
        lang: 'vi',
      }),
    },
    {
      id: 'two-batches',
      kind: 'other',
      label: 'Goods in batches: which one each line gives back into',
      alone: true,
      render: form(found(TWO_BATCHES), true, {
        then: [SECOND],
        figures: ONE_MUG,
      }),
    },
    {
      id: 'start',
      kind: 'other',
      label: 'Before a lookup: the invoice number',
      render: form(found(), false),
    },
    {
      id: 'same',
      kind: 'other',
      label: 'A sale of this session: discard it instead',
      render: form(found({ sameSession: true })),
    },
    {
      id: 'points',
      kind: 'other',
      label: 'Singapore: a sale paid with loyalty points can’t be returned yet',
      render: form(found({ redeemedPoints: true })),
    },
    {
      id: 'points-sale',
      kind: 'other',
      label:
        'A sale paid with loyalty points (issue 201): the figures are checked first',
      render: form(found({ pointsSale: true }), true, { then: [QTY] }),
    },
    {
      id: 'points-figures',
      kind: 'other',
      label: 'Its figures shown: pay back 8.25 in cash, give back 825 points',
      render: form(found({ pointsSale: true }), true, {
        then: [QTY],
        figures: FIGURES,
      }),
    },
    {
      id: 'points-figures-nothing',
      kind: 'other',
      label: 'Paid wholly in points: pay back nothing, give back the points',
      render: form(found({ pointsSale: true }), true, {
        then: [QTY],
        figures: {
          ...FIGURES,
          total: '0.00',
          refund: null,
          pointsBack: { points: 1650, value: '16.50' },
        },
      }),
    },
    {
      id: 'points-figures-changed',
      kind: 'other',
      label: 'The figures changed since they were shown: check them again',
      render: form(found({ pointsSale: true }), true, {
        then: [QTY],
        figures: {
          ...FIGURES,
          total: '7.95',
          refund: { method: 'Cash', amount: '7.95' },
          pointsBack: { points: 855, value: '8.55' },
        },
        figuresChanged: true,
      }),
    },
    {
      id: 'points-check-error',
      kind: 'other',
      label: 'The figures couldn’t be worked out',
      render: form(found({ pointsSale: true }), true, {
        then: [QTY],
        checkError:
          'That sale can’t be returned in Pacioli yet, because it was paid with loyalty points. Nothing was recorded: pay nothing back, and ask the owner.',
      }),
    },
    {
      id: 'points-in-other-session',
      kind: 'other',
      label:
        'Another till session has a return of that sale, not posted yet: none here until it posts',
      render: form(
        found({
          pointsSale: true,
          pointsReturnInOtherSession: {
            invoice: 'SINV-0913',
            session: 'TILL-0007',
          },
        })
      ),
    },
    {
      id: 'points-figures-vi',
      kind: 'other',
      label: 'Its figures, in Vietnamese',
      alone: true,
      render: form(found({ pointsSale: true }), true, {
        then: [QTY],
        figures: FIGURES,
        figuresChanged: true,
        lang: 'vi',
      }),
    },
    {
      id: 'points-vi',
      kind: 'other',
      label: 'The same, in Vietnamese',
      alone: true,
      render: form(found({ redeemedPoints: true }), true, { lang: 'vi' }),
    },
    {
      id: 'unposted',
      kind: 'other',
      label: 'A sale not posted yet: it can’t be returned yet',
      render: form(found({ posted: false })),
    },
    {
      id: 'not-found',
      kind: 'other',
      label: 'No such invoice',
      render: form({
        view: refused(404, 'NOT_FOUND', 'no such invoice', {
          field: 'invoice',
        }),
      }),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Keyboard focus on the invoice number',
      focus: '[data-test=till-return-invoice]',
      render: form(found(), false),
    },
    {
      id: 'loading',
      kind: 'loading',
      label: 'Looking it up',
      render: form({ view: WAITING }),
    },
    {
      id: 'disabled',
      kind: 'disabled',
      label: 'The return being sent: Return waits',
      render: form(found(), true, { sending: true }),
    },
    {
      id: 'checking',
      kind: 'other',
      label: 'Issue 201: the figures being worked out',
      render: form(found({ pointsSale: true }), true, {
        then: [QTY],
        checking: true,
      }),
    },
    {
      id: 'error',
      kind: 'error',
      label: 'The server couldn’t be reached',
      render: form({ view: refused(0, 'NETWORK', 'offline') }),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'In Vietnamese',
      alone: true,
      render: form(found(), true, { lang: 'vi' }),
    },
  ],
});
