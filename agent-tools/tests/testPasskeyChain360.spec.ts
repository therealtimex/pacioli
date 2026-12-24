/**
 * Issue 360, part 3: which passkeys count, from the company file alone.
 * All names and figures are made up (shared rule 9).
 */
import test from 'tape';
import { StoredPasskey, usable } from '../passkeyChain';
import { statementHash } from '../passkeyCheck';
import { newCode, recoveryPublicKey } from '../recoveryCode';
import { Device } from './passkeyDevice360';
import { PasskeyFile, time } from './passkeyFile360';

/** An owner with two passkeys, a named approver, and a second code. */
function company() {
  const f = new PasskeyFile();
  const code = newCode();
  const phone = f.first('phone', code);
  const laptop = f.added('laptop', phone, 1);
  const mai = f.added('mai', laptop, 2, 'APC-0001');
  const code2 = f.code(laptop, code, 3);
  return { f, code, code2, phone, laptop, mai };
}
const ALL = ['phone', 'laptop', 'mai'];
const statementHashOf = (addProof: string) =>
  statementHash(JSON.parse(addProof).statement).toString('hex');

test('360: each passkey counts by the one that added it, back to the first', (t) => {
  const { f, code2, phone, mai } = company();
  const { id, passkeys, code: now, changed } = f.read();
  t.deepEqual([id, f.counting(), changed], ['chain-1', ALL, []]);
  t.equal(passkeys.get(mai.key.credentialId)?.approverCredential, 'APC-0001');
  t.deepEqual(
    [now?.publicKey, now?.endsAt],
    [recoveryPublicKey(code2, 'chain-1'), null],
    'the newest code'
  );
  const none = new PasskeyFile().read();
  t.deepEqual([none.id, none.code, none.changed], [null, null, []]);

  // The order is what was signed, not the clock's, nor that of the rows.
  f.rows.reverse();
  f.acts.reverse();
  t.deepEqual(f.counting(), ALL);
  const early = f.added('early', phone, -500);
  t.ok(f.read().passkeys.has(early.key.credentialId), 'the clock was put back');
  t.deepEqual(f.read().broken, []);
  t.end();
});

test('360: a row that somebody changed or made proves nothing', (t) => {
  const other = new Device();
  const change: Record<string, (r: StoredPasskey) => void> = {
    'another key': (r) => Object.assign(r, other.key),
    'the key alone': (r) => (r.publicKey = other.key.publicKey),
    'the passkey id': (r) => (r.credentialId = other.key.credentialId),
    'whose it is': (r) =>
      (r.approverCredential =
        r.approverCredential === 'owner' ? 'APC-0002' : 'owner'),
    'the chain': (r) => (r.chain = 'chain-9'),
    'the name': (r) => (r.rpId = 'example'),
    'when it was added': (r) => (r.addedAt = time(90).toISOString()),
    'how it was added': (r) =>
      (r.addedWith = r.addedWith === 'first' ? 'passkey' : 'first'),
    'a way there is none': (r) => (r.addedWith = 'constructor'),
    'no proof': (r) => (r.addProof = ''),
    'an empty proof': (r) => (r.addProof = '{}'),
    'a proof of nothing': (r) => (r.addProof = 'null'),
  };
  for (const [what, edit] of Object.entries(change)) {
    const { f: last, phone } = company();
    last.added('tablet', phone, 4);
    edit(last.row('tablet'));
    t.deepEqual(
      [last.counting(), last.read().changed, last.read().broken],
      [ALL, ['tablet'], []],
      `${what}: that one alone`
    );
    const first = company().f;
    edit(first.row('phone'));
    t.deepEqual(
      [first.counting(), first.read().code, first.read().broken.length > 0],
      [[], null, true],
      `${what}, in the first one: nothing after it counts`
    );
  }
  t.end();
});

test('360: what every part of a proof says is compared', (t) => {
  for (const [name, fields] of Object.entries({
    phone: ['chain', 'rpId', 'passkey', 'publicKey', 'recoveryKey', 'v'],
    mai: ['chain', 'rpId', 'passkey', 'newPasskey', 'publicKey', 'addedFor'],
  }))
    for (const field of [...fields, 'algorithm', 'issuedAt', 'company']) {
      const { f } = company();
      const row = f.row(name);
      const proof = JSON.parse(row.addProof);
      proof.statement[field] = 'other';
      row.addProof = JSON.stringify(proof);
      t.notOk(f.counting().includes(name), `${name}: ${field}`);
    }
  // The proof of one can't be used for another.
  const { f } = company();
  f.row('mai').addProof = f.row('laptop').addProof;
  t.deepEqual(f.counting(), ['phone', 'laptop']);
  t.deepEqual(f.read().broken, ['LINK_MISSING', 'OTHER_SETTINGS']);
  t.end();
});

test('360: a statement that was signed, but says something else', (t) => {
  type Make = (c: ReturnType<typeof company>) => void;
  const make: Record<string, { v: string; make: Make; fields: string[] }> = {
    'a first one': {
      v: 'passkey-first-1',
      make: ({ f }) => {
        f.rows = [];
        f.acts = [];
        f.first('new', newCode(), 5);
      },
      fields: ['approverCredential', 'passkey', 'chain', 'recoveryKey'],
    },
    'an added one': {
      v: 'passkey-added-1',
      make: ({ f, laptop }) => f.added('new', laptop, 5),
      fields: ['approverCredential', 'chain', 'newPasskey', 'addedFor'],
    },
    'a recovered one': {
      v: 'passkey-recovered-1',
      make: ({ f, code2 }) => f.recovered('new', code2, 5),
      fields: ['chain', 'newPasskey', 'at'],
    },
    'a chain of its own': {
      v: 'passkey-chain-1',
      make: ({ f, laptop }) => f.nextChain('new', laptop, newCode(), 5),
      fields: ['approverCredential', 'chain', 'newPasskey', 'nextChain'],
    },
  };
  for (const [what, { v, make: run, fields }] of Object.entries(make)) {
    const right = company();
    run(right);
    t.ok(right.f.counting().includes('new'), `${what} counts`);
    for (const field of [...fields, 'v', 'rpId', 'publicKey', 'algorithm']) {
      const c = company();
      c.f.says = { v, other: { [field]: field === 'algorithm' ? 5 : 5.5 } };
      run(c);
      t.notOk(c.f.counting().includes('new'), `${what}: ${field}`);
    }
  }
  for (const field of ['chain', 'rpId', 'approverCredential', 'endedKey']) {
    const { f, code2, laptop } = company();
    f.says = { v: 'recovery-code-1', other: { [field]: 'other' } };
    f.code(laptop, code2, 5);
    t.equal(
      f.read().code?.publicKey,
      recoveryPublicKey(code2, 'chain-1'),
      `a code: ${field}`
    );
  }

  // The row says something else than what was signed for it.
  for (const [field, value] of Object.entries({
    chain: 'chain-9',
    addedAt: time(6).toISOString(),
    approverCredential: 'APC-0001',
    rpId: 'example',
  })) {
    const { f, code2 } = company();
    f.recovered('new', code2, 5);
    Object.assign(f.row('new'), { [field]: value });
    t.notOk(f.counting().includes('new'), `a recovered one's row: ${field}`);
  }
  // "Its own" chain has to be another one.
  const { f, laptop } = company();
  f.nextChain('new', laptop, newCode(), 5, 'chain-1');
  t.deepEqual(f.counting(), ALL, 'not the one it is in already');
  t.end();
});

test('360: signed on another page, or for another challenge', (t) => {
  const { f, laptop } = company();
  const adds = (signing: PasskeyFile['signing']) => {
    f.signing = signing;
    const d = f.added('new', laptop, 5);
    return f.read().passkeys.has(d.key.credentialId);
  };
  t.ok(adds({ origin: 'https://books.example:8443' }));
  t.ok(adds({ origin: 'https://pacioli.books.example' }), 'below the name');
  for (const origin of [
    'https://evil.example',
    'https://evilbooks.example',
    'https://books.example.evil.example',
    'http://books.example',
    'not a page',
  ])
    t.notOk(adds({ origin }), origin);
  for (const length of [0, 31, 32, 63, 65, 96])
    t.notOk(adds({ challenge: Buffer.alloc(length, 1) }), `${length} bytes`);
  t.end();
});

test('360: who can add a passkey', (t) => {
  const { f, phone, laptop, mai } = company();
  f.added('by Mai', mai, 4);
  f.added('by nobody', new Device(), 4);
  t.deepEqual(f.counting(), ALL, 'only a passkey of the owner that counts');
  t.deepEqual(f.read().changed, ['by Mai', 'by nobody']);
  t.deepEqual(f.read().broken, [], 'whoever counts works on');

  f.revoke('phone', laptop, 5);
  t.deepEqual(f.counting(), ALL, 'a revoked one stays, with what it added');
  f.added('late', phone, 4.9);
  t.notOk(f.counting().includes('late'), 'and adds nothing more');
  f.added('tablet', laptop, 6);
  t.ok(f.counting().includes('tablet'), 'the other one does');
  const c = f.read();
  const can = (d: Device, hours: number) =>
    !!usable(c, d.key.credentialId, time(hours).toISOString());
  t.deepEqual(
    [can(phone, 4), can(phone, 5), can(laptop, 5)],
    [true, false, true]
  );
  f.row('phone').revokedAt = 'not a time';
  t.notOk(usable(f.read(), phone.key.credentialId, time(1).toISOString()));
  t.end();
});

test('360: a revoke is in the row and signed, and either one counts', (t) => {
  const now = time(50).toISOString();
  const made = () => {
    const c = company();
    c.f.revoke('phone', c.laptop, 5);
    const works = () => !!usable(c.f.read(), c.phone.key.credentialId, now);
    return { ...c, works };
  };
  const both = made();
  t.deepEqual([both.f.read().halfRevoked, both.works()], [[], false]);

  for (const cleared of [null, '', undefined, time(100).toISOString()]) {
    const { f, works } = made();
    f.row('phone').revokedAt = cleared;
    t.deepEqual(
      [f.read().halfRevoked, works()],
      [['phone'], false],
      `${String(cleared)} in the file: the signed action stands`
    );
  }
  const alone = made();
  alone.f.acts.pop();
  t.deepEqual([alone.f.read().halfRevoked, alone.works()], [['phone'], false]);

  const { f, mai } = company();
  f.revoke('phone', mai, 5);
  f.revoke('phone', new Device(), 5);
  t.equal(f.read().changed.length, 2, 'only by an owner’s passkey');
  const own = company();
  own.f.revoke('phone', own.phone, 5);
  t.deepEqual([own.f.read().changed, own.f.read().halfRevoked], [[], []]);
  own.f.revoke('phone', own.laptop, 6);
  t.equal(own.f.read().changed.length, 1, 'and once');
  t.end();
});

test('360: a statement that was signed, but says something else', (t) => {
  type Make = (c: ReturnType<typeof company>) => void;
  const make: Record<string, { v: string; make: Make; fields: string[] }> = {
    'a first one': {
      v: 'passkey-first-1',
      make: ({ f }) => {
        f.rows = [];
        f.acts = [];
        f.first('new', newCode(), 5);
      },
      fields: ['approverCredential', 'passkey', 'chain', 'recoveryKey'],
    },
    'an added one': {
      v: 'passkey-added-1',
      make: ({ f, laptop }) => f.added('new', laptop, 5),
      fields: ['approverCredential', 'chain', 'newPasskey', 'addedFor'],
    },
    'a recovered one': {
      v: 'passkey-recovered-1',
      make: ({ f, code2 }) => f.recovered('new', code2, 5),
      fields: ['chain', 'newPasskey', 'at'],
    },
    'a chain of its own': {
      v: 'passkey-chain-1',
      make: ({ f, laptop }) => f.nextChain('new', laptop, newCode(), 5),
      fields: ['approverCredential', 'chain', 'newPasskey', 'nextChain'],
    },
  };
  for (const [what, { v, make: run, fields }] of Object.entries(make)) {
    const right = company();
    run(right);
    t.ok(right.f.counting().includes('new'), `${what} counts`);
    for (const field of [...fields, 'v', 'rpId', 'publicKey', 'algorithm']) {
      const c = company();
      c.f.says = { v, other: { [field]: field === 'algorithm' ? 5 : 5.5 } };
      run(c);
      t.notOk(c.f.counting().includes('new'), `${what}: ${field}`);
    }
  }
  for (const field of ['chain', 'rpId', 'approverCredential', 'endedKey']) {
    const { f, code2, laptop } = company();
    f.says = { v: 'recovery-code-1', other: { [field]: 'other' } };
    f.code(laptop, code2, 5);
    t.equal(
      f.read().code?.publicKey,
      recoveryPublicKey(code2, 'chain-1'),
      `a code: ${field}`
    );
  }

  // The row says something else than what was signed for it.
  for (const [field, value] of Object.entries({
    chain: 'chain-9',
    addedAt: time(6).toISOString(),
    approverCredential: 'APC-0001',
    rpId: 'example',
  })) {
    const { f, code2 } = company();
    f.recovered('new', code2, 5);
    Object.assign(f.row('new'), { [field]: value });
    t.notOk(f.counting().includes('new'), `a recovered one's row: ${field}`);
  }
  // "Its own" chain has to be another one.
  const { f, laptop } = company();
  f.nextChain('new', laptop, newCode(), 5, 'chain-1');
  t.deepEqual(f.counting(), ALL, 'not the one it is in already');
  t.end();
});

test('360: signed on another page, or for another challenge', (t) => {
  const { f, laptop } = company();
  const adds = (signing: PasskeyFile['signing']) => {
    f.signing = signing;
    const d = f.added('new', laptop, 5);
    return f.read().passkeys.has(d.key.credentialId);
  };
  t.ok(adds({ origin: 'https://books.example:8443' }));
  t.ok(adds({ origin: 'https://pacioli.books.example' }), 'below the name');
  for (const origin of [
    'https://evil.example',
    'https://evilbooks.example',
    'https://books.example.evil.example',
    'http://books.example',
    'not a page',
  ])
    t.notOk(adds({ origin }), origin);
  for (const length of [0, 31, 32, 63, 65, 96])
    t.notOk(adds({ challenge: Buffer.alloc(length, 1) }), `${length} bytes`);
  t.end();
});

test('360: a second first registration', (t) => {
  const { f, phone } = company();
  const second = f.first('second', newCode(), 9);
  t.deepEqual([f.read().broken[0], f.counting()], ['FORK', []]);
  t.deepEqual(f.read().fork?.settledBy, [], 'nobody was there before both');
  t.notOk(usable(f.read(), phone.key.credentialId, time(10).toISOString()));
  t.notOk(usable(f.read(), second.key.credentialId, time(10).toISOString()));

  // A copy of a row is no second registration.
  for (const name of ['a copy', 'z copy']) {
    const c = company().f;
    c.rows.push({ ...c.row('phone'), name });
    t.equal(c.read().passkeys.size, 3, name);
    t.equal(c.read().changed.length, 1, name);
  }
  const c = company().f;
  c.rows.push({ ...c.row('phone'), name: 'a copy', chain: 'other' });
  t.deepEqual([c.counting(), c.read().changed], [ALL, ['a copy']]);
  t.end();
});

test('360: the recovery code registers a passkey, and ends', (t) => {
  const { f, code, code2, phone } = company();
  f.recovered('old code', code, 4);
  f.recovered('wrong code', newCode(), 4);
  t.deepEqual(f.counting(), ALL, 'neither an ended code nor another one');

  const found = f.recovered('found', code2, 10);
  t.ok(f.counting().includes('found'));
  t.equal(f.read().code?.endsAt, time(34).toISOString(), 'ends after a day');
  f.recovered('same day', code2, 33);
  t.ok(f.counting().includes('same day'), 'until then it still works');
  t.equal(f.read().code?.endsAt, time(34).toISOString(), 'and ends then');
  f.recovered('next day', code2, 34);
  t.notOk(f.counting().includes('next day'));

  const code3 = f.code(found, code2, 40);
  const is = () => f.read().code?.publicKey;
  t.equal(
    is(),
    recoveryPublicKey(code3, 'chain-1'),
    'the next one, also later'
  );
  f.code(phone, code2, 41);
  t.equal(is(), recoveryPublicKey(code3, 'chain-1'), 'follows the newest only');
  t.end();
});

test('360: a recovery proves the passkey it was for', (t) => {
  const fields = ['chain', 'rpId', 'newPasskey', 'publicKey', 'algorithm'];
  const more = ['registrationHash', 'at', 'v', 'follows', 'recoveryKey'];
  for (const field of [...fields, ...more]) {
    const { f, code2 } = company();
    f.recovered('found', code2, 10);
    const row = f.row('found');
    const proof = JSON.parse(row.addProof);
    proof.statement[field] = 'other';
    row.addProof = JSON.stringify(proof);
    t.deepEqual(f.counting(), ALL, field);
  }
  const { f, code2 } = company();
  f.recovered('found', code2, 10);
  const row = f.row('found');
  const said = JSON.parse(row.addProof);
  row.addProof = JSON.stringify({ ...said, signature: undefined });
  t.deepEqual(f.counting(), ALL, 'without a signature');
  f.recovered('invented', newCode(), 11);
  t.deepEqual(f.counting(), ALL, "a code that isn't the company's");
  t.end();
});

test('360: only an owner’s passkey makes a code', (t) => {
  const { f, code2, laptop, mai } = company();
  const now = recoveryPublicKey(code2, 'chain-1');
  f.code(mai, code2, 5);
  f.code(new Device(), code2, 5);
  f.revoke('laptop', laptop, 6);
  f.code(laptop, code2, 7);
  t.equal(f.read().code?.publicKey, now);
  t.equal(f.read().changed.length, 3);
  t.end();
});

test('360: a code that has ended can’t be used later, whatever date it says', (t) => {
  const now = time(50).toISOString();
  // As core-dev describes it: dated before the end, after today's last link.
  const late = company();
  late.f.recovered('thief', late.code, 2.5);
  t.deepEqual([late.f.counting(), late.f.read().broken], [ALL, []]);

  // With a right `follows`: the link before the new code. That is a fork.
  const { f, code, phone, laptop, code2 } = company();
  f.follows = JSON.parse(f.acts[0].statement).follows as string;
  const thief = f.recovered('thief', code, 2.5);
  f.follows = null;
  const c = f.read();
  t.deepEqual([c.broken, c.changed], [['FORK', 'OTHER_SETTINGS'], []]);
  t.equal(c.codeTaken, false, 'the new code holds on its branch');
  for (const d of [phone, laptop, thief])
    t.notOk(usable(c, d.key.credentialId, now), 'nobody approves');
  t.deepEqual(
    c.fork?.settledBy,
    [phone, laptop].map((d) => d.key.credentialId),
    'the owner’s from before it can settle it, not Mai’s'
  );

  // Who settles it keeps a branch; the thief can't.
  const [mine, theirs] = [f.acts[0].statement, f.row('thief').addProof].map(
    (json, i) => {
      const v = JSON.parse(json);
      return statementHash(i ? v.statement : v).toString('hex');
    }
  );
  f.settle(thief, theirs, 5);
  t.equal(f.read().broken[0], 'FORK', 'not the passkey from the ended code');
  f.settle(phone, mine, 6);
  const done = f.read();
  t.deepEqual([done.broken, done.fork], [[], null]);
  t.ok(usable(done, laptop.key.credentialId, now));
  t.notOk(usable(done, thief.key.credentialId, now));
  t.ok(done.setAside.includes('thief'), 'it stays in the file, put aside');
  t.equal(done.code?.publicKey, recoveryPublicKey(code2, 'chain-1'));
  f.added('next', laptop, 7);
  t.ok(f.counting().includes('next'), 'and the chain goes on');
  f.revoke('phone', laptop, 8);
  t.deepEqual(f.read().broken, [], 'also when who settled it is revoked');
  t.end();
});

/** A fork before the new code, and the first link of each branch. */
function forked(before?: (c: ReturnType<typeof company>) => void) {
  const c = company();
  before?.(c);
  const { f } = c;
  f.follows = JSON.parse(f.acts[0].statement).follows as string;
  const thief = f.recovered('thief', c.code, 2.5);
  f.follows = null;
  const hash = (s: object) => statementHash(s).toString('hex');
  return {
    ...c,
    thief,
    mine: hash(JSON.parse(f.acts[0].statement)),
    theirs: hash(JSON.parse(f.row('thief').addProof).statement),
  };
}

test('360: who settles a fork, and what it has to say', (t) => {
  const settled = (c: ReturnType<typeof forked>) => !c.f.read().fork;
  const mai = forked();
  mai.f.settle(mai.mai, mai.mine, 6);
  t.notOk(settled(mai), 'no named approver');

  // Revoked on either branch, or added on one.
  const revoked = forked((c) => c.f.revoke('phone', c.laptop, 4));
  revoked.f.settle(revoked.phone, revoked.mine, 6);
  t.notOk(settled(revoked), 'revoked on the branch it would keep');
  revoked.f.settle(revoked.phone, revoked.theirs, 6);
  t.notOk(settled(revoked), 'or on the other one');
  revoked.f.settle(revoked.laptop, revoked.mine, 6);
  t.ok(settled(revoked), 'the other passkey does');
  let tablet = new Device();
  const added = forked((c) => (tablet = c.f.added('tablet', c.laptop, 4)));
  added.f.settle(tablet, added.mine, 6);
  t.notOk(settled(added), 'one that was added after the fork');

  for (const [field, value] of Object.entries({
    forkAt: 'a'.repeat(64),
    kept: 'a'.repeat(64),
    setAside: [],
    follows: 'a'.repeat(64),
    chain: 'chain-2',
  })) {
    const c = forked();
    c.f.says = { v: 'passkey-fork-settled-1', other: { [field]: value } };
    c.f.settle(c.phone, c.mine, 6);
    t.notOk(settled(c), field);
  }
  const both = forked();
  const { acts } = both.f;
  both.f.settle(both.phone, both.mine, 6);
  both.f.acts = acts.slice(0, 1);
  both.f.settle(both.phone, both.theirs, 6);
  const [other] = both.f.acts.slice(1);
  both.f.acts = [...acts, other];
  t.notOk(settled(both), 'nor two that keep one branch each');

  // The branch put aside taken out: what the settling link names is gone.
  const gone = forked();
  gone.f.settle(gone.phone, gone.mine, 6);
  gone.f.rows = gone.f.rows.filter((r) => r.name !== 'thief');
  t.deepEqual(gone.f.read().broken, ['LINK_MISSING']);
  t.end();
});

test('360: links that were taken out', (t) => {
  const now = time(50).toISOString();
  const cut = (names: string[], settings: boolean) => {
    const c = company();
    const before = { ...c.f.kept };
    c.f.rows = c.f.rows.filter((r) => !names.includes(r.name));
    if (names.includes('code')) c.f.acts = [];
    if (settings)
      c.f.kept = {
        chainId: before.chainId,
        recoveryPublicKey: recoveryPublicKey(c.code, 'chain-1'),
      };
    return c;
  };
  t.deepEqual(cut(['code'], false).f.read().broken, ['OTHER_SETTINGS']);
  t.deepEqual(
    cut(['mai'], true).f.read().broken,
    ['LINK_MISSING'],
    'one in the middle, with the settings of before'
  );
  // One that was changed in its place is as good as taken out.
  const edited = cut([], true);
  edited.f.row('mai').rpId = 'example';
  t.deepEqual(edited.f.read().broken, ['LINK_MISSING']);
  t.notOk(usable(edited.f.read(), edited.phone.key.credentialId, now));
  // Everything after it, and all that names it: an older backup of the file.
  const older = cut(['code'], true);
  t.deepEqual(older.f.read().broken, [], 'not to be told from a backup');
  t.ok(usable(older.f.read(), older.phone.key.credentialId, now));
  t.end();
});

test('360: a chain of its own, in a copy used as another company', (t) => {
  const { f, code2, laptop } = company();
  const original = new PasskeyFile();
  original.rows = f.rows.map((r) => ({ ...r }));
  original.acts = [...f.acts];
  original.kept = f.kept;

  const code = newCode();
  const tablet = f.nextChain('tablet', laptop, code, 20);
  const c = f.read();
  const at = time(21).toISOString();
  t.deepEqual([c.id, c.changed, c.broken], ['chain-2', [], []]);
  t.ok(usable(c, tablet.key.credentialId, at));
  t.notOk(usable(c, laptop.key.credentialId, at), 'the old ones end here');
  t.ok(c.passkeys.has(laptop.key.credentialId), 'and stay checkable');
  t.equal(c.code?.publicKey, recoveryPublicKey(code, 'chain-2'));
  t.ok(
    usable(original.read(), laptop.key.credentialId, at),
    'in the original they work on'
  );

  f.added('new', tablet, 22);
  f.added('old', laptop, 22);
  f.recovered('old code', code2, 22);
  f.recovered('new code', code, 22);
  t.deepEqual(f.counting(), [...ALL, 'tablet', 'new', 'new code']);

  // Without the old chain's signature it is no way in.
  const forged = company();
  forged.f.nextChain('forged', new Device(), newCode(), 20);
  t.deepEqual([forged.f.counting(), forged.f.read().id], [ALL, 'chain-1']);
  t.end();
});

test('360: what else a signed link can say wrongly', (t) => {
  const HASH = 'a'.repeat(64);
  // A first one without a chain's id.
  for (const chain of ['', 5]) {
    const f = new PasskeyFile();
    f.says = { v: 'passkey-first-1', other: { chain } };
    f.first('phone', newCode());
    f.row('phone').chain = chain as string;
    t.deepEqual([f.counting(), f.read().id], [[], null], `chain ${chain}`);
  }
  // A chain of its own: the new passkey signs too, and follows that link.
  const own = company();
  own.f.nextChain('new', own.laptop, newCode(), 5);
  const row = own.f.row('new');
  const proof = JSON.parse(row.addProof);
  const signed = proof.assertion;
  proof.assertion = JSON.parse(own.f.row('mai').addProof).assertion;
  row.addProof = JSON.stringify(proof);
  t.notOk(own.f.counting().includes('new'), 'not signed by itself');
  proof.assertion = signed;
  row.addProof = JSON.stringify(proof);
  t.ok(own.f.counting().includes('new'));
  const apart = company();
  apart.f.says = { v: 'passkey-first-1', other: { follows: HASH } };
  apart.f.nextChain('new', apart.laptop, newCode(), 5);
  t.notOk(apart.f.counting().includes('new'), 'it follows something else');

  // The code: it names itself, and a time that can be read.
  const named = company();
  named.f.says = { v: 'passkey-recovered-1', other: { recoveryKey: 'other' } };
  named.f.recovered('new', named.code2, 5);
  t.notOk(named.f.counting().includes('new'), 'signed by another code');
  const when = company();
  when.f.says = { v: 'passkey-recovered-1', other: { at: 'soon' } };
  when.f.recovered('new', when.code2, 5);
  when.f.row('new').addedAt = 'soon';
  t.notOk(when.f.counting().includes('new'), 'at no time');
  for (const recoveryKey of [5, null, 'the same']) {
    const { f, code2, laptop } = company();
    const now = recoveryPublicKey(code2, 'chain-1');
    const other = {
      recoveryKey: recoveryKey === 'the same' ? now : recoveryKey,
    };
    f.says = { v: 'recovery-code-1', other };
    f.code(laptop, code2, 5);
    t.equal(f.read().changed.length, 1, `a new code ${String(recoveryKey)}`);
  }
  const fork = forked();
  fork.f.says = { v: 'passkey-fork-settled-1', other: { setAside: null } };
  fork.f.settle(fork.phone, fork.mine, 6);
  t.equal(fork.f.read().broken[0], 'FORK');

  // The settings, and a copy of a row that says that it was revoked.
  const { f } = company();
  f.kept = { ...f.kept, chainId: 'chain-2' };
  t.deepEqual(f.read().broken, ['OTHER_SETTINGS']);
  const c = company().f;
  c.rows.push({ ...c.row('phone'), name: 'z copy', revokedAt: 'x' });
  t.deepEqual(c.read().halfRevoked, []);
  t.end();
});

test('360: who is named as able to settle a fork', (t) => {
  const { f, laptop, phone } = company();
  f.revoke('phone', laptop, 4);
  const tablet = f.nextChain('tablet', laptop, newCode(), 5);
  const second = f.added('second', tablet, 6);
  f.revoke('second', tablet, 7);
  f.follows = f.read().head;
  f.added('one', tablet, 8);
  f.added('two', tablet, 9);
  f.follows = null;
  const { fork } = f.read();
  t.equal(fork?.branches.length, 2);
  t.deepEqual(fork?.settledBy, [tablet.key.credentialId]);
  t.notOk(fork?.settledBy.includes(second.key.credentialId), 'revoked before');
  t.notOk(fork?.settledBy.includes(phone.key.credentialId), 'the chain before');
  t.end();
});

test("360: a revoke that doesn't hold leaves no passkey usable", (t) => {
  const now = time(50).toISOString();
  const made = () => {
    const c = company();
    c.f.revoke('phone', c.laptop, 5);
    c.f.row('phone').revokedAt = null;
    return { ...c, act: c.f.acts[c.f.acts.length - 1] };
  };
  type Made = ReturnType<typeof made>;
  const says = ({ act }: Made, other: object) =>
    (act.statement = JSON.stringify({
      ...JSON.parse(act.statement),
      ...other,
    }));
  const edits: Record<string, (c: Made) => void> = {
    'its signature': ({ act }) => {
      const a = JSON.parse(act.assertion);
      act.assertion = JSON.stringify({ ...a, signature: 'AAAA' });
    },
    'no signature': ({ act }) => (act.assertion = ''),
    'it names another passkey': (c) =>
      says(c, { revoked: c.mai.key.credentialId }),
    'it follows an earlier link': (c) =>
      says(c, { follows: statementHashOf(c.f.rows[0].addProof) }),
    'it says it is a new code': (c) => says(c, { v: 'recovery-code-1' }),
    'its label says something else': (c) => {
      c.act.assertion = '';
      c.act.action = 'rules_save';
    },
    'it is empty': ({ act }) => (act.statement = ''),
    'it is no object': ({ act }) => (act.statement = '[]'),
    "it can't be read, and has another label": ({ act }) => {
      act.statement = '{';
      act.action = 'rules_save';
    },
    'it says nothing of its kind': (c) => says(c, { v: undefined }),
    'it says a number': (c) => {
      says(c, { v: 1 });
      c.act.action = 'rules_save';
    },
    'it is a copy of another revoke': ({ f, act, laptop }) => {
      const other = f.added('old', laptop, 6);
      f.revoke('old', laptop, 7);
      const { statement, assertion } = f.acts[f.acts.length - 1];
      Object.assign(act, { statement, assertion });
      t.ok(other);
    },
    'a passkey is called as the action is': ({ f, act }) => {
      act.assertion = '';
      f.row('mai').name = act.actionId;
    },
  };
  for (const [what, edit] of Object.entries(edits)) {
    const c = made();
    edit(c);
    const chain = c.f.read();
    t.ok(chain.broken.includes('REVOKE_DAMAGED'), what);
    for (const by of [c.phone, c.laptop, c.mai])
      t.notOk(usable(chain, by.key.credentialId, now));
  }
  const right = made();
  t.deepEqual([right.f.read().broken, right.f.read().codeTaken], [[], false]);
  t.notOk(usable(right.f.read(), right.phone.key.credentialId, now));
  t.ok(usable(right.f.read(), right.laptop.key.credentialId, now));
  t.end();
});

test("360: a new code that doesn't hold takes the code in force", (t) => {
  const now = time(50).toISOString();
  const edits: Record<string, object> = {
    'it ends another code': { endedKey: 'a'.repeat(43) },
    'it makes another code': { recoveryKey: 'a'.repeat(43) },
  };
  for (const [what, other] of Object.entries(edits)) {
    const { f, laptop, code2 } = company();
    const before = f.kept;
    f.code(laptop, code2, 5);
    const act = f.acts[f.acts.length - 1];
    act.statement = JSON.stringify({ ...JSON.parse(act.statement), ...other });
    f.kept = before;
    const chain = f.read();
    t.deepEqual([chain.codeTaken, chain.broken], [true, []], what);
    t.ok(usable(chain, laptop.key.credentialId, now), 'the passkeys count');
  }
  t.end();
});

test("360: whatever else doesn't hold is only listed", (t) => {
  const { f, laptop, code2 } = company();
  f.added('stranger', new Device(), 5);
  f.recovered('guessed', newCode(), 5);
  f.rows.push({ ...f.row('mai'), name: 'z copy' });
  f.rows.push({ ...f.row('mai'), name: 'rubbish', addProof: 'rubbish' });
  const chain = f.read();
  t.deepEqual(
    [chain.changed, chain.broken, chain.codeTaken],
    [['guessed', 'rubbish', 'stranger', 'z copy'], [], false]
  );
  t.ok(usable(chain, laptop.key.credentialId, time(50).toISOString()));
  f.recovered('new', code2, 6);
  t.ok(f.counting().includes('new'), 'and the code works');
  t.end();
});

test('360: what holds on a branch of a fork is not damaged', (t) => {
  const { f, phone, laptop, code2 } = company();
  const { head } = f.read();
  f.revoke('mai', laptop, 5);
  f.code(laptop, code2, 6);
  f.follows = head;
  f.recovered('thief', code2, 5.5);
  f.follows = null;
  const right = f.read();
  t.deepEqual(
    [right.broken[0], right.broken.includes('REVOKE_DAMAGED')],
    ['FORK', false]
  );
  t.deepEqual([right.changed, right.codeTaken], [[], false]);
  t.notOk(usable(right, phone.key.credentialId, time(50).toISOString()));

  // Beside it, one that holds nowhere is.
  f.acts[1].assertion = '';
  const damaged = f.read();
  t.ok(damaged.broken.includes('REVOKE_DAMAGED'));
  t.ok(damaged.changed.includes(f.acts[1].actionId));
  t.end();
});
