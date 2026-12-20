import test from 'tape';
import { Doc } from './doc';

test('a refused submit can be fixed and retried on the same document', async (t) => {
  const doc = Object.create(Doc.prototype) as Doc;
  let attempts = 0;
  let writes = 0;
  Object.assign(doc, {
    schema: { name: 'SyntheticDocument', isSubmittable: true },
    submitted: false,
    cancelled: false,
    _notInserted: false,
    _syncing: false,
    name: 'SYN-1',
    fyo: {
      doc: { observer: { trigger: () => {} } },
      telemetry: { log: () => {} },
    },
  });
  doc.trigger = async () => {};
  doc.set = async (_field, value) => {
    doc.submitted = value as boolean;
    return true;
  };
  doc._assertParentNotPosted = async () => {};
  doc._update = async () => {
    attempts++;
    if (attempts === 1) throw new Error('synthetic refusal');
    writes++;
    return doc;
  };

  try {
    await doc.submit();
    t.fail('first submit must be refused');
  } catch (error) {
    t.equal((error as Error).message, 'synthetic refusal');
  }
  t.equal(doc.submitted, false, 'the refusal leaves the same document draft');
  t.equal(doc.isSyncing, false, 'the refused sync is no longer busy');
  await doc.submit();
  t.equal(attempts, 2, 'the second submit reached the save');
  t.equal(writes, 1, 'the fixed document was submitted once');
  t.equal(doc.submitted, true);
  t.equal(doc.isSyncing, false);
  t.end();
});
