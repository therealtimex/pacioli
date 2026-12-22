/**
 * Issue 258: a company outside Vietnam with a tax of the same name sees
 * nothing new: no refusal, no note, no status, no row in Settings, and its
 * owner can't record an extension. Synthetic company (shared rule 9).
 */
import test from 'tape';
import { closeTestFyo, getTestFyo, setupTestFyo } from 'tests/helpers';
import { invokeAgentTool } from '../invoke';
import { setVatCutExtensions } from '../vatCutExtension';
import { vatCutSettings, vatCutStatus } from '../vatCutStatus';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const fyo = getTestFyo();
setupTestFyo(fyo, __filename);

let seq = 0;
const write = async (tool: string, input: Record<string, unknown>) =>
  (
    await invokeAgentTool(fyo, tool, {
      idempotencyKey: `vat-cut-abroad-258-${++seq}`,
      agentId: 'agent',
      reason: 'a sample',
      ...input,
    })
  ).result as Any;

test('outside Vietnam nothing changes', async (t) => {
  const accounts = (await fyo.db.getAllRaw('Account', {
    fields: ['name', 'rootType', 'accountType'],
    filters: { isGroup: false },
  })) as {
    name: string;
    rootType: string;
    accountType: string | null;
  }[];
  const of = (root: string) =>
    (
      accounts.find(
        (a) =>
          a.rootType === root &&
          [null, '', 'Tax', 'Income Account'].includes(a.accountType)
      ) ?? accounts.find((a) => a.rootType === root)!
    ).name;
  await fyo.doc
    .getNewDoc('Tax', {
      name: 'VAT-8-OUT',
      details: [{ account: of('Liability'), rate: 8 }],
    })
    .sync();
  await write('create_party', { name: 'Sample Customer', role: 'Customer' });
  await write('create_item', {
    name: 'Sample Table',
    for: 'Sales',
    itemType: 'Service',
    incomeAccount: of('Income'),
    expenseAccount: of('Expense'),
    rate: '100.00',
    tax: 'VAT-8-OUT',
  });
  const out = await write('create_draft_sales_invoice', {
    party: 'Sample Customer',
    date: '2027-01-05',
    items: [
      { item: 'Sample Table', quantity: 1, rate: '100.00', tax: 'VAT-8-OUT' },
    ],
  });
  t.deepEqual([out.grandTotal, 'vatCut' in out], ['108.00', false], 'drafted');
  t.equal(await vatCutStatus(fyo), null, 'no status');
  t.deepEqual(await vatCutSettings(fyo), {}, 'no row in Settings');
  const refused = await setVatCutExtensions(fyo, { cuts: [] }, {
    approverId: 'Owner',
    approverKind: 'human',
    reason: 'x',
  } as Any).catch((e: Any) => e);
  t.equal(refused.code, 'BUSINESS_RULE_VIOLATION');
  const ctx = (await invokeAgentTool(fyo, 'get_company_context', {}))
    .result as Any;
  t.notOk('vatCut' in ctx, 'nor in the context');
  t.end();
});

closeTestFyo(fyo, __filename);
