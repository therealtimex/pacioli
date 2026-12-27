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
 *
 * Issue 237: the same with the control rules. controls/duplicates loaded first
 * came back to controls/findings through a party's statement, and its rules'
 * list had no name for the two duplicate rules, for as long as the process
 * ran: testPartOfInvoice340 failed in a group after testBilledAgainReads343.
 * Their names are now in controls/rules, which imports nothing.
 */
import { spawnSync } from 'child_process';
import path from 'path';
import test from 'tape';
import { wholeList } from '../controls/rules';

const root = path.resolve(__dirname, '..', '..');

/** What a fresh process has under `name` of `file` after loading `entry` first. */
function listAfter(
  entry: string,
  file: string,
  name: string
): { list: unknown; stderr: string } {
  const script = `
    require(${JSON.stringify(path.join(root, entry))});
    const list = require(${JSON.stringify(path.join(root, file))}).${name};
    process.stdout.write(JSON.stringify(list));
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
    const { list, stderr } = listAfter(
      entry,
      'agent-tools/print/printModel.ts',
      'PRINTABLE'
    );
    t.deepEqual(list, EXPECTED, stderr ? `stderr: ${stderr}` : 'every name');
    t.end();
  });
}

const RULES = [
  'DUPLICATE_BILL',
  'DUPLICATE_PAYMENT',
  'UNSUPPORTED_MANUAL_JE',
  'UNUSUAL_PAIR',
  'PRICE_CREEP',
];

for (const entry of [
  'agent-tools/controls/duplicates.ts',
  'agent-tools/controls/journal.ts',
  'agent-tools/controls/morningWords.ts',
  'agent-tools/controls/prices.ts',
  'agent-tools/tools/controls.ts',
]) {
  test(`loaded first, ${entry} leaves the control rules whole`, (t) => {
    const { list, stderr } = listAfter(
      entry,
      'agent-tools/controls/findings.ts',
      'RULE_SET.map((r) => [r.rule, Object.keys(r.settings).length > 0])'
    );
    t.deepEqual(
      list,
      RULES.map((rule) => [rule, true]),
      stderr ? `stderr: ${stderr}` : 'every name, with its settings'
    );
    t.end();
  });
}

test('a rules’ list that isn’t whole stops the program', (t) => {
  const one = { rule: 'A', settings: { days: 1 } };
  const two = { rule: 'B', settings: { days: 2 } };
  const none = undefined as unknown as string;
  t.deepEqual(wholeList(['A', 'B'], [one, two]), [one, two], 'whole: as given');
  for (const [names, list, what] of [
    [[none, 'B'], [{ ...one, rule: none }, two], /rule 1 \(undefined\)/],
    [['A', 'B'], [one, { ...two, rule: none }], /rule 2 \(undefined\)/],
    [['A', none], [one, two], /rule 2 \(B\)/],
    [['A', 'B'], [one, { ...two, settings: {} }], /rule 2 \(B\)/],
    [['A', 'B'], [one], /1 rules, 2 names/],
  ] as [string[], typeof one[], RegExp][])
    t.throws(() => wholeList(names, list), what, String(what));
  t.end();
});
