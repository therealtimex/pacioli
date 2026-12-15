/**
 * Pacioli (task tl1, Refs #166): run-month's check [6] reads each
 * company currency's minor unit from check-invariants.mjs's own ISO 4217
 * table, kept apart from the app on purpose. A currency missing from it
 * fails check [6] for that country (PLN did: Polish run-month was 175/177).
 *
 * - Every currency the setup's countries use is in the table.
 * - Each exponent agrees with fixtures/iso4217MinorUnits.json where that
 *   lists it: two sources written apart have to agree.
 * - Task cur1 (#168): setup offers List One codes only, and the withdrawn
 *   codes it gave before (fixtures/withdrawnCurrencies.json) stay in the
 *   table, for the books set up with one.
 * - Task cur2 (#168): each withdrawn code reads in the table as the app
 *   rounds it: at its decimals, or in the UNROUNDED line when the app finds
 *   no decimal minor unit (MRO's 5 khoums; STD with none).
 * - The table is read as text (the script runs on load, so it can't be
 *   imported). Its shape is checked line by line, so a change of shape
 *   fails here loudly instead of reading too few currencies.
 */
import fs from 'fs';
import path from 'path';
import test from 'tape';
import { knownCurrencies } from 'server/companySetup';
import { getCurrencyMinorUnit } from 'utils/currency';

const ROOT = path.join(__dirname, '..');
const SCRIPT = path.join(ROOT, 'tests', 'invariants', 'check-invariants.mjs');
const OPEN = 'const ISO_MINOR_UNIT = {';

/** The table's entries, or the reasons its text isn't in the expected shape. */
function readTable(text: string): {
  table: Map<string, number>;
  problems: string[];
} {
  const table = new Map<string, number>();
  const problems: string[] = [];
  const at = text.indexOf(OPEN);
  if (at === -1 || text.indexOf(OPEN, at + 1) !== -1) {
    problems.push(`"${OPEN}" should appear exactly once`);
    return { table, problems };
  }
  const end = text.indexOf('\n};', at);
  if (end === -1) {
    problems.push('the table has no closing "};" on its own line');
    return { table, problems };
  }
  const body = text.slice(at + OPEN.length, end).split('\n');
  for (const line of body) {
    const l = line.trim();
    if (l === '' || l.startsWith('//')) continue;
    if (!/^([A-Z]{3}: [0-4],\s*)+$/.test(l)) {
      problems.push(`a line not of "CODE: digit," pairs: ${l}`);
      continue;
    }
    for (const m of l.matchAll(/([A-Z]{3}): ([0-4]),/g)) {
      if (table.has(m[1])) problems.push(`${m[1]} listed twice`);
      table.set(m[1], Number(m[2]));
    }
  }
  return { table, problems };
}

const { table, problems } = readTable(fs.readFileSync(SCRIPT, 'utf8'));
const UNROUNDED_LINE = /^const UNROUNDED = new Set\(\[(.*)\]\);$/m;

/** Task cur2: the codes the UNROUNDED line lists, or why it can't be read. */
function readUnrounded(text: string): { codes: string[]; problems: string[] } {
  const found = text.match(new RegExp(UNROUNDED_LINE.source, 'gm')) ?? [];
  if (found.length !== 1)
    return {
      codes: [],
      problems: [
        `"const UNROUNDED = new Set([...]);" should appear once as one line (${found.length})`,
      ],
    };
  const inner = UNROUNDED_LINE.exec(found[0])![1].trim();
  const parts = inner ? inner.split(',').map((x) => x.trim()) : [];
  const problems = parts
    .filter((x) => !/^'[A-Z]{3}'$/.test(x))
    .map((x) => `not a quoted 3-letter code: ${x}`);
  return { codes: parts.map((x) => x.slice(1, -1)), problems };
}

const unrounded = readUnrounded(fs.readFileSync(SCRIPT, 'utf8'));
const setup = [...knownCurrencies()].sort();
const iso = (
  JSON.parse(
    fs.readFileSync(
      path.join(ROOT, 'fixtures', 'iso4217MinorUnits.json'),
      'utf8'
    )
  ) as { minorUnits: Record<string, number> }
).minorUnits;
const withdrawn = (
  JSON.parse(
    fs.readFileSync(
      path.join(ROOT, 'fixtures', 'withdrawnCurrencies.json'),
      'utf8'
    )
  ) as { withdrawnCurrencies: Record<string, unknown> }
).withdrawnCurrencies;

test('check-invariants ISO table: read in its expected shape', (t) => {
  t.deepEqual(problems, [], 'every line is "CODE: digit," pairs or a comment');
  t.ok(
    table.size >= setup.length && setup.length >= 100,
    `${table.size} currencies read, the setup's ${setup.length} (never 0)`
  );
  t.ok(
    /ISO_MINOR_UNIT\[currency\]/.test(fs.readFileSync(SCRIPT, 'utf8')),
    'check [6] still reads the table by the company currency'
  );
  t.ok(
    /UNROUNDED\.has\(currency\)/.test(fs.readFileSync(SCRIPT, 'utf8')),
    'and the UNROUNDED line (task cur2)'
  );
  t.end();
});

test("check-invariants ISO table: every currency the setup's countries use", (t) => {
  t.deepEqual(
    setup.filter((c) => !table.has(c)),
    [],
    'none missing (a missing one fails run-month check [6] for its country)'
  );
  for (const c of ['VND', 'USD', 'SGD', 'JPY', 'INR', 'PLN'])
    t.ok(setup.includes(c) && table.has(c), `${c}: offered and in the table`);
  t.equal(table.get('PLN'), 2, 'PLN: 2 decimals');
  t.end();
});

test('check-invariants ISO table: agrees with fixtures/iso4217MinorUnits.json', (t) => {
  const differ = [...table]
    .filter(([c, d]) => c in iso && iso[c] !== d)
    .map(([c, d]) => `${c}: table ${d}, fixture ${iso[c]}`);
  t.deepEqual(differ, [], 'no exponent differs');
  // #168 (task cur1): setup offers List One codes only, so none is missing.
  t.deepEqual(
    setup.filter((c) => !(c in iso)),
    [],
    "every currency the setup's countries use is in List One"
  );
  t.end();
});

test('check-invariants ISO table: the withdrawn codes existing books hold', (t) => {
  // #168: companies set up with a code countryInfo gave before task cur1
  // keep it, so run-month's check [6] still has to know it.
  const old = Object.keys(withdrawn);
  t.ok(old.length >= 12, `${old.length} withdrawn codes (never 0)`);
  t.deepEqual(unrounded.problems, [], 'the UNROUNDED line reads');
  t.deepEqual(
    unrounded.codes.filter((c) => table.has(c)),
    [],
    'no code is both in the table and unrounded'
  );
  t.deepEqual(
    old.filter((c) => !table.has(c) && !unrounded.codes.includes(c)),
    [],
    'every one is in the table or unrounded'
  );
  // Task cur2 (#168): the table says what the app does, code by code.
  t.deepEqual(
    old
      .map((c) => [c, getCurrencyMinorUnit(c)?.decimals ?? null] as const)
      .filter(([c, app]) =>
        app === null ? !unrounded.codes.includes(c) : table.get(c) !== app
      )
      .map(
        ([c, app]) => `${c}: app ${String(app)}, table ${String(table.get(c))}`
      ),
    [],
    'each as the app rounds it: at its decimals, or unrounded'
  );
  t.deepEqual(
    [...unrounded.codes].sort(),
    ['MRO', 'STD'],
    'MRO (5 khoums) and STD (no units) are the unrounded ones'
  );
  t.deepEqual(
    unrounded.codes.filter((c) => !old.includes(c)),
    [],
    'only withdrawn codes are unrounded'
  );
  t.deepEqual(
    old.filter((c) => setup.includes(c) || c in iso),
    [],
    'none is offered by setup or in List One'
  );
  t.end();
});

test('check-invariants ISO table: the shape check refuses what it should', (t) => {
  const ok = `x\n${OPEN}\n  // c\n  AAA: 2, BBB: 0,\n};\n`;
  t.deepEqual(readTable(ok).problems, [], 'a good table');
  t.equal(readTable(ok).table.size, 2, 'two read');
  t.ok(readTable('nothing').problems.length, 'no table');
  t.ok(readTable(`${OPEN}\n  AAA: 2,\n`).problems.length, 'no closing line');
  t.ok(
    readTable(`${OPEN}\n  AAA: 2, BBB: '2',\n};`).problems.length,
    'a value in another form'
  );
  t.ok(
    readTable(`${OPEN}\n  ...OTHER,\n};`).problems.length,
    'a spread in place of entries'
  );
  t.ok(
    readTable(`${OPEN}\n  AAA: 2, AAA: 3,\n};`).problems.length,
    'a code twice'
  );
  t.end();
});
