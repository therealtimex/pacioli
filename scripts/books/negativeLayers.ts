/**
 * yarn books:negative-stock-layers --db <company file> [--list] [--json]
 *
 * Counts the items and locations of a company file whose stock the
 * valuation replay leaves in layers valued below zero
 * (scripts/books/negativeStockLayers.ts); `--list` names them. Read-only;
 * it repairs nothing. Exit 1 when there are any, 0 when none, 2 on usage.
 * Names are of that company: keep `--list` output out of the repository
 * and notes when the file is real company data (shared rule 9).
 */
import { negativeStockLayersIn } from './negativeStockLayers';

const args = process.argv.slice(2);
const at = args.indexOf('--db');
const dbPath = at >= 0 ? args[at + 1] : undefined;
if (!dbPath) {
  // eslint-disable-next-line no-console
  console.error(
    'usage: yarn books:negative-stock-layers --db <company file> [--list] [--json]'
  );
  process.exit(2);
}
const found = negativeStockLayersIn(dbPath);
if (args.includes('--json')) {
  // eslint-disable-next-line no-console
  console.log(JSON.stringify(found, null, 2));
} else {
  if (args.includes('--list')) {
    for (const f of found) {
      // eslint-disable-next-line no-console
      console.log(
        `${f.item} at ${f.location}${f.batch ? ` (batch ${f.batch})` : ''}: ${
          f.quantity
        } unit(s) valued ${f.value}`
      );
    }
  }
  // eslint-disable-next-line no-console
  console.log(
    `${found.length} item and location(s) with stock valued below zero${
      found.length
        ? ': goods go out from there at a cost of 0 until new ones make up for it; tell the accountant.'
        : '.'
    }`
  );
}
process.exit(found.length ? 1 : 0);
