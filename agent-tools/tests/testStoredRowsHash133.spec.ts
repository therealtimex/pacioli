/**
 * Issue 133: a batch keeps a hash of each draft's stored rows, to tell later
 * that nobody edited it. A column that a new version adds, empty in every old
 * row, must not change it: for no document that can wait in a batch, and not in
 * its rows either. Here the columns are added to a real file, as custom fields.
 * Synthetic (rule 9).
 */
import BetterSQLite3 from 'better-sqlite3';
import type { Fyo } from 'fyo';
import type { DocValueMap } from 'fyo/core/types';
import { ModelNameEnum } from 'models/types';
import { FieldTypeEnum, OptionField, TargetField } from 'schemas/types';
import test from 'tape';
import { rows, unpack, work } from 'tests/fixtures/open-amounts/use';
import { POSTABLE_SCHEMAS } from '../approvals';
import { rowsUnchanged, sourceHashOf } from '../batches';
import { olderSourceHash } from './olderSourceHash';

const TYPES = ['Data', 'Text', 'Date', 'Currency', 'Float', 'Int', 'Check'];
const NAME = 'waiting-133';
/** Its own for each: rows are found by the name of their document. */
const nameOf = (schemaName: string) => `${NAME}-${schemaName}`;

/** The document's row tables, by their field. */
const tablesOf = (fyo: Fyo, schemaName: string) =>
  fyo.schemaMap[schemaName]!.fields.filter(
    (f) => f.fieldtype === FieldTypeEnum.Table
  ) as TargetField[];

/** A bare row: only what the table can't do without. */
async function bare(fyo: Fyo, schemaName: string, name: string) {
  const row: Record<string, unknown> = { name };
  for (const field of fyo.schemaMap[schemaName]!.fields) {
    const { fieldname, fieldtype, required } = field;
    if (/^parent|^idx$/.test(fieldname)) continue;
    // Not required, but never read as nothing.
    if (fieldtype === FieldTypeEnum.Check) row[fieldname] = false;
    if (!required || fieldname in row || fieldtype === 'Table') continue;
    if (fieldtype === FieldTypeEnum.Link) {
      const { target } = field as TargetField;
      const [first] = await fyo.db.getAllRaw(target, { limit: 1 });
      row[fieldname] = first?.name;
    } else if (fieldtype === FieldTypeEnum.Select)
      row[fieldname] = (field as OptionField).options[0].value;
    else if (/^Date/.test(fieldtype)) row[fieldname] = new Date('2026-12-01');
    else if (fieldtype === FieldTypeEnum.Currency) row[fieldname] = fyo.pesa(1);
    else row[fieldname] = /Int|Float/.test(fieldtype) ? 1 : 'x';
  }
  return row;
}

test('a new empty column does not make a waiting draft look edited', async (t) => {
  const file = unpack('v370', 'a new column');
  const before = new Map<string, string>();
  const tables = new Set<string>();
  await work(file, async (fyo) => {
    for (const schemaName of POSTABLE_SCHEMAS) {
      const children = tablesOf(fyo, schemaName);
      const row = await bare(fyo, schemaName, nameOf(schemaName));
      for (const { fieldname, target } of children)
        row[fieldname] = [
          await bare(fyo, target, `${schemaName}-${fieldname}`),
        ];
      await fyo.db.insert(schemaName, row as DocValueMap);
      before.set(
        schemaName,
        (await sourceHashOf(fyo, schemaName, nameOf(schemaName)))!
      );
      for (const table of [schemaName, ...children.map((f) => f.target)])
        tables.add(table);
    }
    for (const table of tables)
      await fyo.doc
        .getNewDoc(ModelNameEnum.CustomForm, {
          name: table,
          customFields: TYPES.map((fieldtype) => ({
            label: `Added ${fieldtype}`,
            fieldname: `added${fieldtype}`,
            fieldtype,
          })),
        })
        .sync();
  });
  // Adds the columns. A tick box is never empty: Pacioli's own come with 0.
  await work(file, () => Promise.resolve());
  const db = new BetterSQLite3(file);
  for (const table of tables)
    db.prepare(`update "${table}" set addedCheck = 0`).run();
  db.close();
  await work(file, async (fyo) => {
    const without = [...tables].filter(
      (table) =>
        rows(file, `select name from pragma_table_info('${table}')`).filter(
          ({ name }) => /^added[A-Z]/.test(String(name))
        ).length !== TYPES.length
    );
    t.deepEqual(without, [], 'every table has the new columns');
    for (const schemaName of POSTABLE_SCHEMAS) {
      const sourceHash = before.get(schemaName)!;
      const item = { schemaName, name: nameOf(schemaName), sourceHash };
      t.equal(
        await sourceHashOf(fyo, schemaName, nameOf(schemaName)),
        sourceHash,
        `${schemaName}: the same hash`
      );
      t.ok(await rowsUnchanged(fyo, item), `${schemaName}: unchanged`);
      await fyo.db.update(schemaName, {
        name: nameOf(schemaName),
        addedData: 'typed',
      });
      t.notOk(await rowsUnchanged(fyo, item), `${schemaName}: but not edited`);
    }
  });
});

test('a hash that an older version stored still counts', async (t) => {
  await work(unpack('v370', 'an older hash'), async (fyo) => {
    const row = await bare(fyo, 'Payment', NAME);
    await fyo.db.insert('Payment', {
      ...row,
      referenceId: 'as asked',
    } as DocValueMap);
    const item = async (missing: string[]) => ({
      schemaName: 'Payment',
      name: NAME,
      sourceHash: await olderSourceHash(fyo, 'Payment', NAME, missing),
    });
    const items = [await item([]), await item(['roundOff'])];
    t.notEqual(items[0].sourceHash, items[1].sourceHash, 'two older forms');
    const same = () => Promise.all(items.map((i) => rowsUnchanged(fyo, i)));
    t.deepEqual(await same(), [true, true], 'nothing edited');
    await fyo.db.update('Payment', { name: NAME, roundOff: fyo.pesa('0.01') });
    t.deepEqual(await same(), [false, false], 'a round-off since');
    await fyo.db.update('Payment', {
      name: NAME,
      roundOff: fyo.pesa(0),
      referenceId: 'edited',
    });
    t.deepEqual(await same(), [false, false], 'another change');
    await fyo.db.delete('Payment', NAME);
    t.deepEqual(await same(), [false, false], 'gone');
  });
});

test('emptying a field, or filling an empty one, is an edit', async (t) => {
  await work(unpack('v370', 'emptied'), async (fyo) => {
    const values: [string, unknown, unknown][] = [
      ['referenceId', 'TT-1', null],
      ['referenceId', 'TT-1', ''],
      ['clearanceDate', new Date('2026-12-02'), null],
      ['writeoff', fyo.pesa(2), fyo.pesa(0)],
    ];
    const row = await bare(fyo, 'Payment', NAME);
    await fyo.db.insert('Payment', row as DocValueMap);
    for (const [field, filled, empty] of values)
      for (const [was, now, what] of [
        [filled, empty, 'emptied'],
        [empty, filled, 'filled'],
      ]) {
        const set = (value: unknown) =>
          fyo.db.update('Payment', {
            name: NAME,
            [field]: value,
          } as DocValueMap);
        await set(was);
        const item = {
          schemaName: 'Payment',
          name: NAME,
          sourceHash: await sourceHashOf(fyo, 'Payment', NAME),
        };
        t.ok(await rowsUnchanged(fyo, item), `${field}: as it was`);
        await set(now);
        t.notOk(await rowsUnchanged(fyo, item), `${field}: ${String(what)}`);
      }
  });
});
