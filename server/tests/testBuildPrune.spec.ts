/**
 * #36: the app folder (local-app/build.mjs) and the plugin artifact
 * (plugin/build.mjs) leave out what the app is only built with:
 * @napi-rs/canvas (pdfjs-dist's optional native dependency, ~28 MB) and
 * pdfjs-dist once the UI build has copied its two files into ui/dist
 * (local-app/buildPrune.js). Scratch folders only.
 */
/* eslint-disable @typescript-eslint/no-var-requires, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return */
import fs from 'fs';
import os from 'os';
import path from 'path';
import test from 'tape';

const root = path.resolve(__dirname, '..', '..');
const prune = require(path.join(root, 'local-app', 'buildPrune.js'));
const scratch = fs.realpathSync(
  fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-prune-'))
);

function pkg(dir: string, name: string) {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(
    path.join(dir, 'package.json'),
    JSON.stringify({ name, version: '1.0.0' })
  );
}

/** A built app folder as local-app/build.mjs has it just after cloning. */
function appFolder(name: string, others = true) {
  const app = path.join(scratch, name);
  const m = path.join(app, 'node_modules');
  pkg(path.join(m, '@napi-rs', 'canvas'), '@napi-rs/canvas');
  pkg(
    path.join(m, '@napi-rs', 'canvas-darwin-arm64'),
    '@napi-rs/canvas-darwin-arm64'
  );
  pkg(
    path.join(m, '@napi-rs', 'canvas-linux-x64-gnu'),
    '@napi-rs/canvas-linux-x64-gnu'
  );
  if (others) pkg(path.join(m, '@napi-rs', 'other'), '@napi-rs/other');
  pkg(path.join(m, 'pdfjs-dist'), 'pdfjs-dist');
  pkg(path.join(m, 'better-sqlite3'), 'better-sqlite3');
  return app;
}
const uiBuild = (app: string) => {
  const dir = path.join(app, prune.PDFJS_DIR);
  fs.mkdirSync(dir, { recursive: true });
  for (const f of prune.PDFJS_FILES)
    fs.writeFileSync(path.join(dir, f), '// pdf.js');
};
const has = (app: string, rel: string) =>
  fs.existsSync(path.join(app, 'node_modules', rel));

test('after the clone: @napi-rs/canvas and its platform packages go, nothing else', (t) => {
  const app = appFolder('a');
  t.ok(
    prune.prunedProblems(app).length >= 4,
    'before: the problems are listed'
  );
  t.deepEqual(
    prune.pruneAfterClone(app).sort(),
    [
      path.join('@napi-rs', 'canvas'),
      path.join('@napi-rs', 'canvas-darwin-arm64'),
      path.join('@napi-rs', 'canvas-linux-x64-gnu'),
    ],
    'the three canvas packages'
  );
  t.deepEqual(
    [
      has(app, '@napi-rs/canvas'),
      has(app, '@napi-rs/other'),
      has(app, 'pdfjs-dist'),
      has(app, 'better-sqlite3'),
    ],
    [false, true, true, true],
    'another @napi-rs package, pdfjs-dist (needed by the UI build) and better-sqlite3 stay'
  );
  t.deepEqual(prune.pruneAfterClone(app), [], 'again: nothing to do');

  const only = appFolder('b', false);
  prune.pruneAfterClone(only);
  t.notOk(has(only, '@napi-rs'), 'an @napi-rs scope left empty is removed');
  t.end();
});

test('after the UI build: pdfjs-dist goes only once its two files are in ui/dist', (t) => {
  const app = appFolder('c');
  prune.pruneAfterClone(app);
  t.throws(
    () => prune.pruneAfterUiBuild(app),
    /left no pdf\.min\.mjs, pdf\.worker\.min\.mjs .*pdfjs-dist is kept/,
    'no pdf.js files in ui/dist: refused'
  );
  t.ok(has(app, 'pdfjs-dist'), 'and pdfjs-dist kept');
  uiBuild(app);
  t.deepEqual(
    prune.pruneAfterUiBuild(app),
    ['pdfjs-dist'],
    'with them: removed'
  );
  t.deepEqual(
    prune.prunedProblems(app),
    [],
    'the folder is as built for running'
  );
  fs.unlinkSync(path.join(app, prune.PDFJS_DIR, 'pdf.worker.min.mjs'));
  t.deepEqual(
    prune.prunedProblems(app),
    ['ui/dist/pdf-frame/pdfjs/pdf.worker.min.mjs is missing'],
    'a missing pdf.js file is a problem'
  );
  t.end();
});

test('a package that is a symbolic link out of the app folder is refused, and left alone', (t) => {
  const app = appFolder('d');
  const outside = path.join(scratch, 'outside-canvas');
  pkg(outside, '@napi-rs/canvas');
  const link = path.join(app, 'node_modules', '@napi-rs', 'canvas');
  fs.rmSync(link, { recursive: true });
  fs.symlinkSync(outside, link);
  t.throws(
    () => prune.pruneAfterClone(app),
    /refusing to remove it/,
    'refused'
  );
  t.ok(
    fs.existsSync(path.join(outside, 'package.json')),
    'the linked folder is untouched'
  );

  const linkedScope = path.join(scratch, 'e');
  pkg(path.join(linkedScope, 'node_modules', 'pdfjs-dist'), 'pdfjs-dist');
  const realScope = path.join(scratch, 'real-scope');
  pkg(path.join(realScope, 'canvas'), '@napi-rs/canvas');
  fs.symlinkSync(realScope, path.join(linkedScope, 'node_modules', '@napi-rs'));
  t.throws(
    () => prune.pruneAfterClone(linkedScope),
    /refusing to remove it/,
    'a linked scope: refused'
  );
  t.ok(
    fs.existsSync(path.join(realScope, 'canvas', 'package.json')),
    'its packages untouched'
  );
  t.end();
});

test('nothing the app runs requires pdfjs-dist or @napi-rs/canvas', (t) => {
  const offenders: string[] = [];
  const walk = (dir: string) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (e.name === 'node_modules' || e.name === 'tests' || e.name === 'dist')
        continue;
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (/\.(ts|js|mjs|cjs)$/.test(e.name)) {
        const src = fs.readFileSync(p, 'utf8');
        if (
          /(require\(|import\(|from )\s*['"](pdfjs-dist|@napi-rs\/canvas)/.test(
            src
          )
        )
          offenders.push(path.relative(root, p));
      }
    }
  };
  for (const d of [
    'server',
    'agent-tools',
    'models',
    'fyo',
    'backend',
    'utils',
    'local-app',
    'schemas',
    'regional',
    'reports',
  ]) {
    if (fs.existsSync(path.join(root, d))) walk(path.join(root, d));
  }
  t.deepEqual(offenders, [], 'no import outside ui/');
  const pkgJson = JSON.parse(
    fs.readFileSync(path.join(root, 'package.json'), 'utf8')
  );
  t.ok(
    pkgJson.dependencies['pdfjs-dist'],
    'pdfjs-dist is a dependency (so the plugin build must skip it)'
  );
  const pluginBuild = fs.readFileSync(
    path.join(root, 'plugin', 'build.mjs'),
    'utf8'
  );
  t.ok(
    /const BUILD_ONLY = \['pdfjs-dist'\]/.test(pluginBuild) &&
      /\.prunedProblems\(stage\)/.test(pluginBuild),
    'plugin/build.mjs skips it and checks the staged app'
  );
  const appBuild = fs.readFileSync(
    path.join(root, 'local-app', 'build.mjs'),
    'utf8'
  );
  t.ok(
    /^\s*const leftOut = prune\.pruneAfterClone\(dest\);/m.test(appBuild) &&
      /^\s*leftOut\.push\(\.\.\.prune\.pruneAfterUiBuild\(dest\)\);/m.test(
        appBuild
      ),
    'local-app/build.mjs prunes after the clone and after the UI build'
  );
  t.end();
});

/*
 * core r102 (milestone v0.4.5 note 2): local-app/build.mjs builds only for
 * the host's Node, 24.22.2. Another --node is refused before anything is
 * written, so a wrong-ABI build fails at build time, not at launch;
 * --force-node lets a developer build for another on purpose.
 */
test('local-app/build.mjs refuses a --node other than 24.22.2, before writing anything', (t) => {
  if (process.platform === 'win32') {
    t.skip('a shell script stands in for another Node');
    t.end();
    return;
  }
  const { spawnSync } = require('child_process');
  const fake = path.join(scratch, 'node22');
  fs.writeFileSync(fake, '#!/bin/sh\necho v22.0.0\n', { mode: 0o755 });
  const out = path.join(scratch, 'app-out');
  const r = spawnSync(
    process.execPath,
    [path.join(root, 'local-app', 'build.mjs'), '--node', fake, '--out', out],
    { cwd: root, encoding: 'utf8' }
  );
  t.deepEqual(
    [r.status, fs.existsSync(out)],
    [2, false],
    `exit 2, nothing written: ${String(r.stderr).trim()}`
  );
  t.ok(
    String(r.stderr).includes('v22.0.0') &&
      String(r.stderr).includes('v24.22.2') &&
      String(r.stderr).includes('--force-node'),
    'the words name both Nodes and the way to force it'
  );
  t.end();
});
