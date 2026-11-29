/**
 * #13 (lead's rule after verifier-2's r24 note 2): create_party, create_lead
 * and convert_lead_to_customer refuse a name equal to an existing party's or
 * an open lead's, ignoring letter case, extra spaces and compatibility forms
 * (NFKC, as for #11's names): CONFLICT with the existing record.
 */
import test from 'tape';
import { closeTestFyo, getTestFyo, setupTestFyo } from 'tests/helpers';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';

const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupTestFyo(fyo, __filename);

const who = { agentId: 'name-agent', reason: 'party names test' };
let seq = 0;
const k = (label: string) => `name-${label}-${++seq}`;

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

test('create_party: a name equal ignoring case, spaces and width is taken', async (t) => {
  const input = {
    idempotencyKey: 'name-taken-co',
    ...who,
    name: 'Taken Co',
    role: 'Customer',
  };
  await run('create_party', input);
  t.equal(
    (await run('create_party', input)).name,
    'Taken Co',
    'the same key still replays'
  );

  for (const name of [
    'taken co',
    '  TAKEN   CO ',
    'Ｔａｋｅｎ　Ｃｏ',
    'Taken Co​',
  ]) {
    const err = await fails('create_party', { name, role: 'Supplier' });
    t.equal(err.code, 'CONFLICT', `${JSON.stringify(name)}: CONFLICT`);
    t.equal(err.details.field, 'name', 'naming name');
    t.equal(err.details.existing.name, 'Taken Co', 'with the existing party');
  }
  t.equal(
    (await write('create_party', { name: 'Taken Company', role: 'Customer' }))
      .name,
    'Taken Company',
    'another name is fine'
  );
  const parties = (await fyo.db.getAllRaw('Party', {
    fields: ['name'],
  })) as Any[];
  t.deepEqual(
    parties.map((p) => p.name).sort(),
    ['Taken Co', 'Taken Company'],
    'no variant was made'
  );
});

test('create_lead: a party or an open lead of that name', async (t) => {
  const party = await fails('create_lead', { name: 'TAKEN CO' });
  t.deepEqual(
    [party.code, party.details.field, party.details.existing.schemaName],
    ['CONFLICT', 'name', 'Party'],
    'a party has it'
  );

  await write('create_lead', { name: 'Open Prospect' });
  const lead = await fails('create_lead', { name: 'open  prospect' });
  t.deepEqual(
    [lead.code, lead.details.existing.schemaName, lead.details.existing.name],
    ['CONFLICT', 'Lead', 'Open Prospect'],
    'an open lead has it'
  );

  const asParty = await fails('create_party', {
    name: 'OPEN PROSPECT',
    role: 'Customer',
  });
  t.deepEqual(
    [asParty.code, asParty.details.existing.schemaName],
    ['CONFLICT', 'Lead'],
    "create_party refuses an open lead's name too"
  );
});

test('convert_lead_to_customer: the customer may not take a name a party has', async (t) => {
  await write('create_lead', { name: 'Brand New' });
  // A party made outside the tools (e.g. before this rule) with a variant name.
  await fyo.doc
    .getNewDoc('Party', { name: 'brand new', role: 'Customer' })
    .sync();
  const err = await fails('convert_lead_to_customer', { lead: 'Brand New' });
  t.equal(err.code, 'CONFLICT', 'refused');
  t.equal(err.details.field, 'lead', 'naming the lead');
  t.equal(err.details.existing.name, 'brand new', 'with the party');
  t.notOk(await fyo.db.exists('Party', 'Brand New'), 'nothing was made');

  const out = await write('convert_lead_to_customer', {
    lead: 'Open Prospect',
  });
  t.equal(
    out.customer.name,
    'Open Prospect',
    'its own lead does not block a conversion'
  );
  const after = await fails('create_lead', { name: 'open prospect' });
  t.deepEqual(
    [after.code, after.details.existing.schemaName],
    ['CONFLICT', 'Party'],
    "the converted name is now the party's"
  );
});

closeTestFyo(fyo, __filename);
