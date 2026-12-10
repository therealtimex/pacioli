/**
 * core r102b (verifier r66 R1 and S3-1): spec files that once leaked into
 * the next one, run together in one tape process as scripts/test.sh runs
 * named files. Each earlier file compiled pages bound to the real
 * lib/download, so testUiR146's tt99 CSV and PDF saved only the PDF
 * ("VN-B0x-DN: both saved", 3 failing). Each pair must be green together.
 */
import { spawnSync } from 'child_process';
import path from 'path';
import test from 'tape';

const ROOT = path.resolve(__dirname, '../..');
const PAIRS: [string, string][] = [
  ['ui/tests/testPayrollTaxesPage.spec.ts', 'ui/tests/testUiR146.spec.ts'],
  ['ui/tests/testNonprofitWords.spec.ts', 'ui/tests/testUiR146.spec.ts'],
];

for (const [first, then] of PAIRS)
  test(`${path.basename(first)} then ${path.basename(
    then
  )}, in one process: green`, (t) => {
    const env = { ...process.env };
    // One process, whatever the parent run was asked for.
    delete env.PACIOLI_TEST_SHARDS;
    delete env.PACIOLI_TEST_TIMES;
    delete env.PACIOLI_TEST_RECORD_TIMES;
    const out = spawnSync('sh', ['scripts/test.sh', first, then], {
      cwd: ROOT,
      env,
      encoding: 'utf8',
      timeout: 600_000,
    });
    const text = `${out.stdout}${out.stderr}`.replace(/\u001b\[[0-9;]*m/g, '');
    const failing = text.match(/^ *✖ .*$/gm) ?? [];
    t.deepEqual(
      [out.status, failing],
      [0, []],
      `exit 0, nothing failing${
        failing.length ? `: ${failing.join(' | ')}` : ''
      }`
    );
    t.ok(/^ *passing: +[0-9]+$/m.test(text), 'a passing line');
    t.end();
  });
