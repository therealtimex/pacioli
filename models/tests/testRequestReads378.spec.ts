/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument */
/**
 * Issue 378 (part C): what a request read is kept for the rest of it, and
 * never after it, nor after a write to a table it read, nor across a
 * rollback (models/requestReads.ts). The ledger refuses writes without a
 * posting permit, so two other tables stand in for it here; the ledger's
 * own reads are in agent-tools/tests/testForeignBalanceSum378.spec.ts.
 */
import test from 'tape';
import { ModelNameEnum } from 'models/types';
import { closeTestFyo, setupTestFyo, getTestFyo } from 'tests/helpers';
import { inOneRequest, inRequest, keptInRequest } from '../requestReads';

const fyo = getTestFyo();
setupTestFyo(fyo, __filename);

const READ = ModelNameEnum.Party;
const OTHER = ModelNameEnum.UOM;

/** How often `read` ran. */
function reader() {
  let n = 0;
  return { read: () => Promise.resolve(++n), count: () => n };
}

const by = 'test';
const at = new Date('2026-12-01T00:00:00');
const stamp = { createdBy: by, modifiedBy: by, created: at, modified: at };

test('once in a request, again in the next, never outside one', async (t) => {
  const { read, count } = reader();
  const kept = () => keptInRequest(fyo, 'x', read, [READ]);
  await kept();
  await kept();
  t.equal(count(), 2, 'outside a request nothing is kept');
  t.notOk(inRequest(fyo), 'no request open');
  await inOneRequest(fyo, async () => {
    await kept();
    await inOneRequest(fyo, kept);
    await kept();
    t.equal(count(), 3, 'once, also from a request within it');
    await keptInRequest(fyo, 'y', read, [READ]);
    t.equal(count(), 4, 'another key is its own');
  });
  await inOneRequest(fyo, kept);
  t.equal(count(), 5, 'the next request reads again');
});

test('a read that fails is not kept', async (t) => {
  let n = 0;
  const read = () =>
    ++n === 1 ? Promise.reject(new Error('no')) : Promise.resolve(n);
  await inOneRequest(fyo, async () => {
    await keptInRequest(fyo, 'x', read, [READ]).catch(() => null);
    t.equal(await keptInRequest(fyo, 'x', read, [READ]), 2, 'read again');
    t.equal(await keptInRequest(fyo, 'x', read, [READ]), 2, 'then kept');
  });
});

test('read again after each kind of write to a table read', async (t) => {
  const name = 'Request reads';
  const row = { name, role: 'Both', ...stamp };
  const writes: [string, () => Promise<unknown>][] = [
    ['insert', () => fyo.db.insert(READ, row)],
    ['update', () => fyo.db.update(READ, { name, role: 'Customer' })],
    ['rename', () => fyo.db.rename(READ, name, `${name} 2`)],
    ['delete', () => fyo.db.delete(READ, `${name} 2`)],
    ['deleteAll', () => fyo.db.deleteAll(READ, { name })],
  ];
  for (const [what, write] of writes) {
    const { read, count } = reader();
    await inOneRequest(fyo, async () => {
      await keptInRequest(fyo, 'x', read, [READ]);
      await write();
      await keptInRequest(fyo, 'x', read, [READ]);
      await keptInRequest(fyo, 'x', read, [READ]);
    });
    t.equal(count(), 2, `${what}: read again, then kept`);
  }
});

test('a write to another table keeps what was read, unless no table is named', async (t) => {
  const name = 'Request reads unit';
  const { read, count } = reader();
  const all = reader();
  await inOneRequest(fyo, async () => {
    await keptInRequest(fyo, 'x', read, [READ]);
    await keptInRequest(fyo, 'all', all.read);
    await fyo.db.insert(OTHER, { name, ...stamp });
    await keptInRequest(fyo, 'x', read, [READ]);
    await keptInRequest(fyo, 'all', all.read);
    await fyo.db.delete(OTHER, name);
  });
  t.equal(count(), 1, 'named tables: another table is no matter');
  t.equal(all.count(), 2, 'no table named: any write ends it');
});

test('a rollback ends what was kept, nested too', async (t) => {
  const name = 'Request reads rollback';
  const { read, count } = reader();
  const kept = () => keptInRequest(fyo, 'x', read, [READ]);
  await inOneRequest(fyo, async () => {
    // core-dev's four steps: read, write and read, roll back, write again.
    // A rollback ends its savepoint too (bespoke.ts).
    await kept(); // 1: the state before
    await fyo.db.savepoint('outer');
    await fyo.db.insert(READ, { name, role: 'Both', ...stamp });
    await kept(); // 2: with the row
    await fyo.db.rollbackToSavepoint('outer');
    const afterRollback = await kept(); // 3: without it again
    await fyo.db.insert(READ, { name, role: 'Both', ...stamp });
    const afterWrite = await kept(); // 4: with it, never step 2's kept read
    t.deepEqual([afterRollback, afterWrite], [3, 4], 'each state read');

    await fyo.db.savepoint('a');
    await fyo.db.savepoint('b');
    await fyo.db.update(READ, { name, role: 'Customer' });
    await kept(); // 5
    await fyo.db.rollbackToSavepoint('b');
    await kept(); // 6
    await fyo.db.rollbackToSavepoint('a');
    t.equal(await kept(), 7, 'each nested rollback too');
    await fyo.db.delete(READ, name);
  });
  t.equal(count(), 7, 'seven states, seven reads');
});

test('nothing is kept while a write is under way', async (t) => {
  const { read, count } = reader();
  const db = fyo.db as any;
  await inOneRequest(fyo, async () => {
    db.writes++; // as `#write` does at its start
    try {
      await keptInRequest(fyo, 'x', read, [READ]);
      await keptInRequest(fyo, 'x', read, [READ]);
    } finally {
      db.writes++;
    }
  });
  t.equal(count(), 2);
});

closeTestFyo(fyo, __filename);
