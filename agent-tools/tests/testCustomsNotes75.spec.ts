/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Task small75 with issue 403: what stands beside customs papers, and beside
 * the entry that they name, is among the notes that an approval is given on.
 * An entry that was cancelled, or papers that came, after the page was read
 * stop that approval; the page reads again. Synthetic (shared rule 9).
 */
import {
  CUSTOMS_BOOKING,
  CUSTOMS_DECLARATION,
  CUSTOMS_SLIP,
} from 'models/regionalModels/vn/customs';
import test from 'tape';
import { getApproval } from '../approvals';
import { handleApprovalsRequest } from '../approverHttp';
import { invokeAgentTool } from '../invoke';
import { dateFromISO } from '../money';
import { company, MONTHLY } from './carCompany381';
import { numbered } from './customsPapers403';
import { Any, closeAll, TOKEN } from './vatCompany287';
import type { Company } from './vatFiled403';

const DAY = '2026-08-10';
const dong = (v: number) => String(Math.round(v * 1e6));
let seq = 0;
const ask = async (c: Company, schemaName: string, name: string) =>
  (
    (await invokeAgentTool(c.fyo, 'request_approval', {
      idempotencyKey: `customs-notes-75-${(seq += 1)}`,
      agentId: 'agent',
      reason: 'test',
      schemaName,
      name,
    })) as Any
  ).result.approval.id as string;

const http = async (c: Company, method: string, id: string, more: Any = {}) =>
  (await handleApprovalsRequest(
    {
      method,
      id,
      query: {},
      ...more,
      headers: { authorization: `Bearer ${TOKEN}`, ...more.headers },
    },
    { getFyo: () => c.fyo }
  )) as Any;
const page = async (c: Company, id: string) =>
  (await http(c, 'GET', id, { query: { snapshots: '1' } })).payload.approval;
/** As the page sends it: with its mark, and what a browser adds. */
const approve = async (c: Company, id: string, shown: Any) => {
  const { status, payload } = await http(c, 'POST', id, {
    action: 'decide',
    headers: { origin: 'http://127.0.0.1:8090' },
    body: {
      decision: 'approve',
      approverId: 'Chủ',
      approverKind: 'human',
      reason: 'test',
      ...(shown ? { notesShown: shown.notesShown } : {}),
    },
  });
  const details = payload.error?.details ?? payload.details;
  return [status, details?.reason ?? null];
};
const CHANGED = [409, 'NOTES_CHANGED'];

const draft = async (c: Company, schema: string, values: Any) => {
  const doc = c.fyo.doc.getNewDoc(schema, values) as Any;
  await doc.sync();
  return doc;
};
const declaration = (c: Company, n: number) =>
  draft(c, CUSTOMS_DECLARATION, {
    declarationNo: numbered(n),
    date: dateFromISO(DAY),
    party: 'NCC',
    rows: [{ goods: 'Máy', customsValue: dong(80), vat: dong(8) }],
  });
/** The papers of one import, asked for: their entries are posted. */
const papers = async (c: Company, n: number) => {
  const booked = await c.entry(DAY, [
    ['1331', 8],
    ['33312', -8],
  ]);
  const paid = await c.entry(DAY, [
    ['33312', 8],
    ['1121', -8],
  ]);
  const { name } = await declaration(c, n);
  await draft(c, CUSTOMS_BOOKING, { declaration: name, entry: booked.name });
  await draft(c, CUSTOMS_SLIP, {
    ...{ slipNo: `S${n}`, date: dateFromISO(DAY), declaration: name },
    ...{ vat: dong(8), paidBy: paid.name },
  });
  return { booked, name, id: await ask(c, CUSTOMS_DECLARATION, name) };
};
const statusOf = async (c: Company, id: string) =>
  (await getApproval(c.fyo, id))?.status;

test('small75, 403: customs papers are approved on the entries’ state that was shown', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  const c = await company(MONTHLY);
  const p = await papers(c, 1);
  const shown = await page(c, p.id);
  t.deepEqual(shown.notesShown.fields, ['customs'], 'the mark is of them');
  t.deepEqual(
    (await page(c, p.id)).notesShown,
    shown.notesShown,
    'read twice: the same mark'
  );
  t.deepEqual(await approve(c, p.id, null), [409, 'NOTES_NOT_SHOWN']);

  await p.booked.cancel();
  t.deepEqual(await approve(c, p.id, shown), CHANGED);
  t.equal(await statusOf(c, p.id), 'pending', 'nothing was recorded');
  const now = await page(c, p.id);
  t.deepEqual(
    now.customs.entries.map((e: Any) => e.status),
    ['cancelled', 'posted'],
    'read again, the page says which'
  );
  const [, reason] = await approve(c, p.id, now);
  t.equal(reason, 'CUSTOMS_ENTRY_NOT_POSTED', 'then their own rule');
  t.equal(await statusOf(c, p.id), 'pending');

  const other = await papers(c, 2);
  const read = await page(c, other.id);
  t.deepEqual(await approve(c, other.id, read), [200, null], 'as shown: taken');
  t.equal(await statusOf(c, other.id), 'approved');
  // Issue 268: they stand once approved, so nothing is left to withdraw.
  t.notOk((await page(c, other.id)).withdraw, 'and its page opens');
  await closeAll();
  t.end();
});

test('small75, 403: papers that come to name an entry after its page was read', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  const c = await company(MONTHLY);
  const p = await papers(c, 1);
  const entry = await draft(c, 'JournalEntry', {
    entryType: 'Journal Entry',
    date: dateFromISO(DAY),
    accounts: p.booked.accounts.map((a: Any) => ({
      ...{ account: a.account, debit: a.debit, credit: a.credit },
    })),
  });
  const id = await ask(c, 'JournalEntry', entry.name);
  const shown = await page(c, id);
  t.notOk('forCustoms' in shown, 'no papers yet');
  const two = await declaration(c, 2);
  await draft(c, CUSTOMS_BOOKING, { declaration: two.name, entry: entry.name });

  t.deepEqual(await approve(c, id, shown), CHANGED);
  const now = await page(c, id);
  t.deepEqual(now.forCustoms, [{ declarationNo: numbered(2), part: 'entry' }]);
  t.ok(now.notesShown.fields.includes('forCustoms'));
  t.deepEqual(await approve(c, id, now), [200, null], 'read again: taken');
  await closeAll();
  t.end();
});
