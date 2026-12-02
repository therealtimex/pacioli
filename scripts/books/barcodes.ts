/**
 * yarn books:duplicate-barcodes --db <company file> [--json]
 *
 * Lists the items of a company file that share a code, as a barcode or an
 * item code, in any spelling (scripts/books/duplicateBarcodes.ts).
 * Read-only. Such an item can't be saved again until one of them changes
 * its code: change one, then save. The output names items of that company: keep it out of the
 * repository and notes when the file is real company data (shared rule 9).
 */
import { duplicateBarcodes } from './duplicateBarcodes';

const args = process.argv.slice(2);
const at = args.indexOf('--db');
const dbPath = at >= 0 ? args[at + 1] : undefined;
if (!dbPath) {
  // eslint-disable-next-line no-console
  console.error(
    'usage: yarn books:duplicate-barcodes --db <company file> [--json]'
  );
  process.exit(2);
}
const found = duplicateBarcodes(dbPath);
if (args.includes('--json')) {
  // eslint-disable-next-line no-console
  console.log(JSON.stringify(found, null, 2));
} else {
  for (const f of found) {
    // eslint-disable-next-line no-console
    console.log(
      `${f.key}: ${f.items
        .map(
          (i) =>
            `"${i.name}" (${i.column === 'barcode' ? 'barcode' : 'item code'} ${
              i.code
            })`
        )
        .join(', ')}`
    );
  }
  // eslint-disable-next-line no-console
  console.log(
    `${found.length} code(s) shared by more than one item${
      found.length
        ? ': change all but one of each, then save the item again.'
        : '.'
    }`
  );
}
process.exit(found.length ? 1 : 0);
