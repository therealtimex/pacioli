/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-argument */
/**
 * Issue 268, section 7 of the plan: a company file put back from a backup from
 * before a withdrawal. The note beside the file refuses what was withdrawn.
 * Names and amounts are made up.
 */
import { withDbTransaction } from 'models/dbTransaction';
import { getApproval } from '../approvals';
import { withdrawApproval } from '../withdraw';
import { withdrawalsIn } from '../withdrawals';
import type { NotedWithdrawal } from '../withdrawnNote';
import { setWithdrawnMemory } from '../withdrawnNote';
import type { Company } from './rulesCompany359';
import { refusal, told, withCompany } from './rulesCompany359';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const TABLES = [
  'AgentApproval',
  'AgentApprovalBatch',
  'AgentApprovalBatchItem',
  'AgentApprovalEvent',
  'ApproverAction',
];

/** The note, as text, as in a file. */
let note: string | null = null;
const noted = () => JSON.parse(note ?? '[]') as NotedWithdrawal[];
const memory = {
  read: () => (note === null ? null : (JSON.parse(note) as NotedWithdrawal[])),
  write: (_: string, all: NotedWithdrawal[]) => {
    note = JSON.stringify(all);
  },
};
const withNote = (name: string, run: (t: Any, c: Company) => Promise<void>) =>
  withCompany(name, async (t, c) => {
    note = null;
    setWithdrawnMemory(memory);
    try {
      await run(t, c);
    } finally {
      setWithdrawnMemory(null);
    }
  });

/** The approvals as they are now; put back, all that came since is gone. */
async function backup(c: Company) {
  const rows = new Map<string, Any[]>();
  for (const table of TABLES) rows.set(table, await c.knex(table).select());
  return async () => {
    for (const [table, all] of rows) {
      await c.knex(table).del();
      for (const row of all) await c.knex(table).insert(row);
    }
  };
}

const withdraw = async (c: Company, id: string, by: string, more: Any = {}) =>
  (
    await withdrawApproval(
      c.fyo,
      id,
      {
        approverId: by === c.lan ? 'Lan' : 'human-1',
        approverKind: 'human',
        reason: 'wrong customer',
        ...more,
      },
      by
    )
  ).withdrawal;

const approved = async (c: Company, total: number) => {
  const name = await c.sale(total);
  const id = await c.ask(name);
  await c.decide(id, c.lan);
  return { name, id };
};

withNote('268, a backup put back: refused, and the way on', async (t, c) => {
  const { name, id } = await approved(c, 100);
  const other = await approved(c, 70);
  const putBack = await backup(c);
  await withdraw(c, id, c.lan);
  t.equal(noted().length, 1, 'it is in the note');
  await putBack();

  t.equal((await getApproval(c.fyo, id))!.status, 'approved');
  const [w] = await withdrawalsIn(c.fyo);
  t.deepEqual(w.overtaken, [id], 'known from the note alone');
  t.ok(w.isSigned, 'as it was signed');
  const e = await refusal(() => c.post(name));
  t.equal(e.code, 'APPROVAL_WITHDRAWN');
  t.match(
    e.message,
    /put back from a backup. After that backup was made, Lan withdrew/
  );
  t.match(e.message, /Ask for its approval again, for Lan or the owner/);
  t.notOk(/APA-/.test(e.message), 'no number that another act can have');
  t.notOk(await c.posted(name));
  await c.post(other.name);
  t.ok(await c.posted(other.name), 'one that nobody withdrew posts');

  const again = await c.ask(name);
  t.notEqual(again, id, 'it can be asked for again');
  t.equal(
    (await told(() => c.decide(again, c.minh))).split(' ')[0],
    'BUSINESS_RULE_VIOLATION',
    'rule 3 holds for it'
  );
  await c.decide(again, c.lan);
  await c.post(name);
  t.ok(await c.posted(name), 'and then it posts');
});

withNote('268, a backup put back: the control, without it', async (t, c) => {
  for (const [what, before] of [
    ['no note', () => (note = null)],
    ['one that says something else', () => (note = '{')],
  ] as const) {
    const { name, id } = await approved(c, what.length * 10);
    const putBack = await backup(c);
    await withdraw(c, id, c.lan);
    await putBack();
    before();
    await c.post(name);
    t.ok(await c.posted(name), `${what}: the file alone counts`);
    note = null;
  }
});

withNote('268, a backup put back: the numbers again', async (t, c) => {
  const putBack = await backup(c);
  const first = await approved(c, 100);
  await withdraw(c, first.id, c.lan);
  await putBack();
  const second = await approved(c, 60);
  t.equal(second.id, first.id, 'another request has the old number');
  await c.post(second.name);
  t.ok(await c.posted(second.name), 'and posts as usual');

  // The same document asked for and approved anew under that number.
  await putBack();
  const id = await c.ask(first.name);
  t.equal(id, first.id);
  await c.decide(id, c.lan);
  await c.post(first.name);
  t.ok(await c.posted(first.name), 'a later yes by who withdrew it counts');
});

withNote('268, a backup put back: alone and in a batch', async (t, c) => {
  const name = await c.sale(100);
  const alone = await c.ask(name);
  await c.decide(alone, c.lan);
  const other = await c.sale(70);
  const batch = await c.askAll(name, other);
  await c.decideAll(batch.id, c.lan);
  const putBack = await backup(c);
  await withdraw(c, alone, c.lan, { then: 'change' });
  await putBack();
  const [w] = await withdrawalsIn(c.fyo);
  t.deepEqual([...w.overtaken!].sort(), [alone, batch.id].sort(), 'both');
  t.equal((await told(() => c.post(name))).split(' ')[0], 'APPROVAL_WITHDRAWN');
  t.notOk(await c.posted(name));
});

withNote('268, the note: nothing of what was not saved', async (t, c) => {
  const kept = await approved(c, 100);
  await withdraw(c, kept.id, c.lan);
  const was = noted();
  const { name, id } = await approved(c, 60);
  const failed = await told(() =>
    withDbTransaction(c.fyo, async () => {
      await withdraw(c, id, c.lan);
      throw new Error('stopped');
    })
  );
  t.match(failed, /stopped/);
  t.deepEqual(noted(), was, 'an act that fails leaves none');

  // The commit itself: the note is written by then, and taken out again.
  const db = c.fyo.db as Any;
  const release = db.releaseSavepoint;
  let inNote = 0;
  db.releaseSavepoint = async function (savepoint: string) {
    if (noted().length > was.length) {
      inNote = noted().length;
      throw new Error('the disk is full');
    }
    return await release.call(this, savepoint);
  };
  try {
    t.notEqual(await told(() => withdraw(c, id, c.lan)), 'accepted');
  } finally {
    db.releaseSavepoint = release;
  }
  t.equal(inNote, was.length + 1, 'it was in the note when the commit failed');
  t.deepEqual(noted(), was, 'and is out of it again');
  await c.post(name);
  t.ok(await c.posted(name));
});
