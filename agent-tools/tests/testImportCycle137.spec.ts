/**
 * core r137 (lead; found by core-dev-2): testPrintPdfVietnam failed when run
 * alone ('schemaName: must be one of , , , "SalesOrder", "PurchaseOrder"').
 * A load that entered the tool layer at agent-tools/helpers (as
 * tools/funds → tools/journal → helpers does) went helpers → approvals →
 * einvoice/noSymbol → issues → request → print/printModel → helpers, which
 * was still loading: printModel's PRINTABLE read SALES_INVOICE,
 * PURCHASE_INVOICE and PAYMENT as undefined. helpers and printModel now take
 * the content hash from the core (models/posting/postingContent), not from
 * approvals.
 *
 * In the suite a spec shares its process and module cache with others, so
 * "import it first" holds only in a fresh process: each entry is loaded in
 * its own node, as test.sh loads TypeScript.
 */
import { spawnSync } from 'child_process';
import path from 'path';
import test from 'tape';

const root = path.resolve(__dirname, '..', '..');

/** PRINTABLE as a fresh process sees it after loading `entry` first. */
function printableAfter(entry: string): { list: unknown; stderr: string } {
  const script = `
    require(${JSON.stringify(path.join(root, entry))});
    const { PRINTABLE } = require(${JSON.stringify(
      path.join(root, 'agent-tools/print/printModel.ts')
    )});
    process.stdout.write(JSON.stringify(PRINTABLE));
  `;
  const run = spawnSync(
    process.execPath,
    [
      '--require',
      'ts-node/register',
      '--require',
      'tsconfig-paths/register',
      '-e',
      script,
    ],
    {
      cwd: root,
      encoding: 'utf8',
      env: {
        ...process.env,
        TS_NODE_TRANSPILE_ONLY: 'true',
        TS_NODE_COMPILER_OPTIONS: '{"module":"commonjs"}',
      },
      timeout: 120000,
    }
  );
  let list: unknown = null;
  try {
    list = JSON.parse(run.stdout);
  } catch {
    list = run.stdout;
  }
  return { list, stderr: run.stderr.slice(0, 2000) };
}

const EXPECTED = [
  'SalesInvoice',
  'PurchaseInvoice',
  'Payment',
  'SalesOrder',
  'PurchaseOrder',
];

for (const entry of [
  'agent-tools/helpers.ts',
  'agent-tools/tools/funds.ts',
  'agent-tools/tools/journal.ts',
  'agent-tools/approvals.ts',
  'agent-tools/print/printModel.ts',
]) {
  test(`loaded first, ${entry} leaves printModel's PRINTABLE whole`, (t) => {
    const { list, stderr } = printableAfter(entry);
    t.deepEqual(list, EXPECTED, stderr ? `stderr: ${stderr}` : 'every name');
    t.end();
  });
}
