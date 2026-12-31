/**
 * The period lock when the computer's clock goes back between two changes:
 * the later change counts, whatever its time, and an answer is never "done"
 * for one that isn't in force. A synthetic Vietnamese company; the clock is the
 * file's own (tests/pinClock.ts).
 */
import { calendarDateString } from 'models/posting/postingContent';
import test from 'tape';
import { pinClock } from 'tests/pinClock';
import { handleApprovalsRequest } from '../approverHttp';
import { TOKEN, closeAll, make } from './vatCompany287';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const NOW = Date.parse('2026-12-20T03:00:00Z');
const HOUR = 3600e3;
const YEAR = 365 * 24 * HOUR;
const at = (ms: number) => pinClock(new Date(ms).toISOString());
at(NOW);

async function company() {
  const c = (await make('tt133')) as Any;
  const ask = async (method: string, body?: Any) =>
    (await handleApprovalsRequest(
      {
        ...{ method, id: 'period-lock', body },
        headers: { authorization: `Bearer ${TOKEN}` },
      } as Any,
      { getFyo: () => c.fyo } as Any
    )) as Any;
  const change = (lockDate: string | null, reopen?: boolean) =>
    ask('POST', {
      ...{ lockDate, approverId: 'An', approverKind: 'human' },
      ...(reopen ? { reopen } : {}),
      reason: 'checked with the accountant',
    });
  const lock = async () => (await ask('GET')).payload.periodLock as Any;
  let n = 0;
  /** An entry of 15 June, approved and posted: what it is refused with. */
  const june = async () => {
    const amount = String(1000 + ++n);
    const { name } = await c.write('create_draft_journal_entry', {
      date: '2026-06-15',
      lines: [
        { account: c.acc('1111'), debit: amount },
        { account: c.acc('711'), credit: amount },
      ],
    });
    return c.post('JournalEntry', name).then(
      () => 'posted',
      (e: Any) => String(e.code)
    );
  };
  return { ...c, change, lock, june };
}
/** What the answer says beside what is read again. */
const both = async (c: Any, r: Any) => {
  const { lockDate, setting, isUnsure } = await c.lock();
  const { after, periodLock } = r.payload;
  return [r.status, after, periodLock?.lockDate, lockDate, setting, isUnsure];
};
const right = (d: string | null) => [200, d, d, d, d, false];

for (const [what, back] of [
  ['an hour', HOUR],
  ['a year', YEAR],
] as [string, number][])
  test(`the period lock with the clock ${what} back each time`, async (t) => {
    const c = await company();
    const [may, june] = ['2026-05-31', '2026-06-30'];
    at(NOW + 3 * back);
    t.deepEqual(await both(c, await c.change(may)), right(may), 'May closed');
    at(NOW + 2 * back);
    t.deepEqual(await both(c, await c.change(june)), right(june), 'then June');
    t.equal(await c.june(), 'PERIOD_LOCKED', 'nothing posts into June');
    at(NOW + back);
    t.deepEqual(
      await both(c, await c.change(may, true)),
      right(may),
      'June opened again'
    );
    t.equal(await c.june(), 'posted', 'and an entry of June posts');
    at(NOW);
    t.deepEqual(await both(c, await c.change(june)), right(june), 'closed');
    t.equal(await c.june(), 'PERIOD_LOCKED', 'and holds');
    t.deepEqual(
      await both(c, await c.change(null, true)),
      right(null),
      'the lock taken away'
    );
    const { history } = await c.lock();
    t.deepEqual(
      history.map((h: Any) => h.after),
      [may, june, may, june, null],
      'the history in the order it happened'
    );
    const times = history.map((h: Any) => Date.parse(h.at) - NOW);
    t.ok(
      times.every((x: number, i: number) => {
        const its = [3, 2, 1, 0, 0][i] * back;
        return x >= its && x < its + 10 * 60e3;
      }),
      'each with the time that the computer had'
    );
  });

test('the period lock changed twice in one millisecond', async (t) => {
  const c = await company();
  const Moving = globalThis.Date;
  const still = Moving.now();
  const Still = new Proxy(Moving, {
    construct: (D, args) => Reflect.construct(D, args.length ? args : [still]),
    get: (D, key) =>
      key === 'now' ? () => still : (Reflect.get(D, key) as unknown),
  });
  try {
    globalThis.Date = Still;
    await c.change('2026-06-30');
    await c.change('2026-05-31', true);
    const last = await c.change('2026-06-30');
    t.deepEqual(
      await both(c, last),
      right('2026-06-30'),
      'the last one counts'
    );
  } finally {
    globalThis.Date = Moving;
  }
  t.end();
});

test('a change of the period lock that would not count', async (t) => {
  const c = await company();
  await c.change('2026-05-31');
  // A record that every new name comes before, as none of ours can be.
  const [own] = await c.fyo.db.getAllRaw('AuditRecord', {
    fields: ['*'],
    filters: { source: 'periodLock' },
  });
  const odd = { ...own, name: 'periodLock@z' };
  await c.fyo.db.insert('AuditRecord', odd);
  const r = await c.change('2026-06-30');
  t.equal(r.payload.success, false, 'not "success"');
  t.equal(r.payload.details?.periodCode, 'PERIOD_LOCK_NOT_KEPT');
  t.match(
    String(r.payload.error),
    /nothing was saved.* closed up to 2026-05-31/
  );
  const { lockDate, setting, history } = await c.lock();
  t.deepEqual(
    [lockDate, setting, history.length],
    ['2026-05-31', '2026-05-31', 2],
    'and nothing is kept'
  );
  t.equal(
    calendarDateString(c.fyo.singles.AccountingSettings.lockDate),
    '2026-05-31',
    'nor in the settings in memory'
  );
  t.end();
});

test('a file with a lost change from an older version', async (t) => {
  const c = await company();
  at(NOW + YEAR);
  await c.change('2026-05-31');
  at(NOW);
  // As v0.4.98 and before stored it: named by the clock alone.
  const [own] = await c.fyo.db.getAllRaw('AuditRecord', {
    fields: ['*'],
    filters: { source: 'periodLock' },
  });
  await c.fyo.db.insert('AuditRecord', {
    ...own,
    name: `periodLock@${new Date(NOW).toISOString()}#lock`,
    before: JSON.stringify({ lockDate: '2026-05-31' }),
    after: JSON.stringify({ lockDate: '2026-06-30' }),
  });
  const [row] = await c.fyo.db.getAllRaw('SingleValue', {
    fields: ['name'],
    filters: { parent: 'AccountingSettings', fieldname: 'lockDate' },
  });
  await c.fyo.db.update('SingleValue', { name: row.name, value: '2026-06-30' });
  const month = { fromDate: '2026-06-01', toDate: '2026-06-30' };
  const lost = await c.lock();
  t.deepEqual([lost.lockDate, lost.isUnsure], ['2026-05-31', true], 'said');
  const check = await c.read('get_period_close_check', month);
  t.match(check.lock.unsure, /may not have taken effect/, 'to the agent too');
  t.equal(await c.june(), 'posted', 'it is not applied by itself');
  const again = await c.change('2026-06-30');
  t.deepEqual(await both(c, again), right('2026-06-30'), 'the next one counts');
  const now = await c.read('get_period_close_check', month);
  t.notOk('unsure' in now.lock, 'and the note goes');
  await closeAll();
  t.end();
});
