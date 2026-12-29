/**
 * .github/workflows/named-specs.yml and scripts/namedSpecs.js: a person types
 * the names of spec files, and only those run. Nothing typed reaches a shell,
 * and a wrong or empty list never becomes the whole suite.
 */
import { spawnSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import test from 'tape';

const ROOT = path.join(__dirname, '..', '..');
const SCRIPT = path.join(ROOT, 'scripts', 'namedSpecs.js');
const OWN = 'tests/harness/testNamedSpecs.spec.ts';
const OTHER = 'tests/harness/testReleaseRuns.spec.ts';
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { namedSpecs } = require(SCRIPT) as {
  namedSpecs: (
    text: string,
    known: string[]
  ) => { files: string[]; wrong: string[] };
};
const listed = (specs?: string) => {
  const env: NodeJS.ProcessEnv = { ...process.env, SPECS: specs };
  if (specs === undefined) delete env.SPECS;
  const r = spawnSync(process.execPath, [SCRIPT, '--list'], {
    env,
    encoding: 'utf8',
  });
  return { code: r.status, out: r.stdout, err: r.stderr };
};

test('named specs: each name once, however they are divided', (t) => {
  t.deepEqual(
    namedSpecs(' a.spec.ts\r\n b c/b.spec.ts, a.spec.ts\t,', [
      'a.spec.ts',
      'b c/b.spec.ts',
      'c.spec.ts',
    ]),
    { files: ['a.spec.ts', 'b c/b.spec.ts'], wrong: [] },
    'also one in a folder with a space'
  );
  t.deepEqual(
    namedSpecs('a.ts,a.spec.ts', ['a.ts', 'a.spec.ts']),
    { files: ['a.spec.ts'], wrong: ['a.ts'] },
    'a file that git has, but no spec'
  );
  const r = listed(`${OWN},${OTHER}`);
  t.equal(r.code, 0, r.err);
  t.equal(r.out, `2 spec file(s):\n  ${OWN}\n  ${OTHER}\n`);
  t.end();
});

test('named specs: a wrong name stops the run, and so does none', (t) => {
  for (const wrong of [
    'tests/harness/noSuch.spec.ts',
    'package.json',
    'tests/harness/*.spec.ts',
    `./${OWN}`,
    `tests/../${OWN}`,
    path.join(ROOT, OWN),
    '--shards=9',
    '$(id).spec.ts',
    ';id;.spec.ts',
    '`id`.spec.ts',
    `${OTHER} ${OTHER}`,
    '::error::x.spec.ts',
    '##[error]x.spec.ts',
  ]) {
    const r = listed(`${OWN}, ${wrong}`);
    t.equal(r.code, 2, wrong);
    t.equal(r.out, '', 'and nothing is listed');
    const said = /^Not a spec file of this commit: (".*")\n$/.exec(r.err);
    t.equal(said && JSON.parse(said[1]), wrong, 'it says which');
    t.notOk(/^\s*::|##\[/m.test(r.err), 'in no form that GitHub obeys');
  }
  for (const none of [undefined, '', ' \n ,']) {
    const r = listed(none);
    t.equal(r.code, 2, `${JSON.stringify(none)}: not the whole suite`);
    t.match(r.err, /nothing was run/);
  }
  t.end();
});

test('named specs: the workflow is by hand, reads only, and has no input in a command', (t) => {
  const text = fs
    .readFileSync(
      path.join(ROOT, '.github', 'workflows', 'named-specs.yml'),
      'utf8'
    )
    .split('\n')
    .filter((l) => !/^\s*#/.test(l))
    .join('\n');
  t.match(text, /^on:\n {2}workflow_dispatch:\n {4}inputs:\n/m);
  t.notOk(
    /^ {2}(push|pull_request\w*|schedule|workflow_run|repository_dispatch|workflow_call):/m.test(
      text
    ),
    'nothing else starts it'
  );
  t.deepEqual(
    text.match(/^ *permissions:\n(?: +.*\n)*/gm),
    ['permissions:\n  contents: read\n'],
    'it may only read'
  );
  t.notOk(/secrets|github\.token/i.test(text), 'no secret');
  t.match(text, /persist-credentials: false/);
  t.deepEqual(
    (text.match(/^.*\$\{\{.*$/gm) ?? []).map((l) => l.trim()),
    [
      'SPECS: ${{ inputs.specs }}',
      'SPECS: ${{ inputs.specs }}',
      'TZ: ${{ inputs.tz }}',
    ],
    'what was typed is only ever a variable'
  );
  t.deepEqual(
    (text.match(/^ +run: .*$/gm) ?? []).map((l) => l.trim()),
    [
      'run: node scripts/namedSpecs.js --list',
      'run: sudo apt-get update && sudo apt-get install -y zsh',
      'run: yarn install --frozen-lockfile',
      'run: node scripts/namedSpecs.js',
    ]
  );
  t.end();
});
