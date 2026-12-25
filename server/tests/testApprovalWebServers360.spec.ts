/**
 * Issue 360: the System admin's list of the web servers that may come in at
 * the approval listener. It counts only if root alone could have written it.
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import test from 'tape';
import {
  changeable,
  fingerprintsIn,
  NoWebServersError,
  webServersIn,
  WEB_SERVERS_FILE,
} from '../approvalWebServers';
import { readConfig } from '../config';

const dir = fs.realpathSync(
  fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-web-servers-'))
);
const A = 'AB'.repeat(32);
const B = '0F'.repeat(32);
const colons = (hex: string) => hex.match(/../g)!.join(':');
/** A farm's machine may run its tests as root. */
const isRoot = process.geteuid!() === 0;

const whyOf = (file: string): string => {
  try {
    return `${webServersIn(file).size} listed`;
  } catch (error) {
    if (error instanceof NoWebServersError) return error.why;
    throw error;
  }
};
const own = (name: string, text: string) => {
  const file = path.join(dir, name);
  fs.writeFileSync(file, text, { mode: 0o644 });
  return file;
};

test('360: a list is read line by line, and as a whole or not at all', (t) => {
  const both = new Set([colons(A), colons(B)]);
  for (const text of [
    `${A}\n${B}\n`,
    `${colons(A)}\n${colons(B)}`,
    `# ours\n\n  ${A.toLowerCase()}  # the front\r\n${colons(
      B
    ).toLowerCase()}\n`,
  ])
    t.deepEqual(fingerprintsIn(text), both, JSON.stringify(text.slice(0, 20)));
  t.deepEqual(fingerprintsIn('# nobody yet\n\n'), new Set());
  for (const strange of [
    A.slice(2),
    `${A}00`,
    `${A} ${B}`,
    colons(A).replace(':', ''),
    `sha256 Fingerprint=${colons(A)}`,
    'G'.repeat(64),
  ])
    t.equal(fingerprintsIn(`${B}\n${strange}\n`), null, strange.slice(0, 30));
  t.end();
});

test('360: a file that this account made never counts', (t) => {
  const file = own('list', `${A}\n`);
  const link = path.join(dir, 'link');
  fs.symlinkSync(file, link);
  const expected = isRoot ? 'PACIOLI_IS_ROOT' : 'LIST_NOT_ROOTS';
  t.equal(whyOf(file), expected);
  t.equal(whyOf(link), expected, 'nor by a link');
  fs.chmodSync(file, 0o444);
  t.equal(whyOf(file), expected, 'nor made read-only');
  t.end();
});

test("360: only root's own file, in root's own folders, counts", (t) => {
  if (isRoot) {
    t.equal(whyOf('/etc/hosts'), 'PACIOLI_IS_ROOT', 'root owns it itself');
    t.end();
    return;
  }
  // Its owner and folders pass: its lines are what is refused.
  t.equal(whyOf('/etc/hosts'), 'LIST_STRANGE');
  const hosts = fs.realpathSync('/etc/hosts');
  t.equal(changeable(hosts), null);
  const roots = fs.statSync(hosts);
  const like = (more: object) => Object.assign(fs.statSync(hosts), more);
  t.equal(
    changeable(hosts, like({ uid: 501 })),
    'LIST_NOT_ROOTS',
    "another account's file in root's folders"
  );
  for (const mode of [0o100664, 0o100646])
    t.equal(
      changeable(hosts, like({ mode })),
      'LIST_WRITABLE',
      `by its mode ${mode.toString(8)}`
    );
  t.equal(changeable('/dev/null'), 'LIST_WRITABLE', 'anyone may write to it');
  t.equal(
    changeable(path.join(dir, 'x'), roots),
    'LIST_NOT_ROOTS',
    "root's file in this account's folder"
  );
  t.equal(
    changeable(path.join(fs.realpathSync('/tmp'), 'x'), roots),
    'LIST_WRITABLE',
    "root's file in a folder where anyone may write"
  );
  // Such a file, with the lines that the System admin would write.
  const { readFileSync } = fs;
  const holding = (text: string) => {
    fs.readFileSync = (() => text) as unknown as typeof fs.readFileSync;
    try {
      return whyOf('/etc/hosts');
    } finally {
      fs.readFileSync = readFileSync;
    }
  };
  t.equal(holding(`# ours\n${A}\n${B}\n`), '2 listed');
  t.equal(holding('# nobody yet\n'), 'LIST_EMPTY');
  // The mode says no and an access list says yes, for the file or a folder.
  const { accessSync } = fs;
  for (const open of [hosts, path.dirname(hosts), '/']) {
    fs.accessSync = ((what: fs.PathLike, mode?: number) => {
      if (what !== open) accessSync(what, mode);
    }) as typeof fs.accessSync;
    try {
      t.equal(changeable(hosts), 'LIST_WRITABLE', `this account: ${open}`);
    } finally {
      fs.accessSync = accessSync;
    }
  }
  t.end();
});

test('360: what is no list at all', (t) => {
  if (!isRoot) {
    t.equal(whyOf(path.join(dir, 'none')), 'NO_LIST');
    t.equal(whyOf('/etc/hosts/none'), 'NO_LIST');
    t.equal(whyOf('/etc'), 'LIST_UNREADABLE', 'a folder');
    t.equal(whyOf('/dev/null'), 'LIST_UNREADABLE', 'a device');
  }
  const { geteuid } = process;
  try {
    process.geteuid = () => 0;
    t.equal(whyOf('/etc/hosts'), 'PACIOLI_IS_ROOT');
    (process as { geteuid?: () => number }).geteuid = undefined;
    t.equal(whyOf('/etc/hosts'), 'WINDOWS');
  } finally {
    process.geteuid = geteuid;
  }
  t.end();
});

test('360: no setting and no variable moves the list', (t) => {
  t.equal(WEB_SERVERS_FILE, '/etc/pacioli/approval-web-servers');
  const file = own('mine', `${A}\n`);
  const names = [
    'PACIOLI_APPROVAL_CLIENT_CERTS',
    'PACIOLI_APPROVAL_WEB_SERVERS',
    'PACIOLI_WEB_SERVERS_FILE',
  ];
  const env = Object.fromEntries(names.map((k) => [k, file]));
  t.deepEqual(readConfig({ ...env, PACIOLI_APPROVAL_PORT: '7664' }), {
    ...readConfig({}),
    approvalListener: { host: '127.0.0.1', port: 7664 },
  });
  const source = fs.readFileSync(
    path.join(__dirname, '..', 'approvalWebServers.ts'),
    'utf8'
  );
  t.notOk(/process\.env|argv/.test(source), 'it reads none');
  t.end();
});

test('teardown', (t) => {
  fs.rmSync(dir, { recursive: true, force: true });
  t.end();
});
