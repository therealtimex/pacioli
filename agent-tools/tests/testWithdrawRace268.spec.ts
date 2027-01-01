/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 268, rule 10: an approved sale is posted or withdrawn, never both.
 * With two programs on one file, each held between what it reads and what it
 * writes, and with a server that stops before any of its writes.
 */
import type { ChildProcess } from 'child_process';
import { spawn } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { createInterface } from 'readline';
import test from 'tape';

type Any = any;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-race268-'));
const FIRST = path.join(dir, 'first.db');
/** SQLite's own code, or as an answer of the server has it. */
const BUSY = /file_busy|SQLITE_BUSY/;

/** withdrawRace268.ts, one command at a time. */
function program() {
  const child: ChildProcess = spawn(
    './scripts/runner.sh',
    ['agent-tools/tests/withdrawRace268.ts'],
    {
      env: {
        ...process.env,
        ...{
          IS_TEST: 'true',
          PACIOLI_APPROVER_TOKEN: 'test-approver-token-race-268-0123456789',
        },
      },
      stdio: ['pipe', 'pipe', 'inherit'],
    }
  );
  const answers: string[] = [];
  const waiting: ((line: string) => void)[] = [];
  let isOver = false;
  const give = (line: string) => {
    const next = waiting.shift();
    if (next) next(line);
    else answers.push(line);
  };
  createInterface({ input: child.stdout! })
    .on('line', (line) => {
      if (line.startsWith('RESULT ')) give(line.slice(7));
    })
    .on('close', () => {
      isOver = true;
      for (const next of waiting.splice(0)) next('"stopped"');
    });
  const answer = async (): Promise<Any> => {
    const line =
      answers.shift() ??
      (isOver
        ? '"stopped"'
        : await new Promise<string>((done) => waiting.push(done)));
    return JSON.parse(line);
  };
  const send = (...line: string[]) => {
    child.stdin!.write(`${line.join(' ')}\n`);
    return answer();
  };
  return { answer, send, end: () => child.stdin!.end() };
}
const [a, b] = [program(), program()];
let sale = '';
let approval = '';

test('268: an approved sale in a file', async (t) => {
  t.deepEqual([await a.answer(), await b.answer()], ['ready', 'ready']);
  ({ name: sale, id: approval } = await a.send('make', FIRST));
  t.ok(sale && approval);
});

let files = 0;
/** The same file again, for one case. */
async function another(mode: string) {
  const file = path.join(dir, `${mode}-${++files}.db`);
  fs.copyFileSync(FIRST, file);
  const journal = (await a.send('journal', file, mode)) as string;
  return { file, journal };
}
const isBoth = (s: Any) => s.posted && s.withdrawn > 0;

for (const mode of ['delete', 'wal'])
  for (const held of ['posting', 'withdrawing'])
    for (const reads of ['inside', 'outside'])
      test(`268: ${mode}, the ${held} held, it reads ${reads}`, async (t) => {
        const { file, journal } = await another(mode);
        t.equal(journal, mode, `the journal is ${journal}`);
        await a.send('open', file);
        await b.send('open', file);
        const isPost = held === 'posting';
        const first = isPost
          ? await a.send('heldPost', sale, reads)
          : await a.send('heldWithdraw', approval, sale, reads);
        t.equal(first, 'held', 'between what it reads and what it writes');
        const second = isPost
          ? await b.send('withdraw', approval)
          : await b.send('post', sale);
        const last = await a.send('go');
        const said = `${held}: ${String(last)}, the other: ${String(second)}`;
        const now = await b.send('state');
        if (reads === 'outside') {
          // So this spec sees the fault.
          t.ok(isBoth(now), `both, as it read too early (${said})`);
        } else {
          t.notOk(isBoth(now), `not both (${said})`);
          t.ok(now.posted || now.withdrawn, 'and one of them');
          const other = last === 'done' ? second : last;
          t.ok([last, second].includes('done'), 'one of them is done');
          t.match(String(other), BUSY, 'and the other one is told');
          t.equal(now.withdrawn, now.events, 'the act with its event');
          // Sent again, the one that was refused hears which came first.
          t.equal(await b.send('post', sale), now.posted ? 'done' : REFUSED);
          t.equal(
            await b.send('withdraw', approval),
            now.posted ? 'CONFLICT TOO_LATE' : 'done'
          );
          t.deepEqual(await b.send('state'), now, 'and nothing has changed');
        }
        await a.send('close');
        await b.send('close');
      });
/** The withdrawal asked for the sale again, so that request waits. */
const REFUSED = 'APPROVAL_PENDING';

for (const mode of ['delete', 'wal'])
  for (const does of ['copyPost', 'copyWithdraw'])
    test(`268: ${mode}, stopped before each write, ${does}`, async (t) => {
      const { file, journal } = await another(mode);
      await a.send('open', file);
      const { done, places, all } = await a.send(
        does,
        does === 'copyPost' ? sale : approval,
        path.join(dir, `stopped-${mode}-${does}`)
      );
      await a.send('close');
      t.equal(done, 'done', journal);
      const [ended, wrong]: [Set<string>, string[]] = [new Set(), []];
      for (const [i, copy] of (all as string[]).entries()) {
        await b.send('open', copy);
        const was = await b.send('state');
        const isWhole =
          was.posted === was.ledger > 0 && was.withdrawn === was.events;
        // The same call again, with its key, whatever the server had done.
        const said = [
          await b.send('withdraw', approval),
          await b.send('post', sale),
        ];
        const now = await b.send('state');
        const right = was.posted
          ? ['CONFLICT TOO_LATE', 'done']
          : ['done', REFUSED];
        ended.add(was.posted ? 'posted' : was.withdrawn ? 'withdrawn' : 'open');
        if (!isWhole || isBoth(now) || String(said) !== String(right))
          wrong.push(`${i}: ${JSON.stringify({ was, said, now })}`);
        await b.send('close');
      }
      t.deepEqual(
        wrong,
        [],
        `${String(places)} places, ${String(all.length)} files`
      );
      t.deepEqual(
        [...ended],
        ['open', does === 'copyPost' ? 'posted' : 'withdrawn'],
        'some of them before it is saved, and some after'
      );
    });

test('268: cleanup', (t) => {
  a.end();
  b.end();
  fs.rmSync(dir, { recursive: true, force: true });
  t.end();
});
