/**
 * Sweep 12-19: words the agent reads, item 17.
 * - SG_GST_NOT_REGISTERED (sg SG9b S4-a): TXCA and TXRC-TS are for a
 *   GST-registered business that accounts for the GST itself, not codes
 *   that "charge GST"; SR keeps its words.
 * - A negative rate on an invoice line: "cannot be less than zero".
 * - A line without a tax whose item has a default one (PUX SG9b S4-3): the
 *   issue carries ITEM_DEFAULT_TAX with the item and the template, so the
 *   page says it in its own words, not the agent's "pass tax: …".
 */
import test from 'tape';
import { closeTestFyo, getTestFyo, setupTestFyo } from 'tests/helpers';
import { notRegisteredWords } from 'models/baseModels/Invoice/singaporeInvoice';
import { ModelNameEnum } from 'models/types';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';

const fyo = getTestFyo();
setupTestFyo(fyo, __filename);

test('SG_GST_NOT_REGISTERED: the two-sided codes account for GST; SR charges it', (t) => {
  for (const code of ['TXCA', 'TXRC-TS'] as const) {
    const w = notRegisteredWords(code);
    t.ok(
      w.startsWith(`${code} is for a GST-registered business`) &&
        !w.includes('charges GST'),
      `${code}: ${w}`
    );
  }
  t.ok(
    notRegisteredWords('SR').startsWith(
      'SR charges GST, and this company has no GST registration number'
    ),
    'SR as before'
  );
  t.end();
});

test('a negative rate: cannot be less than zero', async (t) => {
  const doc = fyo.doc.getNewDoc(ModelNameEnum.SalesInvoice);
  await doc.append('items', {});
  const row = (
    doc.items as unknown as {
      set: (k: string, v: unknown) => Promise<unknown>;
    }[]
  )[0];
  let message = '';
  try {
    await row.set('rate', fyo.pesa(-1));
  } catch (e) {
    message = (e as Error).message;
  }
  t.match(message, /cannot be less than zero\.$/, message);
  t.end();
});

test('a line without a tax whose item has one: ITEM_DEFAULT_TAX with its facts (worded by ui/tests/testSweepUiWords1219)', async (t) => {
  const who = { agentId: 'sweep-1219', reason: 'sweep 12-19 test' };
  await invokeAgentTool(fyo, 'create_party', {
    idempotencyKey: 'sw1219-party',
    ...who,
    name: 'Sweep Supplier',
    role: 'Supplier',
  });
  await invokeAgentTool(fyo, 'create_item', {
    idempotencyKey: 'sw1219-item',
    ...who,
    name: 'Sweep Widget',
    for: 'Both',
    itemType: 'Product',
    incomeAccount: 'Sales',
    expenseAccount: 'Cost of Goods Sold',
    tax: 'GST-18',
    rate: '500.00',
  });
  let err: AgentToolError | null = null;
  try {
    await invokeAgentTool(fyo, 'create_draft_purchase_invoice', {
      idempotencyKey: 'sw1219-pinv',
      ...who,
      party: 'Sweep Supplier',
      date: '2026-10-09',
      items: [{ item: 'Sweep Widget', quantity: 1, rate: '200.00', tax: null }],
    });
  } catch (e) {
    if (e instanceof AgentToolError) err = e;
    else throw e;
  }
  const issue = (
    err?.details as { issues?: Record<string, unknown>[] } | undefined
  )?.issues?.find((i) => i.field === 'items[0].tax');
  t.deepEqual(
    [issue?.code, issue?.params],
    ['ITEM_DEFAULT_TAX', { item: 'Sweep Widget', tax: 'GST-18' }],
    'the code and its facts'
  );
  t.match(
    String(issue?.message),
    /pass tax: "GST-18"/,
    'the agent’s words kept'
  );
  t.end();
});

closeTestFyo(fyo, __filename);
