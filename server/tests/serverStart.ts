import { ChildProcess, spawnSync } from 'child_process';

/**
 * How long the start of `yarn server` may take, in ms. In a checkout it prints
 * nothing until it has translated the sources, all of it work for one
 * processor: 40 to 71 s on GitHub's Macs, and more than 90 s once.
 */
const LONGEST_START = 300_000;

const isOver = (child: ChildProcess) =>
  child.exitCode !== null || child.signalCode !== null;

/** The processor time it took so far, as `ps` says it. */
function worked(child: ChildProcess): string {
  const ps = spawnSync('ps', ['-o', 'time=', '-p', String(child.pid)]);
  return ps.stdout?.toString().trim() || 'unknown';
}

/** Ends it, also when it hangs or ended already. */
export async function end(child: ChildProcess, signal: NodeJS.Signals) {
  if (isOver(child)) return;
  const gone = new Promise((done) => child.once('exit', done));
  child.kill(signal);
  const late = setTimeout(() => child.kill('SIGKILL'), 10_000);
  await gone;
  clearTimeout(late);
}

/**
 * The address of a server just started, once it listens. Else it is ended, and
 * the error says how long it had, how it ended, and what it printed last. Its
 * processor time tells how far it came: a whole start needs 17 to 70 s of it.
 */
export async function listens(
  child: ChildProcess,
  longest = LONGEST_START
): Promise<string> {
  let out = '';
  const from = Date.now();
  const url = await new Promise<string | null>((resolve) => {
    const timer = setTimeout(() => resolve(null), longest);
    const done = (at: string | null) => {
      clearTimeout(timer);
      resolve(at);
    };
    const read = (d: Buffer) => {
      out += d.toString();
      const at = /listening on (http:\S+)/.exec(out);
      if (at) done(at[1].replace(/\/$/, ''));
    };
    child.stdout?.on('data', read);
    child.stderr?.on('data', read);
    child.on('error', (error) => {
      out += String(error);
      done(null);
    });
    // Not `exit`: what it printed last can come after that.
    child.on('close', () => done(null));
  });
  if (url) return url;
  const how = isOver(child)
    ? `it ended: ${String(child.exitCode ?? child.signalCode)}`
    : `still running, processor time ${worked(child)}`;
  const after = Date.now() - from;
  if (child.pid) await end(child, 'SIGKILL');
  throw new Error(
    `the server isn't listening after ${after} ms (${how}); printed: ${
      out.slice(-2000) || 'nothing'
    }`
  );
}
