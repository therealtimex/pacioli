/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-return */
/**
 * Issue 388: a line of a posted invoice still has an amount off each unit that
 * Frappe Books had taken off again (A), or replaced by a percentage (C), and a
 * version up to 0.4.57 may have given it its tick back (B, D). A part of B and
 * D is refused, the audit names all four, and the tax reports name those whose
 * shares are wrong. No figure changes. Synthetic: the lines are written into
 * the database; it isn't a file from Frappe Books.
 */
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { leftoverDiscounts } from 'models/baseModels/Invoice/leftoverDiscount';
import setupInstance from 'setup/setupInstance';
import { getTestFyo, getTestSetupWizardOptions } from 'tests/helpers';
import { VN_CHART } from 'tests/vietnam';
import { parseCalendarDate } from 'utils/dates';
import { invokeAgentTool } from '../invoke';
import { openSession, recordReturn } from '../till/tillWrites';
import { gate, gateOfTests } from './pointsBooks';
import {
  closedAtEnd,
  closingTest as test,
  returnsCompany,
} from './returnsWithin';
import type { Any, SaleLine } from './returnsWithin';

type Co = Pick<Awaited<ReturnType<typeof returnsCompany>>, 'fyo' | 'call'>;

const company = () => returnsCompany('Vietnam', { postingGate: gateOfTests });

/** What line `at` holds now: an amount, with its tick or without. */
async function leave(
  c: Pick<Co, 'fyo'>,
  sale: Invoice,
  amount: number,
  tick: boolean,
  at = 0
) {
  await c.fyo.db.update(`${sale.schemaName}Item`, {
    name: sale.items![at].name!,
    setItemDiscountAmount: tick,
    itemDiscountAmount: c.fyo.pesa(amount),
  });
  c.fyo.doc.removeFromCache(sale.schemaName, sale.name!);
  return (await c.fyo.doc.getDoc(sale.schemaName, sale.name!)) as Invoice;
}

/** What the agent's note gives back, posted; or why it is refused. */
async function back(c: Co, sale: Invoice, items?: string[]) {
  try {
    const { name } = await c.call('create_draft_credit_note', {
      invoiceType: sale.schemaName,
      invoice: sale.name,
      date: '2026-11-30',
      returnReason: 'came back',
      ...(items ? { lines: items.map((item) => ({ item, quantity: 1 })) } : {}),
    });
    const doc = (await c.fyo.doc.getDoc(sale.schemaName, name)) as Invoice;
    await doc.submit();
    return -doc.grandTotal!.float;
  } catch (e) {
    const { message, details } = e as Any;
    return `${(details?.reason as string) ?? ''}: ${message as string}`;
  }
}

const AUDIT = 'get_line_discount_audit';
const read = async (c: Pick<Co, 'fyo'>, tool: string, input: Any = {}) =>
  (await invokeAgentTool(c.fyo, tool, input)).result as Any;

const REFUSED =
  /^RETURN_LEFTOVER_DISCOUNT: SINV-\d+ charged .*(100|90)[.,]000.* for each One, but its line now says .*95[.,]000.*, so a return of a part would give back a wrong amount\. Don't give anything back yet: ask your accountant/;

for (const purchase of [false, true])
  for (const rules of [false, true])
    test(`issue 388: ${purchase ? 'a bill' : 'a sale'}, price rules ${
      rules ? 'on' : 'off'
    }`, async (t) => {
      const c = await company();
      const refused = purchase
        ? new RegExp(REFUSED.source.replace('SINV', 'PINV'))
        : REFUSED;
      for (const [kind, percent, tick, part, all] of [
        ['A', 0, false, 100000, 300000],
        ['B', 0, true, refused, null],
        ['C', 10, false, 90000, 270000],
        ['D', 10, true, refused, 270000],
      ] as [string, number, boolean, RegExp | number, number | null][]) {
        const line: SaleLine = { item: 'One', quantity: 3, rate: 100000 };
        const post = () => c.post([{ ...line, percent }], { purchase });
        const turn = (on: boolean) =>
          c.fyo.singles.AccountingSettings!.setAndSync({
            enablePricingRule: on,
          } as Any);
        const sale = await leave(c, await post(), 5000, tick);
        const whole = await leave(c, await post(), 5000, tick);
        const other = await leave(c, await post(), 5000, tick);
        await turn(rules);
        const got = await back(c, sale, ['One']);
        if (part instanceof RegExp)
          t.match(String(got), part, `${kind}: a part`);
        else t.equal(got, part, `${kind}: a part, as charged`);
        // The core's own return, which the till saves.
        const own = await c.postReturn(other, [1]).then(
          (d) => -d.grandTotal!.float,
          (e: Error) => `RETURN_LEFTOVER_DISCOUNT: ${e.message}`
        );
        if (part instanceof RegExp)
          t.match(String(own), part, `${kind}: the core's return`);
        else t.equal(own, part, `${kind}: the core's return, as charged`);
        const every = await back(c, whole);
        if (all === null)
          t.equal(typeof every, 'string', `${kind}: all of it is refused`);
        else t.equal(every, all, `${kind}: all of it`);
        await turn(false);

        const { candidates, note, noteVi } = await read(c, AUDIT);
        const its = candidates.filter(
          (x: Any) => x.name === sale.name && x.category === 'LEFTOVER_AMOUNT'
        );
        t.deepEqual(
          its.map((x: Any) => [
            x.chargedPerUnit,
            x.lineSaysPerUnit,
            x.readsWrong,
            x.alsoInTaxReports,
          ]),
          [
            [
              percent ? '90000.00' : '100000.00',
              tick ? '95000.00' : percent ? '90000.00' : '100000.00',
              tick,
              false,
            ],
          ],
          `${kind}: named, with what was charged`
        );
        t.match(
          note,
          /LEFTOVER_AMOUNT: .*Show your accountant before you file/
        );
        t.match(noteVi, /LEFTOVER_AMOUNT: .*trước khi nộp tờ khai/);
      }
      await c.fyo.close();
      t.end();
    });

test('issue 388: a discount that was given is no leftover', async (t) => {
  const c = await company();
  const off = { quantity: 2, rate: 100000, amount: 10000 };
  for (const terms of [
    {},
    { afterTax: true },
    { percent: 5 },
    { amount: 7000, afterTax: true },
  ]) {
    const sale = await c.post(
      [
        { ...off, item: 'One', tax: 'VAT-10-OUT' },
        { ...off, item: 'Two', tax: 'VAT-8-OUT' },
      ],
      terms
    );
    t.equal(await leftoverDiscounts(sale), null, JSON.stringify(terms));
  }
  const sale = await c.post([{ ...off, item: 'One' }]);
  t.equal(await back(c, sale, ['One']), 90000, 'and a part goes back');
  // As Frappe Books posts it: not rounded.
  const odd = await c.post([
    { item: 'One', quantity: 3, rate: 33333, amount: 7 },
  ]);
  await c.fyo.db.update('SalesInvoice', {
    name: odd.name!,
    grandTotal: odd.grandTotal!.add('0.4'),
  });
  c.fyo.doc.removeFromCache('SalesInvoice', odd.name!);
  t.equal(
    await leftoverDiscounts(
      (await c.fyo.doc.getDoc('SalesInvoice', odd.name!)) as Invoice
    ),
    null,
    'a total that is not rounded'
  );
  await c.fyo.close();
  t.end();
});

test('issue 388: which line, and what goes back beside it', async (t) => {
  const c = await company();
  const lines = (two = 0): SaleLine[] => [
    { item: 'One', quantity: 2, rate: 100000, tax: 'VAT-10-OUT' },
    { item: 'Two', quantity: 2, rate: 100000, tax: 'VAT-8-OUT', amount: two },
  ];
  // The total fits either line; only the taxes tell which.
  const told = await leave(c, await c.post(lines(5000)), 5000, true);
  const its = (await leftoverDiscounts(told))!;
  t.deepEqual(
    [its.unclear, its.lines.map((l) => [l.item, l.readsWrong])],
    [false, [['One', true]]]
  );
  t.equal(await back(c, told, ['Two']), 102600, 'the other line is right');
  t.match(String(await back(c, told, ['One', 'Two'])), REFUSED);
  // A discount on the whole is shared by what every line says.
  const shared = await leave(
    c,
    await c.post(lines(), { percent: 5 }),
    5000,
    true
  );
  t.match(String(await back(c, shared, ['Two'])), REFUSED, 'nor beside it');

  // Two equal lines, one of them charged with it: nothing tells which.
  const same: SaleLine = { quantity: 2, rate: 100000, tax: 'VAT-10-OUT' };
  const unclear = await leave(
    c,
    await c.post([
      { ...same, item: 'One' },
      { ...same, item: 'Two', amount: 5000 },
      { ...same, item: 'Three' },
    ]),
    5000,
    true
  );
  t.deepEqual(await leftoverDiscounts(unclear), { lines: [], unclear: true });
  t.match(
    String(await back(c, unclear, ['One'])),
    /^RETURN_LEFTOVER_DISCOUNT: The discounts on the lines of SINV-\d+ don't fit its total/
  );
  t.equal(await back(c, unclear, ['Three']), 110000, 'one that had none');
  await c.fyo.close();
  t.end();
});

test('issue 388: at the till, price rules on, what was charged', async (t) => {
  const c = await company();
  let n = 0;
  const key = () => ({ idempotencyKey: `till-leftover-388-${++n}` });
  const { session } = (await openSession(c.fyo, {
    ...key(),
    openedBy: 'Mai',
    openingCount: [{ denomination: '500000', count: 1 }],
  })) as Any;
  for (const [percent, stored, charged] of [
    [0, 5000, 100000],
    [10, 5000, 90000],
    [10, 15000, 90000],
  ]) {
    const rate = 100000;
    const line: SaleLine = { item: 'One', quantity: 3, rate, percent };
    await c.fyo.singles.AccountingSettings!.setAndSync({
      enablePricingRule: false,
    } as Any);
    const sale = await leave(c, await c.post([line]), stored, false);
    await c.fyo.singles.AccountingSettings!.setAndSync({
      enablePricingRule: true,
    } as Any);
    const { sale: its } = (await recordReturn(c.fyo, session.name as string, {
      ...key(),
      draftedBy: 'Mai',
      returnAgainst: sale.name,
      lines: [{ item: 'One', quantity: 1 }],
      refundMethod: 'Cash',
    })) as Any;
    const [{ grandTotal }] = (await c.fyo.db.getAllRaw('SalesInvoice', {
      fields: ['grandTotal'],
      filters: { name: its.invoice },
    })) as Any[];
    t.equal(-Number(grandTotal), charged, `${percent}%, ${stored} stored`);

    // Paid out by v0.4.65, its session still open: it posts as it was paid.
    // More than was charged was refused there.
    const paid = rate - stored;
    if (paid > charged) continue;
    const old = (await c.fyo.doc.getDoc(
      'SalesInvoice',
      its.invoice
    )) as Invoice;
    await c.fyo.db.update('SalesInvoice', {
      name: its.invoice as string,
      grandTotal: c.fyo.pesa(-paid),
      baseGrandTotal: c.fyo.pesa(-paid),
      outstandingAmount: c.fyo.pesa(-paid),
    });
    const posted = await leave(c, old, stored, true);
    await posted.submit();
    t.equal(-posted.grandTotal!.float, paid, 'as the till paid it');
  }
  await c.fyo.close();
  t.end();
});

test('issue 388: a draft from before can no longer post', async (t) => {
  const c = await company();
  const sale = await c.post([{ item: 'One', quantity: 3, rate: 100000 }]);
  const draft = await c.draftReturn(sale, [1]);
  await leave(c, sale, 5000, true);
  c.fyo.doc.removeFromCache('SalesInvoice', draft.name!);
  const again = (await c.fyo.doc.getDoc(
    'SalesInvoice',
    draft.name!
  )) as Invoice;
  const said = await again.submit().then(
    () => 'posted',
    (e: Error) => e.message
  );
  t.match(said, /its line now says/, 'refused when it is posted');
  const next = (await c.fyo.doc.getDoc('SalesInvoice', sale.name!)) as Invoice;
  const form = await c.draftReturn(next, [1]).then(
    () => 'saved',
    (e: Error) => e.message
  );
  t.match(form, /its line now says/, 'and in the form');
  await c.fyo.close();
  t.end();
});

test('issue 388: approved with the amount, and the tick came back', async (t) => {
  const c = await company();
  const g = gate({ fyo: c.fyo, write: c.call });
  const { name } = await c.call('create_draft_sales_invoice', {
    party: 'Buyer',
    date: '2026-11-02',
    items: [{ item: 'One', quantity: 2, rate: '100000', tax: null }],
  });
  const draft = (await c.fyo.doc.getDoc('SalesInvoice', name)) as Invoice;
  await leave(c, draft, 5000, false);
  await g.decide(await g.ask(name));
  await g.post(name);
  const sale = (await c.fyo.doc.getDoc('SalesInvoice', name)) as Invoice;
  t.equal(sale.grandTotal!.float, 200000);
  await leave(c, sale, 5000, true);
  t.match(String(await g.withGate(() => back(c, sale, ['One']))), REFUSED);
  await c.fyo.close();
  t.end();
});

test('issue 388: the tax reports name it, and no figure changes', async (t) => {
  const fyo = closedAtEnd(getTestFyo({ postingGate: gateOfTests }));
  await setupInstance(
    ':memory:',
    {
      ...getTestSetupWizardOptions(),
      companyName: 'Leftover Co (synthetic)',
      country: 'Vietnam',
      currency: 'VND',
      fiscalYearStart: '2026-01-01',
      fiscalYearEnd: '2026-12-31',
      chartOfAccounts: VN_CHART,
      organizationType: 'household',
    },
    fyo
  );
  const accounts = (await fyo.db.getAllRaw('Account', {
    fields: ['name', 'accountNumber'],
  })) as Any[];
  const acc = (n: string) =>
    accounts.find((a) => a.accountNumber === n).name as string;
  await fyo.singles.AccountingSettings!.setAndSync({
    enableDiscounting: true,
    discountAccount: acc('5111'),
  } as Any);
  for (const [name, businessLine] of [
    ['One', 'Bán hàng'],
    ['Two', 'Sửa chữa'],
  ])
    await fyo.doc
      .getNewDoc('Item', {
        ...{ name, businessLine, for: 'Sales', itemType: 'Service' },
        incomeAccount: acc('5111'),
        rate: fyo.pesa(100000),
      })
      .sync();
  await fyo.doc
    .getNewDoc('Party', {
      name: 'Buyer',
      role: 'Customer',
      defaultAccount: acc('131'),
    })
    .sync();
  const post = async (taxes: (string | null)[]) => {
    const doc = fyo.doc.getNewDoc('SalesInvoice', {
      party: 'Buyer',
      account: acc('131'),
      date: parseCalendarDate('2026-08-05'),
      items: taxes.map((tax, i) => ({
        ...{ item: ['One', 'Two'][i], quantity: 2, tax },
        rate: fyo.pesa(100000),
      })),
    } as Any) as Invoice;
    await doc.runFormulas();
    await doc.sync();
    await doc.submit();
    return doc;
  };
  const list = () =>
    read({ fyo }, 'get_vat_invoice_list', {
      kind: 'sales',
      fromDate: '2026-08-01',
      toDate: '2026-08-31',
    });
  const tax = () => read({ fyo }, 'get_household_tax', { quarter: '2026-Q3' });
  const sale = await post(['VAT-10-OUT', 'VAT-8-OUT']);
  const one = await post(['VAT-10-OUT']);
  t.notOk((await list()).leftoverDiscounts, 'nothing before');
  const keyed = (r: Any) =>
    r.notes.filter((n: Any) => n.key === 'leftoverDiscounts');
  t.deepEqual(keyed(await tax()), []);

  for (const doc of [sale, one]) await leave({ fyo }, doc, 5000, true);
  const { leftoverDiscounts: named } = await list();
  t.deepEqual(named.invoices, [sale.name], 'only the one with two rates');
  t.match(named.note, /No figure is changed here/);
  const bills = await read({ fyo }, 'get_vat_invoice_list', {
    kind: 'purchase',
    fromDate: '2026-08-01',
    toDate: '2026-08-31',
  });
  t.notOk(bills.leftoverDiscounts, 'not on the list of bills');
  for (const answer of [
    await tax(),
    await read({ fyo }, 'get_household_tax', { quarter: '2026-Q4' }),
  ]) {
    const [{ words, invoices }] = keyed(answer);
    t.deepEqual(invoices, [sale.name], "the household's tax");
    for (const l of ['en', 'vi', 'pl'])
      t.ok(words[l] && !words[l].includes('{'), l);
  }
  t.deepEqual(
    keyed(await read({ fyo }, 'get_household_tax', { quarter: '2026-Q2' })),
    [],
    'not for the time before it'
  );
  // Under 1 billion: the year's notice has no tax, but the same split.
  const year = await read({ fyo }, 'get_household_return', { year: 2026 });
  t.equal(year.form, '01/TKN-CNKD');
  const [its, ...more] = keyed(year);
  t.deepEqual([its?.invoices, more], [[sale.name], []], 'the year’s notice');
  t.match(its.words.en, /so is the total revenue here/);
  t.doesNotMatch(its.words.en, /the tax here/, 'it has no tax');
  for (const l of ['en', 'vi', 'pl']) t.ok(its.words[l], l);
  await fyo.close();
  t.end();
});

test('issue 388: the VAT return names it', async (t) => {
  const c = await company();
  const post = async () => {
    const doc = c.fyo.doc.getNewDoc('SalesInvoice', {
      party: 'Buyer',
      date: parseCalendarDate('2026-08-05'),
      items: ['VAT-10-OUT', 'VAT-8-OUT'].map((tax, i) => ({
        ...{ item: ['One', 'Two'][i], quantity: 2, tax },
        rate: c.fyo.pesa(100000),
      })),
    } as Any) as Invoice;
    await doc.runFormulas();
    await doc.sync();
    await doc.submit();
    return doc;
  };
  const sale = await post();
  const issue = async (period: string) =>
    (await read(c, 'get_vat_return', { period })).issues.filter(
      (i: Any) => i.code === 'LEFTOVER_DISCOUNT'
    );
  t.deepEqual(await issue('2026-08'), []);
  await leave(c, sale, 5000, true);
  const [its] = await issue('2026-08');
  t.deepEqual(its.invoices, [sale.name]);
  t.ok(its.message.startsWith(sale.name!), its.message);
  t.deepEqual(await issue('2026-09'), [], 'only in its period');
  await c.fyo.close();
  t.end();
});
