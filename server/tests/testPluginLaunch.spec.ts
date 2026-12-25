/**
 * Spike 07 WP3: the plugin install's launcher (local-app/plugin.js), the
 * backup before a new build opens the company file (local-app/backup.js),
 * and the plugin manifest and skill (plugin/).
 *
 * Every path is under a scratch HOME; nothing here reads or writes the real
 * ~/.pacioli.
 */
/* eslint-disable @typescript-eslint/no-var-requires, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-argument */
import BetterSQLite3 from 'better-sqlite3';
import { AGENT_TOOLS } from 'agent-tools/registry';
import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import test from 'tape';
import packageJson from '../../package.json';

const root = path.resolve(__dirname, '..', '..');
const plugin = require(path.join(root, 'local-app', 'plugin.js'));
const backup = require(path.join(root, 'local-app', 'backup.js'));

const scratch = fs.realpathSync(
  fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-plugin-'))
);
const home = path.join(scratch, 'home');
fs.mkdirSync(path.join(home, '.pacioli', 'rta'), { recursive: true });
const appRoot = path.join(scratch, 'app', 'v0.1.0');
fs.mkdirSync(appRoot, { recursive: true });

function deriveLocalAppId(pluginId: string, key: string) {
  // The host's derivation (localAppProvisioner.js deriveLocalAppId).
  const b = crypto
    .createHash('sha256')
    .update(`${pluginId}\0${key}`)
    .digest()
    .subarray(0, 16);
  b[6] = (b[6] & 0x0f) | 0x50;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = b.toString('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(
    16,
    20
  )}-${h.slice(20)}`;
}

/* ---------------------------------------------------------------- */
/* The manifest and the skill                                        */
/* ---------------------------------------------------------------- */

test('plugin manifest: version, the app, the port', (t) => {
  const manifest = JSON.parse(
    fs.readFileSync(path.join(root, 'plugin', 'manifest.json'), 'utf8')
  );
  t.equal(
    manifest.id,
    'com.realtimex.pacioli',
    'plugin id com.realtimex.pacioli'
  );
  t.equal(
    manifest.version,
    packageJson.pacioliVersion,
    'version is pacioliVersion'
  );
  t.deepEqual(manifest.capabilities.local_apps, ['pacioli'], 'one local app');
  t.deepEqual(
    manifest.capabilities.skills.map((s: { directory: string }) => s.directory),
    ['skills/pacioli'],
    'one skill'
  );
  const app = manifest.local_apps[0];
  t.equal(app.key, 'pacioli');
  t.equal(
    app.id,
    undefined,
    'no explicit app id: the host derives it from plugin id and key'
  );
  t.equal(
    deriveLocalAppId(manifest.id, app.key),
    '707b1aaa-16ed-5549-a5d6-740ccaff75aa',
    'the derived id'
  );
  t.equal(app.config.command, 'node', "the host's managed Node");
  t.deepEqual(
    app.config.args,
    ['local-app/start.js', '--plugin'],
    'plugin mode, relative to the artifact'
  );
  t.equal(app.config.working_dir, '{artifact_dir}');
  t.equal(app.config.port, 7430, 'an explicit port (the host would give 8080)');
  t.notEqual(app.config.port, 8090);
  t.equal(app.config.home_url, 'http://localhost:{port}/');
  t.equal(
    app.config.env,
    undefined,
    'no environment: the host data folder is asked for'
  );
  t.equal(
    app.artifact,
    undefined,
    'the artifact map is filled in by plugin/build.mjs'
  );
  t.end();
});

test("#83 the skill's helper passes the host's plugin validator: CommonJS, env read named", (t) => {
  // The validator (realtimex-plugin-developer validate-plugin.cjs) reads
  // every .js/.mjs in the plugin as plugin code; P1's .mjs failed it.
  const dir = path.join(root, 'plugin', 'skills', 'pacioli', 'scripts');
  t.deepEqual(fs.readdirSync(dir), ['pacioli-call.js'], 'one helper, .js');
  const src = fs.readFileSync(path.join(dir, 'pacioli-call.js'), 'utf8');
  t.notOk(
    /^\s*(import\s+[\w{*"']|export\s+(default|const|function|class|let|var|\{))/m.test(
      src
    ),
    'no ES module syntax'
  );
  t.ok(
    /^\s*\/\/\s*realtimex-plugin-validator:\s*allow-process-env\s+--\s*(.{20,})\s*$/m.test(
      src
    ),
    'its environment read is the named exception (the key from rtxexec)'
  );
  t.notOk(/\bconsole\./.test(src), 'no console calls');
  t.ok(
    (fs.statSync(path.join(dir, 'pacioli-call.js')).mode & 0o111) !== 0,
    'executable'
  );
  t.end();
});

/* #83: one workspace per company, from the plugin's template. */
const TEMPLATE_DIR = path.join(root, 'plugin', 'templates', 'company-books');
const TEMPLATE_VARS = [
  'COMPANY_ID',
  'COMPANY_NAME',
  'PACIOLI_URL',
  'HEARTBEAT_AGENT',
  // The host's own, while it renders an instance.
  'WORKSPACE_SLUG',
  'WORKSPACE_NAME',
  'TEMPLATE_KEY',
];

function templateFiles(dir = TEMPLATE_DIR): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? templateFiles(p) : [p];
  });
}

test('#83 manifest: a workspace-provision plugin with one "Company books" template; the app as before', (t) => {
  const manifest = JSON.parse(
    fs.readFileSync(path.join(root, 'plugin', 'manifest.json'), 'utf8')
  );
  t.equal(manifest.kind, 'workspace-provision', 'kind');
  t.deepEqual(
    manifest.capabilities.workspace_provisions,
    ['company-books'],
    'it advertises the one template'
  );
  t.deepEqual(manifest.capabilities.local_apps, ['pacioli'], 'the app kept');
  t.equal(manifest.local_apps.length, 1, 'one app');
  t.equal(manifest.provisions.workspaces, undefined, 'no static workspace');
  const templates = manifest.provisions.templates;
  t.equal(templates.length, 1, 'one template');
  const tpl = templates[0];
  t.equal(tpl.key, 'company-books');
  t.equal(
    tpl.standingPermissionsProfile,
    'accounting',
    "the host's accounting profile"
  );
  t.deepEqual(tpl.workingDirectory, { source: 'templates/company-books' });
  t.ok(
    fs.existsSync(path.join(root, 'plugin', tpl.workingDirectory.source)),
    'its folder exists'
  );
  t.deepEqual(tpl.defaultTerminalAgent, { field: 'DEFAULT_AGENT' });
  const fields = Object.fromEntries(
    tpl.instanceConfigSchema.map((f: { key: string }) => [f.key, f])
  );
  t.deepEqual(
    Object.keys(fields).sort(),
    [
      'COMPANY_ID',
      'COMPANY_NAME',
      'DEFAULT_AGENT',
      'HEARTBEAT_AGENT',
      'PACIOLI_URL',
    ],
    'the instance fields'
  );
  t.ok(
    fields.COMPANY_ID.required && fields.COMPANY_NAME.required,
    'company id and name required'
  );
  t.equal(fields.DEFAULT_AGENT.type, 'terminal-agent-defaults');
  t.equal(
    fields.PACIOLI_URL.default,
    `http://127.0.0.1:${manifest.local_apps[0].config.port}`,
    "Pacioli's address defaults to the app's port"
  );
  // Its words, not the schema's own "key" property.
  const fieldsText = tpl.instanceConfigSchema
    .map((f: Record<string, string>) =>
      [f.key, f.label, f.description, f.default].join(' ')
    )
    .join(' ');
  t.notOk(
    /token|key\b|secret|password/i.test(fieldsText),
    'no field asks for a key or secret'
  );
  const ext = tpl.skills.external;
  t.equal(ext.lock, true, 'external skills locked');
  t.ok(ext.allow.includes('pacioli'), 'the global pacioli skill allowed');
  t.ok(ext.allow.includes('realtimex-secrets'), 'and rtxexec');
  t.equal(
    tpl.skills.workspace,
    undefined,
    'no workspace copy of the skill: it follows plugin updates'
  );
  t.ok(
    tpl.settings.openAiPrompt.includes('{{COMPANY_ID}}') &&
      tpl.settings.openAiPrompt.includes('{{WORKSPACE_SLUG}}'),
    'the prompt names the company and the workspace'
  );
  t.end();
});

test("#83 template: every {{…}} is a field or the host's own, no key, no real data (lead r101 condition 3)", (t) => {
  const files = templateFiles();
  const rel = files.map((f) => path.relative(TEMPLATE_DIR, f)).sort();
  t.deepEqual(
    rel,
    [
      'AGENTS.md',
      'BOOKS.md',
      'DELEGATE.md',
      'HEARTBEAT.md',
      'sources/README.md',
      'sources/done/.keep',
      'sources/inbox/.keep',
    ],
    'the files'
  );
  const manifest = JSON.parse(
    fs.readFileSync(path.join(root, 'plugin', 'manifest.json'), 'utf8')
  );
  // The manifest's template entry is scanned with the files.
  const texts: [string, string][] = [
    ...files.map((f): [string, string] => [
      path.relative(TEMPLATE_DIR, f),
      fs.readFileSync(f, 'utf8'),
    ]),
    ['manifest provisions', JSON.stringify(manifest.provisions)],
  ];
  const vars = new Set<string>();
  for (const [name, text] of texts) {
    for (const m of text.matchAll(/\{\{\s*([^}]*?)\s*\}\}/g)) vars.add(m[1]);
    const hits = [
      [/\b[0-9a-f]{32,}\b/i, 'a hex key'],
      [/[A-Za-z0-9_+/=-]{40,}/, 'a long token'],
      [/Bearer\s+[^\s`*]/i, 'a bearer value'],
      [
        /secret:\/\/(?!pacioli-agent-)/,
        'a secret other than the company key item',
      ],
      [/[\w.+-]+@[\w-]+\.[\w.]+/, 'an email address'],
      [/\d{9,}/, 'a long number (a tax id, account or phone)'],
      [
        /\b(8090|207c6660)\b|\.pacioli\/rta|\brta\b|sandbox-vn/i,
        'our own books',
      ],
    ] as const;
    for (const [re, what] of hits) {
      t.notOk(re.test(text), `${name}: no ${what}`);
    }
  }
  t.deepEqual(
    [...vars].filter((v) => !TEMPLATE_VARS.includes(v)),
    [],
    `every {{…}} is known: ${[...vars].sort().join(', ')}`
  );
  // The rules live in BOOKS.md: RealTimeX's RSI writes AGENTS.md before the
  // template is copied, and the copier skips a file that exists (the #83 P2
  // test install; host #3614). AGENTS.md only points at BOOKS.md, and the
  // prompt, HEARTBEAT.md and the skill name BOOKS.md.
  const books = fs.readFileSync(path.join(TEMPLATE_DIR, 'BOOKS.md'), 'utf8');
  t.ok(
    /^pacioli-template: 1$/m.test(books),
    'BOOKS.md carries its template version'
  );
  for (const v of ['COMPANY_ID', 'WORKSPACE_SLUG', 'PACIOLI_URL'])
    t.ok(books.includes(`{{${v}}}`), `BOOKS.md names ${v}`);
  t.ok(
    books.includes('pacioli-agent-{{COMPANY_ID}}'),
    "BOOKS.md names the key's secret item, never a key"
  );
  const agents = fs.readFileSync(path.join(TEMPLATE_DIR, 'AGENTS.md'), 'utf8');
  t.deepEqual(
    [
      agents.trim().split('\n').length,
      /Read and follow \.\/BOOKS\.md/.test(agents),
    ],
    [1, true],
    'AGENTS.md is one line that points at BOOKS.md (so nothing is lost when the host keeps its own)'
  );
  const heartbeat = fs.readFileSync(
    path.join(TEMPLATE_DIR, 'HEARTBEAT.md'),
    'utf8'
  );
  const skill = fs.readFileSync(
    path.join(root, 'plugin', 'skills', 'pacioli', 'SKILL.md'),
    'utf8'
  );
  t.deepEqual(
    [
      /Read BOOKS\.md first/.test(
        manifest.provisions.templates[0].settings.openAiPrompt
      ),
      /follows `BOOKS\.md`/.test(heartbeat),
      /read `BOOKS\.md` first/.test(skill),
      /AGENTS\.md/.test(heartbeat + skill),
    ],
    [true, true, true, false],
    'the prompt, HEARTBEAT.md and the skill send the agent to BOOKS.md, none to AGENTS.md'
  );
  const delegate = fs.readFileSync(
    path.join(TEMPLATE_DIR, 'DELEGATE.md'),
    'utf8'
  );
  t.notOk(
    /batch|as `?delegate`?|approve (?:a |the |any )?draft/i.test(delegate),
    'DELEGATE.md grants no approval of drafts or batches (lead r101 Q6)'
  );
  t.ok(
    /## Always deny\n\n- anything that approves a draft/.test(delegate),
    'and denies any approval first'
  );
  t.end();
});

test('skill: frontmatter, and every tool it names exists', (t) => {
  const skill = fs.readFileSync(
    path.join(root, 'plugin', 'skills', 'pacioli', 'SKILL.md'),
    'utf8'
  );
  const front = /^---\nname: pacioli\ndescription: (.+)\n---\n/.exec(skill);
  t.ok(front, 'name and description');
  t.ok(front && front[1].length < 1024, 'description fits');
  const tools = new Set(Object.keys(AGENT_TOOLS));
  const named = new Set(
    [...skill.matchAll(/`([a-z]+(?:_[a-z0-9]+)+)`/g)]
      .map((m) => m[1])
      // A field, and a reason that an answer gives (issue 360).
      .filter((n) => !['agent_id', 'before_passkeys'].includes(n))
  );
  t.ok(named.size >= 25, `${named.size} tool names in the skill`);
  const missing = [...named].filter((n) => !tools.has(n));
  t.deepEqual(missing, [], 'all exist in the registry');
  t.ok(
    skill.includes('/api/setup'),
    'tells agents to stay off the first-run setup'
  );
  // r16 note 1: other Pacioli apps may run on the same computer.
  const manifest = JSON.parse(
    fs.readFileSync(path.join(root, 'plugin', 'manifest.json'), 'utf8')
  );
  const appId = deriveLocalAppId(manifest.id, manifest.local_apps[0].key);
  t.ok(
    skill.includes(appId),
    'names the plugin app by the id the host derives'
  );
  t.ok(skill.includes('rtx.appId'), 'and checks it in /api/health');
  t.notOk(/the app named/i.test(skill), 'never picks an app by name');
  t.end();
});

/* ---------------------------------------------------------------- */
/* The data folder                                                   */
/* ---------------------------------------------------------------- */

test('plugin mode refuses the variables that point elsewhere', (t) => {
  for (const name of plugin.FORBIDDEN_ENV) {
    t.throws(
      () => plugin.assertNoOverrides({ [name]: '/somewhere' }),
      new RegExp(`unset ${name}`),
      `${name} refused`
    );
  }
  t.doesNotThrow(
    () => plugin.assertNoOverrides({ RTX_APP_ID: 'x', PACIOLI_DATA_DIR: '' }),
    'empty is unset'
  );
  t.end();
});

// #25 follow-up: a plugin install creates its company on the setup page.
test('plugin mode: company setup on the page unless the environment says otherwise', (t) => {
  const cases: [Record<string, string>, string][] = [
    [{}, 'page'],
    [{ PACIOLI_COMPANY_SETUP: '' }, 'page'],
    [{ PACIOLI_COMPANY_SETUP: '  ' }, 'page'],
    [{ PACIOLI_COMPANY_SETUP: 'env' }, 'env'],
    [{ PACIOLI_COMPANY_SETUP: 'page' }, 'page'],
  ];
  for (const [env, mode] of cases) {
    const given = JSON.stringify(env);
    t.equal(plugin.applyCompanySetupDefault(env), mode, `${given} → ${mode}`);
    t.equal(
      env.PACIOLI_COMPANY_SETUP,
      mode,
      `${given}: set on the environment`
    );
  }
  // The launcher applies it in plugin mode only: a developer install keeps
  // the server's default ("env").
  const start = fs.readFileSync(
    path.join(root, 'local-app', 'start.js'),
    'utf8'
  );
  const block = /\nif \(pluginMode\) \{\n([\s\S]*?)\n\}\n/.exec(start);
  t.ok(
    block && /^\s*plugin\.applyCompanySetupDefault\(\);/m.test(block[1]),
    'start.js applies it inside its plugin-mode block (an uncommented call: verifier-2 r35)'
  );
  t.equal(
    start.match(/applyCompanySetupDefault/g)?.length,
    1,
    'and nowhere else'
  );
  t.end();
});

test('a data folder in ~/.pacioli or in the app folder is refused', (t) => {
  const opts = { appRoot, home };
  t.throws(
    () => plugin.assertDataDir(path.join(home, '.pacioli'), opts),
    /developer install/,
    '~/.pacioli'
  );
  t.throws(
    () => plugin.assertDataDir(path.join(home, '.pacioli', 'rta'), opts),
    /developer install/,
    '~/.pacioli/rta'
  );
  t.throws(
    () =>
      plugin.assertDataDir(
        path.join(home, '.pacioli', 'not-yet', 'deeper'),
        opts
      ),
    /developer install/,
    'a folder not created yet inside it'
  );
  t.throws(
    () =>
      plugin.assertDataDir(path.join(home, 'x', '..', '.pacioli', 'rta'), opts),
    /developer install/,
    'with ..'
  );

  const link = path.join(scratch, 'resources-link');
  fs.symlinkSync(path.join(home, '.pacioli', 'rta'), link);
  t.throws(
    () => plugin.assertDataDir(link, opts),
    /developer install/,
    'a symbolic link into ~/.pacioli/rta'
  );
  t.throws(
    () => plugin.assertDataDir(path.join(link, 'sub'), opts),
    /developer install/,
    'a folder below such a link'
  );

  t.throws(
    () => plugin.assertDataDir(path.join(appRoot, 'data'), opts),
    /app folder/,
    'inside the app folder'
  );
  t.throws(
    () => plugin.assertDataDir('relative/dir', opts),
    /relative/,
    'a relative path'
  );

  // r16 R1: letter case. APFS and NTFS are case-insensitive by default, so
  // ~/.PACIOLI/rta is ~/.pacioli/rta there.
  for (const variant of [
    path.join(home, '.PACIOLI', 'rta'),
    path.join(home, '.Pacioli', 'RTA'),
    path.join(home, '.PACIOLI', 'rta', 'company'),
    path.join(home, '.pacioli', 'RTA'),
  ]) {
    t.throws(
      () => plugin.assertDataDir(variant, opts),
      /developer install/,
      `${path.relative(home, variant)} (letter case)`
    );
  }
  const caseInsensitive = fs.existsSync(path.join(home, '.PACIOLI', 'RTA'));
  t.comment(`scratch volume is case-${caseInsensitive ? 'in' : ''}sensitive`);

  // ~/.pacioli not created yet: the host naming ~/.PACIOLI/x is refused too.
  const bare = path.join(scratch, 'bare-home');
  fs.mkdirSync(bare);
  t.throws(
    () =>
      plugin.assertDataDir(path.join(bare, '.PACIOLI', 'x'), {
        appRoot,
        home: bare,
      }),
    /developer install/,
    'a case variant of a ~/.pacioli that does not exist yet'
  );

  // ~/.pacioli as a symbolic link; the host names its target in other case.
  const linked = path.join(scratch, 'linked-home');
  const target = path.join(scratch, 'realp');
  fs.mkdirSync(path.join(target, 'rta'), { recursive: true });
  fs.mkdirSync(linked);
  fs.symlinkSync(target, path.join(linked, '.pacioli'));
  const lopts = { appRoot, home: linked };
  t.throws(
    () => plugin.assertDataDir(path.join(target, 'rta'), lopts),
    /developer install/,
    'the link target'
  );
  t.throws(
    () => plugin.assertDataDir(path.join(scratch, 'REALP', 'rta'), lopts),
    /developer install/,
    'the link target in other case'
  );
  if (caseInsensitive) {
    // realpathSync.native gives the on-disk case: the answer is the real folder.
    const ok2 = path.join(scratch, 'Resources2');
    fs.mkdirSync(ok2);
    t.equal(
      plugin.assertDataDir(path.join(scratch, 'RESOURCES2'), opts),
      ok2,
      'an accepted folder is returned with its on-disk case'
    );
  }

  const ok = path.join(scratch, 'Resources', 'local-apps', 'app-1');
  t.equal(plugin.assertDataDir(ok, opts), ok, 'the host folder is accepted');
  // r17 note 1: a folder whose name starts with ".." is still inside.
  t.throws(
    () => plugin.assertDataDir(path.join(home, '.pacioli', '..rta'), opts),
    /developer install/,
    '~/.pacioli/..rta (a name starting with "..")'
  );
  t.ok(
    plugin.assertDataDir(path.join(home, '.pacioli-other'), opts),
    'a sibling whose name only starts with .pacioli is accepted'
  );
  t.end();
});

function fakeFetch(
  status: number,
  body: unknown,
  seen: { url?: string; headers?: Record<string, string> } = {}
) {
  return (url: string, init: { headers: Record<string, string> }) => {
    seen.url = url;
    seen.headers = init.headers;
    return Promise.resolve({
      ok: status >= 200 && status < 300,
      status,
      json: () => Promise.resolve(body),
    });
  };
}

test('the data folder comes from the host', async (t) => {
  const given = path.join(scratch, 'Resources', 'local-apps', 'app-2');
  const env = { RTX_APP_ID: 'app-2', SERVER_URL: 'http://localhost:3001' };
  const seen: { url?: string; headers?: Record<string, string> } = {};
  const dir = await plugin.pluginDataDir({
    appRoot,
    home,
    env,
    fetchImpl: fakeFetch(200, { success: true, dataDir: given }, seen),
  });
  t.equal(dir, given, 'the folder the host named');
  t.equal(
    seen.url,
    'http://localhost:3001/sdk/local-apps/data-dir',
    'asked the host SDK'
  );
  t.deepEqual(seen.headers, { 'x-app-id': 'app-2' }, 'as this app');
  t.equal(fs.statSync(dir).mode & 0o777, 0o700, 'created with mode 0700');

  const port = await plugin.pluginDataDir({
    appRoot,
    home,
    env: { RTX_APP_ID: 'app-2', SERVER_PORT: '3001' },
    fetchImpl: fakeFetch(200, { success: true, dataDir: given }, seen),
  });
  t.equal(port, given, 'SERVER_PORT alone');
  t.equal(seen.url, 'http://127.0.0.1:3001/sdk/local-apps/data-dir');

  const refused = async (args: object, re: RegExp, msg: string) => {
    try {
      await plugin.pluginDataDir({ appRoot, home, ...args });
      t.fail(msg);
    } catch (err) {
      t.match((err as Error).message, re, msg);
    }
  };
  const fetchOk = fakeFetch(200, { success: true, dataDir: given });
  await refused(
    { env: { SERVER_URL: 'http://localhost:3001' }, fetchImpl: fetchOk },
    /RTX_APP_ID/,
    'no app id'
  );
  await refused(
    { env: { RTX_APP_ID: 'a' }, fetchImpl: fetchOk },
    /SERVER_URL is not set/,
    'no host address'
  );
  await refused(
    {
      env: { RTX_APP_ID: 'a', SERVER_URL: 'https://example.com' },
      fetchImpl: fetchOk,
    },
    /loopback/,
    'a host that is not this machine: the app id is not sent'
  );
  await refused(
    {
      env: {
        RTX_APP_ID: 'a',
        SERVER_URL: 'http://localhost:3001',
        PACIOLI_DATA_DIR: given,
      },
      fetchImpl: fetchOk,
    },
    /unset PACIOLI_DATA_DIR/,
    'PACIOLI_DATA_DIR'
  );
  await refused(
    {
      env,
      fetchImpl: fakeFetch(404, { success: false, error: 'App not found: a' }),
    },
    /404: App not found/,
    'the host does not know the app'
  );
  await refused(
    {
      env,
      fetchImpl: fakeFetch(200, {
        success: true,
        dataDir: path.join(home, '.pacioli', 'rta'),
      }),
    },
    /developer install/,
    'the host naming ~/.pacioli/rta'
  );
  await refused(
    { env, fetchImpl: () => Promise.reject(new Error('ECONNREFUSED')) },
    /cannot reach RealTimeX/,
    'the host is down'
  );
  t.notOk(
    fs.existsSync(path.join(home, '.pacioli', 'rta', 'pacioli.books.db')),
    'nothing was made in ~/.pacioli/rta'
  );
  t.deepEqual(
    fs.readdirSync(path.join(home, '.pacioli', 'rta')),
    [],
    '~/.pacioli/rta is untouched'
  );
});

test('an artifact built for another Node is refused', (t) => {
  t.doesNotThrow(
    () => plugin.assertAbi({ abi: '137', node: 'v24.22.2' }, '137', 'v24.22.2'),
    'same ABI'
  );
  t.throws(
    () => plugin.assertAbi({ abi: '137', node: 'v24.22.2' }, '141', 'v25.2.1'),
    /for Node v24\.22\.2 \(module ABI 137\), but RealTimeX started it with Node v25\.2\.1 \(ABI 141\)/,
    'another ABI'
  );
  t.doesNotThrow(
    () => plugin.assertAbi(null),
    'no record (a developer checkout)'
  );
  t.end();
});

/* ---------------------------------------------------------------- */
/* The backup                                                        */
/* ---------------------------------------------------------------- */

function makeCompany(file: string, rows: number) {
  const db = new BetterSQLite3(file);
  db.exec('create table t (id integer primary key, v text)');
  const insert = db.prepare('insert into t (v) values (?)');
  for (let i = 0; i < rows; i++) {
    insert.run(`row ${i}`);
  }
  db.close();
}

function writeBuild(dir: string, sha: string, version = '0.1.0') {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(
    path.join(dir, '.pacioli-plugin.json'),
    JSON.stringify({ version, sha, abi: '137' })
  );
}

test('backup: a development checkout and a first start are not backed up', async (t) => {
  const dataDir = path.join(scratch, 'b1');
  fs.mkdirSync(dataDir);
  const dbPath = path.join(dataDir, 'pacioli.books.db');
  const devRoot = path.join(scratch, 'dev-checkout');
  fs.mkdirSync(devRoot);
  let r = await backup.backupBeforeOpen({
    dataDir,
    dbPath,
    appRoot: devRoot,
    Database: BetterSQLite3,
  });
  t.equal(r.backup, null);
  t.match(r.reason, /development checkout/);

  const build = path.join(scratch, 'builds', 'aaaa1111');
  writeBuild(build, 'aaaa1111');
  r = await backup.backupBeforeOpen({
    dataDir,
    dbPath,
    appRoot: build,
    Database: BetterSQLite3,
  });
  t.equal(r.backup, null);
  t.match(r.reason, /no company file yet/);
  t.equal(
    backup.readLastOpened(dataDir).sha,
    'aaaa1111',
    'the build is recorded'
  );
  t.equal(
    fs.statSync(path.join(dataDir, 'last-opened.json')).mode & 0o777,
    0o600,
    'record mode 0600'
  );
});

test('backup: a new build backs the file up, mode 0600, checked; the same build does not', async (t) => {
  const dataDir = path.join(scratch, 'b2');
  fs.mkdirSync(dataDir);
  const dbPath = path.join(dataDir, 'pacioli.books.db');
  makeCompany(dbPath, 500);
  fs.mkdirSync(path.join(dataDir, 'backups'), { mode: 0o755 }); // as the core makes it
  const a = path.join(scratch, 'builds', 'aaaa1111');
  const b = path.join(scratch, 'builds', 'bbbb2222');
  writeBuild(a, 'aaaa1111');
  writeBuild(b, 'bbbb2222', '0.2.0');
  const now = new Date('2026-11-28T03:04:05.678Z');

  // No record yet, but a company file: back it up (an install from before this code).
  let r = await backup.backupBeforeOpen({
    dataDir,
    dbPath,
    appRoot: a,
    Database: BetterSQLite3,
    now,
  });
  t.equal(
    r.backup,
    path.join(
      dataDir,
      'backups',
      'pacioli.books-before-0.1.0-aaaa1111-20261128T030405Z.db'
    ),
    'named by version, build and time'
  );
  t.match(r.reason, /no build recorded/);

  r = await backup.backupBeforeOpen({
    dataDir,
    dbPath,
    appRoot: a,
    Database: BetterSQLite3,
    now,
  });
  t.equal(r.backup, null, 'the same build again: no backup');
  t.match(r.reason, /opened last by this build/);

  // The update: build b opens what build a opened.
  const db = new BetterSQLite3(dbPath);
  db.prepare('insert into t (v) values (?)').run('written by build a');
  db.close();
  const later = new Date('2026-11-29T00:00:00Z');
  r = await backup.backupBeforeOpen({
    dataDir,
    dbPath,
    appRoot: b,
    Database: BetterSQLite3,
    now: later,
  });
  t.equal(
    r.backup,
    path.join(
      dataDir,
      'backups',
      'pacioli.books-before-0.2.0-bbbb2222-20261129T000000Z.db'
    )
  );
  t.match(r.reason, /build bbbb2222 replaces aaaa1111 \(0\.1\.0\)/);
  t.equal(fs.statSync(r.backup).mode & 0o777, 0o600, 'backup mode 0600');
  t.equal(
    fs.statSync(path.join(dataDir, 'backups')).mode & 0o777,
    0o700,
    'backups folder mode 0700'
  );

  const copy = new BetterSQLite3(r.backup, { readonly: true });
  t.equal(
    copy.pragma('integrity_check', { simple: true }),
    'ok',
    'the copy passes integrity_check'
  );
  t.equal(
    (copy.prepare('select count(*) n from t').get() as { n: number }).n,
    501,
    'every row, the last one too'
  );
  copy.close();
  t.equal(backup.readLastOpened(dataDir).sha, 'bbbb2222', 'build b recorded');
});

test('backup (#64): an archived company folder is skipped: never opened, so no build needs its backup', async (t) => {
  const dataDir = path.join(scratch, 'b-archived');
  const gamma = path.join(dataDir, 'companies', 'gamma');
  const delta = path.join(dataDir, 'companies', 'delta');
  for (const d of [gamma, delta]) fs.mkdirSync(d, { recursive: true });
  makeCompany(path.join(gamma, 'pacioli.books.db'), 3);
  makeCompany(path.join(delta, 'pacioli.books.db'), 4);
  fs.writeFileSync(
    path.join(gamma, 'archived.json'),
    JSON.stringify({
      archivedAt: '2026-12-02T00:00:00.000Z',
      name: 'Gamma (sample)',
    }),
    { mode: 0o600 }
  );
  const build = path.join(scratch, 'builds', 'eeee5555');
  writeBuild(build, 'eeee5555');
  const done = await backup.backupCompanyFolders({
    dataDir,
    appRoot: build,
    Database: BetterSQLite3,
    now: new Date('2026-12-03T00:00:00Z'),
  });
  t.deepEqual(
    done.map((r: { id: string }) => r.id),
    ['delta'],
    'delta is handled; archived gamma is skipped'
  );
  t.deepEqual(
    [
      fs.existsSync(path.join(gamma, 'backups')),
      fs.existsSync(path.join(gamma, 'last-opened.json')),
    ],
    [false, false],
    "gamma's folder is untouched: no backup, no record"
  );
});

test('backup (#46 P2): each company folder is backed up as main is, with its own record', async (t) => {
  const dataDir = path.join(scratch, 'b-companies');
  const companiesDir = path.join(dataDir, 'companies');
  const acme = path.join(companiesDir, 'acme-vn');
  const beta = path.join(companiesDir, 'beta');
  for (const d of [acme, beta, path.join(companiesDir, 'Not An Id')])
    fs.mkdirSync(d, { recursive: true });
  makeCompany(path.join(acme, 'pacioli.books.db'), 20);
  makeCompany(path.join(beta, 'pacioli.books.db'), 5);
  makeCompany(path.join(companiesDir, 'Not An Id', 'pacioli.books.db'), 1);
  fs.mkdirSync(path.join(companiesDir, 'half-made')); // no company file
  const a = path.join(scratch, 'builds', 'aaaa1111');
  const b = path.join(scratch, 'builds', 'bbbb2222');
  writeBuild(a, 'aaaa1111');
  writeBuild(b, 'bbbb2222', '0.2.0');
  const now = new Date('2026-12-01T01:02:03Z');

  // beta was last opened by build b; acme by a.
  await backup.backupBeforeOpen({
    dataDir: beta,
    dbPath: path.join(beta, 'pacioli.books.db'),
    appRoot: b,
    Database: BetterSQLite3,
    now,
  });
  await backup.backupBeforeOpen({
    dataDir: acme,
    dbPath: path.join(acme, 'pacioli.books.db'),
    appRoot: a,
    Database: BetterSQLite3,
    now,
  });
  const done = await backup.backupCompanyFolders({
    dataDir,
    appRoot: b,
    Database: BetterSQLite3,
    now,
  });
  t.deepEqual(
    done.map((r: { id: string; backup: string | null }) => [r.id, r.backup]),
    [
      [
        'acme-vn',
        path.join(
          acme,
          'backups',
          'pacioli.books-before-0.2.0-bbbb2222-20261201T010203Z.db'
        ),
      ],
      ['beta', null],
    ],
    "acme (last opened by a) is backed up in its own folder; beta (by b) isn't; no other folder is touched"
  );
  t.deepEqual(
    [backup.readLastOpened(acme).sha, backup.readLastOpened(beta).sha],
    ['bbbb2222', 'bbbb2222'],
    "each company's own last-opened.json"
  );
  t.notOk(
    fs.existsSync(path.join(dataDir, 'last-opened.json')),
    "main's record isn't written by the companies' backup"
  );
  t.deepEqual(
    fs.readdirSync(path.join(companiesDir, 'Not An Id')),
    ['pacioli.books.db'],
    'a folder whose name is no company id is left alone'
  );
  const copy = new BetterSQLite3(done[0].backup, { readonly: true });
  t.equal(
    (copy.prepare('select count(*) n from t').get() as { n: number }).n,
    20,
    "acme's copy has acme's rows"
  );
  copy.close();
  t.deepEqual(
    await backup.backupCompanyFolders({
      dataDir: path.join(scratch, 'b1'),
      appRoot: b,
      Database: BetterSQLite3,
    }),
    [],
    'no companies folder: nothing'
  );

  // A failed backup names the company and stops the start.
  class FailingBackup extends BetterSQLite3 {
    backup(): Promise<never> {
      return Promise.reject(new Error('disk full'));
    }
  }
  fs.writeFileSync(
    path.join(acme, 'last-opened.json'),
    JSON.stringify({ sha: 'cccc3333' })
  );
  let refused: Error | null = null;
  try {
    await backup.backupCompanyFolders({
      dataDir,
      appRoot: b,
      Database: FailingBackup,
      now: new Date('2026-12-01T02:00:00Z'),
    });
  } catch (e) {
    refused = e as Error;
  }
  t.ok(
    refused instanceof backup.BackupError &&
      /^company acme-vn: .*disk full/.test(String(refused?.message)),
    `refused, naming the company: ${refused?.message}`
  );
});

test('backup: a failed copy or check stops the start and records nothing', async (t) => {
  const dataDir = path.join(scratch, 'b3');
  fs.mkdirSync(dataDir);
  const dbPath = path.join(dataDir, 'pacioli.books.db');
  makeCompany(dbPath, 10);
  const a = path.join(scratch, 'builds', 'cccc3333');
  writeBuild(a, 'cccc3333');

  class FailingBackup extends BetterSQLite3 {
    backup(): Promise<never> {
      return Promise.reject(new Error('disk full'));
    }
  }
  try {
    await backup.backupBeforeOpen({
      dataDir,
      dbPath,
      appRoot: a,
      Database: FailingBackup,
    });
    t.fail('should refuse');
  } catch (err) {
    t.ok(err instanceof backup.BackupError, 'BackupError');
    t.match((err as Error).message, /backing up .* failed: disk full/);
  }
  t.equal(
    backup.readLastOpened(dataDir),
    null,
    'not recorded: the next start tries again'
  );

  class CorruptCopy extends BetterSQLite3 {
    pragma(source: string, options?: object) {
      return source === 'integrity_check'
        ? '*** in database main ***'
        : super.pragma(source, options);
    }
  }
  try {
    await backup.backupBeforeOpen({
      dataDir,
      dbPath,
      appRoot: a,
      Database: CorruptCopy,
      now: new Date('2026-11-28T00:00:01Z'),
    });
    t.fail('should refuse');
  } catch (err) {
    t.ok(err instanceof backup.BackupError, 'BackupError');
    t.match((err as Error).message, /failed its integrity check/);
  }
  t.equal(backup.readLastOpened(dataDir), null, 'still not recorded');
  t.deepEqual(
    fs
      .readdirSync(path.join(dataDir, 'backups'))
      .filter((f) => f.endsWith('.db')),
    [],
    'no copy that failed is left looking like a backup'
  );
  t.ok(
    fs
      .readdirSync(path.join(dataDir, 'backups'))
      .some((f) => f.endsWith('.db.failed')),
    'it is kept as .failed, for a look'
  );
});
