/**
 * Issue 296: a sale whose tax template holds its VAT on 3388 until the
 * customer pays counts in the return of its own month, paid or not (VAT Law
 * Art. 8(1)), and its payment changes nothing there. Synthetic TT133 company,
 * the figures of the issue.
 */
import test from 'tape';
import { closeTestFyo, getTestFyo, withReturnReason } from 'tests/helpers';
import { getVatInvoiceList } from 'reports/vn/vatInvoiceList';
import { taxCalendar } from '../finance/taxCalendar';
import { invokeAgentTool } from '../invoke';
import { dateFromISO } from '../money';
import { earlierPeriodChanged } from '../vatReturnChanges';
import { updatedAt } from './vatReturnMoment';
import { accountName as at, setupVnTestFyo } from './vnFixture';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const fyo = getTestFyo();
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026, subAccounts: false });

const M = 1000000;
const sell = async (date: string, tax: string, amount: number) => {
  const doc = fyo.doc.getNewDoc('SalesInvoice', {
    party: 'Customer',
    account: at('131'),
    date: dateFromISO(date),
    items: [{ item: 'Thing', quantity: 1, rate: fyo.pesa(amount), tax }],
  }) as Any;
  await doc.sync();
  await doc.submit();
  return doc;
};
const receive = async (sale: Any, amount: number, date: string) => {
  const doc = fyo.doc.getNewDoc('Payment', {
    party: 'Customer',
    date: dateFromISO(date),
    paymentType: 'Receive',
    paymentMethod: 'Cash',
    account: at('131'),
    paymentAccount: at('1111'),
    amount: fyo.pesa(amount),
    for: [
      {
        referenceType: 'SalesInvoice',
        referenceName: sale.name,
        amount: fyo.pesa(amount),
      },
    ],
  }) as Any;
  await doc.sync();
  await doc.submit();
  return doc;
};
const read = async (period: string, more: Any = {}) =>
  (await invokeAgentTool(fyo, 'get_vat_return', { period, ...more }))
    .result as Any;
const line = (r: Any, ...ids: string[]) =>
  ids.map((id) => Number(r.indicators.find((i: Any) => i.id === id).value) / M);
const codes = (r: Any) => r.issues.map((i: Any) => i.code);
const list = async (from: string, to: string) =>
  (
    (await invokeAgentTool(fyo, 'get_vat_invoice_list', {
      kind: 'sales',
      fromDate: from,
      toDate: to,
    })) as Any
  ).result;
const calendar = async (asOf: string, period: string) => {
  const r = (await taxCalendar(
    { fyo } as Any,
    { asOf, horizon: '13weeks', vatFrequency: 'monthly' } as Any
  )) as Any;
  const o = [...r.obligations, ...r.credits].find(
    (x: Any) => x.id === `vn-vat-${period}`
  );
  return {
    vat: o ? Number(o.amount) / M : null,
    held: r.held.map((h: Any) => [Number(h.held) / M, h.inReturn]),
    note: r.held[0]?.note ?? '',
    difference: Number(
      r.ties.find((x: Any) => x.queue === 'vn-vat')?.difference
    ),
  };
};

let service: Any;
test('296: setup', async (t) => {
  for (const [name, details] of [
    ['Until paid', [['3388', 10, '33311']]],
    ['Until paid 7', [['3388', 7, '33311']]],
  ] as [string, [string, number, string][]][])
    await fyo.doc
      .getNewDoc('Tax', {
        name,
        details: details.map(([account, rate, payment_account]) => ({
          account: at(account),
          rate,
          payment_account: at(payment_account),
        })),
      })
      .sync();
  await fyo.doc
    .getNewDoc('Item', {
      name: 'Thing',
      rate: fyo.pesa(1),
      for: 'Both',
      itemType: 'Service',
      trackItem: false,
      expenseAccount: at('6422'),
      incomeAccount: at('5111'),
    })
    .sync();
  await fyo.doc
    .getNewDoc('Party', {
      name: 'Customer',
      role: 'Customer',
      defaultAccount: at('131'),
    })
    .sync();
  await fyo.singles.AccountingSettings?.setAndSync({
    enablePartialPayment: true,
  });
  await sell('2026-08-05', 'VAT-10-OUT', 50 * M);
  service = await sell('2026-08-10', 'Until paid', 20 * M);
  await sell('2026-11-05', 'VAT-10-OUT', 50 * M);
  t.pass('ready');
});

test('296: the sale is in the return and the list of its own month', async (t) => {
  const august = await read('2026-08');
  t.deepEqual(line(august, '32', '33', '28', '40'), [70, 7, 7, 7]);
  t.deepEqual(
    [august.ledger.ties, august.ledger.outputVat.otherAccounts],
    [true, [at('3388')]],
    'the ledger ties, with the account that holds it'
  );
  t.deepEqual(codes(august), [], 'nothing left to name');
  t.deepEqual(august.ownTemplates[0].documents, [service.name]);
  const { rows, vatAccounts } = await list('2026-08-01', '2026-08-31');
  const row = rows.find((r: Any) => r.invoice === service.name);
  t.deepEqual(
    [row.rate, Number(row.net) / M, Number(row.vat) / M],
    ['10', 20, 2],
    'its VAT apart from the amount before tax'
  );
  t.ok(vatAccounts.includes(at('3388')));
});

test('296: paid in two parts in November: nothing changes in either month', async (t) => {
  const [august, november] = [await read('2026-08'), await read('2026-11')];
  await receive(service, 11 * M, '2026-11-16');
  const half = await read('2026-11');
  await receive(service, 11 * M, '2026-11-20');
  const whole = await read('2026-11');
  for (const [r, what] of [
    [half, 'half paid'],
    [whole, 'paid in full'],
  ] as const) {
    t.deepEqual(line(r, '32', '33', '28', '40'), [50, 5, 5, 5], what);
    t.deepEqual(
      [r.indicators, r.ledger.ties, r.ledger.differences],
      [november.indicators, true, []],
      `${what}: no difference from the ledger`
    );
  }
  t.deepEqual((await read('2026-08')).indicators, august.indicators);
});

test('296: a credit note counts in its own month', async (t) => {
  const sale = await sell('2026-09-05', 'Until paid', 10 * M);
  const note = withReturnReason(await sale.getReturnDoc()) as Any;
  await note.set('date', dateFromISO('2026-10-06'));
  await note.sync();
  await note.submit();
  t.deepEqual(line(await read('2026-09'), '32', '33'), [10, 1]);
  const october = await read('2026-10');
  t.deepEqual(line(october, '32', '33'), [-10, -1]);
  t.equal(october.ledger.ties, true);
});

test('296: the calendar has the same amount before and after the month ends', async (t) => {
  const running = await calendar('2026-08-20', '2026-08');
  const ended = await calendar('2026-09-02', '2026-08');
  t.deepEqual([running.vat, ended.vat], [7, 7]);
  t.deepEqual([running.difference, ended.difference], [0, 0]);
  t.deepEqual(ended.held, [[2, true]]);
  t.match(ended.note, /already in \[40\]/);
});

test('296: what changed since an earlier version, and [22] after it', async (t) => {
  await updatedAt(fyo);
  const { changes } = await read('2026-08', { carriedForwardIn: '0' });
  t.deepEqual(
    [changes.effect, changes.amount, changes.causes[0]],
    [
      'tooLittle',
      '2000000.00',
      {
        why: 'ownTemplate',
        documents: [service.name],
        net: '20000000.00',
        vat: '2000000.00',
      },
    ]
  );
  t.equal(changes.paidMonthToo, true);
  t.match(
    changes.message,
    /in the month when the customer paid, that return has to be corrected too\. Otherwise the tax is paid twice\./
  );
  const back = (await read('2026-10', { carriedForwardIn: '0' })).changes;
  t.deepEqual(
    [back.effect, back.paidMonthToo],
    ['carried', undefined],
    'not for a credit note alone: only [43] changes'
  );
  const bill = fyo.doc.getNewDoc('PurchaseInvoice', {
    party: 'Customer',
    account: at('331'),
    date: dateFromISO('2026-08-15'),
    items: [
      { item: 'Thing', quantity: 1, rate: fyo.pesa(90 * M), tax: 'VAT-10-IN' },
    ],
  }) as Any;
  await bill.sync();
  await bill.submit();
  const september = await read('2026-09');
  t.deepEqual(
    line(september, '22'),
    [2],
    '9,000,000 bought less 7,000,000 sold, though 2,000,000 is still on 3388'
  );
  t.deepEqual(
    september.indicators.find((i: Any) => i.id === '22').heldOutputAccounts,
    [at('3388')]
  );
  t.ok(codes(september).includes('EARLIER_PERIOD_CHANGED'));
  await bill.cancel();
});

test('296: a rate that no line has: named, not guessed', async (t) => {
  const sale = await sell('2026-12-05', 'Until paid 7', 10 * M);
  const december = await read('2026-12');
  t.deepEqual(line(december, '28', '32'), [0, 0]);
  const named = december.issues.find((i: Any) =>
    i.documents?.includes(sale.name)
  );
  t.deepEqual(
    [named?.code, Number(named?.net) / M, Number(named?.vat) / M],
    ['SALES_ON_OWN_TEMPLATE', 10, 0.7]
  );
  const { rows } = await list('2026-12-01', '2026-12-31');
  t.deepEqual(
    [rows[0].rate, Number(rows[0].net) / M, Number(rows[0].vat) / M],
    ['Until paid 7', 10, 0.7],
    'the list has its VAT apart, under the template’s name'
  );
  const { held, note } = await calendar('2027-01-05', '2026-12');
  t.deepEqual(held, [[0.7, false]]);
  t.match(note, /not in the VAT return.*due for the month of the sale/);
});

test('296: making such a template says when its VAT is due', async (t) => {
  const make = async (name: string, paymentAccount?: string) =>
    (
      (await invokeAgentTool(fyo, 'create_tax_template', {
        idempotencyKey: `issue-296-${name.replace(' ', '-')}`,
        agentId: 'agent',
        reason: 'issue 296',
        name,
        details: [
          {
            account: '3388',
            rate: '10',
            ...(paymentAccount && { paymentAccount }),
          },
        ],
      })) as Any
    ).result.note;
  t.match(
    (await make('Held again', '33311')) ?? '',
    /in the month of the sale all the same, paid or not/
  );
  t.equal(await make('Not held'), undefined);
  const { result } = (await invokeAgentTool(fyo, 'update_tax_template', {
    idempotencyKey: 'issue-296-not-held-now-held',
    agentId: 'agent',
    reason: 'issue 296',
    template: 'Not held',
    details: [{ account: '3388', rate: '10', paymentAccount: '33311' }],
  })) as Any;
  t.match(result.note ?? '', /in the month of the sale all the same/);
});

test('296: only VAT that goes to 33311 is taken out of a sale', async (t) => {
  await fyo.doc
    .getNewDoc('Tax', {
      name: 'Service charge',
      details: [{ account: at('3388'), rate: 5, payment_account: at('3387') }],
    })
    .sync();
  const sale = await sell('2026-12-20', 'Service charge', 10 * M);
  const { rows } = await list('2026-12-20', '2026-12-20');
  t.deepEqual(
    rows.map((r: Any) => [r.invoice, Number(r.net) / M, Number(r.vat) / M]),
    [[sale.name, 10.5, 0]],
    'a charge held on 3388 for another account isn’t VAT'
  );
});

test('296: by the old rules the list is as it was', async (t) => {
  const august = { fromDate: '2026-08-01', toDate: '2026-08-31' };
  const { rows } = await getVatInvoiceList(fyo, {
    kind: 'sales',
    ...august,
    asBefore: true,
  });
  const row = rows.find((r: Any) => r.invoice === service.name) as Any;
  t.deepEqual([Number(row.net) / M, Number(row.vat) / M], [22, 0]);
});

test('296: a held sale before the period is reason enough to warn of [22]', async (t) => {
  // Before 6 August this company has only a sale on Pacioli's own template.
  const warned = (schemaName: string, date: string) =>
    earlierPeriodChanged(
      fyo,
      '2026-08-06',
      [],
      [
        {
          schemaName,
          name: 'X',
          date,
          holding: at('3388'),
          releasedTo: at('33311'),
          amount: fyo.pesa(-1),
          invoice: 'X',
        },
      ],
      [at('33311')]
    );
  t.deepEqual(
    [
      await warned('SalesInvoice', '2026-08-05'),
      await warned('PurchaseInvoice', '2026-08-05'),
      await warned('SalesInvoice', '2026-08-06'),
      await warned('Payment', '2026-08-05'),
    ],
    [true, true, false, false],
    'an invoice, before the day; its payment moves nothing'
  );
});
closeTestFyo(fyo, __filename);
