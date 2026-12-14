/** Refs #128: the same synthetic TT99 activity in USD and VND books. */
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import { invokeAgentTool } from '../invoke';
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const usd = getTestFyo(),
  vnd = getTestFyo();
let serial = 0;
const answers: Any[] = [];
test('TT99 CIT: financial income is line 22, with per-document VND inputs and VND parity', async (t) => {
  for (const [fyo, currency] of [
    [usd, 'USD'],
    [vnd, 'VND'],
  ] as const) {
    await setupInstance(
      ':memory:',
      await resolveSetupWizardOptions(fyo, {
        companyName: `Sample CIT TT99 ${currency}`,
        bankName: 'Sample bank',
        country: 'Vietnam',
        currency,
        organizationType: 'tt99',
        fiscalYearStart: '2026-01-01',
        fiscalYearEnd: '2026-12-31',
      } as Any),
      fyo
    );
    const accounts = (await fyo.db.getAllRaw('Account', {
      fields: ['name', 'accountNumber', 'isGroup'],
    })) as Any[];
    const account = (code: string) =>
      accounts.find(
        (a) => !a.isGroup && String(a.accountNumber).startsWith(code)
      )?.name;
    const names: string[] = [];
    for (const [date, debit, credit, amount] of [
      ['2025-07-01', '1111', '511', '30000'],
      ['2025-07-02', '1111', '515', '10000'],
      ['2026-07-01', '1111', '511', '1000'],
      ['2026-07-02', '642', '1111', '400'],
    ]) {
      const value =
        currency === 'USD' ? amount : String(Number(amount) * 25000);
      const doc = fyo.doc.getNewDoc('JournalEntry', {
        date,
        entryType: 'Journal Entry',
        accounts: [
          { account: account(debit), debit: value },
          { account: account(credit), credit: value },
        ],
      });
      await doc.sync();
      await doc.submit();
      names.push(String(doc.name));
    }
    if (currency === 'USD')
      await invokeAgentTool(fyo, 'set_vnd_rates', {
        agentId: 'sample-agent',
        reason: 'Sample TT99 sources',
        idempotencyKey: `cit-tt99-${++serial}`,
        rates: names.map((referenceName) => ({
          referenceType: 'JournalEntry',
          referenceName,
          rate: '25000',
          source: 'Sample TT99 rate',
        })),
      });
    const r = (
      await invokeAgentTool(fyo, 'get_cit_return', {
        year: 2026,
        rate: '20',
        priorYearInQ1: '0',
      })
    ).result as Any;
    answers.push(r);
    t.equal(
      r.exemption.priorYearRevenue.total,
      '1000000000',
      `${currency}: revenue includes financial income`
    );
    t.equal(r.exemption.withinThreshold, true);
    t.equal(r.indicators.find((i: Any) => i.id === 'A1').value, '15000000.00');
  }
  t.deepEqual(
    answers[0].indicators.map((i: Any) => [i.id, i.value]),
    answers[1].indicators.map((i: Any) => [i.id, i.value]),
    'same VND form on both books currencies'
  );
  t.equal(answers[1].vndFrom, undefined, 'VND answer keeps its shape');
  t.end();
});
closeTestFyo(usd, `${__filename}-usd`);
closeTestFyo(vnd, `${__filename}-vnd`);
