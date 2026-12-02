/**
 * yarn books:non-nfc --db <company file> [--list] [--json]
 *
 * Counts, per table, the record names (and name-like columns) a company file
 * holds that aren't in Unicode NFC (scripts/books/namesNotNfc.ts). Read-only.
 * `--list` prints each name, escaped (\u....) so its combining marks show;
 * `--json` prints everything. Names are that company's data: keep the
 * output out of the repository and notes when the file is real company
 * data (shared rule 9). The counts alone name nothing.
 *
 * Exit 1 when any are found, 0 when none, 2 on a usage error.
 */
import { countsOf, namesNotNfc } from './namesNotNfc';

const args = process.argv.slice(2);
const at = args.indexOf('--db');
const dbPath = at >= 0 ? args[at + 1] : undefined;
if (!dbPath) {
  // eslint-disable-next-line no-console
  console.error(
    'usage: yarn books:non-nfc --db <company file> [--list] [--json]'
  );
  process.exit(2);
}
const found = namesNotNfc(dbPath);
const escaped = (s: string) =>
  [...s]
    .map((ch) =>
      ch.charCodeAt(0) > 0x7e
        ? `\\u${ch.charCodeAt(0).toString(16).padStart(4, '0')}`
        : ch
    )
    .join('');
if (args.includes('--json')) {
  // eslint-disable-next-line no-console
  console.log(JSON.stringify({ counts: countsOf(found), found }, null, 2));
} else {
  if (args.includes('--list')) {
    for (const f of found) {
      // eslint-disable-next-line no-console
      console.log(
        `${f.table}.${f.column} ${f.value} [${escaped(f.value)}]${
          f.collides ? ' (its NFC form is stored too)' : ''
        }`
      );
    }
  }
  for (const c of countsOf(found)) {
    // eslint-disable-next-line no-console
    console.log(
      `${c.table}.${c.column}: ${c.count} not NFC${
        c.collides ? `, ${c.collides} whose NFC form is stored too` : ''
      }`
    );
  }
  // eslint-disable-next-line no-console
  console.log(`${found.length} name(s) not in NFC.`);
}
process.exit(found.length ? 1 : 0);
