/**
 * Issue 374: a built app starts from the code the build translated
 * (server/translate.js, server/register.js), and never from an older one
 * than its source. On a small app of its own, in a scratch folder.
 */
import { spawnSync } from 'child_process';
import fs from 'fs';
import http from 'http';
import { AddressInfo } from 'net';
import os from 'os';
import path from 'path';
import test from 'tape';
import packageJson from '../../package.json';
import { startServer } from '../app';
import { Router } from '../http';
import { registerRoutes } from '../routes';

const root = path.resolve(__dirname, '..', '..');

const FILES: Record<string, string> = {
  'server/app.ts': `import { twice } from 'utils/twice';
const own = require('../vendor/own.cjs');
const plain = require('./plain');
export const say = (n: number): string =>
  [twice(n), own.says, plain.says, typeof require('lodash').get].join(' ');
`,
  'server/index.ts': `import { say } from './app';
import { fails } from 'utils/twice';
if (process.env.FAIL) fails();
console.log(say(21));
console.log(
  Object.keys(require.cache).some((f) => f.includes('/typescript/'))
    ? 'compiler'
    : 'no compiler'
);
`,
  'server/plain.js': `exports.says = 'plain';\n`,
  'vendor/own.cjs': `exports.says = 'own';\n`,
  'utils/twice.ts': `interface Doubled {
  n: number;
}

export function twice(n: number): number {
  const doubled: Doubled = { n: n * 2 };
  return doubled.n;
}

/** Fails on line 11. */
export const fails = (): never => { throw new Error('made up'); };
`,
};

/** The small app, translated as the build does it. */
function app(t: test.Test, build = true) {
  const dir = fs.realpathSync(
    fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-374-'))
  );
  t.teardown(() => fs.rmSync(dir, { recursive: true, force: true }));
  const put = (name: string, text: string) => {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), text);
  };
  for (const [name, text] of Object.entries(FILES)) put(name, text);
  for (const name of ['register', 'translate', 'start'])
    fs.copyFileSync(
      path.join(root, 'server', `${name}.js`),
      path.join(dir, 'server', `${name}.js`)
    );
  fs.copyFileSync(
    path.join(root, 'tsconfig.json'),
    path.join(dir, 'tsconfig.json')
  );
  fs.symlinkSync(
    fs.realpathSync(path.join(root, 'node_modules')),
    path.join(dir, 'node_modules'),
    process.platform === 'win32' ? 'junction' : 'dir'
  );
  const run = (args: string[], env: Record<string, string> = {}) => {
    const { status, stdout, stderr } = spawnSync(process.execPath, args, {
      cwd: dir,
      env: { PATH: process.env.PATH, HOME: dir, ...env },
      encoding: 'utf8',
      timeout: 120_000,
    });
    return { status, out: stdout.trim(), err: stderr };
  };
  const start = (env?: Record<string, string>) => run(['server/start.js'], env);
  if (build) t.equal(run(['server/translate.js']).status, 0, 'translated');
  return { dir, put, run, start };
}

const RIGHT = '42 own plain function';

test('374: a built app starts without the compiler, and says the same', (t) => {
  const checkout = app(t, false).start();
  t.equal(checkout.out, `${RIGHT}\ncompiler`, 'a checkout, by ts-node');
  t.equal(checkout.err, '');

  const { run, start } = app(t);
  const built = start();
  t.equal(built.out, `${RIGHT}\nno compiler`);
  t.equal(built.err, '');
  t.equal(run(['server/translate.js', '--check']).status, 0);
  t.end();
});

test("374: an error's trace names the lines of the source", (t) => {
  const lines = (err: string) =>
    err.match(/(?:utils|server)[\\/]\w+\.ts:\d+:\d+/g)?.slice(0, 3);
  const { err } = app(t, false).start({ FAIL: '1' });
  const built = app(t).start({ FAIL: '1' });
  t.equal(built.status, 1);
  t.match(built.err, /made up/);
  t.ok(lines(built.err)?.some((l) => /utils[\\/]twice\.ts:11:/.test(l)));
  t.deepEqual(lines(built.err), lines(err), 'as by ts-node');
  t.end();
});

test("374: the real error comes through when the pack can't be read", (t) => {
  const { dir, put, run, start } = app(t);
  const pack = path.join(dir, 'translated', 'pack.txt');
  put(
    'server/index.ts',
    `import fs from 'fs';
import { fails } from 'utils/twice';
if (process.env.GONE) fs.renameSync(process.env.GONE, process.env.GONE + '.x');
try {
  fails();
} catch (error) {
  console.log((error as Error).stack);
}
`
  );
  t.equal(run(['server/translate.js']).status, 0);
  t.match(start().out, /^Error: made up\n.*twice\.ts:11:/, 'its lines');
  const gone = start({ GONE: pack });
  t.match(gone.out, /^Error: made up\n.*twice\.ts:\d+/, 'the pack is gone');
  t.equal(gone.err, '');

  // One byte of a map changed: that map is left out.
  t.equal(run(['server/translate.js']).status, 0);
  const index = JSON.parse(
    fs.readFileSync(path.join(dir, 'translated', 'index.json'), 'utf8')
  ) as { files: Record<string, { map: [number, number, string] }> };
  const bytes = fs.readFileSync(pack);
  const [at, length] = index.files['utils/twice.ts'].map;
  bytes[at + Math.floor(length / 2)] ^= 1;
  fs.writeFileSync(pack, bytes);
  const [error, inFile, caller] = start().out.split('\n');
  t.deepEqual([error, inFile], gone.out.split('\n').slice(0, 2), 'no map');
  t.match(caller, /index\.ts:5:/, "the other file's lines are right");
  const check = run(['server/translate.js', '--check']);
  t.match(check.err, /isn't as the build wrote it/, 'and no build ships it');
  t.end();
});

test("374: a builder's settings for ts-node change nothing", (t) => {
  const { dir, run } = app(t);
  const pack = path.join(dir, 'translated', 'pack.txt');
  const before = fs.readFileSync(pack, 'utf8');
  t.match(before, /const doubled/);
  run(['server/translate.js'], {
    TS_NODE_COMPILER_OPTIONS: '{"target":"es5","module":"commonjs"}',
  });
  t.equal(fs.readFileSync(pack, 'utf8'), before);
  t.end();
});

test('374: a translation is never older than its source', (t) => {
  const { dir, put, run, start } = app(t);
  put('utils/twice.ts', FILES['utils/twice.ts'].replace('n * 2', 'n * 3'));
  const changed = start();
  t.equal(changed.out, '63 own plain function\ncompiler', 'the new source');
  t.match(changed.err, /utils\/twice\.ts wasn't translated by the build/);
  const check = run(['server/translate.js', '--check']);
  t.equal(check.status, 1, 'and no build ships it');
  t.match(check.err, /translation of utils\/twice\.ts isn't of this source/);

  put('utils/twice.ts', FILES['utils/twice.ts']);
  t.equal(start().out, `${RIGHT}\nno compiler`, 'the same bytes again');

  // Not one of the build's: a file it never saw.
  put('server/plain.js', `exports.says = require('./later').says;\n`);
  put('server/later.ts', `export const says: string = 'later';\n`);
  t.equal(start().out, '42 own later function\ncompiler');
  const late = run(['server/translate.js', '--check']);
  t.match(late.err, /translation of server\/plain\.js/);
  put('server/plain.js', FILES['server/plain.js']);

  // One digit changed in the pack, at the same length.
  const pack = path.join(dir, 'translated', 'pack.txt');
  const whole = fs.readFileSync(pack);
  const text = whole.toString('utf8');
  t.equal(text.split('n * 2').length, 2);
  fs.writeFileSync(pack, text.replace('n * 2', 'n * 9'));
  const edited = start();
  t.equal(edited.out, `${RIGHT}\ncompiler`, 'other code is never served');
  t.match(edited.err, /utils\/twice\.ts wasn't translated by the build/);
  t.equal(run(['server/translate.js', '--check']).status, 1);

  // Other compiler options, or half a pack: none of it is used.
  fs.writeFileSync(pack, whole.subarray(0, whole.length - 1));
  const short = start();
  t.equal(short.out, `${RIGHT}\ncompiler`, 'a short pack');
  t.match(short.err, /translated by the build is not used/, 'and it says so');
  t.equal(run(['server/translate.js', '--check']).status, 1);
  fs.writeFileSync(pack, whole);
  t.equal(start().out, `${RIGHT}\nno compiler`);
  const tsconfig = fs.readFileSync(path.join(dir, 'tsconfig.json'), 'utf8');
  put('tsconfig.json', tsconfig + '\n');
  t.equal(start().out, `${RIGHT}\ncompiler`, 'another tsconfig');
  t.end();
});

test('374: a built app may lie in any folder, and be moved', (t) => {
  const { dir } = app(t);
  const base = fs.realpathSync(
    fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-374-moved-'))
  );
  t.teardown(() => fs.rmSync(base, { recursive: true, force: true }));
  const moved = path.join(base, 'Kế toán 1.0');
  fs.renameSync(dir, moved);
  // As the host starts it: through its link to the version in use.
  const current = path.join(base, 'current');
  fs.symlinkSync(
    moved,
    current,
    process.platform === 'win32' ? 'junction' : 'dir'
  );
  const { stdout, stderr } = spawnSync(process.execPath, ['server/start.js'], {
    cwd: current,
    env: { PATH: process.env.PATH, FAIL: '' },
    encoding: 'utf8',
  });
  t.equal(stdout.trim(), `${RIGHT}\nno compiler`);
  t.equal(stderr, '');
  t.end();
});

test('374: the scripts that check a company file need no zsh', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli 374 '));
  t.teardown(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.symlinkSync(process.execPath, path.join(dir, 'node'));
  const file = path.join(dir, 'nothing in it.db');
  fs.writeFileSync(file, '');
  const scripts = Object.entries(packageJson.scripts).filter(([name]) =>
    name.startsWith('books:')
  );
  t.equal(scripts.length, 5);
  for (const [name, command] of scripts) {
    // As yarn runs it, with nothing but Node to be found.
    const run = (more = '') =>
      spawnSync(command + more, {
        cwd: root,
        shell: true,
        env: { PATH: dir, HOME: dir },
        encoding: 'utf8',
        timeout: 120_000,
      });
    const usage = run();
    t.equal(usage.status, 2, `${name}: without a file it says how, exit 2`);
    t.ok(usage.stderr.startsWith(`usage: yarn ${name} --db `));
    const read = run(` --db "${file}"`);
    // The one that also repairs wants a company in the file.
    if (name === 'books:outstanding')
      t.match(read.stderr, /no such table: SingleValue/, `${name}: read it`);
    else t.deepEqual([read.status, read.stdout[0]], [0, '0'], name);
  }
  t.end();
});

test('374: /api/health names the version while it starts and waits for a company', async (t) => {
  const health = async (port: number) => {
    const answer = await fetch(`http://127.0.0.1:${port}/api/health`);
    const { status, version } = (await answer.json()) as Record<string, string>;
    return [answer.status, status, version];
  };
  const router = new Router();
  registerRoutes(router);
  const server = http.createServer((req, res) => void router.handle(req, res));
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const { port } = server.address() as AddressInfo;
  const { pacioliVersion } = packageJson;
  t.deepEqual(await health(port), [503, 'starting', pacioliVersion]);
  await new Promise((done) => server.close(done));

  const running = await startServer({
    port: 0,
    dbPath: ':memory:',
    newCompany: {},
    companySetup: 'page',
  });
  t.deepEqual(await health(running.port), [200, 'ok', pacioliVersion]);
  await running.close();
});
