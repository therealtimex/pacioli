import { h } from 'vue';
import SalesList from '../../../src/components/till/SalesList.vue';
import { as, SIGNED_IN } from '../../as';
import { SALES } from '../../sample/till';
import { defineEntry } from '../../types';
import { LONG } from '../../demo';

const list = (open: boolean, sales = SALES) =>
  h(SalesList, { sales, currency: 'USD', open });

export default defineEntry({
  id: 'till-sales-list',
  title: 'Sales in the session',
  group: 'Till',
  source: 'till/SalesList.vue',
  about:
    'The session’s sales and returns (#73): each with its time, customer, total and how it was paid; a sale undone is marked; while the session is open a sale can be discarded.',
  states: [
    {
      id: 'open',
      kind: 'default',
      label: 'The session open: Discard on each sale',
      render: () => as(SIGNED_IN.cashier, () => list(true)),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Focus on the first Discard',
      focus: 'button',
      render: () => as(SIGNED_IN.cashier, () => list(true)),
    },
    {
      id: 'closed',
      kind: 'other',
      label: 'Closed: read only',
      render: () => as(SIGNED_IN.cashier, () => list(false)),
    },
    {
      id: 'empty',
      kind: 'other',
      label: 'No sales yet',
      render: () => as(SIGNED_IN.cashier, () => list(true, [])),
    },
    {
      id: 'no-list',
      kind: 'other',
      // task sw2 (issue 156): a session view held after a refused open
      // came without its sales; the list says none instead of stopping.
      label: 'A session view without its sales list: “No sales yet”',
      render: () =>
        as(SIGNED_IN.cashier, () =>
          h(SalesList, { sales: undefined, currency: 'USD', open: true })
        ),
    },
    {
      id: 'long',
      kind: 'long',
      // ui r140: with an unbroken word (task 77 S3: it pushed 390 and 560).
      label: 'A long customer name, with an unbroken word (it wraps)',
      render: () =>
        as(SIGNED_IN.cashier, () =>
          list(true, [{ ...SALES[1], customer: LONG }])
        ),
    },
  ],
  notApplicable: {
    disabled: 'a sale that can’t be discarded has no Discard (closed)',
    loading: 'shown with the session, which loads first',
    error: 'a discard that fails is said by the page (Not recorded)',
  },
});
