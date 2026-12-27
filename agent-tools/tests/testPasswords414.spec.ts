/**
 * Issue 414: how a user's password is kept: what is stored, who it fits, what
 * may be chosen, and that many tries at once neither take the memory nor hold
 * up the rest.
 */
import test from 'tape';
import {
  hashPassword,
  isOutdated,
  makePassphrase,
  passphraseOf,
  passwordFault,
  passwordFits,
  PasswordsBusy,
} from '../passwords';

const KEY = 'a'.repeat(64);
const PASSWORD = 'river under seven bridges';

test('414: a password fits its user, its key and nothing else', async (t) => {
  const stored = await hashPassword(KEY, 'USR-1', PASSWORD);
  t.match(
    stored,
    /^scrypt\$65536\$8\$2\$[0-9a-f]{32}\$[0-9a-f]{64}$/,
    'stored'
  );
  t.notOk(stored.includes(PASSWORD), 'the password is not in it');
  t.notEqual(
    await hashPassword(KEY, 'USR-1', PASSWORD),
    stored,
    'a salt of its own each time'
  );
  t.equal(await passwordFits(KEY, 'USR-1', stored, PASSWORD), true, 'it fits');
  for (const [why, key, user, value, password] of [
    ['another password', KEY, 'USR-1', stored, PASSWORD + '.'],
    ['another user', KEY, 'USR-2', stored, PASSWORD],
    ['another approver key', 'b'.repeat(64), 'USR-1', stored, PASSWORD],
    ['no such user', KEY, null, stored, PASSWORD],
    ['nothing stored', KEY, 'USR-1', null, PASSWORD],
    ['a long one', KEY, 'USR-1', stored, PASSWORD.repeat(20)],
    [
      'other costs in the row',
      KEY,
      'USR-1',
      stored.replace('$65536$', '$32768$'),
      PASSWORD,
    ],
    [
      'costs that would take all the memory',
      KEY,
      'USR-1',
      stored.replace('$65536$', '$524288$'),
      PASSWORD,
    ],
  ] as const)
    t.equal(await passwordFits(key, user, value, password), false, why);

  const composed = await hashPassword(KEY, 'USR-1', 'Nguyễn Thị Lan ở đây');
  t.equal(
    await passwordFits(
      KEY,
      'USR-1',
      composed,
      'Nguyễn Thị Lan ở đây'.normalize('NFD')
    ),
    true,
    'the same letters from another keyboard'
  );
  t.equal(isOutdated(stored), false, "today's costs");
  t.equal(isOutdated(stored.replace('$65536$', '$32768$')), true, 'lower ones');
});

test('414: somebody unknown takes as long as somebody known', async (t) => {
  const stored = await hashPassword(KEY, 'USR-1', PASSWORD);
  const middle = async (user: string | null, value: string | null) => {
    const times: number[] = [];
    for (let i = 0; i < 7; i++) {
      const from = process.hrtime.bigint();
      await passwordFits(KEY, user, value, 'a wrong password');
      times.push(Number(process.hrtime.bigint() - from) / 1e6);
    }
    return times.sort((a, b) => a - b)[3];
  };
  const known = await middle('USR-1', stored);
  for (const [why, ms] of [
    ['no such name', await middle(null, null)],
    ['a row without a password', await middle('USR-1', null)],
  ] as const)
    t.ok(
      ms > known * 0.6 && ms < known * 1.6,
      `${why}: ${ms.toFixed(0)} ms, a wrong password ${known.toFixed(0)} ms`
    );
});

test('414: fifty tries at once: two at a time, a short line, the rest later', async (t) => {
  let ticks = 0;
  const clock = setInterval(() => ticks++, 10);
  const before = process.memoryUsage().rss;
  let most = before;
  const watch = setInterval(
    () => (most = Math.max(most, process.memoryUsage().rss)),
    5
  );
  const answers = await Promise.all(
    Array.from({ length: 50 }, () =>
      passwordFits(KEY, null, null, 'x').catch((e) =>
        e instanceof PasswordsBusy ? 'busy' : 'other'
      )
    )
  );
  clearInterval(clock);
  clearInterval(watch);
  t.equal(answers.filter((a) => a === false).length, 22, 'two and twenty');
  t.equal(answers.filter((a) => a === 'busy').length, 28, 'the rest is told');
  t.ok(ticks > 20, `the program went on meanwhile (${ticks} ticks)`);
  const mb = (most - before) / 1024 / 1024;
  t.ok(mb < 250, `memory stays bounded (${mb.toFixed(0)} MB more)`);
  t.equal(await passwordFits(KEY, null, null, 'x'), false, 'free again after');
});

test('414: what may be chosen: length counts, not kinds of signs', (t) => {
  const names = ['Nguyễn Thị Lan', 'Công ty Hoa Sen'];
  for (const [password, fault] of [
    ['short one', 'short'],
    ['elevensigns', 'short'],
    ['x'.repeat(201), 'long'],
    ['password1234', 'guessable'],
    ['Password!2027', 'guessable'],
    ['matkhau123456', 'guessable'],
    ['Mật khẩu 1234', 'guessable'],
    ['123456789012', 'guessable'],
    ['qwertyuiop12', 'guessable'],
    ['aaaaaaaaaaaaaa', 'guessable'],
    ['Lan2027Lan2027', 'guessable'],
    ['NguyenThiLan1', 'guessable'],
    ['congtyhoasen2027', 'guessable'],
    ['administrator1', 'guessable'],
    [PASSWORD, null],
    ['correcthorse', null],
    ['con mèo ngủ trên mái nhà', null],
    ['żółw je sałatę w środę', null],
    ['Tq7!vR2#mX9p', null],
    ['会計は毎日少しずつ進める', null],
  ] as const)
    t.equal(passwordFault(password, names), fault, password.slice(0, 30));
  t.end();
});

test('414: the temporary passphrase can be said by phone', (t) => {
  const made = Array.from({ length: 300 }, makePassphrase);
  t.ok(
    made.every((p) =>
      /^([bdfghjklmnprstvz][aeio]){2}(-([bdfghjklmnprstvz][aeio]){2}){4}$/.test(
        p
      )
    ),
    'five blocks of two syllables'
  );
  t.equal(new Set(made).size, 300, 'no two alike');
  t.equal(
    passphraseOf(' Tomi kare-VOSA  dine–luho '),
    'tomikarevosadineluho',
    'capitals, spaces and dashes aside'
  );
  t.equal(passphraseOf(made[0]), made[0].replace(/-/g, ''), 'as made');
  t.end();
});
