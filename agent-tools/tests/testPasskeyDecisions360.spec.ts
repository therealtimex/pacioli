/**
 * Issue 360, part 4: rules that ask for a passkey, decisions that a passkey
 * signed on the approver's own device, and the posting gate that checks them.
 * All names and figures are made up (shared rule 9).
 */
/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-explicit-any */
import { randomBytes } from 'crypto';
import { MIN_APP_VERSION, RUNNING } from 'backend/database/neededVersion';
import test from 'tape';
import { Version } from 'utils/version';
import { passkeyMode } from '../approvalRules';
import { PASSKEYS_NEED, RATES_NEED } from '../needVersion';
import { savedRules, parseRules } from '../approvalRuleShape';
import { describeApproval, getApproval, signatureValid } from '../approvals';
import { postUiBatch } from '../approverPost';
import { getBatch } from '../batches';
import { listMovedInvoices, putLinesBack } from '../linesPutBack';
import { notesNow } from '../notesShown';
import { finishDecision, startDecision } from '../passkeyDecisions';
import { challengeFor } from '../passkeyCheck';
import { NO_PASSKEY_COLUMNS, passkeyOfDecision } from '../passkeyDecision';
import { STATEMENT_MS } from '../passkeyStatements';
import { passkeyTraces, readPasskeys } from '../passkeys';
import { whatWasApproved } from '../ruleJudgement';
import { canonical } from '../store';
import { Device, PRESENT, VERIFIED } from './passkeyDevice360';
import { is, Person } from './passkeyPerson360';
import { sealed, signer } from './passkeyRules360';
import { closeSession, openSession, recordSale } from '../till/tillWrites';
import {
  DAY,
  refusal,
  rule,
  TOKEN,
  told,
  withCompany,
} from './rulesCompany359';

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
  const { save } = signer(c, phone);
  await save(rules.length ? rules : [onDevice(rule(['owner', c.lan], '100'))]);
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
    finishDecision(person.here, asked.ceremony, {
      ...device.sign({
        challenge: Buffer.from(asked.options.challenge, 'base64url'),
        signCount: person.counts.get(device) ?? 0,
        ...more,
      }),
      sentToo: 'not kept',
    });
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
  /** Rules, saved with the owner's passkey. */
  const rulesAre = (...list: object[]) => save(list);
  return {
    owner,
    phone,
    start,
    finish,
    approve,
    withPasskey,
    columns,
    rulesAre,
  };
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

withCompany('360: money that a journal entry pays', async (t, c) => {
  // Issue 375: a rule on payments counts it, and so asks for the passkey.
  const pays = [
    { schemaName: 'Payment', action: 'submit', paymentType: 'pay' },
  ];
  const { approve, owner } = await setUp(
    c,
    onDevice({ ...rule(['owner'], '1000'), kinds: pays, together: 7 })
  );
  const payable = await c.leaf({ accountType: 'Payable' });
  const cash = await c.leaf({ accountType: 'Cash' });
  const entry = (sum: number) =>
    c.draftEntry([
      [payable, sum, 0, 'Seller'],
      [cash, 0, sum],
    ]);
  const large = await entry(3000);
  const { approval } = await c.request(large, 'JournalEntry');
  t.deepEqual(
    approval.rulesApply.map((r: any) => [r.rule, r.passkey]),
    [['R1', true]]
  );
  t.equal(
    await told(() => c.decide(approval.id)),
    'PASSKEY_REQUIRED NO_PASSKEY'
  );
  await approve(approval.id, owner);
  await c.post(large, 'JournalEntry');
  t.ok(await c.posted(large, 'JournalEntry'), 'with the passkey it posts');

  // Two below the limit, of one supplier: the second goes above it.
  const paid = await c.payment('Pay', 600);
  const then = await entry(600);
  await c.ask(paid, 'Payment');
  const second = await c.request(then, 'JournalEntry');
  t.ok(second.approval.rulesApply?.[0]?.together, 'added up with the others');
  t.equal(
    await told(() => c.decide(second.approval.id)),
    'PASSKEY_REQUIRED NO_PASSKEY'
  );
  await approve(second.approval.id, owner);
  await c.post(then, 'JournalEntry');
  t.ok(await c.posted(then, 'JournalEntry'));
});

withCompany('360: each rule says what it counted itself', async (t, c) => {
  const post = (schemaName: string, more = {}) => ({
    schemaName,
    action: 'submit',
    ...more,
  });
  await setUp(
    c,
    onDevice({
      ...rule(['owner'], '1000'),
      kinds: [post('Payment', { paymentType: 'pay' })],
    }),
    onDevice({ ...rule(['owner'], '1000'), kinds: [post('JournalEntry')] })
  );
  const [payable, cash] = [
    await c.leaf({ accountType: 'Payable' }),
    await c.leaf({ accountType: 'Cash' }),
  ];
  // 3,000 leaves the cash; the other 2,000 only moves between two suppliers.
  const entry = await c.draftEntry([
    [payable, 3000, 0, 'Seller'],
    [cash, 0, 3000],
    [payable, 2000, 0, 'Seller'],
    [payable, 0, 2000, 'Seller'],
  ]);
  const { approval } = await c.request(entry, 'JournalEntry');
  t.deepEqual(
    approval.rulesApply.map((r: any) => [
      r.rule,
      r.passkey,
      Number(r.counted?.amount ?? 0),
    ]),
    [
      ['R1', true, 3000],
      ['R2', true, 0],
    ],
    'the payment rule its own amount; the other the document’s, said above'
  );
  t.equal(Number(approval.counted.amount), 5000);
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
  t.deepEqual(Object.keys(JSON.parse(record.passkeyAssertion!)), [
    'credentialId',
    'authenticatorData',
    'clientDataJSON',
    'signature',
  ]);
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

  // Only what is checked is kept, and nothing without end.
  for (const answer of [
    null,
    {},
    { ...phone.sign({ challenge: Buffer.alloc(64) }), signature: 7 },
    {
      ...phone.sign({ challenge: Buffer.alloc(64) }),
      clientDataJSON: 'x'.repeat(8193),
    },
  ])
    t.equal(
      await told(async () =>
        finishDecision(owner.here, (await start(idB)).ceremony, answer)
      ),
      'CONFLICT OTHER_STATEMENT'
    );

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

withCompany('360: a passkey signed all of its decision', async (t, c) => {
  const { approve, phone, withPasskey } = await setUp(c);
  const lan = await withPasskey(c.lan, 'Lan');
  const id = await c.ask(await c.sale(200));
  await approve(id);
  const chain = await readPasskeys(c.fyo);
  const d = (await getApproval(c.fyo, id))!;
  const what = await whatWasApproved(c.fyo, d);
  const says = (edit: object, other: object = {}) => {
    const r = passkeyOfDecision(chain, { ...d, ...edit }, {
      ...what,
      ...other,
    } as typeof what);
    return r.ok ? `ok, device-bound ${String(r.deviceBound)}` : r.why;
  };
  t.equal(says({}), 'ok, device-bound true');
  const ago = (ms: number) =>
    new Date(Date.parse(d.decidedAt!) + ms).toISOString();
  const other = 'f'.repeat(64);
  const edits: [string, object, object?][] = [
    ['another approval', { id: 'APR-0099' }],
    ['another reason', { decisionReason: 'not checked' }],
    ['no reason', { decisionReason: null }],
    ['another version of the rules', { rulesVersion: 7 }],
    ['other rules', { rulesHash: other }],
    ['no rules', { rulesVersion: null, rulesHash: null }],
    ['another person', { approverCredential: c.lan }],
    ['another passkey', { passkey: lan.device.key.credentialId }],
    ['another content', {}, { contentHash: other }],
    ['another posting', {}, { postingHash: other }],
    ['another action', {}, { action: 'cancel' }],
    ['decided long after', { decidedAt: ago(3_600_000) }],
    ['spaces in it', { passkeyStatement: `${d.passkeyStatement!} ` }],
    ['no JSON', { passkeyStatement: '{' }],
    ['not signed', { passkeyAssertion: 'null' }],
  ];
  for (const [name, edit, more] of edits)
    t.equal(says(edit, more), 'OTHER_STATEMENT', name);
  t.equal(says({ decidedAt: null }), 'NO_PASSKEY');
  t.equal(says({}, { postingHash: null }), 'NO_STORED_POSTING');

  // Signed for just this, but by a passkey that isn't that person's.
  const signedBy = (device: Device, edit: object) => {
    const statement = { ...JSON.parse(d.passkeyStatement!), ...edit };
    const challenge = challengeFor(randomBytes(32), statement);
    return says({
      approverCredential:
        statement.approverCredential === 'owner'
          ? null
          : statement.approverCredential,
      passkey: statement.passkey,
      passkeyStatement: canonical(statement),
      passkeyAssertion: JSON.stringify(device.sign({ challenge })),
    });
  };
  const byLan = {
    approverCredential: c.lan,
    passkey: lan.device.key.credentialId,
  };
  t.equal(signedBy(phone, {}), 'ok, device-bound true');
  t.equal(signedBy(lan.device, byLan), 'ok, device-bound true');
  t.equal(signedBy(phone, byLan), 'OTHER_STATEMENT', 'another device');
  t.equal(
    signedBy(phone, { approverCredential: c.lan }),
    'NOT_USABLE',
    "the owner's passkey in Lan's name"
  );
  t.equal(signedBy(phone, { chain: 'other' }), 'NOT_USABLE');
  t.equal(signedBy(phone, { rpId: 'other.example' }), 'NOT_USABLE');
  // Another act about the same approval, content, posting and rules.
  for (const act of [
    { decision: 'withdraw' },
    { decision: 'reject' },
    { v: 'passkey-withdrawal-1' },
    { v: 'passkey-change-1' },
    { action: 'confirm' },
  ])
    t.equal(signedBy(phone, act), 'OTHER_STATEMENT', JSON.stringify(act));
  for (const [name, from, to] of [
    ['signed at another time', -9e6, -9e6 + STATEMENT_MS],
    ['open for longer', -STATEMENT_MS, STATEMENT_MS],
  ] as const)
    t.equal(
      signedBy(phone, { issuedAt: ago(from), expiresAt: ago(to) }),
      'OTHER_STATEMENT',
      name
    );
});

withCompany('360: what changed while the person signs', async (t, c) => {
  const { start, finish, owner, phone, columns, rulesAre } = await setUp(c);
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
  await rulesAre(onDevice(rule(['owner'], '50')));
  t.equal(await told(() => finish(asked)), 'PASSKEY_REQUIRED OTHER_STATEMENT');
  asked = await start(id);
  await rulesAre(rule(['owner'], '50'));
  t.equal(
    await told(() => finish(asked)),
    'CONFLICT CHANGED_MEANWHILE',
    'also where they ask for no passkey any more'
  );
  await rulesAre(onDevice(rule(['owner'], '50')));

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

withCompany(
  'small75: the notes changed while the person signs',
  async (t, c) => {
    const { owner, phone, start, columns } = await setUp(c);
    const id = await c.ask(await c.sale(200));
    const by = await owner.name(phone);
    const shown = (mark: any) => ({ mark, page: true });
    const now = shown(await notesNow(c.fyo, id));
    const other = shown({ own: '0123456789abcdef' });
    for (const [notes, code] of [
      [shown(undefined), 'CONFLICT NOTES_NOT_SHOWN'],
      [other, 'CONFLICT NOTES_CHANGED'],
    ] as const)
      t.equal(
        await told(() =>
          startDecision(owner.here, { id, by, reason: 'checked', notes })
        ),
        code,
        'before the device is asked'
      );

    const uses = async () =>
      canonical([
        await c.knex('ApproverPasskey').select('*').orderBy('name'),
        await c.knex('PasskeyChallenge').select('*').orderBy('name'),
      ]);
    const asked = await start(id);
    const signature = phone.sign({
      challenge: Buffer.from(asked.options.challenge, 'base64url'),
      signCount: owner.counts.get(phone) ?? 0,
    });
    const send = (notes: any) =>
      told(() =>
        finishDecision(owner.here, asked.ceremony, signature, null, notes)
      );
    const before = await uses();
    t.equal(await send(other), 'CONFLICT NOTES_CHANGED');
    t.equal((await getApproval(c.fyo, id))!.status, 'pending');
    t.equal(await uses(), before, 'its count was not spent');
    t.match(
      await send(now),
      /CEREMONY_ENDED/,
      'the same signature doesn’t go through with the newer mark'
    );
    t.equal((await columns(id))[0].passkey, null);

    const again = await start(id);
    await finishDecision(
      owner.here,
      again.ceremony,
      phone.sign({
        challenge: Buffer.from(again.options.challenge, 'base64url'),
        signCount: owner.counts.get(phone) ?? 0,
      }),
      null,
      now
    );
    t.equal((await getApproval(c.fyo, id))!.status, 'approved', 'signed again');
  }
);

withCompany('360: a decision from before the rule asked', async (t, c) => {
  const { approve, rulesAre } = await setUp(c, rule(['owner'], null));
  const sale = await c.sale(200);
  const id = await c.ask(sale);
  await c.decide(id);
  await rulesAre(onDevice(rule(['owner'], null)));
  const origin = 'https://approve.example.test';
  await c.fyo.db.update('AccountingSettings', { approvalOrigin: origin });
  await c.fyo.singles.AccountingSettings!.load();
  const e = await refusal(() => c.post(sale));
  t.deepEqual(
    [e.code, e.details.reason, e.details.requestAgain, e.details.approveOn],
    ['PASSKEY_REQUIRED', 'NO_PASSKEY', true, origin]
  );
  t.ok(
    e.message.endsWith(
      `Request a new approval: it is approved on the approver's own device, at ${origin}.`
    )
  );
  const next = (await c.request(sale)).approval;
  const byKey = await refusal(() => c.decide(next.id));
  t.equal(byKey.details.approveOn, origin);
  t.ok(byKey.message.includes(`own device, at ${origin}. Nothing was`));
  t.notEqual(next.id, id, 'it doesn’t stand for the new request');
  await approve(next.id);

  // Later rules, which ask for the same: what it signed still counts.
  await rulesAre(onDevice(rule(['owner'], '50')));
  await c.post(sale);
  t.ok(await c.posted(sale));

  // Rules that no passkey is asked by, and one signed all the same.
  await rulesAre(rule(['owner'], null));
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
  const {
    withPasskey,
    approve,
    start,
    finish,
    owner,
    phone,
    columns,
    rulesAre,
  } = await setUp(c, onDevice(rule([c.lan], null)));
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

  // Decided, and then the passkey is revoked.
  const [one, two] = [await c.sale(200), await c.sale(200)];
  const [idOne, idTwo] = [await c.ask(one), await c.ask(two)];
  await approve(idOne, lan.person, lan.device);
  const askedOf = await start(idTwo, lan.person, lan.device);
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
  t.equal(
    await told(() => c.post(one)),
    'PASSKEY_REQUIRED REVOKED_SINCE',
    'what it approved and nobody posted is asked for again'
  );
  t.match((await c.view(idOne)).rulesNotMet, /the passkey was revoked since/);
  t.equal(
    (await c.view(id)).rulesNotMet,
    undefined,
    'what was posted before stays as it is'
  );
  t.equal(
    await told(() => approve(idTwo, lan.person, lan.device)),
    'CONFLICT NOT_USABLE'
  );
  t.equal(
    await told(() => finish(askedOf, lan.person, lan.device)),
    'CONFLICT NOT_USABLE',
    'asked before the revoke, signed after it'
  );

  // Their sign-in ends while the device asks them.
  await rulesAre(onDevice(rule([c.minh], null)));
  const asked = await start(idTwo, minh.person, minh.device);
  await c
    .knex('ApproverCredential')
    .where({ name: c.minh })
    .update({ revokedAt: new Date() });
  t.equal(
    await told(() => finish(asked, minh.person, minh.device)),
    'CONFLICT SIGN_IN_ENDED'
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
    const { approve, start, columns, rulesAre } = await setUp(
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

    await rulesAre(onDevice(rule(['owner'], null)));
    const old = await c.ask(await c.sale(200));
    await columns(old).update({ posting: null });
    t.equal(await told(() => start(old)), 'PASSKEY_REQUIRED NO_STORED_POSTING');
    t.equal(
      await told(() => c.decide(old)),
      'PASSKEY_REQUIRED NO_STORED_POSTING'
    );
  }
);

withCompany(
  '360: a cancel that was rejected, asked for again and approved on the device',
  async (t, c) => {
    // Issue 328: a rejection needs no passkey, and the last decision counts.
    const { approve, start, finish } = await setUp(
      c,
      onDevice(rule(['owner'], null, CANCEL))
    );
    const sale = await c.sale(200);
    await c.decide(await c.ask(sale));
    await c.post(sale);
    const undo = () =>
      c.tool('cancel_document', { schemaName: 'SalesInvoice', name: sale });
    const asked = { action: 'cancel', reason: 'It was sent twice' };
    const first = await c.ask(sale, 'SalesInvoice', asked);
    const signing = await start(first);
    await c.decide(first, 'owner', 'reject');
    t.equal(
      await told(() => finish(signing)),
      'CONFLICT ALREADY_DECIDED',
      'rejected while the device was signing'
    );
    t.equal(await told(() => approve(first)), 'CONFLICT NOT_PENDING');

    const again = await c.ask(sale, 'SalesInvoice', {
      ...asked,
      ...{ rejected: first, reason: 'The customer confirmed it in writing' },
    });
    const shown = (await describeApproval(
      c.fyo,
      (await getApproval(c.fyo, again))!
    )) as any;
    t.deepEqual(
      [shown.rejectedBefore?.count, shown.rejectedBefore?.last[0].id],
      [1, first],
      'the person sees what was rejected'
    );
    t.equal(await told(() => c.decide(again)), 'PASSKEY_REQUIRED NO_PASSKEY');

    // The clock was fast when it was rejected: an approval now would be older.
    const [was] = await c.knex('AgentApproval').where({ name: first });
    const later = new Date(Date.now() + 3_600_000).toISOString();
    await c
      .knex('AgentApproval')
      .where({ name: first })
      .update({ decidedAt: later });
    t.equal(
      await told(() => approve(again)),
      'BUSINESS_RULE_VIOLATION REJECTED_LATER',
      'refused with a passkey too'
    );
    t.equal((await getApproval(c.fyo, again))!.status, 'pending');
    await c
      .knex('AgentApproval')
      .where({ name: first })
      .update({ decidedAt: was.decidedAt });

    const done = (await approve(again)) as any;
    t.equal(done.status, 'approved', 'and the same device signs again');
    await undo();
    const [row] = await c.knex('SalesInvoice').where({ name: sale });
    t.ok(row.cancelled);
  }
);

withCompany('360: a purchase order’s confirm', async (t, c) => {
  const { approve } = await setUp(
    c,
    onDevice(
      rule(['owner'], '500', { schemaName: 'PurchaseOrder', action: 'confirm' })
    )
  );
  const { name: order } = await c.tool('create_draft_purchase_order', {
    party: 'Seller',
    date: DAY,
    items: [{ item: 'Service', quantity: 1, rate: '501.00', tax: null }],
  });
  const confirm = () => c.tool('confirm_order', { order });
  const id = await c.ask(order, 'PurchaseOrder', { action: 'confirm' });
  t.equal(await told(() => c.decide(id)), 'PASSKEY_REQUIRED NO_PASSKEY');
  t.notEqual(await told(confirm), 'accepted');
  const done = (await approve(id)) as any;
  const { action, posting } = JSON.parse(done.passkeyStatement);
  t.deepEqual([action, posting], ['confirm', 'none']);
  const at = c.knex('AgentApproval').where({ name: id });
  await at.clone().update({ passkeyAssertion: '{}' });
  const e = await refusal(confirm);
  t.deepEqual(
    [e.code, e.details.reason, e.details.field, e.details.requestAgain],
    ['PASSKEY_REQUIRED', 'OTHER_STATEMENT', 'order', true]
  );
  t.match(e.message, /the passkey's signature isn't for this/);
  await at.clone().update({ passkeyAssertion: done.passkeyAssertion });
  await confirm();
  t.pass('confirmed');
});

withCompany('360: a till session', async (t, c) => {
  const item = await c.fyo.doc.getDoc('Item', 'Service');
  await item.setAndSync('rate', c.fyo.pesa(100));
  const [{ name: location }] = await c.knex('Location').select('name');
  const till = 'Main till';
  await c.tool('set_till_settings', { till, customer: 'Buyer', location });
  const { approve } = await setUp(c);
  let seq = 0;
  const key = () => ({ idempotencyKey: `till-passkey-360-${++seq}-abcdefgh` });
  const cash = (count: number) => [{ denomination: '100', count }];
  const { session } = (await openSession(c.fyo, {
    ...key(),
    till,
    openedBy: 'Dee',
    openingCount: cash(1),
  })) as any;
  const id = String(session.name ?? session.id ?? session);
  const { sale } = (await recordSale(c.fyo, id, {
    ...key(),
    draftedBy: 'Dee',
    customer: 'Buyer',
    lines: [{ item: 'Service', quantity: 2 }],
    payments: [{ method: 'Cash', amount: '200' }],
  })) as any;
  const { batch } = (await closeSession(c.fyo, id, {
    ...key(),
    closingCount: cash(3),
    cashOut: null,
    closedBy: 'Dee',
    expectedDifference: '0',
  })) as any;
  t.equal(
    await told(() => c.decideAll(batch.id)),
    'PASSKEY_REQUIRED NO_PASSKEY'
  );
  await approve(batch.id);
  const { result } = (await postUiBatch(c.fyo, batch.id, 'Dee')) as any;
  t.ok(result.complete, `posted ${JSON.stringify(result.stoppedAt ?? '')}`);
  t.ok(await c.posted(sale.invoice));
});

withCompany('360: lines put back to what a passkey approved', async (t, c) => {
  // Issue 384: only what was really approved is written back.
  const { approve, withPasskey, columns, rulesAre, owner, phone } = await setUp(
    c
  );
  const lan = await withPasskey(c.lan, 'Lan');
  await rulesAre(onDevice(rule(['owner', c.lan], '100')));
  const move = (sale: string) =>
    c.knex('SalesInvoiceItem').where({ parent: sale }).update({ rate: '55' });
  const why = async (sale: string) =>
    (await listMovedInvoices(c.fyo)).find(({ name }) => name === sale)?.why;
  const back = async (...sales: string[]) =>
    (
      await putLinesBack(c.fyo, {
        invoices: sales.map((name) => ({ schemaName: 'SalesInvoice', name })),
        reason: 'synthetic',
        approverId: 'human-1',
        approverKind: 'human',
      })
    ).map((r) => r.why);
  const [single, plain, ...both] = [
    await c.sale(200),
    await c.sale(50),
    await c.sale(210),
    await c.sale(220),
  ];
  const id = await c.ask(single);
  await approve(id, lan.person, lan.device);
  await c.decide(await c.ask(plain));
  const batch = (await c.askAll(...both)).id as string;
  await approve(batch);
  for (const sale of [single, plain, ...both]) {
    await c.post(sale);
    await move(sale);
  }

  for (const [of, sale] of [
    [id, single],
    [batch, both[0]],
  ]) {
    const [row] = await columns(of);
    t.equal(await why(sale), null, 'as it was approved');
    for (const edit of [
      { passkeyAssertion: '{}' },
      { passkeyAssertion: null },
      { passkeyStatement: '{}' },
      { passkey: null, passkeyStatement: null, passkeyAssertion: null },
    ]) {
      await columns(of).update(edit);
      t.equal(await why(sale), 'notGenuine', JSON.stringify(edit));
      t.deepEqual(await back(sale), ['notGenuine'], 'and nothing is written');
      await columns(of).update(row);
    }
  }
  t.equal(await why(plain), null, 'one that needed no passkey');

  for (const { name, addProof } of await c.knex('ApproverPasskey')) {
    const row = () => c.knex('ApproverPasskey').where({ name });
    await row().update({ addProof: '{}' });
    t.equal(await why(single), 'passkeysDamaged', `${name}: it can’t be told`);
    t.deepEqual(await back(single), ['passkeysDamaged']);
    await row().update({ addProof });
  }

  const setting = () =>
    c.knex('SingleValue').where({ fieldname: 'passkeyChainId' });
  const [{ value }] = await setting();
  await setting().update({ value: 'another chain' });
  t.equal(await why(single), 'passkeysDamaged', 'the settings name another');
  await setting().update({ value });
  t.equal(await why(single), null);

  // What is posted stays: the passkey held when it was decided.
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
  t.deepEqual(await back(single), [null], 'Lan’s passkey was revoked since');
  // Approved with the same passkey as `both`, and not posted yet.
  const waits = await c.sale(230);
  const early = await c.ask(waits);
  await approve(early);
  const by = await owner.name(phone);
  const shown = await owner.start({ kind: 'chain', by, deviceName: 'New' });
  const fresh = new Device();
  const one = await owner.make(await owner.type(shown), fresh);
  is(await owner.sign(await owner.sign(one, phone), fresh), 'done');
  t.deepEqual(
    await back(plain, ...both),
    [null, null, null],
    'and the owner has started their passkeys anew'
  );
  // Never for what is still to post: a lost device may have approved it.
  t.equal(await told(() => c.post(waits)), 'PASSKEY_REQUIRED NOT_USABLE');
  t.notOk(await c.posted(waits), 'approved before that, it is asked for again');
  const again = await c.ask(waits);
  t.notEqual(again, early);
  await approve(again, owner, fresh);
  await c.post(waits);
  t.ok(await c.posted(waits), 'and posts with the new passkey');
  t.deepEqual(await listMovedInvoices(c.fyo), []);
  const rates = await c.knex('SalesInvoiceItem').select('rate');
  t.deepEqual(
    rates.map(({ rate }: any) => Number(rate)).sort(),
    [200, 210, 220, 230, 50]
  );
});

withCompany('360: with a damaged record of the passkeys', async (t, c) => {
  const { approve, start, owner, phone } = await setUp(c);
  // The rules themselves are signed with a passkey: nothing posts at all.
  const small = await c.sale(5);
  const forSmall = await c.ask(small);
  await c.decide(forSmall);
  const proof = await c.knex('ApproverPasskey');
  await c.knex('ApproverPasskey').update({ addProof: '{}' });
  t.equal(
    await told(() => c.post(small)),
    'APPROVAL_RULES_UNVERIFIED passkeys_damaged'
  );
  await c.knex('ApproverPasskey').update({ addProof: proof[0].addProof });
  await c.post(small);
  t.ok(await c.posted(small), 'put right, it posts');

  // Should they ever hold without one, what they cover still needs it: here
  // the first passkey itself names them, as if they were from before it.
  const [version] = await c.knex('ApprovalRuleSet');
  const { row: bare, hash } = sealed({ ...version, ...NO_PASSKEY_COLUMNS });
  await c.knex('ApprovalRuleSet').update(bare);
  const { statement } = JSON.parse(proof[0].addProof);
  statement.rules = { version: bare.version, hash };
  const challenge = challengeFor(randomBytes(32), statement);
  await c.knex('ApproverPasskey').update({
    addProof: JSON.stringify({
      statement,
      assertion: phone.sign({ challenge }),
    }),
  });
  await c
    .knex('ApproverAction')
    .update({ rulesVersion: null, rulesHash: null });
  await c.knex('AgentApproval').where({ name: forSmall }).delete();
  const laptop = await owner.another(phone);
  // What was let in with the laptop's needs the laptop's row.
  await owner.another(laptop, 'Tablet');
  const [sale, free, waits] = [
    await c.sale(200),
    await c.sale(20),
    await c.sale(200),
  ];
  const approved = await c.ask(sale);
  await approve(approved);
  const waiting = await c.ask(waits);
  // Not the first one: the rules hold only for as long as that can be read.
  const row = () => c.knex('ApproverPasskey').where({ deviceName: 'Laptop' });
  const [good] = await row();
  await row().update({ addProof: '{' });
  const e = await refusal(() => c.post(sale));
  t.deepEqual(
    [e.code, e.details.reason, e.details.requestAgain],
    ['PASSKEY_REQUIRED', 'PASSKEYS_DAMAGED', false]
  );
  t.match(e.message, /Don't request it again: tell the owner\.$/);
  t.notOk(/Request a new approval/.test(e.message), 'nobody could give it');
  const read = await c.view(approved);
  t.deepEqual(
    [read.rulesNotMet, read.rulesNotMetCode, read.rulesNotMetReason],
    [e.message, e.code, 'PASSKEYS_DAMAGED'],
    'and reading it says the same'
  );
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

withCompany('360: which Pacioli the file needs', async (t, c) => {
  const at = () =>
    c
      .knex('SingleValue')
      .where({ parent: 'SystemSettings', fieldname: MIN_APP_VERSION });
  const needs = async () => (await at())[0]?.value;
  const expected = (v: string) => (Version.gt(v, RUNNING) ? RUNNING : v);
  await c.rules(rule(['owner'], null));
  // Issue 378: any rules need the release that counts at the books' rate.
  t.equal(await needs(), expected(RATES_NEED));
  // As if the first passkey hadn't raised it already.
  const { rulesAre } = await setUp(c);
  await at().update({ value: '0.4.1' });
  await rulesAre(onDevice(rule(['owner'], null)));
  t.notOk(
    Version.gt(expected(PASSKEYS_NEED), String(await needs())),
    'one that knows passkeys'
  );
});

withCompany('360: rules that ask for one are a trace', async (t, c) => {
  await c.rules(rule(['owner'], null));
  t.deepEqual(await passkeyTraces(c.fyo), []);
  t.equal(await passkeyMode(c.fyo), false);
  await setUp(c);
  await c.knex('ApproverPasskey').delete();
  await c.knex('ApproverAction').where('action', 'like', 'passkey%').delete();
  await c
    .knex('SingleValue')
    .whereIn('fieldname', ['passkeyChainId', 'recoveryPublicKey'])
    .delete();
  await c.knex('ApprovalRuleSet').update({
    passkey: null,
    passkeyStatement: null,
    passkeyAssertion: null,
  });
  const traces = await passkeyTraces(c.fyo);
  t.deepEqual(
    traces.map((x) => x.schemaName),
    ['ApprovalRuleSet'],
    'that one alone, though no passkey is left'
  );
  t.equal(await passkeyMode(c.fyo), true, 'and the owner’s key opens nothing');
});
