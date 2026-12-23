import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { invokeAgentTool } from '../invoke';
import { handleViewRequest } from '../viewHttp';
import { accountName, setupVnTestFyo } from './vnFixture';

/**
 * Issue 316: an order has no `submitted` column, so once an order line had a
 * tax, the page and the agent's tools failed. Names and amounts are made up.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const TOKEN = 'test-approver-token-tax-orders-316';
const fyo = getTestFyo();
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026 });

const TAXES = { sales: 'Sold 316', purchase: 'Bought 316' } as const;
type Side = keyof typeof TAXES;
let seq = 0;

const read = async (tool: string, input: Record<string, unknown> = {}) =>
  (await invokeAgentTool(fyo, tool, input)).result as Any;
const write = (tool: string, input: Record<string, unknown>) =>
  read(tool, {
    idempotencyKey: `tax316-${++seq}-abcdefgh`,
    agentId: 'agent-1',
    reason: 'test',
    ...input,
  });
const refusal = async (run: () => Promise<unknown>) => {
  try {
    await run();
  } catch (error) {
    return error as Any;
  }
  return null;
};
const usedBy = async (side: Side) =>
  (await read('get_tax_templates', { name: TAXES[side] })).templates[0].usedBy;

const orders: Record<Side, string> = { sales: '', purchase: '' };

test('316: a tax for each side, named on an order line', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  await write('create_party', { name: 'An Binh', role: 'Both' });
  const accounts = { sales: '33311', purchase: '1331' };
  for (const side of ['sales', 'purchase'] as const) {
    const made = await write('create_tax_template', {
      name: TAXES[side],
      details: [{ account: accounts[side], rate: '10' }],
    });
    t.deepEqual(made.usedBy, [], `${side}: made, on no line yet`);
  }
  await write('create_item', {
    name: 'Desk',
    itemType: 'Service',
    for: 'Both',
    rate: '1000000',
    tax: null,
    incomeAccount: accountName('5113-05'),
    expenseAccount: accountName('632'),
  });
  for (const side of ['sales', 'purchase'] as const)
    orders[side] = (
      await write(`create_draft_${side}_order`, {
        party: 'An Binh',
        date: '2026-03-02',
        items: [
          {
            item: 'Desk',
            quantity: 1,
            rate: '1000000',
            tax: TAXES[side],
          },
        ],
      })
    ).name;
});

for (const side of ['sales', 'purchase'] as const) {
  const schemaName = side === 'sales' ? 'SalesOrder' : 'PurchaseOrder';
  test(`316: a ${side} order shows its own status`, async (t) => {
    const name = orders[side];
    for (const status of ['draft', 'confirmed', 'closed', 'cancelled']) {
      await fyo.db.update(schemaName, { name, status });
      t.deepEqual(await usedBy(side), [{ schemaName, name, status }], status);
    }
    await fyo.db.update(schemaName, { name, status: 'confirmed' });
  });
}

test('316: the page lists every tax', async (t) => {
  const { status, payload } = (await handleViewRequest(
    {
      method: 'GET',
      route: 'tax-templates' as Any,
      params: {},
      query: {},
      headers: { authorization: `Bearer ${TOKEN}` },
    },
    { getFyo: () => fyo }
  )) as Any;
  t.equal(status, 200, 'it answers');
  const named = payload.taxTemplates.templates
    .filter((x: Any) => x.usedBy.length)
    .map((x: Any) => x.name);
  t.deepEqual(named.sort(), Object.values(TAXES).sort());
});

test('316: a change to a tax an order names is refused as in use', async (t) => {
  const change = (rate: string) =>
    write('update_tax_template', {
      template: TAXES.sales,
      details: [{ account: '33311', rate }],
    });
  const e = await refusal(() => change('8'));
  t.equal(e?.details?.taxCode, 'TAX_TEMPLATE_IN_USE', 'in use');
  t.match(String(e?.message), /1 document line\(s\) \(1 order\(s\)\)\./);
  t.equal((await change('10')).changed, false, 'the same rows change nothing');
  const taken = await refusal(() =>
    write('create_tax_template', {
      name: TAXES.sales,
      details: [{ account: '33311', rate: '8' }],
    })
  );
  t.equal(taken?.details?.taxCode, 'TAX_TEMPLATE_EXISTS', 'the name is taken');
});

test('316: cleanup', (t) => {
  delete process.env.PACIOLI_APPROVER_TOKEN;
  t.end();
});

closeTestFyo(fyo, __filename);
