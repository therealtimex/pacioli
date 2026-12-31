/**
 * What the specs that start `yarn server` wait with (serverStart.ts): a slow
 * start isn't red; a hang and a failure are, and say what they were.
 */
import { spawn } from 'child_process';
import test from 'tape';
import { end, listens } from './serverStart';

const run = (script: string) => spawn(process.execPath, ['-e', script]);
/** Why it isn't listening, and whether anything of it is left. */
async function refused(script: string, longest?: number) {
  const child = run(script);
  const why = await listens(child, longest).then(
    (url) => `listens: ${url}`,
    (error: Error) => error.message
  );
  return { why, isLeft: child.exitCode === null && child.signalCode === null };
}

test('server start: silent for a while, then it listens', async (t) => {
  const child = run(`
    const until = Date.now() + 1500;
    while (Date.now() < until);
    console.log('[pacioli] listening on http://127.0.0.1:1234/');
    setInterval(() => {}, 1000);`);
  t.equal(await listens(child), 'http://127.0.0.1:1234');
  await end(child, 'SIGTERM');
  t.equal(child.signalCode, 'SIGTERM');
  await end(child, 'SIGTERM');
  t.pass('ended twice: the second time waits for nothing');
});

test('server start: a hang is red, and nothing of it stays', async (t) => {
  const { why, isLeft } = await refused('setInterval(() => {}, 1000)', 1500);
  t.match(why, /^the server isn't listening after \d+ ms \(still running, /);
  t.match(why, /processor time [\d:.]+\); printed: nothing$/);
  t.notOk(isLeft);
  const { why: said } = await refused(
    `console.log('opened'); setInterval(() => {}, 1000)`,
    3000
  );
  t.match(said, /still running.*printed: opened/s, 'and what it printed');
});

test('server start: a failure is told at once, with its code and words', async (t) => {
  const failed = await refused(
    `console.error('[pacioli] failed to start: no room'); process.exit(3)`
  );
  t.match(failed.why, /\(it ended: 3\); printed: .*failed to start: no room/s);
  t.match((await refused('')).why, /\(it ended: 0\); printed: nothing$/);
  const killed = await refused(`process.kill(process.pid, 'SIGKILL')`);
  t.match(killed.why, /\(it ended: SIGKILL\); printed: nothing$/);
});
