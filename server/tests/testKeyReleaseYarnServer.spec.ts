/**
 * `Show keys once` without the Local App (339177b3, v0.4.94): `yarn server`
 * behind a web server of one's own reads the file `key-release` beside the
 * company file, and keeps its records there. Made-up company and keys only.
 */
import { ChildProcess, spawn } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import test from 'tape';

const root = path.resolve(__dirname, '..', '..');
const OWNER = 'yarn-server-approver-token-0123456789abcdef01';

/** Its address once it listens; an end of its own, so a hang is a failure. */
function listening(child: ChildProcess): Promise<string> {
  let out = '';
  return new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`not listening after 90 s: ${out}`)),
      90_000
    );
    const read = (d: Buffer) => {
      out += d.toString();
      const url = /listening on (http:\S+)/.exec(out)?.[1];
      if (!url) return;
      clearTimeout(timer);
      resolve(url.replace(/\/$/, ''));
    };
    child.stdout?.on('data', read);
    child.stderr?.on('data', read);
    child.on('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`stopped (${String(code)}): ${out}`));
    });
  });
}

test('yarn server: the file key-release beside the company file opens one showing', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-yarn-release-'));
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    PACIOLI_DB: path.join(dir, 'made-up.books.db'),
    PACIOLI_COMPANY_NAME: 'Synthetic Yarn Co',
    PACIOLI_COUNTRY: 'Vietnam',
    PACIOLI_PORT: '0',
    PACIOLI_APPROVER_TOKEN: OWNER,
    PACIOLI_AGENT_TOOL_TOKEN: 'yarn-server-agent-token-0123456789abcdef0123',
  };
  for (const name of [
    'PACIOLI_KEY_RELEASE',
    'PACIOLI_KEY_RELEASE_DIR',
    'PACIOLI_SETUP_CLAIM_FILE',
    'PACIOLI_COMPANY_SETUP',
    'PACIOLI_APPROVER_TOKEN_FILE',
    'PACIOLI_AGENT_TOOL_TOKEN_FILE',
  ])
    delete env[name];
  const child = spawn(process.execPath, ['server/start.js'], {
    cwd: root,
    env,
  });
  try {
    const url = await listening(child);
    const make = async (id: string) => {
      const res = await fetch(`${url}/api/companies`, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${OWNER}`,
          'content-type': 'application/json',
          'x-forwarded-for': '192.0.2.7',
        },
        body: JSON.stringify({
          id,
          companyName: 'Second Sample',
          country: 'Vietnam',
          approverId: 'Sample Owner',
          approverKind: 'human',
          reason: 'synthetic test',
        }),
      });
      const json = (await res.json()) as {
        approverToken?: string;
        error?: { code?: string };
      };
      return [res.status, json.error?.code, Boolean(json.approverToken)];
    };
    t.deepEqual(
      await make('two-vn'),
      [403, 'keys_through_web_server', false],
      'no permission: refused'
    );
    fs.writeFileSync(path.join(dir, 'key-release'), 'a made-up word 2027\n');
    t.deepEqual(
      await make('two-vn'),
      [200, undefined, true],
      'with the file: made, its keys shown'
    );
    t.deepEqual(
      await make('three-vn'),
      [403, 'keys_through_web_server', false],
      'once only'
    );
    t.deepEqual(
      fs
        .readdirSync(dir)
        .filter((f) => f.startsWith('key-release.'))
        .map((f) => f.replace(/-[0-9a-f]{64}$/, ''))
        .sort(),
      ['key-release.seen', 'key-release.used'],
      'its two records are beside the company file'
    );
  } finally {
    if (child.exitCode === null) {
      const gone = new Promise((r) => child.on('exit', r));
      child.kill('SIGTERM');
      const late = setTimeout(() => child.kill('SIGKILL'), 10_000);
      await gone;
      clearTimeout(late);
    }
    fs.rmSync(dir, { recursive: true, force: true });
  }
  t.end();
});
