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
import { knexOf } from './dbFailures';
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
  const confirm = (lockDate: string | null, more: Any = {}) =>
    ask('POST', {
      ...{ lockDate, approverId: 'An', approverKind: 'human', confirm: true },
      ...{ reason: 'checked with the accountant', ...more },
    });
  const lock = async () => (await ask('GET')).payload.periodLock as Any;
  let n = 0;
  /** An entry, approved and posted: what it is refused with. */
  const entry = async (date: string) => {
    const amount = String(1000 + ++n);
    const { name } = await c.write('create_draft_journal_entry', {
      date,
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
  const june = () => entry('2026-06-15');
  return { ...c, change, confirm, lock, entry, june };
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

/** As v0.4.98 and before stored a change with the clock back: it is lost. */
async function lose(c: Any, before: string | null, after: string | null) {
  const [own] = await c.fyo.db.getAllRaw('AuditRecord', {
    fields: ['*'],
    filters: { source: 'periodLock' },
  });
  await c.fyo.db.insert('AuditRecord', {
    ...own,
    name: `periodLock@${new Date(NOW).toISOString()}#lock`,
    before: JSON.stringify({ lockDate: before }),
    after: JSON.stringify({ lockDate: after }),
  });
  await setting(c, after);
}
/** The stored setting alone, past the audit log. */
async function setting(c: Any, value: string | null) {
  const [row] = await c.fyo.db.getAllRaw('SingleValue', {
    fields: ['name'],
    filters: { parent: 'AccountingSettings', fieldname: 'lockDate' },
  });
  await c.fyo.db.update('SingleValue', { name: row.name, value: value ?? '' });
}

test('a file with a lost change from an older version', async (t) => {
  const c = await company();
  at(NOW + YEAR);
  await c.change('2026-05-31');
  at(NOW);
  await lose(c, '2026-05-31', '2026-06-30');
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
  t.end();
});

const MAY = '2026-05-31';
const JUNE = '2026-06-30';
/** What posts on either side of both dates: the same before and after. */
const opens = async (c: Any) => {
  const out: string[] = [];
  for (const date of ['2026-05-20', '2026-06-15', '2026-07-02'])
    out.push(await c.entry(date));
  return out;
};
for (const [what, inForce, said] of [
  ['a date', MAY, JUNE],
  ['a date, the setting says none', JUNE, null],
  ['not closed', null, JUNE],
] as [string, string | null, string | null][])
  test(`the lock in force is confirmed: ${what}`, async (t) => {
    const c = await company();
    at(NOW + YEAR);
    await c.change(MAY);
    if (inForce !== MAY) await c.change(inForce, inForce === null);
    at(NOW);
    await lose(c, inForce, said);
    const was = await c.lock();
    t.deepEqual(
      [was.lockDate, was.setting, was.isUnsure],
      [inForce, said, true],
      'the two differ'
    );
    const before = await opens(c);
    const same = await c.change(inForce);
    t.equal(same.payload.changed, false, 'without the word it changes nothing');
    t.equal((await c.lock()).isUnsure, true, 'as before');
    const wrong = await c.confirm(said);
    t.equal(wrong.payload.details?.periodCode, 'PERIOD_CONFIRM_REFUSED');
    for (const more of [{ reopen: true }, { reason: ' ' }]) {
      const r = await c.confirm(inForce, more);
      t.equal(r.payload.success, false, JSON.stringify(more));
    }
    t.equal((await c.lock()).history.length, was.history.length, 'none kept');

    const done = await c.confirm(inForce);
    t.deepEqual(await both(c, done), right(inForce), 'both say the same');
    const { action, after } = done.payload;
    t.deepEqual([action, after], ['confirm', inForce]);
    const { history, lastChange } = await c.lock();
    t.equal(history.length, was.history.length + 1, 'one record');
    t.deepEqual(
      [lastChange.action, lastChange.before, lastChange.after],
      ['confirm', inForce, inForce],
      'not called a closing'
    );
    t.deepEqual(
      [lastChange.approverId, lastChange.reason],
      ['An', 'checked with the accountant'],
      'who and why'
    );
    const [record] = await c.fyo.db.getAllRaw('AuditRecord', {
      fields: ['note'],
      filters: { name: lastChange.auditRecord },
    });
    const { setting: old } = JSON.parse(record.note as string) as Any;
    t.equal(old, said, 'the record keeps what the setting said');
    t.deepEqual(await opens(c), before, 'the same dates are open and closed');
    const again = await c.confirm(inForce);
    t.equal(
      again.payload.details?.periodCode,
      'PERIOD_CONFIRM_REFUSED',
      'once'
    );
    t.deepEqual(
      await both(c, await c.change('2026-07-31')),
      right('2026-07-31')
    );
    t.end();
  });

test('a date that no recorded change set has nothing to confirm', async (t) => {
  const c = await company();
  await c.change(MAY);
  // As a file from before the log: the setting alone. The core deletes none.
  const knex = await knexOf(c.fyo);
  await knex('AuditRecord').where({ source: 'periodLock' }).del();
  const { lockDate, isUnsure, history } = await c.lock();
  t.deepEqual([lockDate, isUnsure, history.length], [MAY, false, 0]);
  const month = { fromDate: '2026-06-01', toDate: JUNE };
  const check = await c.read('get_period_close_check', month);
  t.notOk('unsure' in check.lock, 'nor does the agent hear of it');
  const r = await c.confirm(MAY);
  t.equal(r.payload.details?.periodCode, 'PERIOD_CONFIRM_REFUSED');
  await closeAll();
  t.end();
});
