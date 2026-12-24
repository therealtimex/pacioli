/**
 * Issue 360, part 4: rules that ask for a passkey, decisions that a passkey
 * signed on the approver's own device, and the posting gate that checks them.
 * All names and figures are made up (shared rule 9).
 */
/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-explicit-any */
import test from 'tape';
import { savedRules, parseRules } from '../approvalRuleShape';
import { getApproval, signatureValid } from '../approvals';
import { getBatch } from '../batches';
import { finishDecision, startDecision } from '../passkeyDecisions';
import { passkeyTraces } from '../passkeys';
import { canonical } from '../store';
import { Device, PRESENT, VERIFIED } from './passkeyDevice360';
import { is, Person } from './passkeyPerson360';
import { rule, TOKEN, told, withCompany } from './rulesCompany359';

type Company = Parameters<Parameters<typeof withCompany>[1]>[1];
const SYNCED = PRESENT | VERIFIED | 8;
const CANCEL = { schemaName: 'SalesInvoice', action: 'cancel' };
const onDevice = (r: object, deviceBound = false) => ({
  ...r,
  passkey: true,
  ...(deviceBound ? { deviceBound } : {}),
});

/** A company whose owner has a passkey, and asks for it above 100. */
async function setUp(c: Company, ...rules: object[]) {
  const owner = new Person(c.fyo, {
    approverCredential: 'owner',
    approverId: 'human-1',
  });
  const { device: phone } = await owner.first();
  await c.rules(
    ...(rules.length ? rules : [onDevice(rule(['owner', c.lan], '100'))])
  );
  const start = async (id: string, person = owner, device = phone) =>
    startDecision(person.here, {
      id,
      by: await person.name(device),
      reason: 'checked',
    });
  const finish = (
    asked: Awaited<ReturnType<typeof startDecision>>,
    person = owner,
    device = phone,
    more = {}
  ) =>
    finishDecision(
      person.here,
      asked.ceremony,
      device.sign({
        challenge: Buffer.from(asked.options.challenge, 'base64url'),
        signCount: person.counts.get(device) ?? 0,
        ...more,
      })
    );
  const approve = async (id: string, person = owner, device = phone) =>
    finish(await start(id, person, device), person, device);
  /** Lan has a sign-in; the owner lets their passkey in. */
  const withPasskey = async (credential: string, name: string) => {
    const person = new Person(c.fyo, {
      approverCredential: credential,
      approverId: name,
    });
    const device = new Device();
    const waits = await person.make(
      await person.start({ kind: 'add', deviceName: name }),
      device
    );
    const { letIn } = await import('../passkeyCeremonies');
    const ask = await letIn(
      owner.here,
      waits.ceremony,
      await owner.name(phone)
    );
    is(await owner.sign(ask, phone), 'done');
    return { person, device };
  };
  const columns = (id: string) =>
    c
      .knex(id.startsWith('APB') ? 'AgentApprovalBatch' : 'AgentApproval')
      .where({ name: id });
  return { owner, phone, start, finish, approve, withPasskey, columns };
}

test('360: a rule that asks for a passkey', (t) => {
  const [asks] = parseRules([onDevice(rule(['owner'], '5'), true)], []);
  t.deepEqual([asks.passkey, asks.deviceBound], [true, true]);
  t.deepEqual(savedRules(canonical([asks])), [asks], 'read as it was kept');
  const [plain] = parseRules([rule(['owner'], '5')], []);
  const [no] = parseRules(
    [{ ...rule(['owner'], '5'), passkey: false, deviceBound: false }],
    []
  );
  t.equal(canonical(no), canonical(plain), 'none asked for: kept as before');
  t.notOk('passkey' in plain);
  for (const wrong of [
    { passkey: 'yes' },
    { passkey: 1 },
    { deviceBound: true },
    { passkey: false, deviceBound: true },
  ])
    t.throws(
      () => parseRules([{ ...rule(['owner'], '5'), ...wrong }], []),
      /approvalRules\.0\.(passkey|deviceBound)/,
      JSON.stringify(wrong)
    );
  t.equal(
    savedRules(canonical([{ ...plain, passkey: false }])),
    null,
    'not a form that Pacioli writes'
  );
  t.end();
});

withCompany('360: approved on the device, and posted', async (t, c) => {
  const { approve, columns } = await setUp(c);
  const small = await c.sale(100);
  await c.decide(await c.ask(small));
  await c.post(small);
  t.ok(await c.posted(small), 'at the limit the owner’s key is enough');

  const sale = await c.sale(101);
  const asked = (await c.request(sale)).approval;
  t.deepEqual(
    asked.rulesApply.map((r: any) => [r.rule, r.passkey, r.deviceBound]),
    [['R1', true, undefined]],
    'said when it is asked for'
  );
  t.equal(await told(() => c.decide(asked.id)), 'PASSKEY_REQUIRED NO_PASSKEY');
  t.equal((await getApproval(c.fyo, asked.id))!.status, 'pending');

  const done = (await approve(asked.id)) as any;
  t.deepEqual(
    [done.status, done.approverId, done.approverCredential, done.rulesVersion],
    ['approved', 'human-1', null, 1]
  );
  const record = (await getApproval(c.fyo, asked.id))!;
  t.ok(signatureValid(TOKEN, record), 'the approver key signed it too');
  for (const other of [
    { passkey: 'x' },
    { passkeyStatement: '{}' },
    { passkey: null, passkeyStatement: null },
  ])
    t.notOk(
      signatureValid(TOKEN, { ...record, ...other }),
      `and what the passkey signed: ${Object.keys(other).join()}`
    );
  const statement = JSON.parse(record.passkeyStatement!);
  t.deepEqual(
    [statement.action, statement.contentHash, statement.posting.length],
    ['submit', record.contentHash, 64]
  );

  // Each half alone posts nothing.
  const [row] = await columns(asked.id);
  const without = async (edit: object) => {
    await columns(asked.id).update(edit);
    const said = await told(() => c.post(sale));
    await columns(asked.id).update(row);
    return said;
  };
  t.equal(
    await without({ passkeyAssertion: '{}' }),
    'PASSKEY_REQUIRED OTHER_STATEMENT'
  );
  t.equal(
    await without({ passkeyAssertion: null }),
    'PASSKEY_REQUIRED NO_PASSKEY'
  );
  t.equal(await without({ signature: '0'.repeat(64) }), 'APPROVAL_INVALID');
  t.equal(
    await without({
      passkey: null,
      passkeyStatement: null,
      passkeyAssertion: null,
    }),
    'APPROVAL_INVALID'
  );
  t.notOk(await c.posted(sale));
  await c.post(sale);
  t.ok(await c.posted(sale), 'both together do');
});

withCompany('360: another decision’s passkey', async (t, c) => {
  const { approve, columns, start, finish, phone, owner } = await setUp(c);
  const [a, b] = [await c.sale(200), await c.sale(200)];
  const [idA, idB] = [await c.ask(a), await c.ask(b)];
  await approve(idA);
  const { passkey, passkeyStatement, passkeyAssertion } = (await getApproval(
    c.fyo,
    idA
  ))!;
  // Whoever has the owner's key could sign this pair, so it must not count.
  const { decideApproval } = await import('../approvals');
  t.equal(
    await told(() =>
      decideApproval(
        c.fyo,
        idB,
        {
          decision: 'approve',
          approverId: 'human-1',
          approverKind: 'human',
          reason: 'checked',
        },
        TOKEN,
        'owner',
        { passkey, passkeyStatement, passkeyAssertion }
      )
    ),
    'PASSKEY_REQUIRED OTHER_STATEMENT'
  );

  // The device signed, but not what was asked.
  const again = async (more: object, device = phone) =>
    told(async () => finish(await start(idB), owner, device, more));
  t.equal(await again({ flags: PRESENT }), 'CONFLICT NOT_VERIFIED_BY_DEVICE');
  t.equal(
    await again({ origin: 'https://other.example' }),
    'CONFLICT OTHER_ORIGIN'
  );
  t.equal(
    await again({ challenge: Buffer.alloc(64) }),
    'CONFLICT OTHER_STATEMENT'
  );
  t.equal(await again({}, new Device()), 'CONFLICT OTHER_PASSKEY');
  t.equal((await getApproval(c.fyo, idB))!.status, 'pending');
  t.notOk((await columns(idB))[0].passkey);

  // Once, in time, by the one it was asked of.
  const asked = await start(idB);
  t.equal(
    await told(() =>
      finish(
        asked,
        new Person(c.fyo, { approverCredential: c.lan, approverId: 'Lan' })
      )
    ),
    'CONFLICT CEREMONY_ENDED'
  );
  owner.clock = 3 * 60_000;
  t.equal(await told(() => finish(asked)), 'CONFLICT CHALLENGE_EXPIRED');
  owner.clock = 0;
  await finish(asked);
  t.equal(await told(() => finish(asked)), 'CONFLICT CEREMONY_ENDED');
  t.equal(await told(() => start(idB)), 'CONFLICT NOT_PENDING');
  t.equal(await told(() => start('APR-9999')), 'NOT_FOUND');
});

withCompany('360: what changed while the person signs', async (t, c) => {
  const { start, finish, owner, phone, columns } = await setUp(c);
  owner.counts.set(phone, 5);
  const sale = await c.sale(200);
  const id = await c.ask(sale);
  const count = async () =>
    (await c.knex('ApproverPasskey').where({ deviceName: 'Phone' }))[0]
      .signCount;

  const company = owner.here.company;
  let asked = await start(id);
  owner.here = { ...owner.here, company: { ...company, name: 'Other' } };
  t.equal(await told(() => finish(asked)), 'CONFLICT COMPANY_CHANGED');
  owner.here = { ...owner.here, company };

  // Other rules: what was signed names the ones before.
  asked = await start(id);
  await c.rules(onDevice(rule(['owner'], '50')));
  t.equal(await told(() => finish(asked)), 'PASSKEY_REQUIRED OTHER_STATEMENT');
  asked = await start(id);
  await c.rules(rule(['owner'], '50'));
  t.equal(
    await told(() => finish(asked)),
    'CONFLICT CHANGED_MEANWHILE',
    'also where they ask for no passkey any more'
  );
  await c.rules(onDevice(rule(['owner'], '50')));

  // The document itself.
  asked = await start(id);
  await c
    .knex('SalesInvoiceItem')
    .where({ parent: sale })
    .update({ description: 'x' });
  await c.knex('SalesInvoice').where({ name: sale }).update({ terms: 'other' });
  const said = await told(() => finish(asked));
  t.equal(said, 'APPROVAL_STALE');
  t.equal((await columns(id))[0].status, 'pending');
  t.equal(await count(), 0, 'a refused one leaves no count behind');

  const next = await c.ask(sale);
  await finish(await start(next));
  t.equal(await count(), 5, 'and one that decides does, with the decision');
  t.equal(
    await told(async () => finish(await start(await c.ask(await c.sale(300))))),
    'CONFLICT COUNT_WENT_BACK'
  );
});

withCompany('360: a decision from before the rule asked', async (t, c) => {
  const { approve } = await setUp(c, rule(['owner'], null));
  const sale = await c.sale(200);
  const id = await c.ask(sale);
  await c.decide(id);
  await c.rules(onDevice(rule(['owner'], null)));
  t.equal(await told(() => c.post(sale)), 'PASSKEY_REQUIRED NO_PASSKEY');
  const next = (await c.request(sale)).approval;
  t.notEqual(next.id, id, 'it doesn’t stand for the new request');
  await approve(next.id);

  // Later rules, which ask for the same: what it signed still counts.
  await c.rules(onDevice(rule(['owner'], '50')));
  await c.post(sale);
  t.ok(await c.posted(sale));

  // Rules that no passkey is asked by, and one signed all the same.
  await c.rules(rule(['owner'], null));
  const free = await c.sale(200);
  await approve(await c.ask(free));
  await c.post(free);
  t.ok(await c.posted(free));
});

withCompany('360: only one kept on one device', async (t, c) => {
  const { start, finish, approve, owner, phone } = await setUp(
    c,
    onDevice(rule(['owner'], null), true)
  );
  const sale = await c.sale(200);
  const id = await c.ask(sale);
  t.equal(
    await told(async () =>
      finish(await start(id), owner, phone, { flags: SYNCED })
    ),
    'PASSKEY_REQUIRED NOT_DEVICE_BOUND'
  );
  await approve(id);
  await c.post(sale);
  t.ok(await c.posted(sale));
});

withCompany('360: a named approver’s passkey', async (t, c) => {
  const { withPasskey, approve, owner, phone, columns } = await setUp(
    c,
    onDevice(rule([c.lan], null))
  );
  const lan = await withPasskey(c.lan, 'Lan');
  const minh = await withPasskey(c.minh, 'Minh');
  const sale = await c.sale(200);
  const id = await c.ask(sale);
  t.equal(await told(() => approve(id)), 'RULE_NOT_MET', 'not the owner');
  t.equal(
    await told(() => approve(id, minh.person, minh.device)),
    'RULE_NOT_MET',
    'nor somebody else'
  );
  t.equal(
    await told(() => approve(id, lan.person, minh.device)),
    'CONFLICT NOT_USABLE',
    'nor with another person’s passkey'
  );
  t.equal(await told(() => c.decide(id, c.lan)), 'PASSKEY_REQUIRED NO_PASSKEY');
  await approve(id, lan.person, lan.device);
  t.equal((await columns(id))[0].approverCredential, c.lan);
  await c.post(sale);
  t.ok(await c.posted(sale));

  // Decided, then revoked: it was theirs. Revoked, and no longer.
  const [one, two] = [await c.sale(200), await c.sale(200)];
  const [idOne, idTwo] = [await c.ask(one), await c.ask(two)];
  await approve(idOne, lan.person, lan.device);
  is(
    await owner.sign(
      await owner.start({
        kind: 'revoke',
        by: await owner.name(phone),
        revoked: await owner.name(lan.device),
      }),
      phone
    ),
    'done'
  );
  await c.post(one);
  t.ok(await c.posted(one));
  t.equal(
    await told(() => approve(idTwo, lan.person, lan.device)),
    'CONFLICT NOT_USABLE'
  );
});

withCompany('360: a batch', async (t, c) => {
  const { approve, columns, start } = await setUp(c);
  const sales = [await c.sale(50), await c.sale(200), await c.sale(60)];
  const { id } = await c.askAll(...sales);
  t.equal(await told(() => c.decideAll(id)), 'PASSKEY_REQUIRED NO_PASSKEY');
  await approve(id);
  const batch = (await getBatch(c.fyo, id))!;
  const statement = JSON.parse(batch.passkeyStatement!);
  t.deepEqual(
    [statement.action, statement.batchHash, 'posting' in statement],
    ['submit', batch.batchHash, false]
  );
  const [row] = await columns(id);
  for (const [edit, said] of [
    [{ passkeyAssertion: '{}' }, 'PASSKEY_REQUIRED OTHER_STATEMENT'],
    [{ passkeyStatement: '{}' }, 'APPROVAL_INVALID'],
  ] as const) {
    await columns(id).update(edit);
    t.equal(await told(() => c.post(sales[1])), said);
    await columns(id).update(row);
  }
  for (const sale of sales) await c.post(sale);
  t.ok(await c.posted(sales[1]));

  // One of three has no posting: the hash would say "none" for it.
  const more = [await c.sale(201), await c.sale(202), await c.sale(203)];
  const next = await c.askAll(...more);
  for (const empty of [null, '']) {
    await c
      .knex('AgentApprovalBatchItem')
      .where({ batch: next.id, position: 2 })
      .update({ posting: empty });
    t.equal(
      await told(() => start(next.id)),
      'PASSKEY_REQUIRED NO_STORED_POSTING'
    );
  }
});

withCompany(
  '360: a cancel stores no posting, a submit has to',
  async (t, c) => {
    const { approve, start, columns } = await setUp(
      c,
      onDevice(rule(['owner'], null, CANCEL))
    );
    const sale = await c.sale(200);
    await c.decide(await c.ask(sale));
    await c.post(sale);
    const cancel = await c.ask(sale, 'SalesInvoice', { action: 'cancel' });
    t.equal(await told(() => c.decide(cancel)), 'PASSKEY_REQUIRED NO_PASSKEY');
    const done = (await approve(cancel)) as any;
    const { action, posting } = JSON.parse(done.passkeyStatement);
    t.deepEqual([action, posting], ['cancel', 'none']);
    await c.tool('cancel_document', { schemaName: 'SalesInvoice', name: sale });
    const [row] = await c.knex('SalesInvoice').where({ name: sale });
    t.ok(row.cancelled);

    await c.rules(onDevice(rule(['owner'], null)));
    const old = await c.ask(await c.sale(200));
    await columns(old).update({ posting: null });
    t.equal(await told(() => start(old)), 'PASSKEY_REQUIRED NO_STORED_POSTING');
    t.equal(
      await told(() => c.decide(old)),
      'PASSKEY_REQUIRED NO_STORED_POSTING'
    );
  }
);

withCompany('360: with a damaged record of the passkeys', async (t, c) => {
  const { approve, start, owner, phone } = await setUp(c);
  const laptop = await owner.another(phone);
  const [sale, free, waits] = [
    await c.sale(200),
    await c.sale(20),
    await c.sale(200),
  ];
  await approve(await c.ask(sale));
  const waiting = await c.ask(waits);
  const row = () => c.knex('ApproverPasskey').where({ deviceName: 'Phone' });
  const [good] = await row();
  await row().update({ addProof: '{' });
  t.equal(await told(() => c.post(sale)), 'PASSKEY_REQUIRED PASSKEYS_DAMAGED');
  t.match(await told(() => start(waiting, owner, laptop)), /^CONFLICT /);
  await c.decide(await c.ask(free));
  await c.post(free);
  t.ok(await c.posted(free), 'what no rule covers goes on');
  await c.decide(waiting, 'owner', 'reject');
  t.equal((await getApproval(c.fyo, waiting))!.status, 'rejected');
  await row().update({ addProof: good.addProof });
  await c.post(sale);
  t.ok(await c.posted(sale), 'the row back, and it counts again');
});

withCompany('360: rules that ask for one are a trace', async (t, c) => {
  await c.rules(rule(['owner'], null));
  t.deepEqual(await passkeyTraces(c.fyo), []);
  await c.rules(onDevice(rule(['owner'], null)));
  const traces = await passkeyTraces(c.fyo);
  t.deepEqual(
    traces.map((x) => x.schemaName),
    ['ApprovalRuleSet'],
    'that one alone, though no passkey is left'
  );
});
