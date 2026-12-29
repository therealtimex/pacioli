/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 427: a company with VAT on sales on 33311-01 has the same lists,
 * returns and calendar as its twin with all of it on 33311, in every month and
 * for each way of keeping the books. Synthetic companies (shared rule 9).
 */
import test from 'tape';
import type { Payment } from 'models/baseModels/Payment/Payment';
import { parseCalendarDate } from 'utils/dates';
import { MONTHLY } from './carCompany381';
import { Any, closeAll, Company, make } from './vatCompany287';

const MONTHS = ['2026-10', '2026-11', '2026-12'];
type Books = Company & { below: string; wait: string };

async function company(twin: boolean): Promise<Books> {
  const c = await make('tt133', MONTHLY, false);
  const { fyo } = c;
  const main = c.acc('33311');
  const parentAccount = await fyo.getValue('Account', main, 'parentAccount');
  const add = async (name: string, accountNumber: string) => {
    await fyo.doc
      .getNewDoc('Account', {
        name,
        accountNumber,
        parentAccount,
        rootType: 'Liability',
        accountType: 'Tax',
      } as Any)
      .sync();
    return name;
  };
  const below = twin ? main : await add('VAT chi nhánh', '33311-01');
  const wait = twin ? c.acc('1388') : await add('VAT chờ thu', '33311-02');
  for (const [name, details] of Object.entries({
    'Bán 10': [{ account: main, rate: 10 }],
    'Bán dưới 10': [{ account: below, rate: 10 }],
    'Chờ dưới': [{ account: wait, payment_account: below, rate: 10 }],
    'Chờ chính': [{ account: wait, payment_account: main, rate: 10 }],
    'Mua 10': [{ account: c.acc('1331'), rate: 10 }],
    'Tự nộp': [
      { account: c.acc('1331'), rate: 10 },
      { account: below, rate: -10 },
    ],
  }))
    await fyo.doc.getNewDoc('Tax', { name, details }).sync();
  return Object.assign(c, { below, wait });
}

async function invoice(c: Books, date: string, millions: number, tax: string) {
  const out = !/^(Mua|Tự)/.test(tax);
  const doc = c.fyo.doc.getNewDoc(out ? 'SalesInvoice' : 'PurchaseInvoice', {
    party: out ? 'KH' : 'NCC',
    account: c.acc(out ? '131' : '331'),
    date: parseCalendarDate(date),
    items: [
      {
        item: 'Dịch vụ',
        account: c.acc(out ? '5113' : '6422'),
        quantity: 1,
        rate: c.fyo.pesa(millions * 1e6),
        tax,
      },
    ],
  }) as Any;
  await doc.runFormulas();
  await doc.sync();
  await doc.submit();
  return doc;
}
async function settle(c: Books, doc: Any, date: string) {
  const p = doc.getPayment() as Payment;
  await p.set('date', parseCalendarDate(date));
  await p.set('paymentMethod', 'Cash');
  await p.set('paymentAccount', c.acc('1111'));
  await p.sync();
  await p.submit();
}
async function note(sale: Any, date: string) {
  const back = (await sale.getReturnDoc()) as Any;
  await back.set('date', parseCalendarDate(date));
  await back.set('returnReason', 'Hàng trả lại (mẫu)');
  await back.sync();
  await back.submit();
}
/** Thousands by account: debit above zero, credit below. */
async function entry(c: Books, date: string, lines: [string, number][]) {
  const doc = c.fyo.doc.getNewDoc('JournalEntry', {
    entryType: 'Journal Entry',
    date: parseCalendarDate(date),
    accounts: lines.map(([account, v]) => ({
      account,
      debit: c.fyo.pesa(v > 0 ? v * 1000 : 0),
      credit: c.fyo.pesa(v < 0 ? -v * 1000 : 0),
    })),
  }) as Any;
  await doc.sync();
  await doc.submit();
}

/** All that is said, without the names of the accounts. */
async function said(c: Books) {
  const returns = await Promise.all(
    MONTHS.map(async (period) => {
      const r = await c.read('get_vat_return', { period });
      return {
        period,
        lines: Object.fromEntries(
          r.indicators
            .filter((i: Any) => Number(i.value ?? 0) !== 0)
            .map((i: Any) => [i.id, Number(i.value) / 1000])
        ),
        ties: r.ledger.ties,
        differences: r.ledger.differences.length,
        issues: r.issues.map((i: Any) => i.code),
      };
    })
  );
  const list = await c.read('get_vat_invoice_list', {
    kind: 'sales',
    fromDate: '2026-10-01',
    toDate: '2026-12-31',
  });
  const cal = await c.read('get_tax_calendar', {
    asOf: '2026-12-31',
    horizon: '13weeks',
  });
  return {
    returns,
    list: {
      net: list.total.net,
      vat: list.total.vat,
      more: !!list.vatElsewhere,
    },
    calendar: {
      vat: [...cal.obligations, ...cal.credits]
        .filter((o: Any) => /^vn-vat/.test(o.id))
        .map((o: Any) => [o.id, o.amount, o.unpaid ?? null]),
      balance: cal.ties.find((x: Any) => x.queue === 'vn-vat')?.balance,
      issues: cal.issues.map((i: Any) => i.code),
    },
  };
}

const HABITS: Record<string, (c: Books) => Promise<void>> = {
  'on 33311-01 alone': async (c) => {
    await invoice(c, '2026-10-05', 3, 'Bán dưới 10');
    await invoice(c, '2026-10-06', 1, 'Mua 10');
    await invoice(c, '2026-11-05', 2, 'Bán dưới 10');
  },
  'on both, with a credit first': async (c) => {
    await invoice(c, '2026-10-05', 3, 'Mua 10');
    await invoice(c, '2026-10-06', 1, 'Bán dưới 10');
    await invoice(c, '2026-11-05', 1, 'Bán 10');
    await invoice(c, '2026-12-05', 4, 'Bán dưới 10');
  },
  'paid from 33311-01': async (c) => {
    await invoice(c, '2026-10-05', 3, 'Bán dưới 10');
    await invoice(c, '2026-10-06', 2, 'Bán 10');
    await entry(c, '2026-11-18', [
      [c.below, 500],
      [c.acc('1111'), -500],
    ]);
  },
  'paid from 33311': async (c) => {
    await invoice(c, '2026-10-05', 3, 'Bán dưới 10');
    await entry(c, '2026-11-18', [
      [c.acc('33311'), 300],
      [c.acc('1111'), -300],
    ]);
    await invoice(c, '2026-11-20', 1, 'Bán dưới 10');
  },
  'set off against 33311-01, the rest paid in part': async (c) => {
    await invoice(c, '2026-10-05', 5, 'Bán dưới 10');
    await invoice(c, '2026-10-06', 2, 'Mua 10');
    await entry(c, '2026-10-31', [
      [c.below, 200],
      [c.acc('1331'), -200],
    ]);
    await entry(c, '2026-11-18', [
      [c.below, 100],
      [c.acc('1111'), -100],
    ]);
  },
  'moved to 33311 each month': async (c) => {
    await invoice(c, '2026-10-05', 3, 'Bán dưới 10');
    if (c.below !== c.acc('33311'))
      await entry(c, '2026-10-31', [
        [c.below, 300],
        [c.acc('33311'), -300],
      ]);
    await entry(c, '2026-11-18', [
      [c.acc('33311'), 300],
      [c.acc('1111'), -300],
    ]);
  },
  'waits below 33311 until it is paid': async (c) => {
    const paid = await invoice(c, '2026-10-05', 3, 'Chờ dưới');
    await invoice(c, '2026-10-06', 1, 'Chờ chính');
    await settle(c, paid, '2026-11-20');
    await invoice(c, '2026-11-21', 2, 'Chờ dưới');
  },
  'credit notes, in the month and after': async (c) => {
    const first = await invoice(c, '2026-10-05', 3, 'Bán dưới 10');
    const second = await invoice(c, '2026-10-06', 2, 'Bán dưới 10');
    await invoice(c, '2026-11-05', 4, 'Bán dưới 10');
    await note(first, '2026-10-20');
    await note(second, '2026-11-10');
  },
  'VAT it owes itself there': async (c) => {
    await invoice(c, '2026-10-05', 3, 'Tự nộp');
    await invoice(c, '2026-11-05', 1, 'Bán dưới 10');
  },
};

for (const [name, books] of Object.entries(HABITS))
  test(name, async (t) => {
    const [it, twin] = await Promise.all(
      [false, true].map(async (isTwin) => {
        const c = await company(isTwin);
        await books(c);
        return said(c);
      })
    );
    t.deepEqual(it.returns, twin.returns, 'the returns');
    t.deepEqual(it.list, twin.list, 'the list of sales');
    t.deepEqual(it.calendar, twin.calendar, 'the calendar');
    const vat = twin.returns.some((r) => Number(r.lines['40'] ?? 0) > 0);
    t.ok(vat, 'and there was VAT to pay');
    t.end();
  });

test('[22] from the books names the account beside 33311', async (t) => {
  const c = await company(false);
  const names = async (period: string) => {
    const r = await c.read('get_vat_return', { period });
    return r.indicators.find((i: Any) => i.id === '22').heldOutputAccounts;
  };
  await invoice(c, '2026-10-05', 3, 'Mua 10');
  await invoice(c, '2026-10-06', 1, 'Bán 10');
  t.equal(await names('2026-11'), undefined, 'nothing on it');
  await invoice(c, '2026-10-07', 1, 'Bán dưới 10');
  t.deepEqual(await names('2026-11'), [c.below], 'with VAT on it');
  t.equal(await names('2026-10'), undefined, 'not before that sale');
  t.end();
});

test('close', closeAll);
