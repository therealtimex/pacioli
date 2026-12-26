/**
 * Issue 362: how many backups a company file has and how much room they
 * take, for Settings (GET /api/view/backups) and the health check.
 *
 * - The copies Pacioli made of this company file are counted apart from all
 *   else in the folder, and another company file's copies in neither.
 * - A folder that can't be read is said (`room` and `backups` null), never
 *   "0"; one that isn't there yet holds nothing.
 * - /api/health answers without a key: two numbers, no name.
 * - Reading changes no file.
 *
 * Made-up files in the run's temp folder only (shared rule 9).
 */
import { automaticBackups, backupRoom } from 'backend/database/backupRoom';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { RunningServer, startServer } from 'server/app';
import test from 'tape';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-backups-view-'));
const dbPath = path.join(dir, 'pacioli.books.db');
const folder = path.join(dir, 'backups');
const OWNER = 'main-approver-token-for-backups-view-0123456';
const AGENT = 'main-agent-token-for-backups-view-0123456789';
const saved = {
  approver: process.env.PACIOLI_APPROVER_TOKEN,
  agent: process.env.PACIOLI_AGENT_TOOL_TOKEN,
};
const open = (base: string, day: string) =>
  `${base}_0.4.53_${day}T09-00-00-000Z_${'a'.repeat(12)}.books.db`;
const update = (base: string, day: string) =>
  `${base}-before-0.4.53-71c447d8-${day}T090000Z.db`;
const put = (name: string, bytes: number) => {
  fs.mkdirSync(path.dirname(path.join(folder, name)), { recursive: true });
  fs.writeFileSync(path.join(folder, name), 'x'.repeat(bytes));
};
/** Pacioli's own copies of this file: 3, 1,110 bytes. */
function plant() {
  put(open('pacioli', '2026-12-23'), 1000);
  put(open('pacioli', '2026-12-24'), 100);
  put(update('pacioli.books', '20261224'), 10);
  // What it never removes: 6 files, 54 bytes, and the link itself.
  put(`manual-${open('pacioli', '2026-12-23')}`, 7);
  put(`${update('pacioli.books', '20261223')}.failed`, 8);
  put('.pacioli.123.abcdef.tmp', 9);
  put(open('pacioli', '2026-02-31'), 10);
  put(`sources/${'c'.repeat(64)}`, 11);
  put('old/notes.txt', 9);
  // Another company file's.
  put(open('other', '2026-12-23'), 5000);
  put(update('other.books', '20261223'), 5000);
}

test('issue 362: what is counted, and as whose', (t) => {
  t.equal(backupRoom(undefined), null, 'no file: null');
  t.equal(backupRoom(':memory:'), null, 'a company in memory: null');
  t.equal(automaticBackups(':memory:'), null, 'the same for the short count');
  const none = { files: 0, bytes: 0 };
  t.deepEqual(
    backupRoom(dbPath),
    { automatic: none, ofCopies: none, other: none },
    'no folder yet: nothing is there'
  );
  plant();
  const names = () => fs.readdirSync(folder).sort();
  const before = names();
  t.deepEqual(
    backupRoom(dbPath),
    {
      automatic: { files: 3, bytes: 1110 },
      ofCopies: { files: 0, bytes: 0 },
      other: { files: 6, bytes: 54 },
    },
    'Pacioli’s copies of this file, and the files it never removes'
  );
  t.deepEqual(
    automaticBackups(dbPath),
    { files: 3, bytes: 1110 },
    'the short count says the same'
  );
  // A link to a large file outside counts as itself.
  const outside = path.join(dir, 'large.bin');
  fs.writeFileSync(outside, 'x'.repeat(100000));
  const link = path.join(folder, open('pacioli', '2026-12-22'));
  fs.symlinkSync(outside, link);
  const linked = backupRoom(dbPath)!;
  t.deepEqual(linked.automatic, { files: 3, bytes: 1110 }, 'a link: not ours');
  t.equal(linked.other.files, 7, 'one more of the others');
  t.ok(linked.other.bytes < 5000, 'without the size of what it points to');
  fs.unlinkSync(link);
  t.deepEqual(names(), before, 'nothing changed in the folder');
  t.end();
});

let running: RunningServer | null = null;
async function get(p: string, token?: string) {
  const res = await fetch(`${running!.url}${p}`, {
    headers: token ? { authorization: `Bearer ${token}` } : {},
  });
  const text = await res.text();
  return { status: res.status, text, json: JSON.parse(text) };
}

test('issue 362: the view and the health check', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = OWNER;
  process.env.PACIOLI_AGENT_TOOL_TOKEN = AGENT;
  running = await startServer({
    port: 0,
    dbPath,
    newCompany: { companyName: 'Synthetic Backups Co', country: 'Vietnam' },
  });
  const view = await get('/api/view/backups', OWNER);
  t.equal(view.status, 200, 'the owner reads it');
  t.deepEqual(
    view.json.backups.room,
    {
      automatic: { files: 3, bytes: 1110 },
      ofCopies: { files: 0, bytes: 0 },
      other: { files: 6, bytes: 54 },
    },
    'the same figures'
  );
  t.equal(view.json.backups.folder, folder, 'and where they are (issue 373)');
  t.ok(
    Math.abs(Date.now() - Date.parse(view.json.backups.checkedAt)) < 60000,
    'with when it was checked'
  );
  t.ok((await get('/api/view/backups', AGENT)).status >= 401, 'not an agent');
  t.equal((await get('/api/view/backups')).status, 401, 'not without a key');

  const health = await get('/api/health');
  t.equal(health.status, 200, 'health');
  t.equal(
    health.json.knownLimits,
    `https://github.com/therealtimex/pacioli/blob/v${
      health.json.version as string
    }/docs/known-limits.md`,
    'the page of what this version doesn’t do yet'
  );
  t.deepEqual(
    health.json.backups,
    { copies: 3, bytes: 1110 },
    'two numbers, for the copies'
  );
  t.notOk(health.text.includes('_0.4.53_'), 'and no file name');
  t.notOk(health.text.includes(dir), 'nor a folder');

  // The folder can't be read: a file is in its place.
  fs.renameSync(folder, `${folder}-away`);
  fs.writeFileSync(folder, 'not a folder');
  const broken = await get('/api/view/backups', OWNER);
  t.equal(broken.status, 200, 'unreadable: the view still answers');
  t.equal(broken.json.backups.room, null, 'and gives no figure');
  t.equal(broken.json.backups.folder, folder, 'but says where it looked');
  t.ok(broken.json.backups.checkedAt, 'only when it tried');
  const ill = await get('/api/health');
  t.equal(ill.status, 200, 'health stays healthy');
  t.equal(ill.json.status, 'ok', 'ok');
  t.equal(ill.json.backups, null, 'and gives no figure');
  fs.unlinkSync(folder);
  fs.renameSync(`${folder}-away`, folder);
  t.equal(
    (await get('/api/view/backups', OWNER)).json.backups.room.automatic.files,
    3,
    'readable again: the figures are back'
  );
});

test('cleanup', async () => {
  await running?.close();
  for (const [k, v] of [
    ['PACIOLI_APPROVER_TOKEN', saved.approver],
    ['PACIOLI_AGENT_TOOL_TOKEN', saved.agent],
  ] as const)
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
});
