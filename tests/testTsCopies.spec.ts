/**
 * scripts/tsCopies.js: compiled copies for test runs. What matters is that a
 * copy is only ever used for the very file it was made from. A repository of
 * its own here, with this one's packages.
 */
import { spawn, spawnSync } from 'child_process';
import { createHash } from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import test from 'tape';

const ROOT = path.resolve(__dirname, '..');
const dir = fs.realpathSync(
  fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-ts-copies-'))
);
const folder = path.join(dir, 'copies');
const at = (...p: string[]) => path.join(dir, ...p);
const put = (file: string, text: string) => fs.writeFileSync(at(file), text);

const SAYS = (word: string) => `import { word } from './word';
type Long = {
  a: string;
};
const long: Long = { a: '${word}' };
console.log(long.a, word);
if (process.env.THROW) throw new Error('on line 7');
`;
const TSCONFIG = {
  compilerOptions: { target: 'es2020', sourceMap: true, strict: true },
};

const env = (more: Record<string, string>) => {
  const e: Record<string, string | undefined> = { ...process.env };
  for (const k of Object.keys(e))
    if (/^(TS_NODE_|PACIOLI_TS_|NODE_OPTIONS)/.test(k)) delete e[k];
  return {
    ...e,
    TS_NODE_COMPILER_OPTIONS: '{"module":"commonjs"}',
    TS_NODE_TRANSPILE_ONLY: 'true',
    PACIOLI_TS_COPIES: folder,
    ...more,
  };
};
const ARGS = ['--require', './scripts/tsCopies.js', 'says.ts'];
const run = (more: Record<string, string> = {}) => {
  const r = spawnSync(process.execPath, ARGS, {
    cwd: dir,
    env: env(more),
    encoding: 'utf8',
  });
  return { out: r.stdout.trim(), err: r.stderr, status: r.status };
};

const copies = () => fs.readdirSync(folder).sort();
const sha = (s: string) =>
  createHash('sha256')
    .update(`${Buffer.byteLength(s)}:`)
    .update(s)
    .digest('hex');
/** Makes the copies of says.ts say so: a run that uses one can be told. */
const mark = (whole = true) => {
  let marked = 0;
  for (const name of copies()) {
    const [first, ...rest] = fs
      .readFileSync(path.join(folder, name), 'utf8')
      .split('\n');
    const code = rest.join('\n').replace('console.log(', "console.log('COPY',");
    if (code === rest.join('\n')) continue;
    marked += 1;
    fs.writeFileSync(
      path.join(folder, name),
      `${whole ? sha(code) : first}\n${code}`
    );
  }
  return marked;
};
const empty = () => {
  fs.rmSync(folder, { recursive: true, force: true });
  fs.mkdirSync(folder);
};

test('ts copies: setup', (t) => {
  fs.mkdirSync(at('scripts'));
  fs.copyFileSync(
    path.join(ROOT, 'scripts', 'tsCopies.js'),
    at('scripts', 'tsCopies.js')
  );
  fs.symlinkSync(
    fs.realpathSync(path.join(ROOT, 'node_modules')),
    at('node_modules')
  );
  put('tsconfig.json', JSON.stringify(TSCONFIG));
  put('says.ts', SAYS('one'));
  put('word.ts', "export const word: string = 'word';\n");
  t.end();
});

test('ts copies: a folder that isn’t there, or none given', (t) => {
  t.equal(run().out, 'one word');
  t.notOk(fs.existsSync(folder), 'it isn’t made');
  t.equal(run({ PACIOLI_TS_COPIES: '' }).out, 'one word');
  t.end();
});

test('ts copies: only for the very file they were made from', (t) => {
  empty();
  t.equal(run().out, 'one word', 'compiled');
  t.equal(copies().length, 2, 'and both kept');
  t.equal(mark(), 1);
  t.equal(run().out, 'COPY one word', 'the next run uses them');
  put('says.ts', SAYS('two'));
  t.equal(run().out, 'two word', 'a changed file: compiled anew');
  put('says.ts', SAYS('one'));
  t.equal(run().out, 'COPY one word', 'back: its own copy again');
  put('word.ts', "export const word: string = 'other';\n");
  t.equal(run().out, 'COPY one other', 'a changed import too');
  put('word.ts', "export const word: string = 'word';\n");
  fs.mkdirSync(at('elsewhere'));
  fs.renameSync(at('says.ts'), at('elsewhere', 'says.ts'));
  fs.copyFileSync(at('word.ts'), at('elsewhere', 'word.ts'));
  const moved = spawnSync(
    process.execPath,
    [...ARGS.slice(0, 2), 'elsewhere/says.ts'],
    { cwd: dir, env: env({}), encoding: 'utf8' }
  );
  t.equal(moved.stdout.trim(), 'one word', 'the same bytes elsewhere');
  fs.renameSync(at('elsewhere', 'says.ts'), at('says.ts'));
  t.end();
});

test('ts copies: another compiler, or other settings: not used', (t) => {
  empty();
  run();
  mark();
  t.equal(run().out, 'COPY one word');
  t.equal(
    run({ TS_NODE_COMPILER_OPTIONS: '{"module":"commonjs","target":"es5"}' })
      .out,
    'one word',
    'options from the environment'
  );
  put(
    'tsconfig.json',
    JSON.stringify({
      compilerOptions: { ...TSCONFIG.compilerOptions, target: 'es2019' },
    })
  );
  t.equal(run().out, 'one word', 'tsconfig.json');
  put('tsconfig.json', JSON.stringify(TSCONFIG));
  t.equal(run().out, 'COPY one word');
  const script = fs.readFileSync(at('scripts', 'tsCopies.js'), 'utf8');
  put('scripts/tsCopies.js', `${script}\n// changed\n`);
  t.equal(run().out, 'one word', 'the script itself');
  put('scripts/tsCopies.js', script);
  put('says.ts', `${SAYS('one')}const n: number = 'text';\n`);
  t.equal(run().out, 'one word', 'types aren’t looked at');
  const typed = run({ TS_NODE_TRANSPILE_ONLY: 'false' });
  t.match(typed.err, /TS2322/, 'a run that wants types gets them');
  put('says.ts', SAYS('one'));
  t.end();
});

test('ts copies: one that isn’t whole', (t) => {
  empty();
  run();
  mark(false);
  t.equal(run().out, 'one word', 'changed since it was written');
  for (const name of copies()) fs.truncateSync(path.join(folder, name), 100);
  t.equal(run().out, 'one word', 'cut short');
  for (const name of copies()) fs.truncateSync(path.join(folder, name), 0);
  t.equal(run().out, 'one word', 'empty');
  t.equal(mark(), 1, 'and it is written again');
  t.equal(run().out, 'COPY one word');
  t.end();
});

test('ts copies: an error names the line of the source', (t) => {
  empty();
  const trace = () => run({ THROW: '1' }).err.match(/says\.ts:\d+(:\d+)?/g);
  const alone = run({ THROW: '1', PACIOLI_TS_COPIES: '' }).err.match(
    /says\.ts:\d+(:\d+)?/g
  );
  t.ok(alone?.includes('says.ts:7:30'), JSON.stringify(alone));
  t.deepEqual(trace(), alone, 'compiled');
  t.deepEqual(trace(), alone, 'from the copy');
  t.end();
});

test('ts copies: a folder that can’t be written to', (t) => {
  empty();
  fs.rmdirSync(folder);
  fs.writeFileSync(folder, 'a file');
  t.equal(run().out, 'one word');
  fs.rmSync(folder);
  t.end();
});

test('ts copies: several runs at once', async (t) => {
  empty();
  const outs = await Promise.all(
    Array.from(
      { length: 6 },
      () =>
        new Promise<string>((done) => {
          const child = spawn(process.execPath, ARGS, {
            cwd: dir,
            env: env({}),
          });
          let out = '';
          child.stdout.on('data', (d) => (out += String(d)));
          child.on('close', () => done(out.trim()));
        })
    )
  );
  t.deepEqual([...new Set(outs)], ['one word']);
  t.equal(copies().length, 2, 'nothing half done is left');
  t.end();
});

test('ts copies: --fill', (t) => {
  fs.rmSync(folder, { recursive: true, force: true });
  const git = (...args: string[]) => spawnSync('git', args, { cwd: dir });
  put('.gitignore', 'node_modules\ncopies\nelsewhere\n');
  git('init', '-q');
  git('add', '.');
  const fill = (...args: string[]) =>
    spawnSync(process.execPath, ['scripts/tsCopies.js', ...args], {
      cwd: dir,
      env: env({ TS_NODE_COMPILER_OPTIONS: '', PACIOLI_TS_COPIES: '' }),
      encoding: 'utf8',
    });
  const r = fill('--fill', folder);
  t.equal(r.status, 0, r.stderr);
  t.match(r.stdout, /: 2 compiled files in /, 'both .ts files');
  const made = copies();
  t.equal(mark(), 1);
  t.equal(run().out, 'COPY one word', 'they are those that a run looks for');
  t.deepEqual(copies(), made, 'which adds none');
  put('says.ts', 'const = ;\n');
  const bad = fill('--fill', folder);
  t.equal(bad.status, 1, 'a file that can’t be compiled fails it');
  t.match(bad.stderr, /says\.ts/);
  for (const wrong of [[], ['--fill'], ['--clear', folder]])
    t.equal(fill(...wrong).status, 1, `usage: ${wrong.join(' ')}`);
  t.end();
});

test('ts copies: runner.sh takes them in a test run only', (t) => {
  empty();
  put('plain.ts', "console.log('1' as string);\n");
  const runner = (more: Record<string, string>) =>
    spawnSync(path.join(ROOT, 'scripts', 'runner.sh'), [at('plain.ts')], {
      cwd: ROOT,
      env: { ...env(more), TS_NODE_TRANSPILE_ONLY: 'true' },
      encoding: 'utf8',
    }).stdout.trim();
  t.equal(runner({ IS_TEST: '' }), '1');
  t.equal(copies().length, 0, 'not outside a test run');
  t.equal(runner({ IS_TEST: 'true' }), '1');
  t.equal(copies().length, 1, 'in a test run');
  mark();
  t.equal(runner({ IS_TEST: 'true' }), 'COPY 1');
  t.equal(runner({ IS_TEST: '' }), '1');
  t.equal(runner({ IS_TEST: 'true', PACIOLI_TS_COPIES: '' }), '1', 'or off');
  t.end();
});

test('cleanup', (t) => {
  fs.rmSync(dir, { recursive: true, force: true });
  t.end();
});
