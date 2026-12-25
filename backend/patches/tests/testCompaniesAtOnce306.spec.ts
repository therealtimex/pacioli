/**
 * Issue 306: companies made at the same moment in one folder. Each new file is
 * built beside the company's under a temporary name (updateSchemas.ts); with
 * one name for the folder they wrote into each other's. Synthetic.
 */
import Database from 'better-sqlite3';
import fs from 'fs';
import os from 'os';
import path from 'path';
import test from 'tape';
import { DatabaseManager } from '../../database/manager';
import { temporaryPathFor } from '../updateSchemas';

const made: string[] = [];
const folder = (name: string) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `pacioli-306-${name}-`));
  made.push(dir);
  return dir;
};

const COUNTRIES = ['us', 'vn', 'in', 'sg'];

/** Makes the company file, or opens it; what went wrong, or null. */
async function make(
  file: string,
  country: string,
  open = false
): Promise<string | null> {
  const dm = new DatabaseManager();
  try {
    if (open) await dm.connectToDatabase(file, country);
    else await dm.createNewDatabase(file, country);
    return null;
  } catch (error) {
    return String(error).slice(0, 120);
  } finally {
    await dm.db?.close().catch(() => undefined);
  }
}

/** Its tables with their columns, and the patches it ran; or what is wrong. */
function read(file: string) {
  const db = new Database(file, { readonly: true });
  try {
    const check = db.pragma('integrity_check', { simple: true });
    if (check !== 'ok') return [String(check)];
    const tables = db
      .prepare(
        `select m.name || '.' || c.name || ' ' || c.type || ' ' || c."notnull"
           || ' ' || coalesce(c.dflt_value, '') as column
         from sqlite_master m, pragma_table_info(m.name) c
         where m.type = 'table' order by 1`
      )
      .all() as { column: string }[];
    const patches = db
      .prepare(`select name, failed from PatchRun order by name`)
      .all() as { name: string; failed: unknown }[];
    return [
      ...tables.map((t) => t.column),
      ...patches.map((p) => `patch ${p.name}${p.failed ? ' FAILED' : ''}`),
    ];
  } finally {
    db.close();
  }
}

test('issue 306: twelve companies at once in one folder', async (t) => {
  const dir = folder('at-once');
  const alone = new Map<string, string[]>();
  for (const country of COUNTRIES) {
    const file = path.join(folder('alone'), 'alone.books.db');
    t.equal(await make(file, country), null, `${country}, by itself`);
    alone.set(country, read(file));
    t.ok(
      read(file).includes('patch updateSchemas'),
      'built beside its file and swapped in'
    );
  }
  const all = Array.from({ length: 12 }, (_, i) => ({
    file: path.join(dir, `company-${i}.books.db`),
    country: COUNTRIES[i % COUNTRIES.length],
  }));
  t.deepEqual(
    await Promise.all(all.map(({ file, country }) => make(file, country))),
    all.map(() => null),
    'each is made'
  );
  for (const { file, country } of all)
    t.deepEqual(
      fs.existsSync(file) ? read(file) : 'no file',
      alone.get(country),
      `${path.basename(file)} is what it is made by itself`
    );
  t.deepEqual(
    fs.readdirSync(dir).sort(),
    all.map(({ file }) => path.basename(file)).sort(),
    'and nothing is left beside them'
  );
  t.end();
});

test('issue 306: books from before 0.5, opened at once in one folder', async (t) => {
  const dir = folder('old');
  const all = Array.from({ length: 8 }, (_, i) => ({
    file: path.join(dir, `old-${i}.books.db`),
    parties: Array.from({ length: 20 + i }, (_, k) => `Party ${i}-${k}`).sort(),
  }));
  const whole = new Map<string, string[]>();
  for (const { file, parties } of all) {
    t.equal(await make(file, 'us'), null, `${path.basename(file)} is made`);
    whole.set(file, read(file));
    const db = new Database(file);
    const needed = (
      db.pragma('table_info(Party)') as {
        name: string;
        notnull: number;
        dflt_value: unknown;
      }[]
    )
      .filter((c) => c.notnull && c.dflt_value === null && c.name !== 'name')
      .map((c) => c.name);
    const add = db.prepare(
      `insert into Party (${['name', ...needed].join(', ')})
       values (${['?', ...needed.map(() => `'x'`)].join(', ')})`
    );
    for (const name of parties) add.run(name);
    // As a file from before 0.5: no version, and not rebuilt yet.
    db.prepare(`delete from SingleValue where fieldname = 'version'`).run();
    const { changes } = db
      .prepare(`delete from PatchRun where name = 'updateSchemas'`)
      .run();
    db.close();
    t.equal(changes, 1, 'and is to be rebuilt when it opens');
  }
  t.deepEqual(
    await Promise.all(all.map(({ file }) => make(file, 'us', true))),
    all.map(() => null),
    'each opens'
  );
  for (const { file, parties } of all) {
    const name = path.basename(file);
    t.deepEqual(read(file), whole.get(file), `${name} is rebuilt`);
    const db = new Database(file, { readonly: true });
    const has = db.prepare(`select name from Party order by name`).all();
    db.close();
    t.deepEqual(
      (has as { name: string }[]).map((p) => p.name),
      parties,
      `${name} has its own parties`
    );
  }
  t.deepEqual(
    fs.readdirSync(dir).sort(),
    all.map(({ file }) => path.basename(file)).sort(),
    'and nothing is left beside them'
  );
  t.end();
});

test('issue 306: what a stopped run left is used again', async (t) => {
  const dir = folder('stopped');
  const file = path.join(dir, 'company.books.db');
  const before = path.join(folder('before'), 'before.books.db');
  await make(before, 'us');
  fs.copyFileSync(before, temporaryPathFor(file));
  const left = new Database(temporaryPathFor(file));
  left
    .prepare(`update PatchRun set name = 'of the stopped run' where name = ?`)
    .run('addUOMs');
  left.close();
  t.equal(await make(file, 'us'), null, 'the company is made');
  t.deepEqual(read(file), read(before), 'as without it');
  t.deepEqual(fs.readdirSync(dir), ['company.books.db'], 'and it is gone');
  t.end();
});

test('issue 306: the temporary name', (t) => {
  const long = `${'Công ty '.repeat(30)}.books.db`;
  const name = path.basename(temporaryPathFor(path.join('/books', long)));
  t.ok(Buffer.byteLength(name) < 60, 'is short for any company name');
  t.equal(
    path.dirname(temporaryPathFor('/books/a.db')),
    '/books',
    'is in the same folder, so that the swap is one rename'
  );
  t.notEqual(
    temporaryPathFor('/books/a.db'),
    temporaryPathFor('/books/b.db'),
    'is another one for another company'
  );
  t.equal(
    temporaryPathFor('/books/a.db'),
    temporaryPathFor('/books/a.db'),
    'is the same one each time for the same company'
  );
  t.end();
});

test('cleanup', (t) => {
  for (const dir of made) fs.rmSync(dir, { recursive: true, force: true });
  t.end();
});
