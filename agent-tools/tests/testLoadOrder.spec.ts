/**
 * No file reads another one's export before that is set, whichever of them is
 * loaded first.
 *
 * Files that import each other in a circle load in an order that depends on
 * where a process enters it. The server always enters at the same place; the
 * specs of a group enter anywhere. Up to v0.4.81, a process that loaded
 * tools/payroll first had get_pit_return without its month, one that loaded
 * lineDimensions first had journal lines without cost centre and project, and
 * one that loaded InvoiceItem, Transfer or tools/booksCheck first stopped at
 * once. Before v0.4.79 a refund by journal entry was refused that way in some
 * groups of a run and not in others.
 *
 * What to do when this is red: the line names the reader and what it reads too
 * early. Move that export into a file of its own that imports nothing of the
 * circle (payroll/inputs, dimensionInputs), or read it inside a function.
 */
import { spawnSync } from 'child_process';
import path from 'path';
import test from 'tape';

const root = path.resolve(__dirname, '..', '..');

interface Orders {
  files: number;
  circles: number[];
  early: { what: string; first: string[] }[];
  threw: string[];
}

function orders(...folders: string[]): {
  found: Orders | null;
  stderr: string;
} {
  const run = spawnSync(
    process.execPath,
    [
      '--require',
      'ts-node/register',
      '--require',
      'tsconfig-paths/register',
      path.join(__dirname, 'loadOrder.cjs'),
      ...folders,
    ],
    {
      cwd: root,
      encoding: 'utf8',
      env: {
        ...process.env,
        TS_NODE_TRANSPILE_ONLY: 'true',
        TS_NODE_COMPILER_OPTIONS: '{"module":"commonjs"}',
      },
      maxBuffer: 16 * 1024 * 1024,
      timeout: 600000,
    }
  );
  try {
    const line = run.stdout.trim().split('\n').at(-1) ?? '';
    return { found: JSON.parse(line) as Orders, stderr: run.stderr };
  } catch {
    return { found: null, stderr: `${run.signal ?? ''} ${run.stderr}` };
  }
}

test('load order: a circle with an early read is seen', (t) => {
  // Two files made for this: `inputs` is read by `tool` while it is unset.
  const { found, stderr } = orders('agent-tools/tests/fixtures/loadOrder');
  t.ok(found, `the orders were tried ${found ? '' : stderr.slice(0, 500)}`);
  t.deepEqual(found?.circles, [2], 'one circle of two files');
  const folder = 'agent-tools/tests/fixtures/loadOrder';
  t.deepEqual(
    found?.early,
    [
      {
        what: `${folder}/tool.ts reads inputs of ${folder}/shared.ts`,
        first: [`${folder}/shared.ts`],
      },
    ],
    'the early read, with the file that has to be first for it'
  );
  t.end();
});

test('load order: no early read in the server, the tools, the models', (t) => {
  const { found, stderr } = orders('agent-tools', 'server', 'models');
  t.ok(found, `the orders were tried ${found ? '' : stderr.slice(0, 500)}`);
  t.ok((found?.files ?? 0) > 1200, `all files were loaded (${found?.files})`);
  t.ok(
    (found?.circles[0] ?? 0) > 1,
    `each file of ${found?.circles.length} circles was the first one once`
  );
  t.deepEqual(
    found?.early.map(
      (e) => `${e.what} (${e.first.length} first, such as ${e.first[0]})`
    ),
    [],
    'nothing is read before it is set'
  );
  t.deepEqual(found?.threw, [], 'every file can be the first one');
  t.end();
});
