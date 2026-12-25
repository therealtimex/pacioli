/**
 * Issue 360, part 5: after a rule that asks for a passkey, only the owner's
 * passkey changes the approval rules, whoever has the approver key. All names
 * and figures are made up (shared rule 9).
 */
/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-explicit-any */
import { confirmRules, revokeCredential } from '../../server/credentials';
import {
  APPROVAL_RULE_SET,
  approvalRules,
  confirmRulesHere,
  passkeyMode,
  rulesToConfirm,
  SignedOnDevice,
} from '../approvalRules';
import { invokeAgentTool, serialized } from '../invoke';
import { setRulesMemory } from '../keptRules';
import type { Start } from '../passkeyCeremonies';
import { NO_PASSKEY_COLUMNS } from '../passkeyDecision';
import { setPasskeysMemory } from '../passkeyMemory';
import { passkeyState } from '../passkeyState';
import { asksForPasskey } from '../passkeyVersion';
import { previewRules } from '../ruleSettings';
import { canonical } from '../store';
import { Device } from './passkeyDevice360';
import { is, Person } from './passkeyPerson360';
import {
  ACT,
  hashOf,
  How,
  sealed,
  sha256,
  SIGNED,
  signer,
} from './passkeyRules360';
import { refusal, rule, TOKEN, told, withCompany } from './rulesCompany359';

type Company = Parameters<Parameters<typeof withCompany>[1]>[1];
const onDevice = (r: object) => ({ ...r, passkey: true });
/** The owner has a passkey, and the rules ask for it above 100. */
async function setUp(c: Company) {
  const owner = new Person(c.fyo, {
    approverCredential: 'owner',
    approverId: 'human-1',
  });
  const { device: phone } = await owner.first();
  const { signed, save } = signer(c, phone);
  const table = () => c.knex(APPROVAL_RULE_SET);
  const versions = (): Promise<any[]> => table().orderBy('version', 'desc');
  const confirm = async (passkey?: SignedOnDevice) => {
    const s = (await rulesToConfirm(c.fyo))!;
    const { version, hash } = s.offered[0] ?? {};
    return confirmRules(c.fyo, {
      choice: { version, hash },
      seen: s.seen,
      ...ACT,
      passkey,
    });
  };
  const state = async () => {
    const s = await approvalRules(c.fyo);
    return s.state === 'inForce'
      ? `version ${s.version}`
      : s.state === 'unverified'
      ? s.why
      : s.state;
  };
  await save([onDevice(rule(['owner', c.lan], '100'))]);
  return { owner, phone, table, versions, save, signed, confirm, state };
}

withCompany('360: the owner’s key alone changes no rule', async (t, c) => {
  const context = async () =>
    (await invokeAgentTool(c.fyo, 'get_company_context', {})).result as any;
  t.notOk('passkeys' in (await context()), 'nothing of them without any');
  const { save, state, versions } = await setUp(c);
  t.equal(await state(), 'version 1');
  const { passkeys, approvalRules: seen } = await context();
  t.equal(passkeys.ownerChangesNeedPasskey, true, 'the agent can tell');
  t.equal(
    passkeys.approveOn,
    c.fyo.singles.AccountingSettings!.approvalOrigin ?? null
  );
  t.deepEqual(
    seen.rules.map((r: any) => [r.passkey, 'deviceBound' in r]),
    [[true, false]]
  );
  const [first] = await versions();
  for (const [what, list] of Object.entries({
    'taken away': [],
    'without the passkey': [rule(['owner', c.lan], '100')],
    'a higher limit': [onDevice(rule(['owner', c.lan], '101'))],
    'one more person': [onDevice(rule(['owner', c.lan, c.minh], '100'))],
    'a lower limit': [onDevice(rule(['owner', c.lan], '99'))],
  })) {
    const e = await refusal(() => c.rules(...list));
    t.deepEqual(
      [e.code, e.details.reason],
      ['PASSKEY_REQUIRED', 'NO_PASSKEY'],
      what
    );
  }
  t.equal((await versions()).length, 1, 'nothing was saved');
  t.equal(
    (await c.rules(onDevice(rule(['owner', c.lan], '100')))).changed,
    false
  );

  await save([onDevice(rule(['owner'], '50'))]);
  t.equal(await state(), 'version 2');
  const [row] = await versions();
  const said = JSON.parse(row.passkeyStatement);
  t.deepEqual(
    [said.old[0].above, said.new[0].above, said.prevHash, row.setAt],
    ['100', '50', hashOf(first), said.issuedAt]
  );
  await save([]);
  t.equal(await state(), 'version 3', 'the device takes it away');
  t.notOk('passkeys' in (await context()), 'asked for no more');
  await c.rules(rule(['owner'], '7'));
  t.equal(await state(), 'version 4', 'and then no rule asks for one');
  t.equal(
    await told(() => c.rules(rule(['owner'], '8'))),
    'PASSKEY_REQUIRED NO_PASSKEY',
    'the last rules in force weren’t saved with it, and there is a passkey'
  );
});

withCompany('360: only what the device signed', async (t, c) => {
  const { save, state, table, versions, phone, owner } = await setUp(c);
  const next = [onDevice(rule(['owner'], '50'))];
  const laptop = await owner.another(phone, 'Laptop');
  for (const [what, how] of Object.entries({
    'another device’s key': { device: new Device() },
    'other rules': { change: { new: [] } },
    'other rules before': { change: { old: null } },
    'another reason': { change: { reason: 'other' } },
    'another kind of act': { change: { v: 'passkey-withdrawal-1' } },
    'another member': { change: { member: 'approvalOrigin' } },
    'another version before': { change: { prevHash: null } },
    'another payload': { change: { payloadHash: '0'.repeat(64) } },
    'another chain': { change: { chain: 'x' } },
    'another name': { change: { rpId: 'other.example' } },
    'another person’s': { change: { approverCredential: c.lan } },
    'another passkey': { change: { passkey: laptop.key.credentialId } },
    'another time': { change: { issuedAt: new Date(0).toISOString() } },
    'a longer time': {
      change: { expiresAt: new Date(Date.now() + 9e6).toISOString() },
    },
  } as Record<string, How>))
    t.equal(
      await told(() => save(next, how)),
      'PASSKEY_REQUIRED NO_PASSKEY',
      what
    );
  t.equal(await state(), 'version 1');

  await save(next, { device: laptop });
  t.equal(await state(), 'version 2', 'any passkey of the owner’s');
  const [row] = await versions();
  // Whatever else is changed and signed again with the approver key.
  for (const edit of [
    { passkeyAssertion: '{}' },
    { passkeyAssertion: null },
    { passkeyStatement: null },
    { passkey: null },
    { passkey: null, passkeyStatement: null, passkeyAssertion: null },
    { rules: canonical([]) },
    { reason: 'other' },
    { setBy: 'other' },
    { people: null },
    { cause: 'revoke' },
    { setAt: new Date().toISOString() },
    { setAside: canonical([{ version: 1, hash: 'x' }]) },
    { took: canonical({ from: 'typed' }) },
  ] as any[]) {
    await table()
      .where({ name: row.name })
      .update(sealed({ ...row, ...edit }).row);
    t.equal(await state(), 'changed', Object.keys(edit).join());
  }
  await table().where({ name: row.name }).update(row);
  t.equal(await state(), 'version 2');
  // The number of the action isn't what the device signs.
  await table()
    .where({ name: row.name })
    .update(sealed({ ...row, actionId: 'APA-9999' }).row);
  t.equal(
    ((await rulesToConfirm(c.fyo))?.why ?? 'none') === 'changed',
    false,
    'its action’s number may be another one'
  );
  await table().where({ name: row.name }).update(row);

  // Another person's passkey, whoever let it in.
  const lan = new Person(c.fyo, {
    approverCredential: c.lan,
    approverId: 'Lan',
  });
  const hers = new Device();
  const waits = await lan.make(
    await lan.start({ kind: 'add', deviceName: 'Lan' }),
    hers
  );
  const { letIn } = await import('../passkeyCeremonies');
  owner.counts.set(phone, 0);
  is(
    await owner.sign(
      await letIn(owner.here, waits.ceremony, await owner.name(phone)),
      phone
    ),
    'done'
  );
  t.equal(
    await told(() => save([], { device: hers })),
    'PASSKEY_REQUIRED NO_PASSKEY'
  );

  // Revoked: what it signed before stays, and it signs no more.
  is(
    await owner.sign(
      await owner.start({
        kind: 'revoke',
        by: await owner.name(phone),
        revoked: await owner.name(laptop),
      }),
      phone
    ),
    'done'
  );
  t.equal(await state(), 'version 2');
  t.equal(
    await told(() => save([], { device: laptop })),
    'PASSKEY_REQUIRED NO_PASSKEY'
  );
  await save([]);
  t.equal(await state(), 'version 3');
});

withCompany('360: the statement as it was signed', async (t, c) => {
  const { state, table, versions } = await setUp(c);
  const [row] = await versions();
  const spaced = JSON.stringify(JSON.parse(row.passkeyStatement), null, 1);
  await table().update(sealed({ ...row, passkeyStatement: spaced }).row);
  t.equal(await state(), 'changed', 'letter by letter');
  await table().update(row);
  t.equal(await state(), 'version 1');
});

withCompany('360: a revoke waits for no device', async (t, c) => {
  const { state, table, versions } = await setUp(c);
  const sale = await c.sale(100);
  await c.decide(await c.ask(sale));
  await revokeCredential(c.fyo, c.lan, c.who);
  t.equal(await state(), 'version 2');
  const [row, before] = await versions();
  t.deepEqual([row.cause, row.passkey], ['revoke', null]);
  await c.post(sale);
  t.ok(await c.posted(sale), 'what the owner approved still posts');

  const people = JSON.parse(row.people);
  const had = JSON.parse(before.people);
  for (const [what, edit] of Object.entries({
    'a rule with it': { rules: canonical([]) },
    'another cause': { cause: 'set' },
    'taken from somewhere': { took: canonical({ from: 'typed' }) },
    'something put aside': { setAside: canonical([{ version: 9, hash: 'x' }]) },
    'nobody revoked': { people: before.people },
    'another name, and no revoke': {
      people: canonical([{ ...had[0], name: 'Eve' }]),
    },
    'one more person': {
      people: canonical([
        ...people,
        { ...had[0], id: 'APC-0009', name: 'Eve' },
      ]),
    },
    'a revoke with another name': {
      people: canonical([{ ...people[0], name: 'Eve' }]),
    },
    'a revoke of another sign-in': {
      people: canonical([{ ...people[0], digest: '1'.repeat(64) }]),
    },
    'words beside it': { passkey: 'x' },
  } as Record<string, any>)) {
    await table()
      .where({ name: row.name })
      .update(sealed({ ...row, ...edit }).row);
    // Not `older`: that only says that its recorded action names another.
    t.equal(await state(), 'changed', what);
  }
  await table().where({ name: row.name }).update(row);
  t.equal(await state(), 'version 2');
});

withCompany('360: two people revoked in one version', async (t, c) => {
  const { save, state, table, versions } = await setUp(c);
  await save([onDevice(rule(['owner', c.lan, c.minh], '100'))]);
  await revokeCredential(c.fyo, c.lan, c.who);
  const [row] = await versions();
  const people = JSON.parse(row.people).map((p: any) => ({
    ...p,
    revokedAt: '2026-03-02T00:00:00.000Z',
  }));
  await table()
    .where({ name: row.name })
    .update(sealed({ ...row, people: canonical(people) }).row);
  t.equal(await state(), 'changed');
  // Taking a revoke back is no revoke either.
  await table().where({ name: row.name }).update(row);
  const { hash } = (await approvalRules(c.fyo)) as any;
  const back = sealed({
    ...row,
    version: row.version + 1,
    prevHash: hash,
    people: canonical(
      people.map(({ revokedAt, ...p }: any) =>
        p.id === c.lan ? p : { ...p, revokedAt }
      )
    ),
  }).row;
  await table().insert({ ...back, name: 'RULES-BACK' });
  t.equal(await state(), 'changed');
});

withCompany('360: rules that were changed outside Pacioli', async (t, c) => {
  const { signed, state, table, versions, confirm } = await setUp(c);
  const [first] = await versions();
  // The rule taken away, by somebody who can read the key and write the file.
  const { row } = sealed({
    ...first,
    version: 2,
    prevHash: hashOf(first),
    rules: canonical([]),
  });
  await table().insert({ ...row, name: 'RULES-0002-other' });
  t.equal(await state(), 'changed');
  const sale = await c.sale(5000);
  t.equal(
    await told(async () => c.decide(await c.ask(sale))),
    'APPROVAL_RULES_UNVERIFIED changed'
  );

  // Neither the version nor a new start above it goes in with the key.
  t.equal(await told(() => confirm()), 'PASSKEY_REQUIRED NO_PASSKEY');
  const { hash } = sealed(row);
  const above = sealed({
    ...first,
    version: 3,
    prevHash: null,
    rules: canonical([]),
    cause: 'changed',
    setAside: canonical([
      { version: 1, hash: hashOf(first) },
      { version: 2, hash },
    ]),
    ...NO_PASSKEY_COLUMNS,
  }).row;
  await table().insert({ ...above, name: 'RULES-0003-other' });
  t.equal(await state(), 'changed');
  await table().where({ name: 'RULES-0003-other' }).delete();

  const s = (await rulesToConfirm(c.fyo))!;
  t.ok(s.offered.length, 'the owner is shown what there is');
  await signed((passkey) =>
    confirmRules(c.fyo, {
      choice: { rules: [onDevice(rule(['owner'], '10'))] },
      seen: s.seen,
      ...ACT,
      passkey,
    })
  );
  t.equal(await state(), 'version 3', 'the device says which apply');
  t.equal((await versions())[0].prevHash, null, 'above what nobody signed');
  t.equal(await told(() => c.rules()), 'PASSKEY_REQUIRED NO_PASSKEY');
});

withCompany('360: damaged passkeys', async (t, c) => {
  const { owner, phone, save, state } = await setUp(c);
  await save([onDevice(rule(['owner'], '50'))]);
  const [row] = await c.knex('ApproverPasskey');
  await c.knex('ApproverPasskey').update({ addProof: '{}' });
  t.equal(await state(), 'passkeys_damaged');
  const e = await refusal(async () =>
    c.decide(await c.ask(await c.sale(5000)))
  );
  t.deepEqual(
    [e.code, e.details.reason],
    ['APPROVAL_RULES_UNVERIFIED', 'passkeys_damaged']
  );
  t.match(e.message, /until the owner has looked at the passkeys' page/);
  const s = (await rulesToConfirm(c.fyo))!;
  t.deepEqual([s.why, s.offered], ['passkeys_damaged', []]);
  t.equal(
    await told(() =>
      confirmRules(c.fyo, { choice: { rules: [] }, seen: s.seen, ...ACT })
    ),
    'APPROVAL_RULES_UNVERIFIED passkeys_damaged',
    'the passkeys come first'
  );
  await c.knex('ApproverPasskey').update({ addProof: row.addProof });
  t.equal(await state(), 'version 2', 'and then nothing has to be confirmed');
  t.ok(await owner.name(phone));
});

withCompany('360: a preview needs no passkey, and lends none', async (t, c) => {
  const { state, versions } = await setUp(c);
  const from = (await approvalRules(c.fyo)) as any;
  const sale = await c.sale(5000);
  const id = await c.ask(sale);
  const [seen, other, tool] = await Promise.allSettled([
    // Each in the company's queue, as the routes call them.
    serialized(() =>
      previewRules(c.fyo, { rules: [rule([c.lan], '1')], from })
    ),
    serialized(() => c.rules(rule(['owner'], '100'))),
    serialized(() => c.decide(id)),
  ]);
  t.equal(seen.status, 'fulfilled', String((seen as any).reason?.stack));
  t.deepEqual((seen as any).value.changed, true);
  t.equal((other as any).reason?.code, 'PASSKEY_REQUIRED');
  t.equal((tool as any).reason?.code, 'PASSKEY_REQUIRED');
  t.equal((await versions()).length, 1);
  t.equal(await state(), 'version 1');
});

withCompany('360: the copy that 0.4.55 kept', async (t, c) => {
  let text: string | null = null;
  setRulesMemory({ read: () => text, write: (_, v) => void (text = v) });
  try {
    const now = async () => (await approvalRules(c.fyo)) as any;
    await c.rules(rule(['owner'], '100'));
    const kept = JSON.parse(text!);
    t.equal(kept.passkey, null);
    for (const k of ['passkey', 'passkeyStatement', 'passkeyAssertion'])
      delete kept[k];
    text = JSON.stringify(kept);
    t.deepEqual(
      [(await now()).state, (await now()).version],
      ['inForce', 1],
      'it is the same version'
    );
    await c.rules(rule(['owner'], '99'));
    t.equal((await now()).version, 2);
  } finally {
    setRulesMemory(null);
  }
});

withCompany('360: before any rule asks for a passkey', async (t, c) => {
  const asks = onDevice(rule(['owner'], '100'));
  t.equal(await passkeyMode(c.fyo), false);
  await c.rules(rule(['owner'], '100'));
  const [first] = await c.knex(APPROVAL_RULE_SET);
  t.equal(
    sha256(
      canonical([
        canonical({
          v: 'rules-1',
          ...Object.fromEntries(
            SIGNED.slice(0, 12).flatMap((k) =>
              first[k] === null ? [] : [[k, first[k]]]
            )
          ),
        }),
        first.signature,
      ])
    ),
    ((await approvalRules(c.fyo)) as any).hash,
    'one without a passkey has the hash it always had'
  );

  let e = await refusal(() => c.rules(asks));
  t.deepEqual([e.code, e.details.reason], ['PASSKEY_REQUIRED', 'NO_PASSKEY']);
  t.match(e.message, /register it first/, 'nobody could change it back');
  t.ok((await previewRules(c.fyo, { rules: [asks], from: undefined })).changed);

  const owner = new Person(c.fyo, {
    approverCredential: 'owner',
    approverId: 'human-1',
  });
  const { device } = await owner.first();
  t.equal(await passkeyMode(c.fyo), true, 'from the first passkey on');
  t.equal(
    await told(() => c.rules(rule(['owner'], '5'))),
    'PASSKEY_REQUIRED NO_PASSKEY'
  );
  const { save } = signer(c, device);

  // A code whose record was changed is no way back.
  const next = is(
    await owner.start({ kind: 'code', by: await owner.name(device) }),
    'type'
  );
  is(await owner.sign(await owner.type(next), device), 'done');
  const at = () =>
    c.knex('ApproverAction').where({ action: 'recovery_code_new' });
  const [act] = await at();
  t.ok(act, 'there is a newer code');
  await at().update({ passkeyAssertion: '{}' });
  e = await refusal(() => save([asks]));
  t.deepEqual(
    [e.code, e.details.reason],
    ['PASSKEY_REQUIRED', 'NO_RECOVERY_CODE']
  );
  await at().update({ passkeyAssertion: act.passkeyAssertion });
  t.equal((await save([asks])).changed, true);
});

withCompany(
  '360: a recovery code that was used and has ended',
  async (t, c) => {
    const owner = new Person(c.fyo, {
      approverCredential: 'owner',
      approverId: 'human-1',
    });
    const { code } = await owner.first();
    const fresh = new Device();
    // Used 25 hours ago, so it ended an hour ago.
    owner.clock = -25 * 3_600_000;
    const start = { kind: 'recover', deviceName: 'New phone', typed: code };
    is(await owner.make(await owner.start(start as Start), fresh), 'done');
    owner.clock = 0;
    const shown = async (hoursAgo = 0) => {
      const at = new Date(Date.now() - hoursAgo * 3_600_000);
      return (await passkeyState(c.fyo, at)).code;
    };
    t.ok((await shown(2))?.endsAt, 'until then the pages say when it ends');
    t.equal(await shown(), null, 'and then that none works');

    const { save } = signer(c, fresh);
    const list = [onDevice(rule(['owner'], '100'))];
    t.equal(
      await told(() => save(list)),
      'PASSKEY_REQUIRED NO_RECOVERY_CODE',
      'no way back, so no first rule that asks for a passkey'
    );
    t.equal((await approvalRules(c.fyo)).state, 'none', 'nothing was saved');
    const by = await owner.name(fresh);
    const next = await owner.start({ kind: 'code', by });
    is(await owner.sign(await owner.type(next), fresh), 'done');
    t.deepEqual(await shown(), { endsAt: null }, 'a new one, also after that');
    await save(list);
    t.equal((await approvalRules(c.fyo)).state, 'inForce');
  }
);

withCompany('360: rules on another computer', async (t, c) => {
  let text: string | null = null;
  setRulesMemory({ read: () => text, write: (_, v) => void (text = v) });
  try {
    const { signed, state } = await setUp(c);
    text = null;
    const { version, hash } = (await approvalRules(c.fyo)) as any;
    const here = (passkey?: SignedOnDevice) =>
      confirmRulesHere(c.fyo, { shown: { version, hash }, ...ACT, passkey });
    t.equal(await told(() => here()), 'PASSKEY_REQUIRED NO_PASSKEY');
    await signed(here);
    t.equal(((await approvalRules(c.fyo)) as any).confirmedHere, true);

    // An older file, from before there was any passkey: the copy says it.
    for (const table of ['ApproverPasskey', APPROVAL_RULE_SET])
      await c.knex(table).delete();
    await c.knex('ApproverAction').delete();
    await c
      .knex('SingleValue')
      .whereIn('fieldname', ['passkeyChainId', 'recoveryPublicKey'])
      .delete();
    t.equal(await state(), 'older');
    t.equal(await passkeyMode(c.fyo), true);
    const s = (await rulesToConfirm(c.fyo))!;
    t.equal(
      await told(() =>
        confirmRules(c.fyo, { choice: { rules: [] }, seen: s.seen, ...ACT })
      ),
      'PASSKEY_REQUIRED NO_PASSKEY'
    );
  } finally {
    setRulesMemory(null);
  }
});

withCompany('360: what says that there are passkeys', async (t, c) => {
  const mode = () => passkeyMode(c.fyo);
  t.equal(await mode(), false);
  for (const field of ['passkeyChainId', 'recoveryPublicKey']) {
    const name = `trace-${field}`;
    await c.knex('SingleValue').insert({
      name,
      parent: 'AccountingSettings',
      fieldname: field,
      value: 'x',
      created: new Date(),
      createdBy: 'x',
      modified: new Date(),
      modifiedBy: 'x',
    });
    t.equal(await mode(), true, field);
    await c.knex('SingleValue').where({ name }).delete();
  }
  t.equal(await mode(), false);
  const at = new Date();
  const own = { created: at, createdBy: 'x', modified: at, modifiedBy: 'x' };
  // A row of these is enough, whatever it says.
  for (const table of ['ApproverPasskey', 'ApproverChange']) {
    const columns = Object.entries<any>(await c.knex(table).columnInfo());
    const filled = columns
      .filter(([, i]) => !i.nullable)
      .map(([column]) => [column, 'x']);
    await c.knex(table).insert({ ...Object.fromEntries(filled), ...own });
    t.equal(await mode(), true, table);
    await c.knex(table).delete();
  }
  const id = await c.ask(await c.sale(5));
  const approval = c.knex('AgentApproval').where({ name: id });
  await approval.clone().update({ passkey: 'x' });
  t.equal(await mode(), true, 'a decision that names one');
  await approval.clone().update({ passkey: null });
  t.equal(await mode(), false);
  for (const none of [null, undefined]) {
    setPasskeysMemory({ read: () => none, write: () => undefined });
    t.equal(await mode(), false, `no copy: ${String(none)}`);
  }
  setPasskeysMemory({ read: () => '{', write: () => undefined });
  t.equal(await mode(), true, 'the copy of the passkeys, though damaged');
  setPasskeysMemory({
    read: () => {
      throw new Error('EIO (synthetic)');
    },
    write: () => undefined,
  });
  t.equal(await mode(), true, 'or if it can’t be read');
  setPasskeysMemory(null);
  setRulesMemory({ read: () => '{', write: () => undefined });
  t.equal(await mode(), false, 'every company with rules has a copy of them');
  setRulesMemory(null);
});

withCompany('360: a version that names a passkey', async (t, c) => {
  t.equal(asksForPasskey({ rules: '{' }), true, 'unreadable rules may ask');
  t.equal(asksForPasskey({ rules: '[]' }), false);
  // Nothing before it asks for one, but it says that one signed it.
  await c.rules(rule(['owner'], '100'));
  const state = async () => {
    const s = await approvalRules(c.fyo);
    return s.state === 'unverified' ? s.why : s.state;
  };
  t.equal(await state(), 'inForce');
  const [first] = await c.knex(APPROVAL_RULE_SET);
  await c
    .knex(APPROVAL_RULE_SET)
    .update(sealed({ ...first, passkey: 'x', passkeyStatement: '{}' }).row);
  t.equal(await state(), 'changed');
});
