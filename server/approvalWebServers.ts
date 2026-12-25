/**
 * Issue 360: which web servers may come in at the approval listener at all,
 * by the SHA-256 of their client certificates, as the System admin lists them.
 *
 * The owner sets a company's web server too (agent-tools/approvalAddress.ts),
 * but before the first passkey the owner's key alone does that. A program that
 * has the key could name a certificate of its own, connect straight to the
 * listener and register the first passkey. So the list is in one fixed place
 * that only root can write. No setting and no variable names another place:
 * whoever may restart Pacioli could point it at a file of their own.
 *
 * What this can't stop: whoever starts Pacioli decides which program that is,
 * and can have Node load code of theirs into it. So it has to start as a
 * service that the agents can't change (server/README.md).
 */
import fs from 'fs';
import path from 'path';

export const WEB_SERVERS_FILE = '/etc/pacioli/approval-web-servers';

export type NoWebServers =
  | 'NO_LIST'
  | 'LIST_UNREADABLE'
  | 'LIST_NOT_ROOTS'
  | 'LIST_WRITABLE'
  | 'LIST_STRANGE'
  | 'LIST_EMPTY'
  | 'PACIOLI_IS_ROOT'
  | 'WINDOWS';

const HOW =
  'The System admin makes it with an administrator’s account (server/README.md, "The approval listener").';
const WORDS: Record<NoWebServers, (file: string) => string> = {
  NO_LIST: (f) =>
    `There is no ${f}, the list of the web servers that may come in. ${HOW}`,
  LIST_UNREADABLE: (f) =>
    `Pacioli can't read ${f}. It has to be a plain file that every account may read.`,
  LIST_NOT_ROOTS: (f) =>
    `${f} and every folder above it have to belong to root. Whoever else owns one could change the list. ${HOW}`,
  LIST_WRITABLE: (f) =>
    `${f} or a folder above it can be changed by others than root. Only root may write there. ${HOW}`,
  LIST_STRANGE: (f) =>
    `${f} has a line that is neither a SHA-256 fingerprint nor a comment, so none of it counts.`,
  LIST_EMPTY: (f) => `${f} names no web server.`,
  PACIOLI_IS_ROOT: (f) =>
    `Pacioli runs as root, so it and its agents could change ${f}. Run it as an account of its own.`,
  WINDOWS: () =>
    'On Windows Pacioli can’t tell who may change the list of web servers, so there is no approval listener there for now.',
};

export class NoWebServersError extends Error {
  constructor(readonly why: NoWebServers, file: string) {
    super(WORDS[why](file));
    this.name = 'NoWebServersError';
  }
}

const LONGEST = 64 * 1024;
/** What an attempt to write answers where this account may not. */
const REFUSED = ['EACCES', 'EPERM', 'EROFS'];

/** Tried, not worked out: a group or an access list may allow it as well. */
function canWrite(what: string): boolean {
  try {
    fs.accessSync(what, fs.constants.W_OK);
    return true;
  } catch (error) {
    return !REFUSED.includes((error as NodeJS.ErrnoException).code ?? '');
  }
}

/**
 * Whether anybody but root could change what is at this path, or put another
 * file there: the file and every folder above it are root's, and nobody else
 * may write to them. `is`: the file as it was opened.
 */
export function changeable(
  real: string,
  is: fs.Stats = fs.lstatSync(real)
): 'LIST_NOT_ROOTS' | 'LIST_WRITABLE' | null {
  let writable = false;
  for (let at = real; ; at = path.dirname(at)) {
    const its = at === real ? is : fs.lstatSync(at);
    // Another account's may be the agents' own.
    if (its.uid !== 0) return 'LIST_NOT_ROOTS';
    if (its.mode & 0o022 || canWrite(at)) writable = true;
    if (at === path.dirname(at)) return writable ? 'LIST_WRITABLE' : null;
  }
}

/** One fingerprint a line, with or without colons; null: another line. */
export function fingerprintsIn(text: string): Set<string> | null {
  const found = new Set<string>();
  for (const whole of text.split(/\r?\n/)) {
    const line = whole.replace(/#.*$/, '').trim();
    if (!line) continue;
    const hex = line.toUpperCase().replace(/:/g, '');
    const right =
      /^[0-9A-F]{64}$/.test(hex) &&
      (!line.includes(':') || /^(..:){31}..$/.test(line));
    if (!right) return null;
    found.add(hex.match(/../g)!.join(':'));
  }
  return found;
}

/** The web servers in this file, or why none of it counts. */
export function webServersIn(file: string): Set<string> {
  const no = (why: NoWebServers) => new NoWebServersError(why, file);
  if (!process.geteuid) throw no('WINDOWS');
  if (process.geteuid() === 0) throw no('PACIOLI_IS_ROOT');
  let fd: number;
  let real: string;
  try {
    // `/etc` itself is a link on a Mac. What counts is where the file is.
    real = fs.realpathSync(file);
    const { O_RDONLY, O_NOFOLLOW, O_NONBLOCK } = fs.constants;
    fd = fs.openSync(real, O_RDONLY | O_NOFOLLOW | O_NONBLOCK);
  } catch (error) {
    const { code } = error as NodeJS.ErrnoException;
    throw no(
      code === 'ENOENT' || code === 'ENOTDIR' ? 'NO_LIST' : 'LIST_UNREADABLE'
    );
  }
  try {
    const is = fs.fstatSync(fd);
    if (!is.isFile() || is.size > LONGEST) throw no('LIST_UNREADABLE');
    const why = changeable(real, is);
    if (why) throw no(why);
    const listed = fingerprintsIn(fs.readFileSync(fd, 'utf8'));
    if (!listed) throw no('LIST_STRANGE');
    if (!listed.size) throw no('LIST_EMPTY');
    return listed;
  } finally {
    fs.closeSync(fd);
  }
}
