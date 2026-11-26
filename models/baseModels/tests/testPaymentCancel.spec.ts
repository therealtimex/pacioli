/**
 * Spike 05 / WP1.3 (Spike 03 risk 2): a posted payment can be cancelled even
 * when it is larger than its invoice's current outstanding (upstream ran the
 * new-payment bound `amount ≤ outstanding` on cancel too). The cancel
 * reverses exactly what was posted and the invoice's outstanding comes back;
 * a new payment beyond the outstanding is still refused. Synthetic company and
 * figures (rule 9).
 */
import type { DocValueMap } from 'fyo/core/types';
import { Invoice } from 'models/baseModels/Invoice/Invoice';
import { Party } from 'models/baseModels/Party/Party';
import { Payment } from 'models/baseModels/Payment/Payment';
import { ModelNameEnum } from 'models/types';
import { Money } from 'pesa';
import setupInstance from 'src/setup/setupInstance';
import test, { Test } from 'tape';
import { getTestFyo, getTestSetupWizardOptions } from 'tests/helpers';
import { parseCalendarDate } from 'utils/dates';

const fyo = getTestFyo();
const CUSTOMER = 'Khach Mau';
let cash = '';
type Row = Record<string, unknown>;

async function invoice(rate: number, day: string) {
  const inv = fyo.doc.getNewDoc(ModelNameEnum.SalesInvoice, {
    party: CUSTOMER,
    date: parseCalendarDate(day),
    items: [{ item: 'Widget', rate: fyo.pesa(rate), quantity: 1 }],
  } as DocValueMap) as Invoice;
  await inv.runFormulas();
  await inv.sync();
  await inv.submit();
  return inv;
}

async function pay(inv: Invoice, amount: number, day: string, writeoff = 0) {
  const p = (await inv.getPayment()) as Payment;
  await p.set('date', parseCalendarDate(day));
  await p.set('paymentMethod', 'Cash');
  await p.set('paymentAccount', cash);
  const row = (p.for ?? [])[0];
  await row.set('amount', fyo.pesa(amount));
  await p.set('amount', fyo.pesa(amount));
  if (writeoff) {
    await p.set('writeoff', fyo.pesa(writeoff));
  }
  await p.sync();
  await p.submit();
  return p;
}

async function load(name: string) {
  return (await fyo.doc.getDoc(ModelNameEnum.Payment, name, {
    skipDocumentCache: true,
  })) as Payment;
}

async function outstanding(name: string) {
  return (
    (await fyo.getValue(
      ModelNameEnum.SalesInvoice,
      name,
      'outstandingAmount'
    )) as Money
  ).round(0);
}

/** Net (debit − credit) per account of a payment: live rows, and all rows. */
async function net(name: string) {
  const all = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['account', 'debit', 'credit', 'reverted'],
    filters: { referenceName: name },
  })) as Row[];
  const sum = (rows: Row[]) => {
    const by: Record<string, string> = {};
    const acc = new Map<string, Money>();
    for (const r of rows) {
      const a = r.account as string;
      acc.set(
        a,
        (acc.get(a) ?? fyo.pesa(0))
          .add(r.debit as string)
          .sub(r.credit as string)
      );
    }
    for (const [a, m] of acc) {
      by[a] = m.round(0);
    }
    return by;
  };
  return {
    live: sum(all.filter((r) => !r.reverted)),
    all: sum(all),
    rows: all,
  };
}

async function partyOutstanding() {
  const doc = (await fyo.doc.getDoc(ModelNameEnum.Party, CUSTOMER, {
    skipDocumentCache: true,
  })) as Party;
  return (doc.outstandingAmount as Money).round(0);
}

async function refused(
  t: Test,
  run: () => Promise<unknown>,
  pattern: RegExp,
  msg: string
) {
  try {
    await run();
    t.fail(`${msg}: not refused`);
  } catch (error) {
    t.match(String((error as Error).message), pattern, msg);
  }
}

test('setup', async (t) => {
  await setupInstance(
    ':memory:',
    {
      ...getTestSetupWizardOptions(),
      country: 'United States',
      currency: 'USD',
      chartOfAccounts: 'Standard Chart of Accounts',
      bankName: 'First Bank',
    },
    fyo
  );
  await fyo.singles.AccountingSettings!.setAndSync(
    'enablePartialPayment',
    true
  );
  const [row] = (await fyo.db.getAllRaw(ModelNameEnum.Account, {
    fields: ['name'],
    filters: { accountType: 'Cash', isGroup: false },
  })) as Row[];
  cash = row.name as string;
  await fyo.doc
    .getNewDoc(ModelNameEnum.Item, {
      name: 'Widget',
      rate: fyo.pesa(100),
      unit: 'Unit',
      for: 'Both',
    })
    .sync();
  await fyo.doc
    .getNewDoc(ModelNameEnum.Party, { name: CUSTOMER, role: 'Customer' })
    .sync();
  t.ok(cash, `cash ${cash}`);
});

test('a full payment cancelled: outstanding back to the invoice total', async (t) => {
  const inv = await invoice(1000, '2026-05-01');
  const p = await pay(inv, 1000, '2026-05-02');
  t.equal(await outstanding(inv.name!), '0', 'paid: outstanding 0');

  const doc = await load(p.name!);
  await doc.cancel();
  const after = await net(p.name!);
  t.deepEqual(after.live, {}, 'no live rows');
  t.ok(
    Object.values(after.all).every((v) => v === '0'),
    'rows and reversals net to 0 on every account'
  );
  t.deepEqual(
    [await outstanding(inv.name!), await partyOutstanding()],
    ['1000', '1000'],
    'invoice outstanding back to 1000; the party too'
  );
});

test('the earlier of two payments cancelled, after the later one', async (t) => {
  const inv = await invoice(1000, '2026-05-03');
  const first = await pay(inv, 400, '2026-05-04');
  const second = await pay(inv, 600, '2026-05-05');
  t.equal(await outstanding(inv.name!), '0', 'paid in two: outstanding 0');

  // 400 > the current outstanding (0): upstream refused this cancel.
  const posted = await net(first.name!);
  await (await load(first.name!)).cancel();
  const after = await net(first.name!);
  t.deepEqual(after.live, {}, 'the first payment has no live rows');
  t.equal(
    after.rows.filter((r) => r.reverted).length,
    posted.rows.length * 2,
    'each posted row and its reversal'
  );
  t.deepEqual(
    [await outstanding(inv.name!), await partyOutstanding()],
    ['400', '1400'],
    'the invoice owes 400 again; the party 1,400 (with the first invoice)'
  );
  t.ok(second.name, 'the second payment stays posted');

  // A new payment beyond the outstanding is still refused.
  const over = (await inv.getPayment()) as Payment;
  await over.set('paymentMethod', 'Cash');
  await over.set('paymentAccount', cash);
  await refused(
    t,
    () => over.set('amount', fyo.pesa(401)),
    /cannot exceed/,
    'a new payment of 401 against 400 outstanding'
  );
});

test('a payment with a write-off cancelled after the invoice was settled', async (t) => {
  const inv = await invoice(500, '2026-05-06');
  const p = await pay(inv, 500, '2026-05-07', 20);
  await (await load(p.name!)).cancel();
  const after = await net(p.name!);
  t.ok(
    Object.values(after.all).every((v) => v === '0') &&
      !Object.keys(after.live).length,
    'reversed exactly, write-off included'
  );
  t.equal(await outstanding(inv.name!), '500', 'outstanding back to 500');
});

test('cleanup', async () => {
  await fyo.close();
});
