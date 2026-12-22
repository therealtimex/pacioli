/**
 * Issue 289: a sale on a company's own tax template is on the return's line
 * for its rate when the template makes that clear, and is asked about when it
 * doesn't. Synthetic TT133 company; 8% ends on 31 December 2026.
 */
import type { Fyo } from 'fyo';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { decideApproval } from '../approvals';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { accountName, setupVnTestFyo } from './vnFixture';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const APPROVER_TOKEN = 'test-approver-token-own-sales-289-0001';
const fyo: Fyo = getTestFyo({ postingGate: approvalsPostingGate });
let seq = 0;
let tokenBefore: string | undefined;

const write = async (tool: string, input: Record<string, unknown>) =>
  (
    await invokeAgentTool(fyo, tool, {
      idempotencyKey: `own-sales-289-${++seq}`,
      agentId: 'own-sales-agent',
      reason: 'issue 289 test',
      ...input,
    })
  ).result as Any;
const post = async (schemaName: string, name: string) => {
  const { approval } = await write('request_approval', { schemaName, name });
  await decideApproval(
    fyo,
    approval.id,
    {
      decision: 'approve',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'checked',
    },
    APPROVER_TOKEN
  );
  await write('submit_document', { schemaName, name });
  return name;
};
const invoice = async (
  type: 'Sales' | 'Purchase',
  date: string,
  lines: [tax: string, amount: number][],
  more: Record<string, unknown> = {}
) => {
  const { name } = await write(`create_draft_${type.toLowerCase()}_invoice`, {
    party: type === 'Sales' ? 'Customer A' : 'Supplier A',
    date,
    items: lines.map(([tax, amount], i) => ({
      item: `Thing ${i + 1}`,
      quantity: 1,
      rate: String(amount),
      tax,
    })),
    ...more,
  });
  return post(`${type}Invoice`, name);
};
const sale = (date: string, ...lines: [string, number][]) =>
  invoice('Sales', date, lines);
const tool = async (name: string, input: Any) =>
  (await invokeAgentTool(fyo, name, input)).result as Any;
/** The sales lines that aren't zero, what is named, and whether it ties. */
const read = async (period: string) => {
  const r = await tool('get_vat_return', { period });
  const lines: Record<string, number> = {};
  for (const id of ['26', '29', '30', '31', '32', '33', '32a', '28', '34']) {
    const v = Number(r.indicators.find((i: Any) => i.id === id).value);
    if (v) lines[id] = v;
  }
  return {
    lines,
    named: r.issues
      .filter((i: Any) => /^SALES_ON/.test(i.code))
      .map((i: Any) => [i.code, i.documents, Number(i.net), Number(i.vat)]),
    ties: r.ledger.ties,
    own: r.ownTemplates,
  };
};

setupVnTestFyo(fyo, __filename, { fiscalYear: 2026 });

test('289: a company with templates of its own', async (t) => {
  tokenBefore = process.env.PACIOLI_APPROVER_TOKEN;
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  for (const [name, role] of [
    ['Customer A', 'Customer'],
    ['Supplier A', 'Supplier'],
  ])
    await write('create_party', { name, role });
  const leaf = async (rootType: string) =>
    (
      (await fyo.db.getAllRaw('Account', {
        fields: ['name'],
        filters: { rootType, isGroup: false },
      })) as { name: string }[]
    )[0].name;
  const incomeAccount = await leaf('Income');
  const expenseAccount = await leaf('Expense');
  for (const name of ['Thing 1', 'Thing 2', 'Thing 3'])
    await write('create_item', {
      name,
      rate: '1000000',
      for: 'Both',
      itemType: 'Service',
      trackItem: false,
      tax: 'VAT-10-OUT',
      incomeAccount,
      expenseAccount,
    });
  const at = accountName;
  for (const [name, rows] of [
    ['Own 10', [[at('33311'), 10]]],
    ['Own 8', [[at('33311'), 8]]],
    ['Own 5', [[at('33311'), 5]]],
    ['Own 7', [[at('33311'), 7]]],
    ['Own 0', [[at('33311'), 0]]],
    [
      'Own split',
      [
        [at('33311'), 5],
        [at('33311'), 5],
      ],
    ],
    ['Own held', [[at('3387'), 10, at('33311')]]],
  ] as [string, [string, number, string?][]][])
    await fyo.doc
      .getNewDoc('Tax', {
        name,
        details: rows.map(([account, rate, payment_account]) => ({
          account,
          rate,
          ...(payment_account ? { payment_account } : {}),
        })),
      })
      .sync();
  t.pass('ready');
});

test("289: the issue's own example", async (t) => {
  await sale('2026-07-05', ['VAT-10-OUT', 1000000]);
  const before = await read('2026-07');
  t.equal(before.own, undefined, "only Pacioli's templates: nothing is added");
  const own = await sale('2026-07-06', ['Own 10', 1000000]);
  t.deepEqual(
    await read('2026-07'),
    {
      lines: { 32: 2000000, 33: 200000, 28: 200000, 34: 2000000 },
      named: [],
      ties: true,
      own: [
        {
          template: 'Own 10',
          rate: '10',
          lines: ['32', '33'],
          documents: [own],
          net: '1000000.00',
          vat: '100000.00',
        },
      ],
    },
    'both sales, no notice, and the ledger ties'
  );
});

test('289: each clear rate on its line, beside its own notice for the rest', async (t) => {
  await sale('2026-08-03', ['Own 5', 1000000]);
  await sale('2026-08-04', ['Own 8', 2000000]);
  const mixed = await sale(
    '2026-08-05',
    ['VAT-10-OUT', 300000],
    ['Own 10', 4000000],
    ['Own 7', 100000]
  );
  const zero = await sale('2026-08-06', ['Own 0', 600000]);
  const split = await sale('2026-08-07', ['Own split', 700000]);
  const { lines, named } = await read('2026-08');
  t.deepEqual(
    lines,
    {
      30: 1000000,
      31: 50000,
      32: 2000000 + 300000 + 4000000,
      33: 160000 + 30000 + 400000,
      28: 640000,
      34: 7300000,
    },
    '5, 8 and 10%, also two at 10% on one sale'
  );
  t.deepEqual(
    named,
    [
      [
        'SALES_ON_OWN_TEMPLATE',
        [mixed, zero, split],
        100000 + 600000 + 700000,
        7000 + 70000,
      ],
    ],
    '7%, 0% and two rows are asked'
  );
  const list = await tool('get_vat_invoice_list', {
    kind: 'sales',
    fromDate: '2026-08-01',
    toDate: '2026-08-31',
  });
  t.deepEqual(
    list.rows
      .filter((r: Any) => r.invoice === mixed)
      .map((r: Any) => [r.rate, r.ownTemplate, Number(r.net), Number(r.vat)]),
    [
      ['10', undefined, 300000, 30000],
      ['10', 'Own 10', 4000000, 400000],
      ['Own 7', undefined, 100000, 7000],
    ],
    'the list says which template each came from'
  );
  t.equal(
    list.byRate.find((r: Any) => r.rate === '10').invoices,
    1,
    'one invoice at 10%, not two'
  );
});

test('296: held VAT is on the line for its rate, and nothing is named', async (t) => {
  await sale('2026-09-03', ['Own held', 1000000]);
  const { lines, named } = await read('2026-09');
  t.deepEqual(lines, { 28: 100000, 32: 1000000, 33: 100000, 34: 1000000 });
  t.deepEqual(named, []);
});

test('289: a purchase is never on a sales line, nor changed', async (t) => {
  await invoice('Purchase', '2026-10-03', [['VAT-10-IN', 1000000]]);
  const { lines, own } = await read('2026-10');
  t.deepEqual([lines, own], [{}, undefined]);
});

test('289: 8% on its days, and a credit note by its sale', async (t) => {
  const december = await sale('2026-12-30', ['Own 8', 1000000]);
  await fyo.singles.AccountingSettings?.setAndSync({
    fiscalYearEnd: new Date('2027-12-31'),
  });
  const { name } = await write('create_draft_credit_note', {
    invoiceType: 'SalesInvoice',
    invoice: december,
    date: '2027-01-05',
    returnReason: 'broken',
  });
  await post('SalesInvoice', name);
  t.deepEqual(
    await read('2027-01').then((r) => [r.lines, r.named]),
    [{ 32: -1000000, 33: -80000, 28: -80000, 34: -1000000 }, []],
    'the note keeps the rate of its sale'
  );
  const late = await sale('2027-02-03', ['Own 8', 1000000]);
  const february = await read('2027-02');
  t.deepEqual(
    [february.lines, february.named.map((n: Any) => n[1])],
    [{}, [[late]]],
    'a sale at 8% after the last day is asked'
  );
});

test('289: cleanup', (t) => {
  if (tokenBefore === undefined) delete process.env.PACIOLI_APPROVER_TOKEN;
  else process.env.PACIOLI_APPROVER_TOKEN = tokenBefore;
  t.end();
});
closeTestFyo(fyo, __filename);
