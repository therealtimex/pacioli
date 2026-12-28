/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 419: what the owner can answer about the last VAT return when an
 * account gets its number, and the companies and accounts that it isn't for.
 * Synthetic companies; every name and figure is made up.
 */
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { parseCalendarDate } from 'utils/dates';
import { invokeAgentTool } from '../invoke';
import {
  BOTH,
  IN,
  OUT,
  owner,
  post,
  TOKEN,
  unnumberedCompany,
  why,
} from './vatNumbers419';

type Any = any;
const fyo = getTestFyo();
const dollars = getTestFyo();
const household = getTestFyo();
const tokenBefore = process.env.PACIOLI_APPROVER_TOKEN;
const { get, page, preview, save, give } = owner(fyo);
const add = (schema: string, values: Any) =>
  fyo.doc.getNewDoc(schema, values).sync();
const lines = async (period: string) => {
  const { result } = (await invokeAgentTool(fyo, 'get_vat_return', {
    period,
  })) as Any;
  return ['22', '24', '28', '40', '43'].map((id) => {
    const v = result.indicators.find((i: Any) => i.id === id).value;
    return v === null ? null : Number(v);
  });
};
const said = async (choice: Any) => {
  const shown = await get(choice);
  if (!shown.settings) return why(shown);
  const r = await give({
    ...choice,
    state: shown.settings.vatNumbersPreview.state,
  });
  return r.status === 200 ? 'given' : why(r);
};
const takeBack = () => said({ numbers: BOTH, takeBack: true });

test('setup', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  await unnumberedCompany(fyo);
  await save({
    vatMethod: { method: 'deduction', effectiveFrom: '2026-01-01' },
  });
  t.end();
});

test('statements name the accounts that they can’t have', async (t) => {
  const names = async (form: string, period: Any) =>
    ((
      (await invokeAgentTool(fyo, 'get_statutory_form', {
        form,
        ...period,
      })) as Any
    ).result.withoutNumber ?? []) as { account: string }[];
  const year = { fromDate: '2026-01-01', toDate: '2026-12-31' };
  const before = await names('VN-B01a-DNN', { asOf: '2026-12-31' });
  t.deepEqual(
    before.map((a) => a.account).filter((a) => [IN, OUT].includes(a)),
    [IN, OUT],
    'both accounts for VAT'
  );
  t.ok(before.length > 2, 'and the others with a balance');
  t.deepEqual(
    [
      await names('VN-B09-DNN', year),
      await names('VN-B09-DNN-V01', { asOf: '2026-12-31' }),
    ],
    [before, before],
    'the notes name the same accounts'
  );
  const pdf = (await invokeAgentTool(fyo, 'print_statutory_form', {
    form: 'VN-B09-DNN-V01',
    asOf: '2026-12-31',
  })) as Any;
  t.ok(
    pdf.result.model.notes[0].startsWith(`Có ${before.length} tài khoản`),
    'on paper too'
  );
  t.equal(await said({ numbers: BOTH }), 'given');
  t.deepEqual(
    (await names('VN-B01a-DNN', { asOf: '2026-12-31' })).map((a) => a.account),
    before.map((a) => a.account).filter((a) => ![IN, OUT].includes(a)),
    'with their numbers they are in it'
  );
  await takeBack();
  t.end();
});

test('no answer about the last return: the numbers, and no credit', async (t) => {
  t.equal(await said({ numbers: BOTH }), 'given');
  t.deepEqual(await lines('2026-07'), [null, 300_000, 200_000, null, null]);
  t.equal(await takeBack(), 'given', 'taken back');
  t.end();
});

test('none was filed yet: the first return starts at 0', async (t) => {
  t.equal(await said({ numbers: BOTH, firstReturn: '2026-07' }), 'given');
  t.deepEqual(await lines('2026-07'), [0, 300_000, 200_000, 0, 100_000]);
  // March's 700,000 isn't its credit: that was before the first return.
  await takeBack();
  t.equal(await said({ numbers: BOTH }), 'given', 'given again');
  t.deepEqual(
    await lines('2026-07'),
    [0, 300_000, 200_000, 0, 100_000],
    'what was said the first time holds'
  );
  await takeBack();
  t.end();
});

test('VAT before the first return is shown, and part of the yes', async (t) => {
  const from = async (firstReturn?: string) =>
    (await preview({ numbers: BOTH, firstReturn })).beforeFirst;
  const sums = (x: Any) => x && [x.from, Number(x.sales), Number(x.purchases)];
  t.deepEqual(
    sums(await from('2026-09')),
    ['2026-03-05', 400_000, 1_300_000],
    'March, July and August'
  );
  t.deepEqual(sums(await from('2026-07')), ['2026-03-05', 0, 700_000], 'March');
  t.equal(await from('2026-03'), null, 'nothing before March');
  t.equal(await from(), null, 'and only with that answer');
  t.equal((await page()).direct, false, 'the return can be made');
  t.end();
});

test('a quarter', async (t) => {
  const form = (await get({ numbers: BOTH, lastPeriod: '2026-Q2' })).settings
    .vatNumbersFiled;
  t.deepEqual([form.only43, form.overlaps], [true, null], 'only [43] is asked');
  t.equal(
    await said({
      numbers: BOTH,
      lastReturn: {
        period: '2026-Q2',
        kind: 'first',
        filedOn: '2026-07-28',
        figures: { '43': '70000' },
      },
    }),
    'given'
  );
  t.deepEqual((await lines('2026-Q3'))[0], 70_000, 'the next quarter has it');
  await takeBack();
  t.end();
});

test('the last return is one since July 2026: with its [22]', async (t) => {
  const numbers = BOTH;
  const shown = await get({ numbers, lastPeriod: '2026-08' });
  const form = shown.settings.vatNumbersFiled;
  t.deepEqual(
    [form.period, form.record, form.now.asks22, form.now.net],
    ['2026-08', null, true, '-100000.00'],
    'the form that the page asks with: August alone, and [22] is asked'
  );
  const lastReturn: Any = {
    period: '2026-08',
    kind: 'first',
    filedOn: '2026-09-18',
    figures: { '40': '0', '43': '260000' },
    carriedForwardIn: '150000',
  };
  const beside = await preview({ numbers, lastReturn });
  t.deepEqual(beside.own, { '40': '0.00', '43': '250000.00' }, 'Pacioli’s own');
  t.equal(
    await said({ numbers, lastReturn }),
    'SHOWN_CHANGED',
    'not saved without having shown that'
  );
  t.deepEqual((await page()).given, [], 'and no number either');
  lastReturn.shown = { '40': '0', '43': '250000' };
  t.equal((await preview({ numbers, lastReturn })).own, null, 'shown');
  t.equal(await said({ numbers, lastReturn }), 'given');
  t.deepEqual(
    [await lines('2026-09'), (await lines('2026-08'))[0]],
    [[260_000, 300_000, 200_000, 0, 360_000], 150_000],
    'September has the filed [43]'
  );
  await takeBack();
  t.end();
});

test('bills of a time without deduction are named, by their own date', async (t) => {
  await save({ vatMethod: { method: 'direct', effectiveFrom: '2026-01-01' } });
  await save({
    vatMethod: { method: 'deduction', effectiveFrom: '2026-10-01' },
  });
  // Posted in October, dated September.
  const late = await post(fyo, false, '2026-10-14', 50_000, {
    invoiceDate: parseCalendarDate('2026-09-28'),
  });
  const its = (await preview({ numbers: BOTH })).accounts.find(
    (a: Any) => a.account === IN
  );
  t.deepEqual(
    its.notDeducted.map((b: Any) => [b.date, b.vat]),
    [
      ['2026-03-05', '700000.00'],
      ['2026-07-12', '300000.00'],
      ['2026-08-12', '300000.00'],
      ['2026-09-12', '300000.00'],
      ['2026-09-28', '50000.00'],
    ],
    'not October’s'
  );
  t.equal(its.notDeducted[4].bill, late, 'the late one too');
  t.end();
});

test('what else stands on the account, by year', async (t) => {
  const entry = fyo.doc.getNewDoc('JournalEntry', {
    entryType: 'Journal Entry',
    date: parseCalendarDate('2026-05-20'),
    accounts: [
      { account: OUT, debit: fyo.pesa(120_000), credit: fyo.pesa(0) },
      { account: 'Cash', debit: fyo.pesa(0), credit: fyo.pesa(120_000) },
    ],
  });
  await entry.sync();
  await entry.submit();
  const its = (await preview({ numbers: BOTH })).accounts[0];
  t.deepEqual(its.others, [{ year: '2026', entries: 1, amount: '-120000.00' }]);
  t.end();
});

test('one account for both sides', async (t) => {
  await add('Account', {
    name: 'Thuế chung',
    rootType: 'Liability',
    parentAccount: 'Duties and Taxes',
    accountType: 'Tax',
  });
  await add('Tax', {
    name: 'Chung',
    details: [{ account: 'Thuế chung', rate: 10 }],
  });
  for (const sale of [true, false])
    await post(fyo, sale, '2026-10-26', 10_000, {
      items: [
        {
          item: 'Việc',
          account: sale ? 'Sales' : 'Marketing Expenses',
          quantity: 1,
          rate: fyo.pesa(100_000),
          tax: 'Chung',
        },
      ],
    });
  const both = (await page()).accounts.find(
    (a: Any) => a.account === 'Thuế chung'
  );
  t.deepEqual([both.sales, both.purchases], [1, 1], 'the page has both sides');
  t.deepEqual(
    (await page()).numbers.map((n: Any) => n.proposed),
    [null, null],
    'two accounts have such tax: none is proposed'
  );
  for (const number of ['33311', '1331'])
    t.equal(
      why(await get({ numbers: [{ number, account: 'Thuế chung' }] })),
      'BOTH_SIDES',
      number
    );
  t.end();
});

test('a batch that waits', async (t) => {
  const drafted = (await invokeAgentTool(fyo, 'create_draft_sales_invoice', {
    party: 'Khách Mẫu',
    date: '2026-10-20',
    items: [{ item: 'Việc', quantity: 1, rate: '1000000', tax: 'VAT ra' }],
    receivableAccount: 'Debtors',
    idempotencyKey: 'pt1-419-c',
    agentId: 'agent',
    reason: 'test',
  } as Any)) as Any;
  const name = drafted.result.name ?? drafted.result.invoice?.name;
  const asked = (await invokeAgentTool(fyo, 'request_batch_approval', {
    documents: [{ schemaName: 'SalesInvoice', name }],
    idempotencyKey: 'pt1-419-d',
    agentId: 'agent',
    reason: 'test',
  } as Any)) as Any;
  t.ok(asked.result, 'asked for');
  t.equal(why(await get({ numbers: BOTH })), 'REQUEST_WAITS');
  t.end();
});

test('companies that it isn’t for', async (t) => {
  await setupInstance(
    ':memory:',
    await resolveSetupWizardOptions(household, {
      companyName: 'Hộ kinh doanh Mẫu',
      bankName: 'Ngân hàng Mẫu',
      country: 'Vietnam',
      currency: 'VND',
      organizationType: 'household',
      fiscalYearStart: '2026-01-01',
      fiscalYearEnd: '2026-12-31',
    } as Any),
    household
  );
  t.equal(
    (await owner(household).page()).cannot?.reason,
    'OWN_VAT_RULE',
    'a household'
  );
  await unnumberedCompany(dollars, { currency: 'USD' });
  const its = owner(dollars);
  t.equal((await its.page()).cannot?.reason, 'NOT_IN_DONG', 'in dollars');
  t.equal(why(await its.get({ numbers: BOTH })), 'NOT_IN_DONG', 'refused too');
  t.end();
});

test('teardown', (t) => {
  if (tokenBefore === undefined) delete process.env.PACIOLI_APPROVER_TOKEN;
  else process.env.PACIOLI_APPROVER_TOKEN = tokenBefore;
  t.end();
});
closeTestFyo(fyo, __filename);
closeTestFyo(dollars, __filename);
closeTestFyo(household, __filename);
