/**
 * #13 leads (agent-tools/tools/leads.ts): create and update a lead, and
 * convert it to a customer party that keeps the link (Party.fromLead), with
 * the core marking the lead Converted. Synthetic company (the test fixture).
 */
import test from 'tape';
import { closeTestFyo, getTestFyo, setupTestFyo } from 'tests/helpers';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { handleViewRequest } from '../viewHttp';

const APPROVER_TOKEN = 'test-approver-token-leads-0123456789';

const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupTestFyo(fyo, __filename);

test('setup: approver token for this file', (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  t.end();
});

const who = { agentId: 'lead-agent', reason: 'leads test' };
let seq = 0;
const k = (label: string) => `lead-${label}-${++seq}`;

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
    await invokeAgentTool(fyo, tool, {
      idempotencyKey: k('bad'),
      ...who,
      ...input,
    });
  } catch (err) {
    if (err instanceof AgentToolError) return err;
    throw err;
  }
  throw new Error(`${tool} unexpectedly succeeded`);
}

const write = (tool: string, input: Record<string, unknown>) =>
  run(tool, { idempotencyKey: k(tool), ...who, ...input });

const fields = (err: Any) =>
  ((err.details?.issues ?? []) as { field: string }[]).map((i) => i.field);

test('create_lead', async (t) => {
  const lead = await write('create_lead', {
    name: 'Harbor Bakery',
    email: 'orders@harbor-bakery.example',
    mobile: '+1 555 0100',
  });
  t.deepEqual(
    lead,
    {
      schemaName: 'Lead',
      name: 'Harbor Bakery',
      status: 'Open',
      email: 'orders@harbor-bakery.example',
      mobile: '+1 555 0100',
      address: null,
      customer: null,
    },
    'an open lead, no customer yet'
  );
  await write('create_lead', { name: 'Summit Gym', status: 'Interested' });
  await write('create_lead', { name: 'Quiet Cafe', status: 'DonotContact' });

  t.equal(
    (await fails('create_lead', { name: 'Harbor Bakery' })).code,
    'CONFLICT',
    'a lead of that name exists'
  );
  await write('create_party', { name: 'Existing Customer', role: 'Customer' });
  const party = await fails('create_lead', { name: 'Existing Customer' });
  t.equal(party.code, 'CONFLICT', 'a party of that name exists');

  const bad = await fails('create_lead', {
    name: 'Bad Contact',
    email: 'not-an-email',
    mobile: 'n/a',
  });
  t.deepEqual(
    fields(bad),
    ['email', 'mobile'],
    'the core email and phone rules'
  );
  t.notOk(await fyo.db.exists('Lead', 'Bad Contact'), 'nothing saved');
});

test('update_lead: status and contacts, before and after', async (t) => {
  const out = await write('update_lead', {
    name: 'Harbor Bakery',
    status: 'Opportunity',
    mobile: null,
  });
  t.deepEqual(
    [out.before.status, out.status, out.before.mobile, out.mobile, out.email],
    [
      'Open',
      'Opportunity',
      '+1 555 0100',
      null,
      'orders@harbor-bakery.example',
    ],
    'status set, mobile cleared, email kept'
  );
  const converted = await fails('update_lead', {
    name: 'Harbor Bakery',
    status: 'Converted',
  });
  t.equal(converted.code, 'VALIDATION_ERROR', 'Converted is not set by hand');
});

test('convert_lead_to_customer keeps the link', async (t) => {
  // An address on the lead, as the core keeps it (a linked Address).
  const address = fyo.doc.getNewDoc('Address', {
    addressLine1: '12 Pier Road',
    city: 'Portside',
    country: 'India',
  });
  await address.sync();
  const leadDoc = await fyo.doc.getDoc('Lead', 'Harbor Bakery');
  await leadDoc.setAndSync('address', address.name as string);

  const input = {
    idempotencyKey: 'lead-convert-harbor',
    ...who,
    lead: 'Harbor Bakery',
  };
  const out = await run('convert_lead_to_customer', input);
  t.deepEqual(
    [
      out.customer.name,
      out.customer.role,
      out.customer.fromLead,
      out.customer.email,
      out.customer.address,
    ],
    [
      'Harbor Bakery',
      'Customer',
      'Harbor Bakery',
      'orders@harbor-bakery.example',
      address.name,
    ],
    'a customer from the lead: name, role, link, email, address'
  );
  t.equal(
    out.customer.defaultAccount,
    'Debtors',
    'the core default receivable'
  );
  t.equal(out.lead.status, 'Converted', 'the core marked the lead Converted');
  const meta = (await fyo.db.get('Party', 'Harbor Bakery', ['created'])) as Any;
  const leadMeta = (await fyo.db.get('Lead', 'Harbor Bakery', [
    'created',
  ])) as Any;
  t.ok(
    new Date(meta.created).getTime() > new Date(leadMeta.created).getTime(),
    "the customer has its own created time, not the lead's"
  );
  t.equal(
    out.lead.customer,
    'Harbor Bakery',
    'and the lead names its customer'
  );

  const again = await run('convert_lead_to_customer', input);
  t.equal(
    again.customer.name,
    'Harbor Bakery',
    'the same key returns the same customer'
  );
  const twice = await fails('convert_lead_to_customer', {
    lead: 'Harbor Bakery',
  });
  t.equal(twice.code, 'CONFLICT', 'converting again is refused');
  t.equal(twice.details.customer, 'Harbor Bakery', 'naming the customer');
  const change = await fails('update_lead', {
    name: 'Harbor Bakery',
    status: 'Open',
  });
  t.equal(change.code, 'CONFLICT', 'a converted lead cannot be changed');

  const both = await write('convert_lead_to_customer', {
    lead: 'Summit Gym',
    role: 'Both',
  });
  t.equal(both.customer.role, 'Both', 'role Both');
  t.equal(both.customer.phone, null, 'no mobile, no phone');
});

test('the customer is an ordinary customer', async (t) => {
  await write('create_item', {
    name: 'Catering',
    for: 'Sales',
    itemType: 'Service',
    incomeAccount: 'Service',
    expenseAccount: 'Cost of Goods Sold',
    tax: null,
  });
  const draft = await write('create_draft_sales_invoice', {
    party: 'Harbor Bakery',
    date: '2026-10-05',
    items: [{ item: 'Catering', quantity: 1, rate: '250.00', tax: null }],
  });
  t.equal(draft.party, 'Harbor Bakery', 'a draft invoice for it');
  t.equal(draft.status, 'Draft', 'a draft');
});

test('list_leads and the views', async (t) => {
  const all = await run('list_leads', {});
  t.deepEqual(
    all.leads.map((l: Any) => [l.name, l.status, l.customer]),
    [
      ['Harbor Bakery', 'Converted', 'Harbor Bakery'],
      ['Quiet Cafe', 'DonotContact', null],
      ['Summit Gym', 'Converted', 'Summit Gym'],
    ],
    'by name, with status and customer'
  );
  const open = await run('list_leads', { status: 'DonotContact' });
  t.deepEqual(
    open.leads.map((l: Any) => l.name),
    ['Quiet Cafe'],
    'status filter'
  );

  const view = (route: Any, query = {}, params = {}) =>
    handleViewRequest(
      {
        method: 'GET',
        route,
        query,
        params,
        headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
      },
      { getFyo: () => fyo }
    ) as Promise<{ status: number; payload: Any }>;
  const list = await view('leads', { status: 'Converted' });
  t.equal(list.status, 200, '/api/view/leads');
  t.equal(list.payload.leads.count, 2, 'the converted ones');
  const one = await view('lead', {}, { name: 'Quiet Cafe' });
  t.equal(one.payload.lead.status, 'DonotContact', '/api/view/leads/:name');
  t.equal((await view('lead', {}, { name: 'Nobody' })).status, 404, '404');
});

closeTestFyo(fyo, __filename);
