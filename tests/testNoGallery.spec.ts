/**
 * scripts/noGallery.js: when the design gallery needn't be drawn again. It is
 * asked in a repository of its own here; tests/testShards.spec.ts runs
 * scripts/test.sh with it.
 */
import { spawnSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import test from 'tape';
import { PARTS } from '../ui/tests/galleryPass';
import { OUTSIDE, SKIP } from '../ui/tests/prebuilt';

const ROOT = path.resolve(__dirname, '..');
const SCRIPT = path.join(ROOT, 'scripts', 'noGallery.js');
const own = require(SCRIPT) as {
  DRAWS: RegExp;
  OUTSIDE: string[];
  SKIP: string[];
  drawnFrom: (file: string) => boolean;
};

test('no gallery: the files it is drawn from', (t) => {
  t.deepEqual(own.OUTSIDE, OUTSIDE, 'as its build has them (prebuilt.ts)');
  t.deepEqual(own.SKIP, SKIP);
  t.deepEqual(
    fs
      .readdirSync(path.join(ROOT, 'ui', 'tests'))
      .filter((f) => own.DRAWS.test(`ui/tests/${f}`))
      .sort(),
    Array.from(
      { length: PARTS },
      (_, i) => `testGalleryPages${i + 1}.spec.ts`
    ).sort(),
    'those that draw it, and not testGallery.spec.ts'
  );
  t.end();
});

test('no gallery: only when nothing of it has changed', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-no-gallery-'));
  const git = (...args: string[]) => {
    const r = spawnSync(
      'git',
      ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args],
      { cwd: dir, encoding: 'utf8' }
    );
    if (r.status !== 0) throw new Error(r.stderr);
    return r.stdout.trim();
  };
  const put = (file: string, text: string) => {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    // Node reads the package.json of the folder it starts in, when it loads a
    // file before the script (scripts/test.sh --ahead does): so it is JSON.
    fs.writeFileSync(
      path.join(dir, file),
      file === 'package.json' ? JSON.stringify({ description: text }) : text
    );
  };
  const FILES = [
    'ui/src/components/Button.vue',
    'ui/gallery/sample/a.ts',
    'ui/tests/galleryPass.ts',
    'ui/tests/prebuilt.ts',
    'ui/tests/testGalleryPages1.spec.ts',
    'ui/tests/testOther.spec.ts',
    'agent-tools/viewTypes.ts',
    'agent-tools/other.ts',
    'package.json',
    'yarn.lock',
  ];
  git('init', '-q');
  for (const f of FILES) put(f, 'one');
  put('.gitignore', 'ui/dist\n');
  git('add', '.');
  git('commit', '-qm', 'base');
  const base = git('rev-parse', 'HEAD');
  const ask = (at = base) => {
    const r = spawnSync(
      process.execPath,
      [SCRIPT, at, 'ui/tests/*.spec.ts', 'a file.spec.ts'],
      { cwd: dir, encoding: 'utf8' }
    );
    return r.status === 0 ? r.stdout : `refused: ${r.stderr}`;
  };
  const LEFT = 'ui/tests/testOther.spec.ts\na file.spec.ts\n';
  t.equal(ask(), LEFT, 'the same: all but the drawing');
  // Not of the gallery.
  put('agent-tools/other.ts', 'two');
  put('ui/tests/testOther.spec.ts', 'two');
  put('ui/dist/index.html', 'built');
  t.equal(ask(), LEFT, 'other files don’t matter');
  for (const f of FILES.filter((x) => !/other/i.test(x))) {
    put(f, 'two');
    t.ok(ask().includes(`has to be drawn`) && ask().includes(f), f);
    git('add', f);
    git('commit', '-qm', f);
    t.ok(ask().includes(f), `${f}, committed`);
    t.equal(ask('HEAD'), LEFT, 'and the same as its own commit');
    put(f, 'one');
    git('add', f);
    git('commit', '-qm', 'back');
    t.equal(ask(), LEFT, 'back as it was');
  }
  put('ui/src/New.vue', 'new');
  t.ok(ask().includes('ui/src/New.vue'), 'a new file that git doesn’t have');
  fs.rmSync(path.join(dir, 'ui/src/New.vue'));
  fs.rmSync(path.join(dir, 'ui/gallery/sample/a.ts'));
  t.ok(ask().includes('ui/gallery/sample/a.ts'), 'a deleted one');
  put('ui/gallery/sample/a.ts', 'one');
  git('mv', 'ui/gallery/sample/a.ts', 'docs-a.ts');
  t.ok(ask().includes('ui/gallery/sample/a.ts'), 'one moved out of it');
  for (const wrong of ['no-such-commit', '--output=x', ''])
    t.ok(ask(wrong).includes(`can't compare`), `"${wrong}"`);
  t.notOk(fs.existsSync(path.join(dir, 'x')), 'no option for git');
  fs.rmSync(dir, { recursive: true, force: true });
  t.end();
});
