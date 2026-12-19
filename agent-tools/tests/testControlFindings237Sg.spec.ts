/**
 * Issue 237 round 1, Singapore: DUPLICATE_BILL by the Peppol document
 * (supplierDocumentUuid, any letter case), found from either bill even
 * when the two are under different supplier records; the supplier's bill
 * number still keys a bill there (Singapore has no e-invoice key).
 *
 * Synthetic SGD company. All names and figures are made up (rule 9).
 */
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo, getTestSetupWizardOptions } from 'tests/helpers';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
let seq = 0;
const write = async (tool: string, input: Record<string, unknown>) =>
  (
    await invokeAgentTool(fyo, tool, {
      idempotencyKey: `t237sg-${tool}-${++seq}`,
      agentId: 't237sg-agent',
      reason: '237 test',
      ...input,
    })
  ).result as Any;
const bill = (party: string, date: string, rate: string, extra = {}) =>
  write('create_draft_purchase_invoice', {
    party,
    date,
    items: [{ item: 'SG Service', quantity: 1, rate, tax: null }],
    ...extra,
  });
const UUID = '0f8a1c2e-1234-4234-8234-123456789abc';

test('setup: a Singapore company, two suppliers, a service', async (t) => {
  await setupInstance(
    ':memory:',
    {
      ...getTestSetupWizardOptions(),
      country: 'Singapore',
      currency: 'SGD',
      companyName: 'Synthetic Controls Pte Ltd',
      fiscalYearStart: '2026-01-01',
      fiscalYearEnd: '2026-12-31',
      chartOfAccounts: 'Singapore - Chart of Accounts',
    },
    fyo
  );
  for (const name of ['SG Supplier', 'SG Supplier Two'])
    await write('create_party', { name, role: 'Supplier' });
  await write('create_item', {
    name: 'SG Service',
    for: 'Both',
    itemType: 'Service',
    incomeAccount: 'Sales Income',
    expenseAccount: 'Legal and Professional Fees',
    tax: null,
  });
  t.pass('ready');
});

test('the same Peppol document under another supplier record: exact, found from the new bill', async (t) => {
  const first = await bill('SG Supplier', '2026-03-02', '100.00', {
    receivedByPeppol: true,
    supplierDocumentUuid: UUID,
  });
  t.notOk('controlFindings' in first, 'the first: no key');
  const second = await bill('SG Supplier Two', '2026-04-20', '250.00', {
    receivedByPeppol: true,
    supplierDocumentUuid: UUID.toUpperCase(),
  });
  t.deepEqual(
    second.controlFindings?.map((f: Any) => [
      f.strength,
      f.others,
      f.matchedBy,
    ]),
    [['exact', [first.name], ['peppol']]],
    'exact by the Peppol document (any case), another party, total and month'
  );
  t.end();
});

test('the supplier’s bill number keys a bill in Singapore', async (t) => {
  const one = await bill('SG Supplier', '2026-05-04', '40.00', {
    supplierReference: 'A01',
  });
  const two = await bill('SG Supplier', '2026-05-28', '41.00', {
    supplierReference: 'a-1',
  });
  t.deepEqual(
    two.controlFindings?.map((f: Any) => [f.strength, f.others, f.matchedBy]),
    [['exact', [one.name], ['billNumber']]],
    '"A01" and "a-1": the same number'
  );
  t.end();
});

test('teardown', async (t) => {
  await fyo.close();
  t.end();
});
