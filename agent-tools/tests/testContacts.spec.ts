/**
 * Addresses and contacts (#10) on a synthetic Indian company: a party's and
 * the company's email, phone and address; the read tool, the view route, and
 * an invoice's document view showing them. Every change is a recorded
 * configuration change (AuditRecord ContactChanged); nothing touches the
 * ledger.
 */
import test from 'tape';
import { closeTestFyo, getTestFyo, setupTestFyo } from 'tests/helpers';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { handleViewRequest } from '../viewHttp';

const APPROVER_TOKEN = 'test-approver-token-contacts-012345678';
const AGENT_TOKEN = 'test-agent-token-contacts-0123456789ab';

const fyo = getTestFyo();
setupTestFyo(fyo, __filename);

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const who = { agentId: 'contacts-agent', reason: 'contacts test' };
let seq = 0;
const k = (label: string) => `contacts-${label}-${++seq}`;

async function run(tool: string, input: Record<string, unknown>): Promise<Any> {
  return (await invokeAgentTool(fyo, tool, input)).result;
}
async function fails(
  tool: string,
  input: Record<string, unknown>
): Promise<AgentToolError> {
  try {
    await invokeAgentTool(fyo, tool, input);
  } catch (err) {
    if (err instanceof AgentToolError) return err;
    throw err;
  }
  throw new Error(`${tool} unexpectedly succeeded`);
}
const fieldOf = (err: AgentToolError) =>
  (err.details?.field as string | undefined) ??
  (err.details?.issues as { field: string }[] | undefined)?.[0]?.field;

async function audits(targetType: string, targetName: string) {
  return (await fyo.db.getAllRaw('AuditRecord', {
    fields: ['name', 'source', 'kind', 'before', 'after', 'note'],
    filters: { targetType, targetName },
    orderBy: 'created',
    order: 'asc',
  })) as Record<string, string>[];
}

const view = async (query: Record<string, string>) =>
  (await handleViewRequest(
    {
      method: 'GET',
      route: 'contacts',
      query,
      headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
    },
    { getFyo: () => fyo }
  )) as Any;

const BANGALORE = {
  addressLine1: '12 Test Road',
  addressLine2: 'Second Floor',
  city: 'Bengaluru',
  state: 'Karnataka',
  postalCode: '560001',
  country: 'India',
};

test('setup: two synthetic parties and an item', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  process.env.PACIOLI_AGENT_TOOL_TOKEN = AGENT_TOKEN;
  for (const [name, role] of [
    ['Contact Customer', 'Customer'],
    ['Contact Supplier', 'Supplier'],
  ]) {
    const p = await run('create_party', {
      idempotencyKey: k('party'),
      ...who,
      name,
      role,
    });
    t.equal(p.name, name);
  }
  await run('create_item', {
    idempotencyKey: k('item'),
    ...who,
    name: 'Contact Widget',
    for: 'Both',
    itemType: 'Product',
    incomeAccount: 'Sales',
    expenseAccount: 'Cost of Goods Sold',
    tax: null,
  });
});

test('get_contacts: the company as setup left it; a party with none', async (t) => {
  const out = await run('get_contacts', { party: 'Contact Customer' });
  t.equal(out.company.companyName, 'Test Company');
  t.equal(out.company.email, 'test@testmyfantasy.com', 'setup email prints');
  t.equal(out.company.address, null);
  t.deepEqual(out.party, {
    party: 'Contact Customer',
    role: 'Customer',
    email: null,
    phone: null,
    address: null,
  });
  const none = await run('get_contacts', {});
  t.equal(none.party, undefined, 'no party asked, none returned');

  const missing = await fails('get_contacts', { party: 'Nobody Ltd' });
  t.equal(missing.code, 'NOT_FOUND');
  t.equal(fieldOf(missing), 'party');
});

test('set_party_contact: refusals name the field and change nothing', async (t) => {
  const base = { ...who, party: 'Contact Customer' };
  const cases: [string, Record<string, unknown>, string, string][] = [
    [
      'unknown party',
      { party: 'Nobody Ltd', email: 'a@b.co' },
      'NOT_FOUND',
      'party',
    ],
    ['nothing given', {}, 'VALIDATION_ERROR', 'email'],
    ['bad email', { email: 'not-an-email' }, 'VALIDATION_ERROR', 'email'],
    ['bad phone', { phone: 'call me' }, 'VALIDATION_ERROR', 'phone'],
    [
      'country in the wrong case',
      { address: { ...BANGALORE, country: 'india' } },
      'VALIDATION_ERROR',
      'address.country',
    ],
    [
      'unknown country',
      { address: { ...BANGALORE, country: 'Atlantis' } },
      'VALIDATION_ERROR',
      'address.country',
    ],
    [
      'unknown Indian state',
      { address: { ...BANGALORE, state: 'Bangalore' } },
      'VALIDATION_ERROR',
      'address.state',
    ],
    [
      'no city',
      { address: { addressLine1: '1 Road', country: 'India' } },
      'VALIDATION_ERROR',
      'address.city',
    ],
    [
      'unknown address line',
      { address: { ...BANGALORE, street: 'x' } },
      'VALIDATION_ERROR',
      'address.street',
    ],
  ];
  for (const [label, input, code, field] of cases) {
    const err = await fails('set_party_contact', {
      idempotencyKey: k('bad'),
      ...base,
      ...input,
    });
    t.deepEqual([err.code, fieldOf(err)], [code, field], label);
  }
  const wrongCase = await fails('set_party_contact', {
    idempotencyKey: k('bad'),
    ...base,
    address: { ...BANGALORE, country: 'india' },
  });
  t.ok(wrongCase.message.includes('did you mean "India"'), 'suggests the name');

  t.equal((await fyo.db.getAllRaw('Address', { fields: ['name'] })).length, 0);
  t.equal((await audits('Party', 'Contact Customer')).length, 0);
});

let customerAddress = '';

test('set_party_contact: adds email, phone and address; recorded; idempotent', async (t) => {
  const before = (await fyo.db.get('Party', 'Contact Customer')) as Any;
  const key = k('add');
  const input = {
    idempotencyKey: key,
    ...who,
    party: 'Contact Customer',
    email: 'accounts@customer.example',
    phone: '+91 80 1234 5678',
    address: BANGALORE,
  };
  const out = await run('set_party_contact', input);
  t.deepEqual(out.changed, ['email', 'phone', 'address']);
  t.equal(out.email, 'accounts@customer.example');
  t.equal(out.phone, '+91 80 1234 5678');
  customerAddress = out.address.name;
  t.equal(customerAddress, 'Contact Customer address');
  t.deepEqual(
    out.address.lines,
    ['12 Test Road', 'Second Floor', 'Bengaluru 560001', 'Karnataka', 'India'],
    "India's order: city and PIN, then state"
  );
  t.equal(
    out.address.formatted,
    '12 Test Road, Second Floor, Bengaluru 560001, Karnataka, India'
  );
  t.equal(out.address.format, 'in');
  const party = (await fyo.db.get('Party', 'Contact Customer')) as Any;
  t.equal(party.address, customerAddress, 'the party links the address');
  t.equal(party.defaultAccount, before.defaultAccount, 'default account kept');
  const address = (await fyo.db.get('Address', customerAddress)) as Any;
  t.equal(
    address.addressDisplay,
    '12 Test Road, Second Floor, Bengaluru, Karnataka, India, 560001',
    "the core's own addressDisplay (the desktop link label) is still set"
  );

  const records = await audits('Party', 'Contact Customer');
  t.equal(records.length, 1);
  t.equal(records[0].kind, 'ContactChanged');
  t.equal(records[0].source, 'set_party_contact');
  t.equal(records[0].name, out.auditRecord);
  t.equal(
    records[0].note,
    'set_party_contact by contacts-agent: contacts test'
  );
  t.deepEqual(JSON.parse(records[0].before), {
    email: null,
    phone: null,
    address: null,
  });
  t.equal(JSON.parse(records[0].after).address.city, 'Bengaluru');

  const again = await run('set_party_contact', input);
  t.deepEqual(
    [again.changed, again.auditRecord],
    [out.changed, out.auditRecord],
    'the same key returns the same result'
  );
  t.equal((await audits('Party', 'Contact Customer')).length, 1);

  const same = await run('set_party_contact', {
    ...input,
    idempotencyKey: k('same'),
  });
  t.deepEqual(
    [same.changed, same.auditRecord],
    [[], null],
    'same values: no change'
  );
  t.equal((await audits('Party', 'Contact Customer')).length, 1);
});

test('set_party_contact: an address replaces the whole one, in place; fields left out are kept', async (t) => {
  const out = await run('set_party_contact', {
    idempotencyKey: k('move'),
    ...who,
    party: 'Contact Customer',
    address: {
      addressLine1: '7 Other Street',
      city: 'Mumbai',
      state: 'Maharashtra',
      country: 'India',
    },
  });
  t.deepEqual(out.changed, ['address']);
  t.equal(out.address.name, customerAddress, 'its own record, updated');
  t.equal(out.address.addressLine2, null, 'a line left out is cleared');
  t.equal(out.address.postalCode, null);
  t.equal(out.email, 'accounts@customer.example', 'email kept');
  t.equal(out.phone, '+91 80 1234 5678', 'phone kept');
  t.equal((await fyo.db.getAllRaw('Address', { fields: ['name'] })).length, 1);
});

test('set_party_contact: an address shared with another party is not moved', async (t) => {
  // The desktop UI can link one Address from two parties.
  const supplier = await fyo.doc.getDoc('Party', 'Contact Supplier', {
    skipDocumentCache: true,
  });
  await supplier.setAndSync('address', customerAddress);

  const out = await run('set_party_contact', {
    idempotencyKey: k('shared'),
    ...who,
    party: 'Contact Supplier',
    address: {
      addressLine1: '3 Supplier Lane',
      city: 'Pune',
      country: 'India',
    },
  });
  t.equal(out.address.name, 'Contact Supplier address', 'a new record');
  t.equal(out.address.city, 'Pune');
  const customer = await run('get_contacts', { party: 'Contact Customer' });
  t.equal(customer.party.address.name, customerAddress);
  t.equal(customer.party.address.city, 'Mumbai', "the customer's is unchanged");
});

test('set_party_contact: null clears; the Address record stays', async (t) => {
  const out = await run('set_party_contact', {
    idempotencyKey: k('clear'),
    ...who,
    party: 'Contact Supplier',
    phone: '020 5555 0000',
    email: null,
    address: null,
  });
  t.deepEqual(out.changed, ['phone', 'address']);
  t.equal(out.address, null);
  t.equal(out.email, null);
  t.ok(
    await fyo.db.exists('Address', 'Contact Supplier address'),
    'the old record is kept (the history names it)'
  );
  const records = await audits('Party', 'Contact Supplier');
  t.equal(JSON.parse(records[records.length - 1].before).address.city, 'Pune');
});

test('set_party_contact: a failure part-way leaves nothing behind', async (t) => {
  // The audit record is written last; one already holding its name fails the
  // call after the Address and the Party were written.
  const key = k('rollback');
  await fyo.doc
    .getNewDoc('AuditRecord', {
      name: `agent-tool:${key}#Contact Supplier`,
      run: 'test',
      source: 'test',
      kind: 'ContactChanged',
      referenceType: 'AgentToolCall',
      referenceName: 'test',
      targetType: 'Test',
      targetName: 'Test',
    })
    .sync();
  const before = await run('get_contacts', { party: 'Contact Supplier' });
  const addresses = (await fyo.db.getAllRaw('Address', { fields: ['name'] }))
    .length;
  try {
    await invokeAgentTool(fyo, 'set_party_contact', {
      idempotencyKey: key,
      ...who,
      party: 'Contact Supplier',
      phone: '+91 99 9999 9999',
      address: {
        addressLine1: '9 Rollback Road',
        city: 'Pune',
        country: 'India',
      },
    });
    t.fail('expected the call to fail');
  } catch (err) {
    t.ok(err instanceof Error, `failed: ${(err as Error).message}`);
  }
  const after = await run('get_contacts', { party: 'Contact Supplier' });
  t.deepEqual(after.party, before.party, 'the party is unchanged');
  t.equal(
    (await fyo.db.getAllRaw('Address', { fields: ['name'] })).length,
    addresses,
    'no Address was left'
  );
  t.equal(
    (await audits('Party', 'Contact Supplier')).length,
    2,
    'no audit record was added'
  );
});

test('set_company_contact: the printed contact, not the sign-in email', async (t) => {
  const signIn = (
    await fyo.db.getSingleValues({
      fieldname: 'email',
      parent: 'AccountingSettings',
    })
  )[0]?.value;
  const out = await run('set_company_contact', {
    idempotencyKey: k('company'),
    ...who,
    email: 'billing@company.example',
    phone: '+91 22 0000 1111',
    address: { ...BANGALORE, addressLine1: '1 Company Road' },
  });
  t.deepEqual(out.changed, ['email', 'phone', 'address']);
  t.equal(out.companyName, 'Test Company');
  t.equal(out.address.name, 'Test Company company address');
  t.equal(
    fyo.singles.PrintSettings?.email,
    'billing@company.example',
    'the cached settings follow'
  );
  t.equal(
    (
      await fyo.db.getSingleValues({
        fieldname: 'email',
        parent: 'AccountingSettings',
      })
    )[0]?.value,
    signIn,
    'the sign-in email is unchanged'
  );
  const records = await audits('PrintSettings', 'PrintSettings');
  t.equal(records.length, 1);
  t.equal(JSON.parse(records[0].before).email, 'test@testmyfantasy.com');

  const bad = await fails('set_company_contact', {
    idempotencyKey: k('cbad'),
    ...who,
    address: { ...BANGALORE, state: 'Narnia' },
  });
  t.equal(fieldOf(bad), 'address.state');
  const party = await fails('set_company_contact', {
    idempotencyKey: k('cbad'),
    ...who,
    party: 'Contact Customer',
    email: 'x@y.example',
  });
  t.equal(fieldOf(party), 'party', 'no party field on the company tool');
});

test('the invoice document view shows both contacts; the view route and history', async (t) => {
  const draft = await run('create_draft_sales_invoice', {
    idempotencyKey: k('inv'),
    ...who,
    party: 'Contact Customer',
    date: '2026-10-05',
    items: [{ item: 'Contact Widget', quantity: 1, rate: '100.00', tax: null }],
  });
  const doc = (await handleViewRequest(
    {
      method: 'GET',
      route: 'document',
      params: { schemaName: 'SalesInvoice', name: draft.name },
      query: {},
      headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
    },
    { getFyo: () => fyo }
  )) as Any;
  t.equal(doc.status, 200);
  const contacts = doc.payload.document.contacts;
  t.equal(contacts.party.party, 'Contact Customer');
  t.equal(contacts.party.email, 'accounts@customer.example');
  t.equal(contacts.party.address.city, 'Mumbai');
  t.equal(contacts.company.email, 'billing@company.example');
  t.equal(contacts.company.address.addressLine1, '1 Company Road');

  const company = await view({});
  t.equal(company.status, 200);
  t.equal(company.payload.contacts.company.phone, '+91 22 0000 1111');
  t.equal(company.payload.contacts.party, undefined);
  t.deepEqual(
    company.payload.history.map((h: Any) => h.tool),
    ['set_company_contact']
  );
  const party = await view({ party: 'Contact Customer' });
  t.equal(party.payload.contacts.party.address.city, 'Mumbai');
  t.deepEqual(
    party.payload.history.map((h: Any) => h.after.address?.city ?? null),
    ['Bengaluru', 'Mumbai']
  );
  const missing = await view({ party: 'Nobody Ltd' });
  t.equal(missing.status, 404);
  const unknown = await view({ who: 'x' });
  t.equal(unknown.status, 400);
});

// 91b v3 (Product/UX S4): null cleared only the cached settings; the
// stored row came back on the next read, so it answered and changed nothing.
test('set_company_contact: null clears the address and the phone, stored', async (t) => {
  const stored = async (fieldname: string) =>
    (await fyo.db.getSingleValues({ fieldname, parent: 'PrintSettings' }))[0]
      ?.value ?? null;
  t.ok(await stored('address'), 'an address is stored before');
  const out = await run('set_company_contact', {
    idempotencyKey: k('cclear'),
    ...who,
    address: null,
    phone: null,
  });
  t.deepEqual(out.changed, ['phone', 'address']);
  t.equal(out.address, null);
  t.ok(out.auditRecord, 'recorded');
  t.equal(await stored('address'), null, 'no address row is stored');
  t.equal(await stored('phone'), null, 'no phone row is stored');
  fyo.doc.removeFromCache('PrintSettings', 'PrintSettings');
  const read = await run('get_contacts', {});
  t.deepEqual(
    [read.company.address, read.company.phone],
    [null, null],
    'read again from the file: cleared'
  );
  const again = await run('set_company_contact', {
    idempotencyKey: k('cclear2'),
    ...who,
    address: null,
  });
  t.deepEqual(
    [again.changed, again.auditRecord],
    [[], null],
    'clearing it again: nothing to change'
  );
});

test('the agent tools manifest lists the contact tools', async (t) => {
  const { listAgentToolsManifest } = await import('../registry');
  const names = listAgentToolsManifest().tools.map((x) => x.name);
  for (const n of [
    'get_contacts',
    'set_party_contact',
    'set_company_contact',
  ]) {
    t.ok(names.includes(n), n);
  }
});

closeTestFyo(fyo, __filename);
