/**
 * Issue 360, part 3: what goes back from the copy beside the company file,
 * and what never does. All names are made up (shared rule 9).
 */
import test from 'tape';
import { linkOf, StoredAct, StoredPasskey, usable } from '../passkeyChain';
import { ChainRows, repairFrom } from '../passkeyRepair';
import { newCode } from '../recoveryCode';
import { Device } from './passkeyDevice360';
import { PasskeyFile, time } from './passkeyFile360';

const NOW = time(50).toISOString();
const same = (rows: ChainRows): ChainRows => JSON.parse(JSON.stringify(rows));

/** Two passkeys, a second code, the first one revoked, and a third one. */
function company() {
  const f = new PasskeyFile();
  const code = newCode();
  const phone = f.first('phone', code);
  const laptop = f.added('laptop', phone, 1);
  const code2 = f.code(laptop, code, 2);
  f.revoke('phone', laptop, 3);
  const tablet = f.added('tablet', laptop, 4);
  return { f, code, code2, phone, laptop, tablet, copy: copyOf(f) };
}
/** As stored, a passkey's row names the action that recorded it too. */
const copyOf = (f: PasskeyFile) =>
  same({
    passkeys: f.rows.map((r) => ({ ...r, actionId: 'APA-0001' })),
    acts: f.acts,
  });
const fileOf = (f: PasskeyFile, recorded: string[] = []) => ({
  passkeys: f.rows,
  acts: f.acts,
  kept: f.kept,
  recorded: new Set(recorded),
});
const back = (f: PasskeyFile, copy: ChainRows, recorded?: string[]) => {
  const { chain, putBack, onlyInCopy } = repairFrom(fileOf(f, recorded), copy);
  return {
    chain,
    names: [
      ...putBack.passkeys.map((p) => p.name),
      ...putBack.acts.map((a) => a.actionId),
    ],
    onlyInCopy,
  };
};
const hashOf = (row: StoredPasskey | StoredAct) => linkOf(row).hash;

test('360: a damaged row in the middle goes back', (t) => {
  const edits: Record<string, (c: ReturnType<typeof company>) => string> = {
    'the first one, changed': ({ f }) => {
      f.row('phone').addProof = '{';
      return 'phone';
    },
    'another one, gone': ({ f }) => {
      f.rows = f.rows.filter((r) => r.name !== 'laptop');
      return 'laptop';
    },
    'another one, with another key': ({ f }) => {
      Object.assign(f.row('laptop'), new Device().key);
      return 'laptop';
    },
    'a new code': ({ f }) => {
      f.acts[0].assertion = '{}';
      return f.acts[0].actionId;
    },
    'a revoke, unreadable': ({ f }) => {
      f.acts[1].statement = '{';
      return f.acts[1].actionId;
    },
    'a revoke, gone': ({ f }) => f.acts.pop()!.actionId,
  };
  for (const [what, edit] of Object.entries(edits)) {
    const c = company();
    const name = edit(c);
    t.notOk(usable(c.f.read(), c.laptop.key.credentialId, NOW), what);
    const { chain, names, onlyInCopy } = back(c.f, c.copy);
    t.deepEqual([names, onlyInCopy], [[name], []], `${what}: that one alone`);
    t.ok(usable(chain!, c.laptop.key.credentialId, NOW), 'whole again');
    t.notOk(
      usable(chain!, c.phone.key.credentialId, NOW),
      'and the revoked one stays revoked'
    );
  }
  const whole = company();
  t.deepEqual(back(whole.f, whole.copy), {
    chain: null,
    names: [],
    onlyInCopy: [],
  });

  const two = company();
  two.f.row('laptop').addProof = '';
  two.f.acts[0].statement = '';
  t.equal(back(two.f, two.copy).names.length, 2, 'two at once');
  t.end();
});

test('360: a damaged newest link', (t) => {
  // A passkey: by the action that recorded it, and only by its hash.
  const c = company();
  const tablet = hashOf(c.f.row('tablet'));
  c.f.rows.pop();
  t.deepEqual(back(c.f, c.copy).onlyInCopy, ['tablet'], 'nobody names it');
  t.deepEqual(back(c.f, c.copy, [tablet]).names, ['tablet']);
  t.deepEqual(back(c.f, c.copy, ['f'.repeat(64)]).names, []);

  // A revoke or a new code: by the same action number.
  const ends: Record<
    string,
    (f: PasskeyFile, by: Device, old: Buffer) => void
  > = {
    'a revoke': (f, by) => f.revoke('tablet', by, 5),
    'a new code': (f, by, old) => void f.code(by, old, 5),
  };
  for (const [what, run] of Object.entries(ends)) {
    for (const damage of ['{', '']) {
      const { f, laptop, code2, tablet: third } = company();
      const kept = f.kept;
      run(f, laptop, code2);
      const copy = copyOf(f);
      const act = f.acts[f.acts.length - 1];
      act.statement = damage;
      // Also with the settings of before: the row itself still names it.
      if (damage) f.kept = kept;
      const { chain, names } = back(f, copy);
      if (what === 'a new code' && damage) {
        t.deepEqual(names, [], 'the settings name another code: no');
        continue;
      }
      t.deepEqual(names, [act.actionId], what);
      t.equal(
        !!usable(chain!, third.key.credentialId, NOW),
        what === 'a new code'
      );
      act.action = 'rules_save';
      if (what === 'a revoke')
        t.deepEqual(back(f, copy).names, [], 'the row names nothing any more');
    }
  }
  t.end();
});

test('360: what the copy has more goes nowhere', (t) => {
  // An older file was put back; the holder of the ended code wrote the copy.
  const f = new PasskeyFile();
  const code = newCode();
  const phone = f.first('phone', code);
  const older = same({ passkeys: f.rows, acts: f.acts });
  const { kept } = f;
  f.code(phone, code, 1);
  f.added('laptop', phone, 2);
  const newer = copyOf(f);
  f.rows = older.passkeys;
  f.acts = older.acts;
  f.kept = kept;
  t.deepEqual(back(f, newer), {
    chain: null,
    names: [],
    onlyInCopy: ['laptop', newer.acts[0].actionId],
  });
  const forged = new PasskeyFile();
  forged.rows = same(older).passkeys;
  forged.kept = kept;
  forged.recovered('thief', code, 3);
  t.deepEqual(back(f, copyOf(forged)).onlyInCopy, ['thief']);

  // A fork's other branch, although the file names what it follows.
  const c = company();
  const sibling = new PasskeyFile();
  sibling.rows = same(c.copy).passkeys.slice(0, 2);
  sibling.kept = { ...c.f.kept };
  sibling.recovered('thief', c.code, 2.5);
  const mixed = same(c.copy);
  mixed.passkeys.push(sibling.row('thief'));
  c.f.row('laptop').addProof = '';
  const { names, onlyInCopy } = back(c.f, mixed);
  t.deepEqual([names, onlyInCopy], [['laptop'], ['thief']]);
  // Named by an action that somebody wrote: a fork, so nothing goes back.
  const written = [hashOf(sibling.row('thief'))];
  t.deepEqual(back(c.f, mixed, written).names, []);
  t.end();
});

test('360: a copy can’t change what stands', (t) => {
  const c = company();
  // Under the name of a row that holds.
  const other = same(c.copy);
  const gone = c.f.rows.findIndex((r) => r.name === 'laptop');
  const [laptop] = c.f.rows.splice(gone, 1);
  other.passkeys = [{ ...laptop, name: 'phone' }];
  t.deepEqual(back(c.f, other).names, []);
  // Changed in the copy too.
  for (const edit of [
    (r: StoredPasskey) => (r.approverCredential = 'APC-0001'),
    (r: StoredPasskey) => (r.publicKey = new Device().key.publicKey),
    (r: StoredPasskey) => (r.addProof = '{'),
  ]) {
    const bad = same(c.copy);
    edit(bad.passkeys[1]);
    t.deepEqual(back(c.f, bad).names, []);
  }
  t.deepEqual(back(c.f, { passkeys: [], acts: [] }).names, []);
  t.deepEqual(back(c.f, c.copy).names, ['laptop'], 'the right one does');
  t.end();
});

test('360: a passkey doesn’t come back without its revoke', (t) => {
  for (const what of ['a revoke', 'a new code']) {
    const f = new PasskeyFile();
    const code = newCode();
    const phone = f.first('phone', code);
    const laptop = f.added('laptop', phone, 1);
    f.added('tablet', laptop, 2);
    const kept = f.kept;
    if (what === 'a revoke') f.revoke('phone', laptop, 3);
    else f.code(laptop, code, 3);
    const copy = copyOf(f);
    // The newest link is gone whole, and the phone's row is damaged.
    f.acts = [];
    f.kept = kept;
    f.row('phone').addProof = '{';
    f.row('phone').revokedAt = null;
    const { names, onlyInCopy } = back(f, copy);
    t.deepEqual([names, onlyInCopy], [[], [copy.acts[0].actionId]], what);
    copy.acts[0].statement = '{';
    t.deepEqual(back(f, copy).names, [], 'nor when the copy’s is unreadable');
  }
  t.end();
});

test('360: whichever column of a row was changed', (t) => {
  const other: Partial<StoredPasskey> = {
    ...new Device().key,
    algorithm: -257,
    approverCredential: 'APC-0001',
    chain: 'chain-9',
    rpId: 'other.example',
    addedAt: time(49).toISOString(),
    addedWith: 'code',
  };
  for (const [column, value] of Object.entries(other)) {
    const { f, copy, laptop } = company();
    Object.assign(f.row('laptop'), { [column]: value });
    const { chain, names } = back(f, copy);
    t.deepEqual(names, ['laptop'], column);
    t.ok(usable(chain!, laptop.key.credentialId, NOW));
  }
  t.end();
});

test('360: at the end, only what the file’s own row says it was', (t) => {
  const revoked = () => {
    const f = new PasskeyFile();
    const phone = f.first('phone', newCode());
    f.revoke('phone', f.added('laptop', phone, 1), 2);
    const copy = copyOf(f);
    f.acts[0].statement = '{';
    return { f, copy };
  };
  const as = (own: string, copys: string) => {
    const { f, copy } = revoked();
    f.acts[0].action = own;
    copy.acts[0].action = copys;
    return back(f, copy).names.length;
  };
  t.equal(as('passkey_revoke', 'passkey_revoke'), 1);
  t.equal(as('recovery_code_new', 'passkey_revoke'), 0, 'another kind');
  t.equal(as('rules_save', 'rules_save'), 0, 'neither a revoke nor a code');
  t.end();
});
