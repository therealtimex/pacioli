/**
 * Issue 298 for a company in Vietnam with its books in USD: what a foreign
 * contractor's bill leaves out of [24] is in VND, the tie is in USD, and VAT
 * on imports stays in both. Synthetic company.
 */
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { invokeAgentTool } from '../invoke';
import { dateFromISO } from '../money';
import { bankListWithout } from '../vatContractorBills';
import type { NotByBankView } from '../viewTypes';
import { at as onDay } from './vatReturnMoment';
import { accountName as at, setupVnTestFyo } from './vnFixture';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const fyo = getTestFyo();
setupVnTestFyo(fyo, __filename, {
  fiscalYear: 2026,
  currency: 'USD',
  subAccounts: false,
});
const buy = async (date: string, ...lines: [string, number][]) => {
  const doc = fyo.doc.getNewDoc('PurchaseInvoice', {
    party: 'Contractor',
    account: at('331'),
    date: dateFromISO(date),
    currency: 'VND',
    exchangeRate: 0.00004,
    items: lines.map(([tax, amount]) => ({
      item: 'Thing',
      quantity: 1,
      rate: fyo.pesa(amount),
      tax,
    })),
  }) as Any;
  await doc.sync();
  await doc.submit();
  return doc.name as string;
};
const read = async (period: string, named = true) =>
  (
    await invokeAgentTool(fyo, 'get_vat_return', {
      period,
      carriedForwardIn: '0',
      fctContractors: named ? [{ party: 'Contractor' }] : [],
    })
  ).result as Any;
const line = (r: Any, id: string) =>
  Number(r.indicators.find((i: Any) => i.id === id).value);

test('298 USD: setup', async (t) => {
  await fyo.doc
    .getNewDoc('Tax', {
      name: 'Import',
      details: [
        { account: at('1331'), rate: 10 },
        { account: at('33312'), rate: -10 },
      ],
    })
    .sync();
  await fyo.doc
    .getNewDoc('Item', {
      name: 'Thing',
      rate: fyo.pesa(1),
      for: 'Purchases',
      itemType: 'Service',
      trackItem: false,
      expenseAccount: at('6422'),
      incomeAccount: at('5111'),
    })
    .sync();
  await fyo.doc
    .getNewDoc('Party', {
      name: 'Contractor',
      role: 'Supplier',
      currency: 'VND',
      defaultAccount: at('331'),
      foreignContractor: true,
      fctVatGroup: 'services',
      fctCitLine: 'services',
      fctPriceIncludesTax: 'includes',
    })
    .sync();
  t.pass('ready');
});

test('298 USD: VAT on imports stays, and the books agree', async (t) => {
  await buy('2026-08-05', ['Import', 30000000]);
  const r = await read('2026-08');
  t.deepEqual([line(r, '24'), r.ledger.ties], [3000000, true]);
  t.equal(Number(r.ledger.inputVat.ledger), 120, 'in USD');
});

test('298 USD: one bill with both', async (t) => {
  const bill = await buy(
    '2026-09-05',
    ['Import', 30000000],
    ['VAT-10-IN', 10000000]
  );
  const r = await read('2026-09');
  t.deepEqual([line(r, '23'), line(r, '24')], [40000000, 3000000], 'in VND');
  const said = r.issues.filter((i: Any) => !i.code.startsWith('FCT_'));
  t.deepEqual(
    said.map((i: Any) => [i.code, i.documents, Number(i.vat)]),
    [['CONTRACTOR_BILL_VAT', [bill], 1000000]],
    'only its own VAT, and no LEDGER_DIFFERS beside it'
  );
  t.deepEqual(
    [
      r.ledger.ties,
      ...['ledger', 'declared24', 'difference'].map((k) =>
        Number(r.ledger.inputVat[k])
      ),
    ],
    [false, 160, 120, 40],
    'the tie shows all of it, in USD'
  );
  const none = await read('2026-09', false);
  t.deepEqual(
    [line(none, '24'), none.ledger.ties],
    [4000000, true],
    'with no contractor in use, as before'
  );
});
test('298 USD: a rate that only the contractors of then need', async (t) => {
  const save = (value: string[]) =>
    fyo.doc
      .getNewDoc('FctReturnChoice', {
        year: '2026',
        choice: 'fctContractors',
        value: JSON.stringify(value),
        approverId: 'Owner',
        reason: 'test',
        actionId: 'x',
      } as Any)
      .sync();
  const withheld = await onDay('2026-08-10T03:00:00.000Z', async () => {
    // Left out by the contractors of then, so a line would differ.
    await buy('2026-07-05', ['VAT-10-IN', 10000000]);
    const doc = fyo.doc.getNewDoc('JournalEntry', {
      entryType: 'Journal Entry',
      date: dateFromISO('2026-07-10'),
      accounts: [
        { account: at('331'), party: 'Contractor', debit: fyo.pesa(400) },
        { account: at('33311'), credit: fyo.pesa(20) },
        { account: at('1121'), credit: fyo.pesa(380) },
      ],
    }) as Any;
    await doc.sync();
    await doc.submit();
    await save(['Contractor']);
    return doc.name as string;
  });
  await onDay('2026-09-10T03:00:00.000Z', () => save([]));
  const july = () =>
    onDay(
      '2026-12-10T03:00:00.000Z',
      async () =>
        (
          await invokeAgentTool(fyo, 'get_vat_return', {
            period: '2026-07',
            carriedForwardIn: '0',
          })
        ).result as Any
    );
  const r = await july();
  t.equal(r.contractorChanges, undefined, 'without it, nothing is compared');
  t.equal(line(r, '24'), 1000000, 'and the return isn’t refused');
  await invokeAgentTool(fyo, 'set_vnd_rates', {
    idempotencyKey: 't298-vnd-rate-1',
    agentId: 'agent',
    reason: 'the bank rate on the day',
    rates: [
      {
        referenceType: 'JournalEntry',
        referenceName: withheld,
        rate: '25000',
        source: 'Sample bank, on the day',
      },
    ],
  });
  const { contractorChanges: c } = await july();
  t.deepEqual(c.takenOff, ['Contractor']);
  t.deepEqual(
    c.lines
      .filter((l: Any) => l.id === '24')
      .map((l: Any) => [Number(l.before), Number(l.now)]),
    [[500000, 1000000]],
    'in VND, by the rate'
  );
});
test('298: the list of purchases not paid by bank keeps its own total', async (t) => {
  // Three parts of 10.4 each: the list rounds their sum, not each of them.
  const rows = ['A', 'B', 'C'].map((party) => ({ party, vat: '10' }));
  const part = { rows, total: '31' };
  const view = { off: part, back: part, toCheck: rows } as Any as NotByBankView;
  const without = (...parties: string[]) =>
    bankListWithout(
      view,
      { parties: new Set(parties), noVat: new Set() },
      null,
      'month'
    ) as Promise<NotByBankView>;
  t.deepEqual(await without(), view, 'no contractor in use');
  t.deepEqual(await without('D'), view, 'none of the bills is a contractor’s');
  const less = await without('B');
  for (const k of ['off', 'back'] as const)
    t.deepEqual(
      [less[k].rows.map((r) => r.party), Number(less[k].total)],
      [['A', 'C'], 20],
      `${k}: without a contractor’s, the rows shown`
    );
  t.deepEqual(
    less.toCheck.map((r) => r.party),
    ['A', 'C'],
    'toCheck too'
  );
  t.end();
});
closeTestFyo(fyo, __filename);
