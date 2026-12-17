/**
 * Task vn11 (#111 A, lead's pins): the other relationships of a party
 * (`Party.relatedAlso`) change nothing that was there before them.
 *
 * - an approval already asked for, and one already given, of an invoice of
 *   that party: ticking another relationship changes no signed content, so
 *   neither goes stale and both post;
 * - a company file from before the field opens, a party marked in it keeps
 *   its relationship, and the others can then be ticked.
 *
 * Synthetic companies only (rule 9).
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import type { Fyo } from 'fyo';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { pinClock } from 'tests/pinClock';
import { decideBatch } from '../batches';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import {
  relatedPartiesView,
  setRelatedPartyByOwner,
} from '../relatedPartyOwner';
import { knexOf } from './dbFailures';
import { accountName, setupVnTestFyo } from './vnFixture';

pinClock('2027-03-20T03:00:00Z');

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const APPROVER_TOKEN = 'test-approver-token-also-vn11-0123456789';
const owner = {
  approverId: 'Owner (synthetic)',
  approverKind: 'human' as const,
  reason: 'synthetic',
};
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(fyo, __filename, { fiscalYear: 2027 });
const PARENT = 'Delta Holdings (synthetic)';
let seq = 0;
const write = async (tool: string, input: Record<string, unknown>) =>
  (
    await invokeAgentTool(fyo, tool, {
      idempotencyKey: `also-pins-${++seq}`,
      agentId: 'related-agent',
      reason: 'synthetic',
      ...input,
    })
  ).result as Any;
const mark = (relatedParty: Record<string, unknown>, on: Fyo = fyo) =>
  setRelatedPartyByOwner(on, relatedParty as never, owner as never);
const ofParent = async (on: Fyo = fyo) => {
  const v = (await relatedPartiesView(on)) as Any;
  const p = v.parties.find((x: Any) => x.party === PARENT);
  return p && [p.relationship, p.also];
};

const invoice = async (date: string) =>
  (
    await write('create_draft_sales_invoice', {
      party: PARENT,
      date,
      receivableAccount: accountName('131'),
      items: [{ item: 'Service', quantity: 1, rate: '1000000', tax: null }],
    })
  ).name as string;
const ask = async (name: string) =>
  (
    await write('request_batch_approval', {
      documents: [{ schemaName: 'SalesInvoice', name }],
    })
  ).batch.id as string;
const decide = (id: string) =>
  decideBatch(fyo, id, { decision: 'approve', ...owner }, APPROVER_TOKEN);
const signed = async () =>
  (
    (await fyo.db.getAllRaw('AgentApprovalBatchItem', {
      fields: ['name', 'contentHash'],
      orderBy: 'name',
      order: 'asc',
    })) as Any[]
  ).map((r) => r.contentHash as string);

test('approvals asked for and given before another relationship is ticked: the same signed content, and both post', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  await write('create_party', { name: PARENT, role: 'Both' });
  await write('create_item', {
    name: 'Service',
    itemType: 'Service',
    for: 'Both',
    incomeAccount: accountName('5111'),
    expenseAccount: accountName('6421'),
    tax: null,
  });
  await mark({ party: PARENT, relationship: 'a' });
  const asked = await ask(await invoice('2027-02-10'));
  const given = await ask(await invoice('2027-02-11'));
  await decide(given);
  const before = await signed();
  t.ok(before.length === 2 && before.every(Boolean), 'two signed contents');

  await mark({ party: PARENT, also: ['d', 'k'] });
  t.deepEqual(await ofParent(), ['a', ['d', 'k']], 'ticked');
  t.deepEqual(await signed(), before, 'the signed content is the same');

  await decide(asked);
  for (const id of [given, asked])
    t.equal((await write('submit_batch', { batchId: id })).posted, 1, 'posts');
});

test('a company file from before the field opens; its party keeps its relationship, and the others can be ticked', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-also-vn11-'));
  const file = path.join(dir, 'older.db');
  await (await knexOf(fyo)).raw(`VACUUM INTO '${file}'`);
  const older = getTestFyo({ postingGate: approvalsPostingGate });
  await older.db.connectToDatabase(file);
  await (
    await knexOf(older)
  ).raw('ALTER TABLE "Party" DROP COLUMN "relatedAlso"');
  await older.close();

  const again = getTestFyo({ postingGate: approvalsPostingGate });
  await again.db.connectToDatabase(file);
  await again.initializeAndRegister();
  t.deepEqual(await ofParent(again), ['a', []], 'the one it had, no others');
  await mark({ party: PARENT, also: ['k'] }, again);
  t.deepEqual(await ofParent(again), ['a', ['k']]);
  await again.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

test('cleanup', (t) => {
  delete process.env.PACIOLI_APPROVER_TOKEN;
  t.end();
});

closeTestFyo(fyo, __filename);
