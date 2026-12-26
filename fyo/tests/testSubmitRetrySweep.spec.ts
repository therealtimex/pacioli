import { Doc } from 'fyo/model/doc';
import { PostingGate } from 'models/posting/gate';
import { ModelNameEnum } from 'models/types';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo, getTestSetupWizardOptions } from 'tests/helpers';
import { parseCalendarDate } from 'utils/dates';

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
      // Issue 384: a save first reads whether the stored one is posted.
      db: { get: async () => ({ submitted: false, cancelled: false }) },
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

test('the same with a real entry: refused once by the gate, posted once after it', async (t) => {
  let asked = 0;
  const gate: PostingGate = {
    id: 'refuses-once',
    check: async () =>
      ++asked === 1
        ? { allow: false, code: 'NOT_YET', message: 'synthetic refusal' }
        : { allow: true, ref: 'synthetic' },
  };
  const fyo = getTestFyo({ postingGate: gate });
  await setupInstance(':memory:', getTestSetupWizardOptions(), fyo);
  const entry = fyo.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType: 'Journal Entry',
    date: parseCalendarDate('2021-10-15'),
    accounts: [
      { account: 'Cash', debit: fyo.pesa(30), credit: fyo.pesa(0) },
      { account: 'Sales', debit: fyo.pesa(0), credit: fyo.pesa(30) },
    ],
  });
  await entry.sync();
  const stored = async () => [
    !!(await fyo.db.get(entry.schemaName, entry.name!)).submitted,
    (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry)).length,
  ];

  const refused = await entry.submit().then(
    () => null,
    (e: Error) => e
  );
  t.ok(/synthetic refusal/.test(String(refused)), String(refused));
  t.deepEqual([entry.submitted, entry.isSyncing], [false, false], 'a draft');
  t.deepEqual(await stored(), [false, 0], 'nothing posted');

  await entry.submit();
  t.deepEqual([asked, entry.submitted], [2, true], 'asked again, and posted');
  t.deepEqual(await stored(), [true, 2], 'once');
  await fyo.close();
});
