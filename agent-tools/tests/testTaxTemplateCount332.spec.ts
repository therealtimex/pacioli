import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { invokeAgentTool } from '../invoke';
import { handleViewRequest } from '../viewHttp';
import { accountName, setupVnTestFyo } from './vnFixture';

/**
 * Issue 332: how many documents use a tax template stopped at 50, and it was
 * always said to be used on a posted document. Names and amounts are made up.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const TOKEN = 'test-approver-token-tax-count-332';
const fyo = getTestFyo();
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026 });

const TAX = 'Sold 332';
let seq = 0;
const read = async (tool: string, input: Record<string, unknown> = {}) =>
  (await invokeAgentTool(fyo, tool, input)).result as Any;
const write = (tool: string, input: Record<string, unknown>) =>
  read(tool, {
    idempotencyKey: `tax332-${++seq}-abcdefgh`,
    agentId: 'agent-1',
    reason: 'test',
    ...input,
  });
const template = async () =>
  (await read('get_tax_templates', { name: TAX })).templates[0];
const ITEMS = ['Desk', 'Chair'];
const draft = async (tool: string, lines = 1): Promise<string> =>
  (
    await write(tool, {
      party: 'An Binh',
      date: '2026-03-02',
      items: ITEMS.slice(0, lines).map((item) => ({
        item,
        quantity: 1,
        rate: '1000000',
        tax: TAX,
      })),
    })
  ).name;
/** Posted or cancelled as the app does it, so that the books stay sound. */
const stage = async (schemaName: string, name: string, cancel = false) => {
  const doc = await fyo.doc.getDoc(schemaName, name);
  await (cancel ? doc.cancel() : doc.submit());
};
const why = async () => {
  const { frozen, frozenBy } = await template();
  return [frozen, frozenBy];
};

test('332: a tax no document names', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  await write('create_party', { name: 'An Binh', role: 'Customer' });
  const made = await write('create_tax_template', {
    name: TAX,
    details: [{ account: '33311', rate: '10' }],
  });
  t.deepEqual(
    [made.documentCount, made.frozen, made.frozenBy],
    [0, false, null],
    'none, and not frozen'
  );
  for (const name of ITEMS)
    await write('create_item', {
      name,
      itemType: 'Service',
      for: 'Both',
      rate: '1000000',
      tax: null,
      incomeAccount: accountName('5113-05'),
      expenseAccount: accountName('632'),
    });
});

let invoice = '';
let order = '';
let last = '';
test('332: the reason is the strongest document that names it', async (t) => {
  const quote = await draft('create_draft_quote');
  t.deepEqual(await why(), [true, 'document'], 'a draft quote');
  await stage('SalesQuote', quote);
  t.deepEqual(await why(), [true, 'document'], 'a quote posts nothing');
  invoice = await draft('create_draft_sales_invoice', 2);
  t.deepEqual(await why(), [true, 'document'], 'a draft invoice');
  order = await draft('create_draft_sales_order');
  t.deepEqual(await why(), [true, 'document'], 'a draft order');
  const at = async (status: string) => {
    await fyo.db.update('SalesOrder', { name: order, status });
    return (await why())[1];
  };
  t.equal(await at('closed'), 'document', 'a closed order');
  t.equal(await at('cancelled'), 'document', 'a cancelled order');
  t.equal(await at('confirmed'), 'order', 'a confirmed order');
  await stage('SalesInvoice', invoice);
  t.deepEqual(await why(), [true, 'posted'], 'a posted invoice, before it');
  await stage('SalesInvoice', invoice, true);
  t.deepEqual(await why(), [true, 'order'], 'cancelled: the order again');
});

test('332: 54 documents: all counted, 50 listed, the reason from any of them', async (t) => {
  for (let i = 0; i < 50; i++) await draft('create_draft_sales_invoice');
  last = await draft('create_draft_sales_invoice');
  await stage('SalesInvoice', last);
  const all = await template();
  t.deepEqual(
    [all.documentCount, all.lineCount, all.usedBy.length],
    [54, 55, 50],
    'the documents, their lines, and those listed'
  );
  t.equal(
    new Set(all.usedBy.map((u: Any) => `${u.schemaName}/${u.name}`)).size,
    50,
    'each once'
  );
  t.notOk(
    all.usedBy.some((u: Any) => u.status === 'posted'),
    'the posted one is not among those listed'
  );
  t.equal(all.frozenBy, 'posted', 'and is the reason all the same');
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
  const shown = payload.taxTemplates.templates.find((x: Any) => x.name === TAX);
  t.deepEqual(
    [status, shown.documentCount, shown.frozenBy],
    [200, 54, 'posted'],
    'the page reads the same'
  );
});

test('332: the refusal says there are more only when there are', async (t) => {
  const refusal = async () => {
    try {
      await write('update_tax_template', {
        template: TAX,
        details: [{ account: '33311', rate: '8' }],
      });
    } catch (error) {
      return String((error as Any).message);
    }
    return '';
  };
  t.match(await refusal(), /55 document line\(s\).*, and more\)/, '50 of 54');
  const lines = (await fyo.db.getAllRaw('SalesInvoiceItem', {
    fields: ['name', 'parent'],
    filters: { tax: TAX },
  })) as { name: string; parent: string }[];
  const drafts = lines.filter((l) => ![invoice, last].includes(l.parent));
  for (const { name } of drafts.slice(0, 4))
    await fyo.db.update('SalesInvoiceItem', { name, tax: null } as Any);
  const now = await template();
  t.deepEqual([now.documentCount, now.usedBy.length], [50, 50], 'exactly 50');
  t.notOk(/and more/.test(await refusal()), 'all 50 are named');
});

test('332: the reason is found behind the first 500 documents', async (t) => {
  const other = 'Sold 332 b';
  await write('create_tax_template', {
    name: other,
    details: [{ account: '33311', rate: '10' }],
  });
  const [line] = await fyo.db.getAllRaw('SalesInvoiceItem', {
    fields: ['*'],
    filters: { parent: last },
  });
  const add = (name: string, parent: string, more = {}) =>
    fyo.db.insert('SalesInvoiceItem', {
      ...line,
      ...more,
      name,
      parent,
      tax: other,
    });
  const found = async () =>
    (await read('get_tax_templates', { name: other })).templates[0];
  await add('order-332', order, { parentSchemaName: 'SalesOrder' });
  // Lines of documents that are gone: quick to make, and before the posted one.
  const gone = Array.from({ length: 500 }, (_, i) => `gone-332-${i}`);
  for (const name of gone) await add(name, name);
  const before = await found();
  t.deepEqual(
    [before.documentCount, before.usedBy[0].status, before.frozenBy],
    [501, 'confirmed', 'order'],
    'the order is the reason, though none of the last ones is one'
  );
  await add('posted-332', last);
  const after = await found();
  t.deepEqual(
    [after.documentCount, after.frozenBy],
    [502, 'posted'],
    'the 502nd is the posted one'
  );
  for (const name of ['order-332', ...gone, 'posted-332'])
    await fyo.db.delete('SalesInvoiceItem', name);
  t.end();
});

test('332: cleanup', (t) => {
  delete process.env.PACIOLI_APPROVER_TOKEN;
  t.end();
});

closeTestFyo(fyo, __filename);
