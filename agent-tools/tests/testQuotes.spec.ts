/**
 * #12 sales quotes (agent-tools/tools/quotes.ts): a quote is drafted and
 * revised, never posts, and converts to a draft sales invoice that links
 * back to it. The invoice posts only through an approval. Synthetic company
 * (the test fixture, India: GST templates).
 */
import { Money } from 'pesa';
import test from 'tape';
import { closeTestFyo, getTestFyo, setupTestFyo } from 'tests/helpers';
import { handleApprovalsRequest } from '../approverHttp';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { ViewRoute, handleViewRequest } from '../viewHttp';

const APPROVER_TOKEN = 'test-approver-token-quotes-0123456789';

const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupTestFyo(fyo, __filename);

test('setup: approver token for this file', (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  t.end();
});

const who = { agentId: 'quote-agent', reason: 'quotes test' };
let seq = 0;
const k = (label: string) => `quote-${label}-${++seq}`;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

async function run(tool: string, input: Record<string, unknown>): Promise<Any> {
  return (await invokeAgentTool(fyo, tool, input)).result;
}

async function fails(
  tool: string,
  input: Record<string, unknown>
): Promise<Any> {
  try {
    await invokeAgentTool(fyo, tool, input);
  } catch (err) {
    if (err instanceof AgentToolError) return err;
    throw err;
  }
  throw new Error(`${tool} unexpectedly succeeded`);
}

const write = (tool: string, input: Record<string, unknown>) =>
  run(tool, { idempotencyKey: k(tool), ...who, ...input });

async function decideBatch(id: string) {
  const out = await handleApprovalsRequest(
    {
      method: 'POST',
      id,
      action: 'decide',
      body: {
        decision: 'approve',
        approverId: 'human-1',
        approverKind: 'human',
        reason: 'checked the invoice against the accepted quote',
      },
      headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
    },
    { getFyo: () => fyo }
  );
  if (out.status !== 200) throw new Error(JSON.stringify(out.payload));
}

async function view(
  route: ViewRoute,
  query: Record<string, string> = {},
  params: Record<string, string> = {},
  token: string | null = APPROVER_TOKEN
) {
  return handleViewRequest(
    {
      method: 'GET',
      route,
      query,
      params,
      headers: token ? { authorization: `Bearer ${token}` } : {},
    },
    { getFyo: () => fyo }
  ) as Promise<{ status: number; payload: Any }>;
}

const ledgerRows = async (referenceType: string) =>
  (
    (await fyo.db.getAllRaw('AccountingLedgerEntry', {
      fields: ['name'],
      filters: { referenceType },
    })) as unknown[]
  ).length;

const lines = [
  {
    item: 'Design Hour',
    quantity: 10,
    rate: '1500.00',
    tax: 'GST-18',
    description: 'Logo and brand guide',
  },
  { item: 'Print Run', quantity: 2, rate: '2500.00', tax: null },
];

test('masters: a customer, a supplier, sales items and a purchase item', async (t) => {
  await write('create_party', { name: 'Quote Customer', role: 'Customer' });
  await write('create_party', { name: 'Quote Supplier', role: 'Supplier' });
  await write('create_item', {
    name: 'Design Hour',
    for: 'Sales',
    itemType: 'Service',
    incomeAccount: 'Service',
    expenseAccount: 'Cost of Goods Sold',
    tax: 'GST-18',
    rate: '1000.00',
  });
  await write('create_item', {
    name: 'Print Run',
    for: 'Sales',
    itemType: 'Service',
    incomeAccount: 'Service',
    expenseAccount: 'Cost of Goods Sold',
    tax: null,
    rate: '9999.00',
  });
  await write('create_item', {
    name: 'Office Paper',
    for: 'Purchases',
    itemType: 'Product',
    incomeAccount: 'Service',
    expenseAccount: 'Cost of Goods Sold',
    tax: null,
    rate: '10.00',
  });
  t.pass('created');
});

let quote = '';

test('create_draft_quote: the stated rates and taxes, no ledger rows', async (t) => {
  const before = await ledgerRows('SalesQuote');
  const q = await write('create_draft_quote', {
    party: 'Quote Customer',
    date: '2026-10-05',
    items: lines,
    terms: 'Valid for 30 days',
  });
  quote = q.name;
  t.ok(/^SQUOT-/.test(q.name), `named from the quote series: ${q.name}`);
  t.equal(q.status, 'Draft', 'a draft');
  t.equal(q.postsToLedger, false, 'postsToLedger false');
  t.deepEqual(
    q.items.map((l: Any) => [l.item, l.quantity, l.rate, l.amount, l.tax]),
    [
      ['Design Hour', 10, '1500.00', '15000.00', 'GST-18'],
      ['Print Run', 2, '2500.00', '5000.00', null],
    ],
    'lines as stated, not the item master prices'
  );
  t.equal(q.items[0].description, 'Logo and brand guide', 'description kept');
  t.equal(q.netTotal, '20000.00', 'net total');
  t.equal(q.grandTotal, '22700.00', 'grand total with 18% on the design line');
  t.equal(q.terms, 'Valid for 30 days', 'terms');
  t.deepEqual(q.invoices, [], 'no invoices yet');
  t.equal(await ledgerRows('SalesQuote'), before, 'no ledger rows');

  const again = await run('create_draft_quote', {
    idempotencyKey: 'quote-fixed-key-1',
    ...who,
    party: 'Quote Customer',
    date: '2026-10-06',
    items: [lines[1]],
  });
  const repeat = await run('create_draft_quote', {
    idempotencyKey: 'quote-fixed-key-1',
    ...who,
    party: 'Quote Customer',
    date: '2026-10-06',
    items: [lines[1]],
  });
  t.equal(repeat.name, again.name, 'the same key returns the same quote');
});

test('create_draft_quote: the sales invoice rules', async (t) => {
  const supplier = await fails('create_draft_quote', {
    idempotencyKey: k('bad'),
    ...who,
    party: 'Quote Supplier',
    date: '2026-10-05',
    items: [lines[1]],
  });
  t.equal(supplier.code, 'VALIDATION_ERROR', 'a supplier is refused');
  t.ok(
    JSON.stringify(supplier.details).includes('party'),
    'naming the party field'
  );

  const bought = await fails('create_draft_quote', {
    idempotencyKey: k('bad'),
    ...who,
    party: 'Quote Customer',
    date: '2026-10-05',
    items: [{ item: 'Office Paper', quantity: 1, rate: '10.00', tax: null }],
  });
  t.equal(bought.code, 'VALIDATION_ERROR', 'a purchase-only item is refused');

  const silentTax = await fails('create_draft_quote', {
    idempotencyKey: k('bad'),
    ...who,
    party: 'Quote Customer',
    date: '2026-10-05',
    items: [{ ...lines[0], tax: null }],
  });
  t.equal(
    silentTax.code,
    'VALIDATION_ERROR',
    'null tax on an item with a default template is refused'
  );

  const noRate = await fails('create_draft_quote', {
    idempotencyKey: k('bad'),
    ...who,
    party: 'Quote Customer',
    date: '2026-10-05',
    items: [{ item: 'Print Run', quantity: 1, tax: null }],
  });
  t.equal(noRate.code, 'VALIDATION_ERROR', 'a line without a rate is refused');

  const noSubmit = await fails('submit_document', {
    idempotencyKey: k('bad'),
    ...who,
    schemaName: 'SalesQuote',
    name: quote,
  });
  t.equal(
    noSubmit.code,
    'VALIDATION_ERROR',
    'submit_document does not take a quote: a quote never posts'
  );
});

test('update_draft_quote: replaces the lines', async (t) => {
  const q = await write('update_draft_quote', {
    name: quote,
    party: 'Quote Customer',
    date: '2026-10-07',
    items: [{ ...lines[0], quantity: 12 }, lines[1]],
    terms: 'Valid for 14 days',
  });
  t.equal(q.date, '2026-10-07', 'date');
  t.equal(q.items[0].quantity, 12, 'quantity');
  t.equal(q.netTotal, '23000.00', 'net total');
  t.equal(q.grandTotal, '26240.00', 'grand total');
  t.equal(q.terms, 'Valid for 14 days', 'terms');
  t.equal(q.status, 'Draft', 'still a draft');
});

let invoice = '';

test('convert_quote_to_invoice: a draft invoice that links back', async (t) => {
  const out = await write('convert_quote_to_invoice', {
    quote,
    date: '2026-10-20',
  });
  invoice = out.invoice.name;
  t.equal(out.invoice.schemaName, 'SalesInvoice', 'a sales invoice');
  t.equal(out.invoice.status, 'Draft', 'a draft');
  t.equal(out.invoice.postedToLedger, false, 'posts nothing');
  t.equal(out.invoice.quote, quote, 'links back to the quote');
  t.equal(out.invoice.party, 'Quote Customer', 'the quote customer');
  t.equal(out.invoice.date, '2026-10-20', 'the date given');
  t.deepEqual(
    out.invoice.items.map((l: Any) => [
      l.item,
      l.quantity,
      l.rate,
      l.tax,
      l.description,
    ]),
    [
      ['Design Hour', 12, '1500.00', 'GST-18', 'Logo and brand guide'],
      ['Print Run', 2, '2500.00', null, null],
    ],
    "the quote's lines, rates, taxes and descriptions"
  );
  t.equal(out.invoice.grandTotal, '26240.00', "the quote's grand total");
  t.deepEqual(out.totalsDiffer, [], 'no total differs');
  t.deepEqual(
    out.quote,
    { name: quote, netTotal: '23000.00', grandTotal: '26240.00' },
    "the quote's totals"
  );

  const raw = (await fyo.db.get('SalesInvoice', invoice, ['quote'])) as Any;
  t.equal(raw.quote, quote, 'the link is stored on the invoice');

  const q = await run('get_quote', { name: quote });
  t.deepEqual(
    q.invoices.map((i: Any) => [i.name, i.status, i.grandTotal]),
    [[invoice, 'Draft', '26240.00']],
    'get_quote lists the invoice'
  );
});

test('convert_quote_to_invoice: once, unless allowAnother', async (t) => {
  const twice = await fails('convert_quote_to_invoice', {
    idempotencyKey: k('twice'),
    ...who,
    quote,
    date: '2026-10-21',
  });
  t.equal(twice.code, 'CONFLICT', 'a second conversion is refused');
  t.deepEqual(
    twice.details.invoices.map((i: Any) => i.name),
    [invoice],
    'naming the invoice'
  );

  const input = {
    idempotencyKey: 'quote-convert-another',
    ...who,
    quote,
    date: '2026-10-22',
    allowAnother: true,
  };
  const another = await run('convert_quote_to_invoice', input);
  t.notEqual(another.invoice.name, invoice, 'allowAnother makes another');
  const repeat = await run('convert_quote_to_invoice', input);
  t.equal(
    repeat.invoice.name,
    another.invoice.name,
    'the same key returns the same invoice'
  );
  const q = await run('get_quote', { name: quote });
  t.equal(q.invoices.length, 2, 'two invoices from the quote');

  // The second one must never post.
  await write('discard_draft', {
    schemaName: 'SalesInvoice',
    name: another.invoice.name,
  });
  t.equal(
    (await run('get_quote', { name: quote })).invoices.length,
    1,
    'discarded: one left'
  );
});

test('the invoice posts only through an approval; the quote never', async (t) => {
  const unapproved = await fails('submit_document', {
    idempotencyKey: k('submit'),
    ...who,
    schemaName: 'SalesInvoice',
    name: invoice,
  });
  t.equal(unapproved.code, 'APPROVAL_REQUIRED', 'no approval, no posting');

  const req = await write('request_batch_approval', {
    documents: [{ schemaName: 'SalesInvoice', name: invoice }],
  });
  await decideBatch(req.batch.id);
  const posted = await write('submit_batch', { batchId: req.batch.id });
  t.equal(posted.posted, 1, 'posted from the approved batch');
  t.ok((await ledgerRows('SalesInvoice')) > 0, 'the invoice has ledger rows');
  t.equal(await ledgerRows('SalesQuote'), 0, 'the quote has none');

  const q = await run('get_quote', { name: quote });
  t.equal(q.invoices[0].status, 'Submitted', 'get_quote shows it posted');
  t.equal(q.status, 'Draft', 'the quote stays a draft');
});

test('convert_quote_to_invoice: totalsDiffer when a tax template changed', async (t) => {
  const tax = fyo.doc.getNewDoc('Tax', {
    name: 'Quote-Test-5',
    details: [{ account: 'CGST', rate: 5 }],
  });
  await tax.sync();
  const q = await write('create_draft_quote', {
    party: 'Quote Customer',
    date: '2026-11-02',
    items: [
      { item: 'Print Run', quantity: 1, rate: '1000.00', tax: 'Quote-Test-5' },
    ],
  });
  t.equal(q.grandTotal, '1050.00', 'quoted with 5%');

  // Since #30 the core refuses new rows on a template a quote line names
  // (TAX_TEMPLATE_IN_USE); totalsDiffer still guards a template changed
  // around the core, so the change is written directly.
  const saved = await fyo.doc.getDoc('Tax', 'Quote-Test-5');
  await (saved.details as Any)[0].set('rate', 7);
  let refusal = '';
  try {
    await saved.sync();
  } catch (e) {
    refusal = (e as Any).code ?? String(e);
  }
  t.equal(refusal, 'TAX_TEMPLATE_IN_USE', 'the core refuses the edit (#30)');
  const [taxRow] = (await fyo.db.getAllRaw('TaxDetail', {
    fields: ['name'],
    filters: { parent: 'Quote-Test-5' },
  })) as Any[];
  await fyo.db.update('TaxDetail', { name: taxRow.name, rate: 7 });
  fyo.doc.removeFromCache('Tax', 'Quote-Test-5');

  const out = await write('convert_quote_to_invoice', {
    quote: q.name,
    date: '2026-11-10',
  });
  t.equal(
    out.invoice.grandTotal,
    '1070.00',
    'the invoice uses the template now'
  );
  t.deepEqual(
    out.totalsDiffer,
    [{ field: 'grandTotal', quote: '1050.00', invoice: '1070.00' }],
    'totalsDiffer says so'
  );
  t.equal(out.invoice.status, 'Draft', 'still only a draft');
});

test("a quote's amounts at the minor unit; the invoice agrees", async (t) => {
  const q = await write('create_draft_quote', {
    party: 'Quote Customer',
    date: '2026-11-01',
    items: [
      { item: 'Design Hour', quantity: 1, rate: '333.33', tax: 'GST-18' },
    ],
  });
  const stored = (await fyo.db.get('SalesQuote', q.name, [
    'grandTotal',
  ])) as Any;
  t.equal(
    (stored.grandTotal as Money).round(4),
    '393.3294',
    'the core keeps the quote unrounded (18% of 333.33 = 59.9994)'
  );
  t.deepEqual(
    [q.netTotal, q.taxes.map((x: Any) => x.amount), q.grandTotal],
    ['333.33', ['30.00', '30.00'], '393.33'],
    'shown at the minor unit'
  );
  const out = await write('convert_quote_to_invoice', {
    quote: q.name,
    date: '2026-11-03',
  });
  t.equal(out.invoice.grandTotal, '393.33', 'the invoice rounds its taxes');
  t.deepEqual(out.totalsDiffer, [], 'so no total differs');
  await write('discard_draft', {
    schemaName: 'SalesInvoice',
    name: out.invoice.name,
  });
});

test('list_quotes: newest first, filters', async (t) => {
  const all = await run('list_quotes', {});
  t.equal(all.count, 4, 'four quotes');
  t.deepEqual(
    all.quotes.map((q: Any) => q.date),
    ['2026-11-02', '2026-11-01', '2026-10-07', '2026-10-06'],
    'newest first'
  );
  const invoiced = await run('list_quotes', { invoiced: true });
  t.deepEqual(
    invoiced.quotes.map((q: Any) => q.name).sort(),
    [quote, all.quotes[0].name].sort(),
    'invoiced: true'
  );
  const open = await run('list_quotes', { invoiced: false });
  t.deepEqual(
    open.quotes.length,
    2,
    'invoiced: false (one invoice was discarded)'
  );
  const one = await run('list_quotes', { limit: 1 });
  t.equal(one.quotes.length, 1, 'limit');
  t.equal(one.truncated, true, 'truncated');
  const none = await run('list_quotes', { party: 'Nobody' });
  t.equal(none.count, 0, 'party filter');
});

test('/api/view/quotes and /api/view/quotes/:name (approver token only)', async (t) => {
  const list = await view('quotes', { invoiced: 'true' });
  t.equal(list.status, 200, 'list 200');
  t.equal(list.payload.quotes.count, 2, 'the invoiced quotes');
  const one = await view('quote', {}, { name: quote });
  t.equal(one.status, 200, 'one 200');
  t.equal(one.payload.quote.name, quote, 'the quote');
  t.equal(one.payload.quote.invoices.length, 1, 'with its invoice');
  t.equal((await view('quotes', {}, {}, null)).status, 401, 'no token: 401');
  t.equal(
    (await view('quote', {}, { name: 'SQUOT-9999' })).status,
    404,
    'unknown quote: 404'
  );
  t.equal(
    (await view('quotes', { invoiced: 'maybe' })).status,
    400,
    'a bad filter: 400'
  );
});

closeTestFyo(fyo, __filename);
