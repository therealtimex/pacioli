/**
 * Issue 414: the owner's account below the routes: made with the approver key,
 * signed in to with a name and a password, changed and ended. What is refused
 * is refused alike; what ended stays ended, also from an older row; a row that
 * the owner's key didn't sign lets nobody in; no password is in the file.
 * Made-up names only (rule 9).
 */
import test from 'tape';
import type { Fyo } from 'fyo';
import { CompanyContext, runInCompany } from '../../agent-tools/companyContext';
import {
  refusal,
  company as testCompany,
} from '../../agent-tools/tests/rulesCompany359';
import { knexOf } from '../../agent-tools/tests/dbFailures';
import { decideApproval, getApproval } from '../../agent-tools/approvals';
import { serialized } from '../../agent-tools/invoke';
import {
  finishDecision,
  startDecision,
} from '../../agent-tools/passkeyDecisions';
import { Person } from '../../agent-tools/tests/passkeyPerson360';
import { ownerApproverName } from '../../agent-tools/selfApproval';
import {
  setSignInsMemory,
  unknownTries,
} from '../../agent-tools/signInsBeside';
import {
  browsersOf,
  loadUsers,
  ownerAccount,
  ownerBrowserOf,
} from '../../agent-tools/signInUsers';
import {
  assertOwnPassword,
  changeOwnPassword,
  endBrowsers,
  prepareOwnerPassword,
  setOwnerAccount,
  SignedIn,
  signInWithPassword,
} from '../users';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const KEY = 'owner-account-414-approver-key-0123456789abcdef';
const NAME = 'Sample Owner';
const PASSWORD = 'river under seven bridges';
const NEXT = 'a lamp beside the harbour';
const HOUR = 3_600_000;
const savedKey = process.env.PACIOLI_APPROVER_TOKEN;
const opened: Fyo[] = [];
const act = {
  approverId: NAME,
  approverKind: 'human' as const,
  reason: 'synthetic',
};

/** A company in memory, with a place beside its file that `restart` keeps. */
async function open(id = 'main', key = KEY) {
  const books = await testCompany();
  const fyo = books.fyo as Fyo;
  opened.push(fyo);
  const context: CompanyContext = {
    id,
    fyo: () => fyo,
    approverToken: () => key,
    agentToken: () => undefined,
  };
  const within = <T>(fn: () => T): T => runInCompany(context, fn);
  const knex: Any = await knexOf(fyo);
  await within(() => loadUsers(fyo));
  const make = async (password = PASSWORD, fullName: string | null = NAME) => {
    const { ticket } = await within(() =>
      prepareOwnerPassword(fyo, key, { password, names: [fullName] })
    );
    return await within(() =>
      serialized(() =>
        setOwnerAccount(
          fyo,
          key,
          { ticket, ...(fullName === null ? {} : { fullName }) },
          act
        )
      )
    );
  };
  const signIn = (password = PASSWORD, name = NAME, now = Date.now()) =>
    signInWithPassword([context], { name, password }, now) as Promise<SignedIn>;
  const isIn = (token: string, now = Date.now()) =>
    within(() => ownerBrowserOf(fyo, token, key, now)) !== null;
  return { books, fyo, context, within, knex, make, signIn, isIn, key };
}
const beside = () => {
  const at = new Map<string, string>();
  const memory = {
    read: (id: string) => at.get(id) ?? null,
    write: (id: string, text: string) => void at.set(id, text),
  };
  setSignInsMemory(memory);
  return { at, forget: () => setSignInsMemory(memory) };
};
const answerOf = (e: Any) => ({
  code: e.code,
  message: e.message,
  details: e.details,
});

test('414: the owner makes an account with the key, and signs in without it', async (t) => {
  const kept = beside();
  const c = await open();
  t.equal(
    (await refusal(() => c.signIn())).code,
    'SIGN_IN_REFUSED',
    'none yet'
  );
  const made = await c.make();
  t.equal(made.name, NAME);
  t.equal(
    await c.within(() => serialized(() => ownerApproverName(c.fyo))),
    NAME,
    'the name is set with it'
  );
  const first = await c.signIn();
  t.match(
    first.token,
    /^pacioli-owner-[0-9a-f]{64}$/,
    'a key of its own shape'
  );
  t.equal(
    (await c.signIn(PASSWORD, ' sample  OWNER ')).name,
    NAME,
    'the name however it is typed'
  );
  t.ok(c.isIn(first.token), 'it counts');
  t.notOk(
    c.isIn(first.token.replace(/.$/, (x) => (x === '0' ? '1' : '0'))),
    'another one does not'
  );
  t.notOk(
    c.within(() => ownerBrowserOf(c.fyo, first.token, KEY.replace('4', '5'))),
    'nor with another approver key'
  );
  const [browser] = await c
    .knex('SignInBrowser')
    .where({ name: first.browser });
  t.equal(browser.signature.length, 64, 'signed');

  const all = JSON.stringify([
    await c.knex('SignInUser'),
    await c.knex('SignInBrowser'),
    await c.knex('ApproverAction'),
    [...kept.at.values()],
  ]);
  for (const [what, secret] of [
    ['the password', PASSWORD],
    ['a browser key', first.token.slice(-64)],
    ['the approver key', KEY],
  ])
    t.notOk(all.includes(secret), `${what} is nowhere`);

  const acts = await c
    .knex('ApproverAction')
    .where({ action: 'owner_account_set' });
  t.equal(acts.length, 1, 'recorded');
  t.equal(acts[0].approverKind, 'human', 'as a person');
});

test('414: a sign-in that fails always gets the same answer', async (t) => {
  beside();
  const c = await open();
  await c.make();
  const wrong = answerOf(await refusal(() => c.signIn('not the right words')));
  t.equal(wrong.code, 'SIGN_IN_REFUSED');
  t.deepEqual(
    answerOf(await refusal(() => c.signIn(PASSWORD, 'Nobody Here'))),
    wrong,
    'a name nobody has'
  );
  await c.knex('SignInUser').update({ endedAt: new Date().toISOString() });
  const other = await open();
  t.deepEqual(
    answerOf(await refusal(() => other.signIn())),
    wrong,
    'no account at all'
  );

  const at = Date.now();
  for (const name of [NAME, 'Nobody Here']) {
    const d = await open();
    beside();
    await d.make();
    for (let i = 0; i < 5; i++)
      await refusal(() => d.signIn('wrong wrong wrong', name, at));
    const e = await refusal(() => d.signIn(PASSWORD, name, at));
    t.deepEqual(
      [e.code, e.details.waitSeconds],
      ['SIGN_IN_WAIT', 2],
      `${name}: the sixth waits, the right password too`
    );
    if (name === NAME)
      t.ok(
        (await d.signIn(PASSWORD, name, at + 2001)).token,
        'and gets in after it'
      );
  }
});

test('414: many at once with wrong passwords: five are checked', async (t) => {
  beside();
  const c = await open();
  await c.make();
  const now = Date.now();
  const codes = await Promise.all(
    Array.from({ length: 50 }, () =>
      refusal(() => c.signIn('wrong wrong wrong', NAME, now)).then(
        (e) => e.code
      )
    )
  );
  t.equal(codes.filter((x) => x === 'SIGN_IN_REFUSED').length, 5, 'five');
  t.equal(
    codes.filter((x) => x === 'SIGN_IN_WAIT').length,
    45,
    'the rest waits'
  );
});

test('414: a new password ends the other browsers and the old password', async (t) => {
  const kept = beside();
  const c = await open();
  await c.make();
  const [here, there] = [await c.signIn(), await c.signIn()];
  const change = (present: string, password = NEXT) =>
    c.within(() =>
      changeOwnPassword(c.fyo, KEY, {
        present,
        password,
        names: [NAME],
        browser: here.browser,
      })
    );
  const no = await refusal(() => change('not my password'));
  t.deepEqual(
    [no.code, no.details.field, no.details.reason],
    ['VALIDATION_ERROR', 'present', 'wrong'],
    'it asks for the present one'
  );
  const weak = await refusal(() => change(PASSWORD, 'Sample Owner 1'));
  t.deepEqual(
    [weak.details.field, weak.details.reason],
    ['password', 'guessable'],
    'and not any will do'
  );
  const [before] = await c.knex('SignInUser');
  t.deepEqual(await change(PASSWORD), { endedBrowsers: 1 });
  t.ok(c.isIn(here.token), 'this browser goes on');
  t.notOk(c.isIn(there.token), 'the other one ended');
  t.equal(
    (await refusal(() => c.signIn())).code,
    'SIGN_IN_REFUSED',
    'the old password'
  );
  t.ok((await c.signIn(NEXT)).token, 'the new one');

  // An older company file is put back, and Pacioli starts again.
  await c.knex('SignInUser').update(before);
  await c
    .knex('SignInBrowser')
    .where({ name: there.browser })
    .update({ endedAt: null });
  await c.knex('ApproverAction').where({ action: 'user_password_set' }).del();
  const again = await reopened(c);
  kept.forget();
  t.equal(
    (await refusal(() => again.signIn())).code,
    'SIGN_IN_REFUSED',
    'an older file: the old password stays ended'
  );
  t.notOk(again.isIn(there.token), 'and the browser');
});

/** The same tables, read anew as after a start. */
async function reopened(c: Any): Promise<Any> {
  const next = await open(c.context.id, c.key);
  for (const table of ['SignInUser', 'SignInBrowser', 'ApproverAction']) {
    await next.knex(table).del();
    for (const row of await c.knex(table)) await next.knex(table).insert(row);
  }
  await next
    .knex('SingleValue')
    .where({ fieldname: 'ownerApproverName' })
    .del();
  for (const row of await c
    .knex('SingleValue')
    .where({ fieldname: 'ownerApproverName' }))
    await next.knex('SingleValue').insert(row);
  const fresh = await fork(next);
  return fresh;
}
/** Its list was read while the tables were empty: a new start reads it again. */
async function fork(c: Any): Promise<Any> {
  const fyo = new Proxy(c.fyo, {}) as Fyo;
  const context = { ...c.context, fyo: () => fyo };
  const within = <T>(fn: () => T): T => runInCompany(context, fn);
  await within(() => loadUsers(fyo));
  return {
    ...c,
    fyo,
    context,
    within,
    signIn: (password = PASSWORD, name = NAME, now = Date.now()) =>
      signInWithPassword([context], { name, password }, now),
    isIn: (token: string, now = Date.now()) =>
      within(() => ownerBrowserOf(fyo, token, c.key, now)) !== null,
  };
}

test('414: made anew with the key, the account before and its browsers end', async (t) => {
  beside();
  const c = await open();
  const first = await c.make();
  const old = await c.signIn();
  const second = await c.make(NEXT, null);
  t.notEqual(second.user, first.user);
  t.notOk(c.isIn(old.token), 'its browser ended');
  t.equal(
    (await refusal(() => c.signIn())).code,
    'SIGN_IN_REFUSED',
    'its password too'
  );
  t.ok((await c.signIn(NEXT)).token);
  const later = await reopened(c);
  t.notOk(later.isIn(old.token), 'after a new start as well');
  t.ok(
    later.within(() => ownerAccount(later.fyo, KEY)),
    'the new one stands'
  );
});

test('414: making it: what is refused', async (t) => {
  beside();
  const c = await open();
  const reason = async (run: () => Promise<unknown>) => {
    const e = await refusal(run);
    return [e.details?.field, e.details?.reason].filter(Boolean).join(' ');
  };
  t.equal(await reason(() => c.make('short')), 'password short');
  t.equal(await reason(() => c.make('sampleowner2027')), 'password guessable');
  t.equal(
    await reason(() => c.make(PASSWORD, null)),
    'fullName',
    'a name is needed once'
  );
  const { ticket } = await c.within(() =>
    prepareOwnerPassword(c.fyo, KEY, { password: PASSWORD, names: [] })
  );
  const set = (who: Any, of = c, given: unknown = ticket) =>
    of.within(() =>
      serialized(() =>
        setOwnerAccount(of.fyo, KEY, { ticket: given, fullName: NAME }, who)
      )
    );
  t.equal(
    await reason(() => set({ ...act, approverKind: 'delegate' })),
    'approverKind',
    'never a Delegate'
  );
  t.equal(await reason(() => set(act, c, 'made up')), 'ticket too_old');
  const other = await open('second');
  t.equal(
    await reason(() => set(act, other)),
    'ticket too_old',
    "another company's ticket"
  );
  t.equal((await c.knex('SignInUser')).length, 0, 'nothing was made');
  await set(act);
  t.equal(await reason(() => set(act)), 'ticket too_old', 'once');
});

test('414: rows changed in the file let nobody in', async (t) => {
  beside();
  const c = await open();
  await c.make();
  const a = await c.signIn();
  const user = (await c.knex('SignInUser'))[0];
  for (const [what, table, change] of [
    [
      'another password',
      'SignInUser',
      {
        secretHash: user.secretHash.replace(/.$/, (x: string) =>
          x === '0' ? '1' : '0'
        ),
      },
    ],
    ['another time', 'SignInUser', { madeAt: '2020-01-01T00:00:00.000Z' }],
    ['no signature', 'SignInUser', { signature: null }],
    ['somebody else', 'SignInBrowser', { user: 'USR-1' }],
    [
      'a browser made later',
      'SignInBrowser',
      { madeAt: new Date(Date.now() + HOUR).toISOString() },
    ],
  ] as [string, string, Any][]) {
    const forged = await reopened(c);
    await forged.knex(table).update(change);
    const read = await fork(forged);
    t.notOk(read.isIn(a.token), what);
  }
  const same = await reopened(c);
  t.ok(same.isIn(a.token), 'unchanged it counts');
});

test('414: a browser ends by itself, when ended, and in a copy', async (t) => {
  beside();
  const c = await open();
  await c.make();
  const now = Date.now();
  const [a, b] = [await c.signIn(), await c.signIn()];
  t.ok(c.isIn(a.token, now + 23 * HOUR), 'a day');
  t.notOk(c.isIn(a.token, now + 25 * HOUR), 'and no longer without a request');
  t.equal(
    c.within(() =>
      browsersOf(
        c.fyo,
        KEY,
        String(c.within(() => ownerAccount(c.fyo, KEY))!.name)
      )
    ).length,
    2,
    'both are listed'
  );
  t.deepEqual(
    await c.within(() =>
      serialized(() => endBrowsers(c.fyo, KEY, [a.browser, 'SIB-NONE'], act))
    ),
    { ended: [a.browser], lapsed: [] }
  );
  t.notOk(c.isIn(a.token), 'ended');
  t.ok(c.isIn(b.token), 'the other goes on');
  await c
    .knex('SignInBrowser')
    .where({ name: a.browser })
    .update({ endedAt: null });
  setSignInsMemory(null);
  t.notOk((await reopened(c)).isIn(a.token), 'the act on record ends it too');

  const copy = await reopened(c);
  const at = new Date().toISOString();
  await copy.knex('SingleValue').insert({
    name: 'copy414',
    parent: 'SystemSettings',
    fieldname: 'companyCopy',
    value: 'damaged',
    createdBy: 'test',
    modifiedBy: 'test',
    created: at,
    modified: at,
  });
  const read = await fork(copy);
  t.notOk(read.isIn(b.token), 'in a copy no browser counts');
  t.equal(
    (await refusal(() => read.signIn())).code,
    'SIGN_IN_REFUSED',
    'and no password'
  );
});

test('414: a password changed while it is checked lets nobody in', async (t) => {
  beside();
  const c = await open();
  await c.make();
  const slow = refusal(() => c.signIn());
  await c.make(NEXT);
  const e = await slow;
  const [row] = await c.knex('SignInBrowser').where({ endedAt: null });
  t.ok(
    e.code === 'SIGN_IN_REFUSED' || !row,
    'no browser of the old password is left'
  );
  const own = await refusal(() =>
    c.within(() => assertOwnPassword(c.fyo, KEY, PASSWORD))
  );
  t.equal(own.details.reason, 'wrong', 'typed again: the old one is wrong');
});

test('414: one password that fits two companies: it asks which, and only then', async (t) => {
  beside();
  const c = await open();
  const d = await open('second', KEY.replace('owner', 'other'));
  await c.make();
  await d.make();
  const both = [c.context, d.context];
  const sign = (extra: Any = {}) =>
    signInWithPassword(both, { name: NAME, password: PASSWORD, ...extra });
  const which = (await sign()) as Any;
  t.deepEqual(
    which.chooseFrom.map((c: Any) => c.id),
    ['main', 'second']
  );
  const e = await refusal(() =>
    sign({ password: 'wrong wrong wrong', company: 'second' })
  );
  t.deepEqual(
    [e.code, e.details],
    ['SIGN_IN_REFUSED', undefined],
    'a wrong one names none'
  );
  const to = (await sign({ company: 'second' })) as SignedIn;
  t.equal(to.company, 'second');
  t.ok(d.isIn(to.token) && !c.isIn(to.token), 'and it counts there alone');
  await d.make(NEXT);
  t.equal(
    ((await sign()) as SignedIn).company,
    'main',
    'one fits: no question'
  );
});

/** Two companies open at the computer; the answer to one try, in a word. */
async function twoOpen(theirs: string | null = NEXT) {
  beside();
  const c = await open();
  const d = await open('second', KEY.replace('owner', 'other'));
  await c.make();
  if (theirs) await d.make(theirs);
  const both = [c.context, d.context];
  const at = async (
    password: string,
    now: number,
    where: CompanyContext[] = both
  ) => {
    let r: Any = null;
    const e = await refusal(async () => {
      r = await signInWithPassword(where, { name: NAME, password }, now);
    });
    if (e.code !== 'accepted') return { said: String(e.code), e, r };
    return { said: `in ${r.company}`, e, r };
  };
  return { c, d, both, at };
}

test('414: two companies: the right password after ten typos, and again seconds later, where the other doesn’t know the name', async (t) => {
  const { at } = await twoOpen(null);
  const T = Date.now();
  const said: string[] = [];
  for (let i = 1; i <= 10; i++)
    said.push((await at(`typo ${i}`, T + i * 61_000)).said);
  t.ok(
    said.every((s) => s === 'SIGN_IN_REFUSED'),
    `a minute apart, each checked: ${said.join(' ')}`
  );
  const right = [];
  for (const ms of [11 * 61_000, 11 * 61_000 + 11_000, 11 * 61_000 + 13_000])
    right.push((await at(PASSWORD, T + ms)).said);
  const day = T + 11 * 61_000 + 20 * HOUR;
  for (const ms of [0, 2000]) right.push((await at(PASSWORD, day + ms)).said);
  t.deepEqual(
    right,
    Array(5).fill('in main'),
    'in, 11 s later in, 2 s later in; 20 hours on, in and in'
  );
});

test('414: two companies, the same name, other passwords: each counts and waits by itself', async (t) => {
  const { d, both, at } = await twoOpen();
  const T = Date.now();
  // Row 1: seven wrong in B only (the last two while it waits), then A's.
  for (let i = 0; i < 7; i++) await at(`wrong ${i}`, T + i, [d.context]);
  t.equal((await at(PASSWORD, T + 100)).said, 'in main', 'A opens');
  const still = await at(NEXT, T + 200, [d.context]);
  t.equal(still.said, 'SIGN_IN_WAIT', 'B still waits');
  // Row 2: A's right one, five times while B waits.
  const five = [];
  for (let i = 0; i < 5; i++)
    five.push((await at(PASSWORD, T + 300 + i * 1000)).said);
  t.deepEqual(five, Array(5).fill('in main'), 'never refused because of B');
  // core-dev: the refusal never says which company waits.
  const wait = await at('wrong again', T + 5400);
  t.equal(wait.said, 'SIGN_IN_WAIT', 'wrong where B waits: a wait');
  t.deepEqual(
    Object.keys(wait.e.details ?? {}),
    ['waitSeconds'],
    'the seconds alone'
  );
  t.notOk(
    /\bmain\b|\bsecond\b|company/i.test(String(wait.e.message)),
    `no company in the words: ${wait.e.message}`
  );
  // B kept its count: once its wait is over, its own password says so.
  const b = await at(NEXT, T + 70_000, both);
  t.equal(b.said, 'in second', 'B opens after its wait');
  t.equal(
    b.r?.wrongTries,
    5,
    'with its own five wrong tries (two more came while it waited), none of A’s right ones'
  );
});

test('414: two companies: A’s password gives no more guesses at B than a stranger has', async (t) => {
  const firstWait = async (withA: boolean) => {
    const { at } = await twoOpen();
    const T = Date.now();
    for (let i = 1; i <= 10; i++) {
      const guess = await at(`guess ${i}`, T + i * 20);
      if (guess.said === 'SIGN_IN_WAIT') return i;
      if (withA) await at(PASSWORD, T + i * 20 + 10);
    }
    return 0;
  };
  const stranger = await firstWait(false);
  t.equal(stranger, 6, 'a stranger: five guesses, the sixth waits');
  t.equal(
    await firstWait(true),
    stranger,
    'with A’s right password between the guesses: the same'
  );
});

test('414: two companies: a name B doesn’t have changes nothing in B', async (t) => {
  const { d, at } = await twoOpen(null);
  const T = Date.now();
  const inB = () => runInCompany(d.context, () => unknownTries(T + 10_000));
  for (let i = 0; i < 6; i++) await at(PASSWORD, T + i * 1000);
  t.equal(inB(), 0, 'six right sign-ins: nothing counted in B');
  await at('a typo', T + 7000);
  t.equal(inB(), 1, 'a wrong one: counted there, as one nobody has');
});

test('414: a passkey signs the browser too', async (t) => {
  beside();
  const c = await open();
  await c.make();
  const a = await c.signIn();
  const b = await c.signIn();
  await c.within(async () => {
    const owner = new Person(c.fyo, {
      approverCredential: 'owner',
      approverId: NAME,
    });
    const { device } = await owner.first();
    const id = await c.books.ask(await c.books.sale(500));
    const start = async () => {
      const { ceremony, options } = await startDecision(owner.here, {
        id,
        by: await owner.name(device),
        reason: 'checked',
      });
      return () =>
        finishDecision(
          owner.here,
          ceremony,
          device.sign({
            challenge: Buffer.from(options.challenge, 'base64url'),
            signCount: owner.counts.get(device) ?? 0,
          })
        );
    };
    owner.here.browser = a.browser;
    const elsewhere = await start();
    owner.here.browser = b.browser;
    t.ok(await refusal(elsewhere), 'asked in one browser, signed in another');
    t.equal((await getApproval(c.fyo, id))?.status, 'pending');
    owner.here.browser = a.browser;
    const done = await (await start())();
    t.deepEqual([done.status, done.approverDevice], ['approved', a.browser]);
    t.equal(
      (JSON.parse(done.passkeyStatement!) as Any).approverDevice,
      a.browser
    );
    owner.here.browser = b.browser;
    const next = await c.books.ask(await c.books.sale(600));
    await endBrowsers(c.fyo, KEY, [b.browser], act);
    const e = await refusal(() =>
      decideApproval(
        c.fyo,
        next,
        { ...act, decision: 'approve' },
        KEY,
        'owner',
        undefined,
        b.browser
      )
    );
    t.equal(e.code, 'OWNER_SIGN_IN_ENDED', 'ended while the request waited');
    t.equal((await getApproval(c.fyo, next))?.status, 'pending');
  });
});

test('414: closed', async () => {
  for (const fyo of opened) await fyo.close();
  setSignInsMemory(null);
  if (savedKey === undefined) delete process.env.PACIOLI_APPROVER_TOKEN;
  else process.env.PACIOLI_APPROVER_TOKEN = savedKey;
});
