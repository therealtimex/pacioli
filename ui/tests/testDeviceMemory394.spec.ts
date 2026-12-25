/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-argument */
/**
 * Issue 394: what a device remembers of a company, and what it warns of. The
 * comparison by itself, each warning beside what must stay silent; then with a
 * real company file that is put back together with the copies beside it. All
 * names are made up.
 */
import test from 'tape';
import { deviceSees } from '../../agent-tools/deviceSees';
import { sha256 } from '../../agent-tools/passkeyCheck';
import { readPasskeys } from '../../agent-tools/passkeys';
import { passkeyState } from '../../agent-tools/passkeyState';
import type { DeviceState } from '../../agent-tools/passkeyViewTypes';
import {
  is,
  MAI,
  OWNER,
  Person,
} from '../../agent-tools/tests/passkeyPerson360';
import { signer } from '../../agent-tools/tests/passkeyRules360';
import {
  Company,
  rule,
  TOKEN,
  withCompany,
} from '../../agent-tools/tests/rulesCompany359';
import {
  canAnswer,
  comparable,
  compare,
  keepMemory,
  madeHere,
  Memory,
  readMemory,
  remembered,
} from '../src/lib/deviceMemory';

const DAY = '2026-03-02T09:00:00.000Z';
/** The amount in the real file's rule. */
const ABOVE = '7654321';
/** Every field that a device keeps, at any depth. */
const REMEMBERED = [
  ...['asks', 'at', 'before', 'code', 'company', 'device', 'endsAt', 'hash'],
  ...['head', 'id', 'keyId', 'oldCodes', 'passkeys', 'record', 'revoked'],
  ...['rules', 'version', 'whose'],
];
const LATER = '2026-03-09T09:00:00.000Z';
type Sees = DeviceState['sees'];
type Rules = Extract<Sees['rules'], { state: 'inForce' }>;

const passkey = (id: string, more: object = {}) =>
  ({
    credentialId: id,
    ...{ name: `PK-${id}`, deviceName: `Phone ${id}` },
    ...{ approverCredential: 'owner', addedAt: DAY, revokedAt: null },
    ...more,
  } as DeviceState['passkeys'][number]);
const RULES: Rules = {
  ...{ state: 'inForce', version: 3, hash: 'r3', before: ['r2', 'r1'] },
  ...{ asks: true, setBy: 'Sample Owner', setAt: DAY },
};
const SEES: Sees = {
  record: 'record-1',
  links: ['l1', 'l2'],
  code: { hash: 'c1', endsAt: null },
  rules: RULES,
  keyId: 'key-1',
};
const state = ({
  sees,
  ...more
}: Partial<Omit<DeviceState, 'sees'>> & { sees?: Partial<Sees> } = {}) =>
  ({
    company: { id: 'main', name: 'Synthetic Co' },
    who: { approverCredential: 'owner', approverId: 'Sample Owner' },
    ...{ damaged: null, wentOn: null, code: { endsAt: null } },
    passkeys: [passkey('a'), passkey('b')],
    ...more,
    sees: { ...SEES, ...sees },
  } as DeviceState);
const seen = (s = state(), memory: Memory = {}) => remembered(memory, s, DAY);
const ids = (now: DeviceState, memory = seen()) =>
  compare(memory, now).map((f) => `${f.id} ${f.level}`);

test('394: nothing changed, nothing said', (t) => {
  t.deepEqual(ids(state()), []);
  t.deepEqual(
    compare({}, state()),
    [{ id: 'firstTime', level: 'note', params: {} }],
    'the first time it says so'
  );
  t.end();
});

test('394: the record of the passkeys', (t) => {
  const say = (sees: Partial<Sees>, more: Partial<DeviceState> = {}) =>
    ids(state({ sees, ...more } as any));
  t.deepEqual(say({ links: ['l1', 'l2', 'l3'] }), [], 'it went on');
  t.deepEqual(say({ links: ['l1'] }), ['chainBack stop'], 'put back');
  t.deepEqual(say({ links: ['l1', 'x2', 'x3'] }), ['chainBack stop']);
  t.deepEqual(
    say({ record: null, links: [], code: null }, { passkeys: [], code: null }),
    ['recordGone stop'],
    'and not each passkey besides'
  );
  t.deepEqual(
    say({ record: 'record-2', links: ['y1'] }, { passkeys: [passkey('z')] }),
    ['recordOther stop']
  );
  t.deepEqual(
    say({ record: 'record-2', links: ['l1', 'l2', 'n1'] }),
    [],
    'a copy given passkeys of its own goes on from the same links'
  );
  const never = seen(
    state({ sees: { record: null, links: [], code: null }, passkeys: [] })
  );
  t.deepEqual(
    ids(state({ passkeys: [passkey('a')] }), never),
    ['passkeyNew attention'],
    'the first passkey, made elsewhere'
  );
  t.end();
});

test('394: each passkey', (t) => {
  const revoked = passkey('b', { revokedAt: DAY });
  const was = seen(state({ passkeys: [passkey('a'), revoked] }));
  t.deepEqual(ids(state(), was), ['revokedBack stop']);
  t.deepEqual(
    ids(state({ passkeys: [passkey('a'), revoked] }), was),
    [],
    'still revoked'
  );
  t.deepEqual(
    ids(state({ passkeys: [passkey('a'), revoked] })),
    [],
    'revoked since: normal'
  );
  t.deepEqual(ids(state({ passkeys: [passkey('a')] })), ['passkeyGone stop']);
  t.deepEqual(
    compare(seen(), state({ passkeys: [passkey('a')] }))[0].params,
    { device: 'Phone b' },
    'by its name'
  );
  const more = [passkey('a'), passkey('b'), passkey('n')];
  t.deepEqual(ids(state({ passkeys: more })), ['passkeyNew attention']);
  t.deepEqual(
    ids(
      state({
        passkeys: [...more.slice(0, 2), passkey('n', { revokedAt: DAY })],
      })
    ),
    [],
    'one that came and was revoked opens nothing'
  );
  t.end();
});

test('394: the recovery code', (t) => {
  const next = { hash: 'c2', endsAt: null };
  const second = seen(state({ sees: { code: next } }), seen());
  t.deepEqual(ids(state({ sees: { code: next } })), [], 'a new one: normal');
  t.deepEqual(ids(state(), second), ['codeBack stop'], 'the replaced one');
  const third = seen(
    state({ sees: { code: { hash: 'c3', endsAt: null } } }),
    second
  );
  t.deepEqual(ids(state(), third), ['codeBack stop'], 'and the one before it');
  t.deepEqual(
    ids(state({ code: null }), second),
    [],
    'one that doesn’t work opens nothing'
  );
  const used = { hash: 'c1', endsAt: LATER };
  const after = seen(state({ sees: { code: used } }));
  t.deepEqual(
    ids(state({ sees: { code: used } }), after),
    [],
    'as it was seen'
  );
  t.deepEqual(ids(state(), after), ['codeBack stop'], 'used, and new again');
  t.deepEqual(ids(state({ sees: { code: used } })), [], 'used since: normal');
  t.end();
});

test('394: the approval rules, by their hash', (t) => {
  const say = (rules: Partial<Rules>, memory = seen()) =>
    ids(state({ sees: { rules: { ...RULES, ...rules } } }), memory);
  const newer = { version: 4, hash: 'r4', before: ['r3', 'r2', 'r1'] };
  t.deepEqual(say(newer), ['rulesNewer note'], 'they follow from those seen');
  t.deepEqual(
    say({ ...newer, asks: false }),
    ['rulesNewer note'],
    'also where the passkey itself ended the asking'
  );
  t.deepEqual(say({ version: 2, hash: 'r2', before: ['r1'] }), [
    'rulesOlder stop',
  ]);
  t.deepEqual(
    say({ hash: 'x3', before: ['r2', 'r1'] }),
    ['rulesOther stop'],
    'the same number, another version'
  );
  t.deepEqual(
    say({ version: 9, hash: 'x9', before: ['x8'] }),
    ['rulesOther stop'],
    'a higher number tells nothing'
  );
  t.deepEqual(say({ version: 2, hash: 'r2', before: ['r1'], asks: false }), [
    'rulesOff stop',
    'rulesOlder stop',
  ]);
  const none = { sees: { rules: { state: 'none' } as const } };
  t.deepEqual(ids(state(none)), ['rulesOff stop', 'rulesGone stop']);
  const quiet = seen(state({ sees: { rules: { ...RULES, asks: false } } }));
  t.deepEqual(ids(state(none), quiet), ['rulesGone stop']);
  t.deepEqual(
    say({ version: 2, hash: 'r2', before: ['r1'], asks: false }, quiet),
    ['rulesOlder stop'],
    'they asked for none before either'
  );
  t.deepEqual(ids(state(), seen(state(none))), [], 'the first rules');
  const closed = state({ sees: { rules: { state: 'unverified' } } });
  t.deepEqual(ids(closed), [], 'the pages say what is wrong with them');
  t.deepEqual(
    say({ version: 2, hash: 'r2', before: ['r1'] }, seen(closed, seen())),
    ['rulesOlder stop'],
    'and what was seen before is kept until then'
  );
  t.end();
});

test('394: the approver key, and the order', (t) => {
  t.deepEqual(ids(state({ sees: { keyId: 'key-2' } })), ['keyOther attention']);
  t.deepEqual(
    ids(
      state({
        sees: {
          keyId: 'key-2',
          links: ['l1'],
          rules: { ...RULES, version: 4, hash: 'r4', before: ['r3'] },
        },
      })
    ),
    ['chainBack stop', 'keyOther attention', 'rulesNewer note'],
    'the worst first'
  );
  t.end();
});

test('394: a company that this device doesn’t know', (t) => {
  const other = { id: 'c-2', name: 'Another Co' };
  const [copy] = compare(seen(), state({ company: other }));
  t.deepEqual(copy, {
    ...{ id: 'maybeCopy', level: 'attention' },
    params: { name: 'Synthetic Co' },
  });
  const [dodge] = compare(
    seen(),
    state({ company: other, sees: { record: null, links: [] }, passkeys: [] })
  );
  t.deepEqual(
    dodge,
    {
      ...{ id: 'newCompany', level: 'attention' },
      params: { names: 'Synthetic Co' },
    },
    'a file without passkeys under a new id doesn’t look clean'
  );
  const lan = { approverCredential: 'APC-1', approverId: 'Lan' };
  t.deepEqual(
    ids(state({ who: lan })),
    ['firstTime note'],
    'what somebody else saw in this browser isn’t theirs'
  );
  t.end();
});

test('394: what a named approver is told', (t) => {
  const who = { approverCredential: 'APC-1', approverId: 'Lan' };
  const mine = passkey('m', { approverCredential: 'APC-1' });
  const own = { ...mine, revokedAt: DAY };
  const with_ = (...passkeys: DeviceState['passkeys']) =>
    state({ who, passkeys });
  const was = seen(with_(passkey('a'), passkey('b', { revokedAt: DAY }), mine));
  t.deepEqual(
    ids(with_(passkey('b'), mine), was),
    ['othersChanged stop'],
    'of others one line, however much changed'
  );
  t.deepEqual(
    ids(with_(passkey('a'), passkey('b', { revokedAt: DAY })), was),
    ['passkeyGone stop'],
    'their own by its name'
  );
  t.deepEqual(
    ids(
      with_(
        ...[passkey('a'), passkey('b', { revokedAt: DAY }), mine],
        passkey('n')
      ),
      was
    ),
    [],
    'a new one of the owner’s isn’t their concern'
  );
  const back = compare(
    seen(with_(passkey('a'), own)),
    with_(passkey('a'), mine)
  );
  t.deepEqual(
    back.map((f) => f.id),
    ['revokedBack']
  );
  t.ok(canAnswer(back, { who }), 'they can’t put it right themselves');
  t.notOk(canAnswer(back, state()), 'the owner can, and does that first');
  t.ok(canAnswer(compare(seen(), state({ sees: { links: ['l1'] } })), state()));
  t.end();
});

test('394: when it compares at all', (t) => {
  const damaged = { reason: 'FORK', words: 'x', traces: [] };
  const wentOn = { at: DAY, by: 'Sample Owner', reason: 'disk replaced' };
  t.ok(comparable(state()));
  t.notOk(comparable(state({ damaged })), 'no passkey counts then anyway');
  t.ok(comparable(state({ damaged, wentOn })));
  const gone = { sees: { record: null, links: [] }, passkeys: [], wentOn };
  t.deepEqual(
    ids(state(gone)),
    ['recordGone stop'],
    'a reason in the file takes no warning away'
  );
  t.end();
});

test('394: a passkey that was made here', (t) => {
  const now = state({
    passkeys: [
      ...[passkey('a'), passkey('b')],
      passkey('x', { addedAt: DAY }),
      passkey('n', { addedAt: LATER }),
    ],
  });
  t.deepEqual(
    compare(madeHere(seen(), now), now).map((f) => f.params.device),
    ['Phone x'],
    'only the newest: any other stays new'
  );
  t.deepEqual(madeHere(seen(), state()), seen(), 'nothing was made');
  t.end();
});

test('394: what the browser keeps', (t) => {
  const g = globalThis as any;
  const before = Object.getOwnPropertyDescriptor(g, 'window');
  let kept: string | null = null;
  let broken = false;
  const at = <T>(run: () => T) => {
    if (broken) throw new Error('no storage');
    return run();
  };
  Object.defineProperty(g, 'window', {
    configurable: true,
    value: {
      localStorage: {
        getItem: () => at(() => kept),
        setItem: (_: string, v: string) => at(() => void (kept = v)),
      },
    },
  });
  try {
    t.deepEqual(readMemory(), { memory: {}, can: true, lost: false });
    const memory = seen(
      state({ company: { id: 'x|"y', name: 'Q "&" Co' } }),
      seen()
    );
    t.ok(keepMemory(memory));
    t.deepEqual(readMemory(), { memory, can: true, lost: false });
    for (const bad of ['{', '[]', '7', 'null', '"x"']) {
      kept = bad;
      t.deepEqual(readMemory(), { memory: {}, can: true, lost: true }, bad);
    }
    const [[place, one]] = Object.entries(seen());
    for (const [what, wrong] of Object.entries({
      ...{ head: 7, oldCodes: null, passkeys: [{ id: 'a' }], keyId: undefined },
      ...{ rules: { version: '3' }, code: { hash: 1 }, record: {}, company: 1 },
    })) {
      kept = JSON.stringify({ [place]: { ...one, [what]: wrong } });
      t.deepEqual(readMemory(), { memory: {}, can: true, lost: true }, what);
    }
    kept = JSON.stringify({ ...memory, odd: one, '["a"]': one });
    t.deepEqual(
      readMemory(),
      { memory, can: true, lost: true },
      'one that can’t be read costs only itself'
    );
    broken = true;
    t.deepEqual(readMemory(), { memory: {}, can: false, lost: false });
    t.notOk(keepMemory(memory));
  } finally {
    if (before) Object.defineProperty(g, 'window', before);
    else delete g.window;
  }
  t.end();
});

/* With a real company file. */

const TABLES = [
  ...['ApproverPasskey', 'ApprovalRuleSet', 'ApproverAction'],
  ...['ApproverCredential', 'AgentApprovalEvent'],
];
const KEPT = ['passkeyChainId', 'recoveryPublicKey'];
/** The file as it is now, to put back; no copy beside it tells of more. */
async function backup(c: Company) {
  const rows: any[][] = await Promise.all(TABLES.map((x) => c.knex(x)));
  const kept = await c.knex('SingleValue').whereIn('fieldname', KEPT);
  return async () => {
    for (const [i, table] of TABLES.entries()) {
      await c.knex(table).delete();
      for (const r of rows[i]) await c.knex(table).insert(r);
    }
    await c.knex('SingleValue').whereIn('fieldname', KEPT).delete();
    for (const r of kept) await c.knex('SingleValue').insert(r);
  };
}
/** As `GET /api/device` answers. */
const answer = async (c: Company, who = OWNER) =>
  JSON.parse(
    JSON.stringify({
      ...{ company: { id: 'main', name: 'Synthetic Co' }, who },
      ...(await passkeyState(c.fyo)),
      sees: await deviceSees(c.fyo),
      ...{ waiting: [], changes: [] },
    })
  ) as DeviceState;

withCompany('394: a real file, put back with its copies', async (t, c) => {
  let memory: Memory = {};
  const look = async () => {
    const now = await answer(c);
    return compare(memory, now)
      .filter((f) => f.level !== 'note')
      .map((f) => f.id);
  };
  const know = async () => {
    memory = remembered(memory, await answer(c), new Date().toISOString());
  };
  const owner = new Person(c.fyo);
  await know();
  const without = await backup(c);

  const { device, code } = await owner.first();
  t.deepEqual(await look(), ['passkeyNew']);
  const laptop = await owner.another(device);
  await know();
  t.deepEqual(await look(), [], 'an honest visit');
  const two = await backup(c);

  // A passkey revoked, and the file from before it.
  const by = await owner.name(device);
  const revoked = await owner.name(laptop);
  const step = await owner.start({ kind: 'revoke', by, revoked } as any);
  is(await owner.sign(step, device), 'done');
  t.deepEqual(await look(), [], 'revoked since: normal');
  await know();
  const one = await backup(c);
  await two();
  t.deepEqual((await look()).sort(), ['chainBack', 'revokedBack']);
  t.notOk(canAnswer(compare(memory, await answer(c)), await answer(c)));
  await one();
  t.deepEqual(await look(), [], 'the right file again');

  // A new recovery code, and the file from before it.
  const typed = await owner.type(
    await owner.start({ kind: 'code', by } as any)
  );
  is(await owner.sign(typed, device), 'done');
  t.deepEqual(await look(), [], 'a new code: normal');
  await know();
  const newCode = await backup(c);
  await one();
  t.deepEqual((await look()).sort(), ['chainBack', 'codeBack']);
  await newCode();
  t.deepEqual(await look(), []);

  // Rules that ask for a passkey, and the file from before them.
  const phone = signer(c, device);
  await phone.save([rule(['owner'], ABOVE)]);
  await know();
  const plain = await backup(c);
  await phone.save([{ ...rule(['owner'], ABOVE), passkey: true }]);
  t.deepEqual(await look(), [], 'they follow');
  await know();
  const asks = await backup(c);
  await plain();
  t.deepEqual((await look()).sort(), ['rulesOff', 'rulesOlder']);
  await newCode();
  t.deepEqual((await look()).sort(), ['rulesGone', 'rulesOff']);
  await asks();
  t.deepEqual(await look(), []);

  // From before the first passkey.
  await without();
  t.deepEqual((await look()).sort(), ['recordGone', 'rulesGone', 'rulesOff']);
  // A backup put back rightly: said once, answered, and then silent.
  await know();
  t.deepEqual(await look(), []);

  await asks();
  await know();
  const mai = remembered(memory, await answer(c, MAI), DAY);
  const text = JSON.stringify(mai);
  for (const [what, secret] of Object.entries({ key: TOKEN, code }))
    t.notOk(text.includes(secret), `keeps no ${what}`);
  // An amount that no random hash holds by chance, as one could '100'.
  const { publicKey } = (await readPasskeys(c.fyo)).code!;
  t.notOk(text.includes(publicKey), 'nor the code’s public key');
  t.equal(
    Object.values(mai)[0].code!.hash,
    sha256(publicKey).toString('hex'),
    'only its hash'
  );
  t.notOk(text.includes(ABOVE), 'nor an amount');
  const fields = new Set<string>();
  JSON.stringify(Object.values(mai), (key, value: unknown) => {
    if (key && !/^\d+$/.test(key)) fields.add(key);
    return value;
  });
  t.deepEqual([...fields].sort(), REMEMBERED, 'only these are kept');
});
