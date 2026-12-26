/**
 * Pacioli (issue 303): a document is one and the same object, whoever hands
 * it out: the cache, its lines, its own methods. Code keeps documents in a
 * WeakMap and compares them with `===`, the gate's permission among them.
 *
 * The first test was written before the documents stopped being Vue proxies,
 * and holds before and after.
 */
import type { Doc } from 'fyo/model/doc';
import { ModelNameEnum } from 'models/types';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo, getTestSetupWizardOptions } from 'tests/helpers';
import { parseCalendarDate } from 'utils/dates';

const fyo = getTestFyo();

function entry() {
  return fyo.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType: 'Journal Entry',
    date: parseCalendarDate('2021-10-15'),
    accounts: [{ account: 'Cash', debit: fyo.pesa(30), credit: fyo.pesa(0) }],
  });
}

test('303 identity: a document and its lines, whoever hands them out', async (t) => {
  await setupInstance(':memory:', getTestSetupWizardOptions(), fyo);
  const doc = entry();
  const lines = () => doc.accounts as Doc[];
  t.equal(lines()[0].parentdoc === doc, true, 'a line made with it');

  const first = lines()[0];
  await doc.append('accounts', {
    account: 'Sales',
    debit: fyo.pesa(0),
    credit: fyo.pesa(30),
  });
  t.equal(lines()[1].parentdoc === doc, true, 'a line added to it');
  t.equal(lines()[0] === first, true, 'the first is still the same one');
  t.equal(lines()[1] === lines()[1], true, 'read twice: the same');
  t.equal(lines().indexOf(first), 0, 'found by indexOf');

  const kept = new WeakSet<object>([doc, first]);
  t.equal(kept.has(first.parentdoc!), true, 'found again from its line');
  t.equal(kept.has(lines()[0]), true, 'and the line from the document');
  let inside: unknown = null;
  doc.beforeSync = function () {
    inside = this;
    return Promise.resolve();
  };
  await doc.sync();
  t.equal(inside === doc, true, 'inside its own methods');
  t.equal(
    Object.getPrototypeOf(doc) === fyo.models.JournalEntry!.prototype,
    true,
    'and of its own class'
  );

  const read = () => fyo.doc.getDoc(doc.schemaName, doc.name!);
  const cached = await read();
  t.equal(cached === (await read()), true, 'the cache: the same twice');
  const other = await fyo.doc.getDoc(doc.schemaName, doc.name!, {
    skipDocumentCache: true,
  });
  t.equal(other === cached, false, 'read past the cache: another one');
  t.equal(
    (other.accounts as Doc[])[0].parentdoc === other,
    true,
    'with lines of its own'
  );
});

test('303 identity: close', async (t) => {
  await fyo.close();
  t.end();
});
