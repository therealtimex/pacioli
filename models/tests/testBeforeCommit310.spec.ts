/**
 * Issue 310: `beforeCommit` runs a step just before the outermost transaction
 * commits, and never for one that is undone.
 */
import test from 'tape';
import { closeTestFyo, getTestFyo, setupTestFyo } from 'tests/helpers';
import { beforeCommit, withDbTransaction } from '../dbTransaction';

const fyo = getTestFyo();
setupTestFyo(fyo, __filename);

const made = async (name: string) => {
  await fyo.doc.getNewDoc('Party', { name, role: 'Customer' }).sync();
};
const there = (name: string) => fyo.db.exists('Party', name);

test('310 beforeCommit: last, once, and only if it is kept', async (t) => {
  const did: string[] = [];
  await withDbTransaction(fyo, async () => {
    beforeCommit(fyo, () => did.push('outer'));
    await withDbTransaction(fyo, async () => {
      beforeCommit(fyo, () => did.push('inner'));
      await made('A 310');
    });
    t.deepEqual(did, [], 'not when the inner one ends');
    await withDbTransaction(fyo, () => {
      beforeCommit(fyo, () => did.push('undone'));
      return Promise.reject(new Error('no'));
    }).catch(() => undefined);
    did.push('work');
  });
  t.deepEqual(did, ['work', 'outer', 'inner']);
  t.ok(await there('A 310'));

  await withDbTransaction(fyo, async () => {
    beforeCommit(fyo, () => did.push('never'));
    await made('B 310');
    throw new Error('undone');
  }).catch(() => undefined);
  t.equal(did.length, 3, 'nothing of what was undone');
  await withDbTransaction(fyo, () => Promise.resolve());
  t.equal(did.length, 3, 'nor left over for the next one');
});

test('310 beforeCommit: a step that fails undoes the whole', async (t) => {
  const error = await withDbTransaction(fyo, async () => {
    await made('C 310');
    beforeCommit(fyo, () => {
      throw new Error('no space left');
    });
  }).then(
    () => null,
    (e: Error) => e.message
  );
  t.equal(error, 'no space left');
  t.notOk(await there('C 310'));
  t.throws(() => beforeCommit(fyo, () => undefined), /no transaction/);
});

closeTestFyo(fyo, __filename);
