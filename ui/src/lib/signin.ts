import { isCloudHost } from './cloudHost';

/**
 * Where the approver token is, for the sign-in page (GET /api/sign-in-help).
 * The server names the token FILE it read, never the token. The page shows
 * a one-line command that puts the file's contents on the clipboard, so the
 * Human pastes the token without ever seeing it on screen.
 */
export interface SignInHelp {
  /** "source": a developer or source install; "plugin": a plugin install. */
  mode: 'source' | 'plugin';
  /** The token file this server read; null when the token is not in a file. */
  tokenFile: string | null;
  /** The token came from PACIOLI_APPROVER_TOKEN, not a file. */
  fromEnv: boolean;
  /** A plugin install: the setup page (a relative URL) with its reset steps. */
  setup: string | null;
  /** The server's platform (Node's process.platform). */
  platform: string;
  /** Issue 414: somebody can sign in with a name and a password here. */
  password?: boolean;
}

/**
 * Issue 414: where the sign-in page is open, by the address in the browser.
 * - `here`: on the computer that runs Pacioli;
 * - `cloud`: at a RealTimeX cloud address, which only the computer's owner can
 *   open;
 * - `elsewhere`: at any other address.
 * The server can't tell: a web server in front of it, or the cloud address,
 * asks it as this computer.
 */
export type SignInPlace = 'here' | 'cloud' | 'elsewhere';

export function placeOf(hostname: string): SignInPlace {
  if (/^(localhost|.+\.localhost|127(\.\d{1,3}){3}|\[::1\])$/i.test(hostname))
    return 'here';
  return isCloudHost(hostname) ? 'cloud' : 'elsewhere';
}

export type ClipboardOs = 'macos' | 'linux' | 'windows';

/** A path quoted for a POSIX shell: single quotes, ' written as '\''. */
export function shellQuote(path: string): string {
  return `'${path.replace(/'/g, `'\\''`)}'`;
}

/**
 * A path quoted for PowerShell: single quotes. PowerShell takes the curly
 * quotes ‘ ’ ‚ ‛ as single quotes too, so each of them, like ', is doubled.
 */
export function powershellQuote(path: string): string {
  return `'${path.replace(/['\u2018\u2019\u201A\u201B]/g, (q) => q + q)}'`;
}

/**
 * The command that copies the token file to the clipboard without printing
 * it. It names the file only; the token never appears in it.
 */
export function clipboardCommand(os: ClipboardOs, path: string): string {
  switch (os) {
    case 'macos':
      return `pbcopy < ${shellQuote(path)}`;
    case 'linux':
      return `xclip -selection clipboard < ${shellQuote(path)}`;
    case 'windows':
      // -LiteralPath: [ and ] in a path are not wildcards.
      return `Get-Content -LiteralPath ${powershellQuote(
        path
      )} | Set-Clipboard`;
  }
}

/** The OS the token file is on (the server's), when Node names a known one. */
export function serverOs(platform: string): ClipboardOs | null {
  if (platform === 'darwin') return 'macos';
  if (platform === 'win32') return 'windows';
  if (platform === 'linux') return 'linux';
  return null;
}

/** The commands to show: the server's OS first, or all three if unknown. */
export function clipboardCommands(
  help: Pick<SignInHelp, 'tokenFile' | 'platform'>
): { os: ClipboardOs; command: string }[] {
  if (!help.tokenFile) return [];
  const all: ClipboardOs[] = ['macos', 'linux', 'windows'];
  const mine = serverOs(help.platform);
  const order = mine ? [mine] : all;
  return order.map((os) => ({
    os,
    command: clipboardCommand(os, help.tokenFile as string),
  }));
}
