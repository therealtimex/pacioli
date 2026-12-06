/**
 * plugin/assemble.mjs (Spike 07 WP3 r2, verifier-2 r19 note 1): the
 * release URL shape, the artifact map, and the refusals of a fragment whose
 * archive is misnamed, whose SHA-256 does not match, or whose target is
 * unknown or given twice. Stand-in archives in a scratch folder.
 */
import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import test from 'tape';

const root = path.resolve(__dirname, '..', '..');
// The suite runs as CommonJS; a native import() loads the ES module.
// eslint-disable-next-line @typescript-eslint/no-implied-eval
const load = new Function('p', 'return import(p)') as (
  p: string
) => Promise<Assemble>;

interface Fragment {
  version: string;
  target: string;
  file: string;
  sha256: string;
  archive?: string;
}
interface Assemble {
  RELEASE_REPO: string;
  TARGETS: string[];
  releaseBaseUrl(version: string): string;
  archiveNameFor(version: string, target: string): string;
  readFragments(dir: string, version: string): Fragment[];
  artifactMap(
    fragments: Fragment[],
    baseUrl?: string
  ): Record<string, { path: string; sha256: string }>;
  writeSkill(ref: string, pluginDir: string): string;
  copyTemplates(ref: string, manifest: unknown, pluginDir: string): string[];
}

const VERSION = '0.1.0';
const sha = (b: Buffer) => crypto.createHash('sha256').update(b).digest('hex');

/** A folder with an archive and fragment per target; `edit` changes one. */
function folder(edit?: (f: Fragment, dir: string) => void) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-assemble-'));
  for (const target of [
    'darwin_arm64',
    'darwin_x64',
    'linux_x64',
    'win32_x64',
  ]) {
    const [platform, arch] = target.split('_');
    const file = `pacioli-${VERSION}-${platform}-${arch}.tar.gz`;
    const bytes = Buffer.from(`stand-in archive for ${target}`);
    fs.writeFileSync(path.join(dir, file), bytes);
    const fragment: Fragment = {
      version: VERSION,
      target,
      file,
      sha256: sha(bytes),
    };
    edit?.(fragment, dir);
    fs.writeFileSync(path.join(dir, `${file}.json`), JSON.stringify(fragment));
  }
  return dir;
}

let a: Assemble;

test('load plugin/assemble.mjs', async (t) => {
  a = await load(path.join(root, 'plugin', 'assemble.mjs'));
  t.deepEqual(
    a.TARGETS,
    ['darwin_arm64', 'darwin_x64', 'linux_x64', 'win32_x64'],
    'four targets'
  );
});

test('the release URL and archive names', (t) => {
  t.equal(
    a.releaseBaseUrl(VERSION),
    'https://github.com/therealtimex/pacioli/releases/download/v0.1.0',
    'a GitHub release v<version> of therealtimex/pacioli'
  );
  t.equal(
    a.archiveNameFor(VERSION, 'win32_x64'),
    'pacioli-0.1.0-win32-x64.tar.gz'
  );
  t.end();
});

test('readFragments and artifactMap: released and bundled', (t) => {
  const dir = folder();
  const fragments = a.readFragments(dir, VERSION);
  t.equal(fragments.length, 4, 'four fragments');
  const released = a.artifactMap(fragments, a.releaseBaseUrl(VERSION));
  t.equal(
    released.linux_x64.path,
    'https://github.com/therealtimex/pacioli/releases/download/v0.1.0/pacioli-0.1.0-linux-x64.tar.gz',
    'release URL per archive'
  );
  t.equal(
    released.linux_x64.sha256,
    sha(Buffer.from('stand-in archive for linux_x64')),
    'with its SHA-256'
  );
  t.equal(
    a.artifactMap(fragments).darwin_arm64.path,
    'artifacts/pacioli-0.1.0-darwin-arm64.tar.gz',
    'bundled: a path in the plugin'
  );
  t.equal(
    a.readFragments(dir, '0.2.0').length,
    0,
    'another version is skipped'
  );
  t.end();
});

test('readFragments refuses a bad fragment', (t) => {
  const refuses = (
    label: string,
    pattern: RegExp,
    edit: (f: Fragment, dir: string) => void
  ) => {
    const dir = folder(edit);
    t.throws(() => a.readFragments(dir, VERSION), pattern, label);
  };
  refuses('a misnamed archive', /is not named for linux_x64/, (f, dir) => {
    if (f.target !== 'linux_x64') return;
    fs.renameSync(
      path.join(dir, f.file),
      path.join(dir, 'pacioli-linux.tar.gz')
    );
    f.file = 'pacioli-linux.tar.gz';
  });
  refuses('a SHA-256 that does not match', /is not the recorded/, (f) => {
    if (f.target === 'darwin_x64') f.sha256 = '0'.repeat(64);
  });
  refuses('an unknown target', /unknown target freebsd_x64/, (f) => {
    if (f.target === 'win32_x64') f.target = 'freebsd_x64';
  });
  refuses(
    'two archives for one target',
    /two archives for win32_x64/,
    (f, dir) => {
      if (f.target !== 'win32_x64') return;
      // A second fragment for the same target, under another file name.
      fs.copyFileSync(path.join(dir, f.file), path.join(dir, 'copy.bin'));
      fs.writeFileSync(path.join(dir, 'z-copy.tar.gz.json'), JSON.stringify(f));
    }
  );
  t.end();
});

test('#83 (agent-dev r154 4c): the assembled skill carries its helper, byte for byte, mode 0755', (t) => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-assemble-'));
  const skillDir = a.writeSkill('HEAD', out);
  t.equal(skillDir, path.join(out, 'skills', 'pacioli'));
  const helper = path.join(skillDir, 'scripts', 'pacioli-call.js');
  const source = path.join(
    root,
    'plugin',
    'skills',
    'pacioli',
    'scripts',
    'pacioli-call.js'
  );
  t.ok(
    fs.existsSync(helper) &&
      fs.readFileSync(helper).equals(fs.readFileSync(source)),
    'scripts/pacioli-call.js, the same bytes as the commit'
  );
  t.equal((fs.statSync(helper).mode & 0o777).toString(8), '755', 'mode 0755');
  t.ok(
    fs
      .readFileSync(path.join(skillDir, 'SKILL.md'), 'utf8')
      .includes('scripts/pacioli-call.js'),
    'the skill names the helper by the path it has'
  );
  t.deepEqual(
    fs.readdirSync(path.join(skillDir, 'references')).sort(),
    ['APPROVALS.md', 'JOURNAL_RECIPES.md', 'README.md', 'VIEW.md'],
    'and its references'
  );
  t.end();
});

test('#83: the workspace template goes into the plugin, byte for byte', (t) => {
  const manifest = JSON.parse(
    fs.readFileSync(path.join(root, 'plugin', 'manifest.json'), 'utf8')
  );
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-assemble-'));
  const copied = a.copyTemplates('HEAD', manifest, out).sort();
  t.deepEqual(
    copied,
    [
      'templates/company-books/AGENTS.md',
      'templates/company-books/BOOKS.md',
      'templates/company-books/DELEGATE.md',
      'templates/company-books/HEARTBEAT.md',
      'templates/company-books/sources/README.md',
      'templates/company-books/sources/done/.keep',
      'templates/company-books/sources/inbox/.keep',
    ],
    'every file of templates/company-books, the empty folders kept by .keep'
  );
  for (const rel of copied) {
    t.ok(
      fs
        .readFileSync(path.join(out, rel))
        .equals(fs.readFileSync(path.join(root, 'plugin', rel))),
      `${rel}: the same bytes ({{…}} left for the host)`
    );
  }
  const bad = (source: string) => ({
    provisions: {
      templates: [{ key: 'x', workingDirectory: { source } }],
    },
  });
  t.throws(
    () => a.copyTemplates('HEAD', bad('../local-app'), out),
    /is not templates\/<name>/,
    'a source outside templates/ is refused'
  );
  t.throws(
    () => a.copyTemplates('HEAD', bad('templates/none-such'), out),
    /is empty at HEAD/,
    'a template folder that is not in the commit is refused'
  );
  t.deepEqual(
    a.copyTemplates('HEAD', {}, out),
    [],
    'a manifest with no templates copies nothing'
  );
  t.end();
});
