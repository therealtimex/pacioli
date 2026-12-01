/**
 * #56: the RealTimeX host's contract with a Local App, as a checked-in
 * fixture (fixtures/realtimexHost.json: values observed on a real host, no
 * host source), and what in the repo has to agree with it: the launcher,
 * the manifest, CI, the README, and the fake host testPluginStart runs
 * against. A fake host that drifts from the real one passes its own tests
 * and fails on a real install; this spec makes the drift a failure here.
 */
import fs from 'fs';
import path from 'path';
import test from 'tape';

const root = path.resolve(__dirname, '..', '..');
const read = (file: string) => fs.readFileSync(path.join(root, file), 'utf8');

interface HostContract {
  about: string;
  node: { version: string; moduleAbi: number };
  env: { appId: string; port: string; serverUrl: string };
  defaultPort: number;
  dataDir: {
    method: string;
    path: string;
    appIdHeader: string;
    answerKeys: string[];
    underHome: string[];
  };
  appId: { pluginId: string; appKey: string; id: string };
}

const host = JSON.parse(
  read('server/tests/fixtures/realtimexHost.json')
) as HostContract;

test('host contract: the fixture holds values only', (t) => {
  t.deepEqual(
    Object.keys(host).sort(),
    ['about', 'appId', 'dataDir', 'defaultPort', 'env', 'node'],
    'the known keys'
  );
  const leaves: unknown[] = [];
  const walk = (v: unknown) =>
    v && typeof v === 'object'
      ? Object.values(v as object).forEach(walk)
      : leaves.push(v);
  walk(host);
  t.ok(
    leaves.every((v) => ['string', 'number'].includes(typeof v)),
    'strings and numbers'
  );
  t.ok(
    leaves.every(
      (v) =>
        typeof v !== 'string' || (v.length < 600 && !/\bfunction\b|=>/.test(v))
    ),
    'no code'
  );
  t.end();
});

test('host contract: the launcher asks the host as the host answers', (t) => {
  const plugin = read('local-app/plugin.js');
  t.ok(
    plugin.includes(`\${hostBaseUrl(env)}${host.dataDir.path}`),
    `asks ${host.dataDir.path}`
  );
  t.ok(
    plugin.includes(`'${host.dataDir.appIdHeader}': appId`),
    `with the ${host.dataDir.appIdHeader} header`
  );
  for (const key of host.dataDir.answerKeys)
    t.ok(
      new RegExp(`body\\??\\.${key}\\b`).test(plugin),
      `reads the answer's ${key}`
    );
  t.ok(plugin.includes(`env.${host.env.appId}`), `reads ${host.env.appId}`);
  t.ok(
    plugin.includes(`env.${host.env.serverUrl}`),
    `reads ${host.env.serverUrl}`
  );
  t.ok(
    read('local-app/start.js').includes(`process.env.${host.env.port}`),
    `start.js takes the port from ${host.env.port}`
  );
  t.end();
});

test('host contract: the manifest sets its own port, the host default is not Pacioli’s', (t) => {
  const manifest = JSON.parse(read('plugin/manifest.json')) as {
    local_apps: { key: string; config: { port?: number } }[];
  };
  const app = manifest.local_apps.find((a) => a.key === host.appId.appKey);
  t.ok(app, `the manifest has the app ${host.appId.appKey}`);
  t.equal(app?.config.port, 7430, 'port 7430');
  t.notEqual(
    app?.config.port,
    host.defaultPort,
    `not the host default (${host.defaultPort})`
  );
  t.end();
});

test('host contract: CI runs the host’s Node', (t) => {
  const ci = read('.github/workflows/test.yml');
  t.ok(
    new RegExp(
      `node: \\[[^\\]]*'${host.node.version.replace(/\./g, '\\.')}'`
    ).test(ci),
    `the test matrix has Node ${host.node.version}`
  );
  t.end();
});

test('host contract: the README says what the host does', (t) => {
  const readme = read('plugin/README.md');
  for (const [what, text] of [
    ['the endpoint', `\`${host.dataDir.method} ${host.dataDir.path}\``],
    ['the header', `(header \`${host.dataDir.appIdHeader}\`)`],
    ['the folder', `\`~/${host.dataDir.underHome.join('/')}/<app id>\``],
    ['the default port', `\`${host.env.port}=${host.defaultPort}\``],
    [
      'the Node',
      `Node ${host.node.version}, module ABI ${host.node.moduleAbi}`,
    ],
    ['the plugin id', `\`${host.appId.pluginId}\``],
    ['the app id', `\`${host.appId.id}\``],
  ])
    t.ok(readme.includes(text), `${what}: ${text}`);
  t.end();
});

test('host contract: testPluginStart’s fake host takes the fixture', (t) => {
  const spec = read('server/tests/testPluginStart.spec.ts');
  t.ok(
    spec.includes("'fixtures', 'realtimexHost.json'"),
    'it reads the fixture'
  );
  t.notOk(
    ["'", '`', '"'].some((q) => spec.includes(q + host.dataDir.path)),
    'and does not spell the endpoint in its code'
  );
  t.ok(
    spec.includes('path.join(home, ...host.dataDir.underHome, appId)'),
    'its data folders are under the fake HOME, where the host puts them'
  );
  t.end();
});
