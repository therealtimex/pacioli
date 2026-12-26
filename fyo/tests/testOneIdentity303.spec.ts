/**
 * Pacioli (issue 303): a document is one and the same object, whoever hands
 * it out: the cache, its lines, its own methods. Code keeps documents in a
 * WeakMap and compares them with `===`, the gate's permission among them.
 *
 * The first test was written before the documents stopped being Vue proxies,
 * and holds before and after.
 */
import fs from 'fs';
import { Doc } from 'fyo/model/doc';
import { ModelNameEnum } from 'models/types';
import path from 'path';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo, getTestSetupWizardOptions } from 'tests/helpers';
import { parseCalendarDate } from 'utils/dates';
import { types } from 'util';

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

test('303 identity: a document is the object that its constructor made', async (t) => {
  const made: unknown[] = [];
  class Own extends Doc {
    constructor(...args: ConstructorParameters<typeof Doc>) {
      super(...args);
      made.push(this);
    }
  }
  const setValues = Own.prototype._setValuesWithoutChecks;
  Own.prototype._setValuesWithoutChecks = function (...args) {
    made.push(this);
    return setValues.apply(this, args);
  };
  const schema = fyo.schemaMap[ModelNameEnum.JournalEntry]!;
  const own = new Own(schema, {}, fyo);
  t.equal(made.length, 2, 'inside Doc’s constructor, and after it');
  t.ok(
    made.every((one) => one === own),
    'one object all the time'
  );

  const doc = entry();
  await doc.append('accounts', {
    account: 'Sales',
    debit: fyo.pesa(0),
    credit: fyo.pesa(30),
  });
  const settings = await fyo.doc.getDoc('AccountingSettings');
  await doc.sync();
  const read = await fyo.doc.getDoc(doc.schemaName, doc.name!);
  const line = (doc.accounts as Doc[])[0];
  for (const [what, one] of Object.entries({
    ...{ doc, line, parent: line.parentdoc, lines: doc.accounts },
    ...{ read, settings, single: fyo.singles.AccountingSettings },
    ...{ fields: doc.fieldMap, fyo: doc.fyo },
    'a Currency value': line.debit,
    'a Currency value from the file': (read.accounts as Doc[])[0].debit,
  }))
    t.equal(types.isProxy(one), false, `${what}: no proxy`);
});

/** The code that runs without a page: everything but ui/. */
const CODE =
  'agent-tools backend fyo models regional reports schemas server setup utils';

test('303 identity: only ui/ uses Vue, but for the mark', (t) => {
  const root = path.resolve(__dirname, '..', '..');
  const users: string[] = [];
  let files = 0;
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const at = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (!['node_modules', 'tests'].includes(entry.name)) walk(at);
        continue;
      }
      if (!/\.[cm]?[jt]s$/.test(entry.name)) continue;
      files++;
      for (const [, what, from] of fs
        .readFileSync(at, 'utf8')
        .matchAll(
          /(?:import\s+([^;'"]*?)\s*from\s*|(?:require|import)\s*\(?\s*)['"]((?:@vue\/[^'"]*|vue(?:\/[^'"]*)?))['"]/g
        ))
        users.push(`${path.relative(root, at)}: ${what} (${from})`);
    }
  };
  for (const dir of CODE.split(' ')) walk(path.join(root, dir));
  t.ok(files > 500, `${files} files read`);
  t.deepEqual(users.sort(), [
    'fyo/index.ts: { markRaw } (vue)',
    'fyo/model/doc.ts: { markRaw } (vue)',
  ]);
  t.end();
});

test('303 identity: close', async (t) => {
  await fyo.close();
  t.end();
});
