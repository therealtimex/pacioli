/**
 * Issue 359, part 1: where the approval rules are kept, how they are signed,
 * and when they can be trusted (agent-tools/approvalRules.ts). Nothing asks
 * them yet.
 *
 * Whoever can write to the company file, but has no approver key, is played
 * here by raw SQL (`knex`): after each such change the rules are not
 * believed, a forged version is never offered as the owner's, and the
 * owner's confirmation works again afterwards.
 *
 * All names and figures are made up (shared rule 9).
 */
import { createHash, createHmac } from 'crypto';
import test from 'tape';
import { closeTestFyo, getTestFyo, setupTestFyo } from 'tests/helpers';
import { parseRules, savedRules } from '../approvalRuleShape';
import {
  APPROVAL_RULE_SET,
  approvalRules,
  MAX_RULES_VERSION,
  namedPeople,
  rulesHistory,
  RulesState,
  rulesToConfirm,
  saveApprovalRules,
  unverifiedRules,
} from '../approvalRules';
import { keyIdFor, rulesSigned, signatureValid } from '../approvals';
import { noteApproverKey } from '../approverKeyLog';
import { batchSignatureValid } from '../batches';
import {
  loadPersonCredentials,
  notePersonCredential,
  noteRevoked,
} from '../personCredential';
import { approvalsPostingGate } from '../postingGate';
import { approverActionVerifies } from '../selfApproval';
import { canonical } from '../store';
import {
  confirmRules,
  makeCredential,
  revokeCredential,
} from '../../server/credentials';
import { knexOf } from './dbFailures';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const KEY_A = 'approval-rules-approver-A-0123456789';
const KEY_B = 'approval-rules-approver-B-0123456789';
const KEY_C = 'approval-rules-approver-C-0123456789';
const saved = {
  approver: process.env.PACIOLI_APPROVER_TOKEN,
  agent: process.env.PACIOLI_AGENT_TOOL_TOKEN,
};
const useKey = (key: string) => (process.env.PACIOLI_APPROVER_TOKEN = key);
useKey(KEY_A);
process.env.PACIOLI_AGENT_TOOL_TOKEN = 'approval-rules-agent-0123456789abcd';

const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupTestFyo(fyo, __filename);

const TABLES = [
  'ApproverCredential',
  APPROVAL_RULE_SET,
  'ApproverAction',
  'AgentApproval',
  'AgentApprovalBatch',
];
let knex: Any;

/** Rule sets that differ, by their amount. */
const above = (amount: number) => [
  {
    kinds: [{ schemaName: 'Payment', action: 'submit', paymentType: 'pay' }],
    above: String(amount),
    approvers: ['owner'],
  },
];
const amountOf = (s: { rules: { above: string | null }[] }) =>
  s.rules[0]?.above ?? 'none';

/** Who may set the rules: the owner's key, as a Human. */
const owner = {
  approverId: 'Synthetic Owner',
  approverKind: 'human' as const,
  credential: 'owner',
};
const save = (amount: number) =>
  saveApprovalRules(fyo, {
    rules: above(amount),
    ...owner,
    reason: `above ${amount}`,
  });
const state = () => approvalRules(fyo);
type InForce = Extract<RulesState, { state: 'inForce' }>;
const unverified = async () => (await rulesToConfirm(fyo))!;
/** `why`, and what is offered: `5:50 checked`. */
const told = async () => {
  const s = await state();
  if (s.state === 'none') return 'none';
  if (s.state === 'inForce') return `in force ${s.version}:${amountOf(s)}`;
  const shown = await unverified();
  return `${shown.why}; ${shown.offered
    .map(
      (o) =>
        `${o.version}:${amountOf(o)}${o.checked ? ' checked' : ' not checked'}`
    )
    .join(', ')}`;
};
const confirm = async (choice?: Any) => {
  const s = await unverified();
  const { version, hash } = s.offered[0] ?? {};
  return confirmRules(fyo, {
    choice: choice ?? { version, hash },
    seen: s.seen,
    ...owner,
    reason: 'these are mine',
  });
};
const refusal = async (fn: () => Promise<unknown>): Promise<string> => {
  try {
    await fn();
  } catch (err) {
    return (err as Any).code ?? String(err);
  }
  return 'accepted';
};

/** The sign-ins made here, which Pacioli has in memory too. */
const made = new Set<string>();
/** Back to a company without rules. */
async function clean(key = KEY_A) {
  for (const id of made) noteRevoked(fyo, id, true);
  for (const table of TABLES) await knex(table).del();
  useKey(key);
}
async function history(...amounts: number[]) {
  await clean();
  for (const amount of amounts) await save(amount);
}
const rowsOf = async (version: number): Promise<Any[]> =>
  knex(APPROVAL_RULE_SET).where({ version });
const rowOf = async (version: number) => (await rowsOf(version))[0];

/** A backup of all four tables, and putting it back. */
const backup = async () =>
  Object.fromEntries(
    await Promise.all(TABLES.map(async (t) => [t, await knex(t).select()]))
  );
async function putBack(copy: Record<string, Any[]>) {
  for (const table of TABLES) {
    await knex(table).del();
    for (const row of copy[table]) await knex(table).insert(row);
  }
}

let forgeries = 0;
/** A looser version somebody without the key adds after version `on`. */
async function forge(on: number, change: Any = {}) {
  const like = await rowOf(on);
  await knex(APPROVAL_RULE_SET).insert({
    ...like,
    name: `RULES-FORGED-${++forgeries}`,
    version: on + 1,
    rules: like.rules.replace(/"above":"\d+"/, '"above":"999999"'),
    prevHash: createHash('sha256').update(`guess ${forgeries}`).digest('hex'),
    keyId: 'aaaaaaaaaaaaaaaa',
    signature: createHmac('sha256', 'not the key').update('x').digest('hex'),
    ...change,
  });
}
/** A decision that names a version, as a row in the file. */
const decision = (name: string, rulesVersion: unknown, rulesHash: unknown) =>
  knex('AgentApproval').insert({
    name,
    referenceType: 'JournalEntry',
    referenceName: 'JV-0001',
    status: 'approved',
    contentHash: '0'.repeat(64),
    snapshot: '{}',
    requestedBy: 'agent',
    requestReason: 'synthetic',
    decidedAt: '2026-12-01T00:00:00.000Z',
    signature: '0'.repeat(64),
    created: '2026-12-01T00:00:00.000Z',
    modified: '2026-12-01T00:00:00.000Z',
    createdBy: 'x',
    modifiedBy: 'x',
    rulesVersion,
    rulesHash,
  });

test('setup', async (t) => {
  knex = await knexOf(fyo);
  t.equal(await told(), 'none', 'a new company has no rules');
  t.end();
});

test('a company without rules: nothing is asked of it', async (t) => {
  await clean();
  await decision('APR-1', 0, null);
  await decision('APR-2', null, null);
  t.equal(await told(), 'none', 'decisions that name no version');
  delete process.env.PACIOLI_APPROVER_TOKEN;
  t.equal(await told(), 'none', 'without an approver key too');
  useKey(KEY_A);
  await noteApproverKey(fyo, KEY_A);
  useKey(KEY_B);
  await noteApproverKey(fyo, KEY_B);
  t.equal(await told(), 'none', 'the key replaced');
  t.equal((await rulesHistory(fyo)).length, 0, 'no history');
  t.deepEqual(rulesSigned({ rulesVersion: null, rulesHash: null }), {});
  t.deepEqual(rulesSigned({}), {}, 'a decision signs nothing more');
  t.end();
});

test('saved, changed, taken away', async (t) => {
  await clean();
  const first = await save(10);
  t.equal(await told(), 'in force 1:10');
  const s = (await state()) as InForce;
  t.equal(s.setBy, 'Synthetic Owner');
  t.deepEqual(
    s.rules,
    [
      {
        id: 'R1',
        kinds: [
          { schemaName: 'Payment', action: 'submit', paymentType: 'pay' },
        ],
        above: '10',
        approvers: ['owner'],
        together: 7,
      },
    ],
    'one form, with an id and the usual seven days'
  );
  const [action] = await knex('ApproverAction').where({
    name: first.actionId,
  });
  t.equal(action.action, 'set_approval_rules');
  t.equal(action.rulesHash, s.hash, 'the action names the version by its hash');
  t.ok(await approverActionVerifies(fyo, KEY_A, first.actionId!), 'signed');
  t.notOk(await approverActionVerifies(fyo, KEY_B, first.actionId!));
  t.deepEqual(await save(10), { changed: false, actionId: null }, 'the same');
  t.equal((await knex(APPROVAL_RULE_SET)).length, 1, 'writes nothing');
  await save(20);
  t.equal(await told(), 'in force 2:20');
  await saveApprovalRules(fyo, {
    rules: [],
    ...owner,
    reason: 'none any more',
  });
  t.equal(await told(), 'in force 3:none', 'no rules is a version too');
  t.deepEqual(
    (await rulesHistory(fyo)).map((h) => [h.version, h.standing]),
    [
      [3, 'checked'],
      [2, 'checked'],
      [1, 'checked'],
    ]
  );
  t.end();
});

test('a version is only ever added', async (t) => {
  await history(10);
  const { name } = await rowOf(1);
  const doc = await fyo.doc.getDoc(APPROVAL_RULE_SET, name);
  t.equal(
    await refusal(async () => {
      await doc.set('setBy', 'Somebody');
      await doc.sync();
    }),
    'CONTROL_RECORD_IMMUTABLE'
  );
  t.equal(
    await refusal(() => fyo.db.delete(APPROVAL_RULE_SET, name)),
    'CONTROL_RECORD_IMMUTABLE'
  );
  t.equal(await told(), 'in force 1:10');
  t.end();
});

test('what a rule can be', async (t) => {
  await clean();
  const pay = { schemaName: 'Payment', action: 'submit' };
  const rule = { kinds: [pay], approvers: ['owner'] };
  const wrong: [string, unknown][] = [
    ['not a list', {}],
    ['an unknown part', [{ ...rule, ofLater: true }]],
    ['no kinds', [{ ...rule, kinds: [] }]],
    ['no approvers', [{ ...rule, approvers: [] }]],
    ['a kind twice', [{ ...rule, kinds: [pay, pay] }]],
    ['a person twice', [{ ...rule, approvers: ['owner', 'owner'] }]],
    ['somebody unknown', [{ ...rule, approvers: ['APC-0099'] }]],
    [
      'an order that posts',
      [{ ...rule, kinds: [{ schemaName: 'PurchaseOrder', action: 'submit' }] }],
    ],
    [
      'a payment confirmed',
      [{ ...rule, kinds: [{ schemaName: 'Payment', action: 'confirm' }] }],
    ],
    [
      'an invoice paid out',
      [
        {
          ...rule,
          kinds: [
            {
              schemaName: 'SalesInvoice',
              action: 'submit',
              paymentType: 'pay',
            },
          ],
        },
      ],
    ],
    ...['0', '0.00', '-1', '1e6', '1,000', '', ' 5', '5\n'].map(
      (v): [string, unknown] => [
        `the amount ${JSON.stringify(v)}`,
        [{ ...rule, above: v }],
      ]
    ),
    ['the amount as a number', [{ ...rule, above: 5 }]],
    ['half a day', [{ ...rule, together: 0.5 }]],
    ['too many days', [{ ...rule, together: 367 }]],
  ];
  for (const [what, rules] of wrong)
    t.equal(
      await refusal(() =>
        saveApprovalRules(fyo, { rules, ...owner, reason: 'r' })
      ),
      'VALIDATION_ERROR',
      what
    );
  t.equal(await told(), 'none', 'nothing was written');
  await saveApprovalRules(fyo, {
    rules: [{ ...rule, above: '0050.500', together: 0 }],
    ...owner,
    reason: 'r',
  });
  t.equal(await told(), 'in force 1:50.5', 'one way to write an amount');
  const { rules } = await rowOf(1);
  t.ok(savedRules(rules));
  t.equal(savedRules(rules.replace('{', '{ ')), null, 'other spaces');
  t.equal(
    savedRules(rules.replace('"together":0', '"ofLater":true,"together":0')),
    null,
    'a part this version does not know is not skipped'
  );
  t.end();
});

test('a forged looser version', async (t) => {
  const looks: [string, Any][] = [
    ['a made-up key id', {}],
    ['no key id', { keyId: '' }],
    ["today's key id", { keyId: keyIdFor(KEY_A) }],
    ['no signature', { signature: '' }],
    ['a number far above', { version: 900 }],
    ['the limit', { version: MAX_RULES_VERSION }],
    ['above the limit', { version: MAX_RULES_VERSION + 1 }],
    ['where numbers are inexact', { version: 9007199254740991 }],
    ['zero', { version: 0 }],
    ['below zero', { version: -3 }],
    ['one and a half', { version: 1.5 }],
    ['a text', { version: 'six' }],
    ['the number of the head', { version: 5 }],
    ['a number in the middle', { version: 3 }],
  ];
  for (const [what, change] of looks) {
    await history(1, 2, 3, 4, 5);
    await forge(5, change);
    t.equal(await told(), 'changed; 5:5 checked', `${what}: only 5 is offered`);
    t.equal(await refusal(() => save(7)), 'APPROVAL_RULES_UNVERIFIED');
    await confirm();
    t.equal(await told(), 'in force 6:5', `${what}: confirmed as 6`);
    await save(7);
    t.equal(await told(), 'in force 7:7', `${what}: the next one is 7`);
    t.deepEqual(
      (await rulesHistory(fyo))
        .filter((h) => h.standing !== 'checked')
        .map((h) => [h.standing, h.rules && amountOf({ rules: h.rules })]),
      [['setAside', '999999']],
      `${what}: put aside for good`
    );
  }

  await forge(5, { reason: 'a second one' });
  t.equal(await told(), 'changed; 7:7 checked', 'a second forged one');
  await confirm();
  t.equal(await told(), 'in force 8:7');
  await knex(APPROVAL_RULE_SET)
    .where({ reason: 'a second one' })
    .update({ setBy: 'Another' });
  t.equal(await told(), 'changed; 8:7 checked', 'one put aside, edited');
  t.end();
});

test('forged with the key of another company', async (t) => {
  await history(1);
  const other = await backup();
  await clean(KEY_C);
  for (const n of [10, 20]) await save(n);
  const theirs = await rowOf(2);
  await putBack(other);
  useKey(KEY_A);
  await knex(APPROVAL_RULE_SET).insert({ ...theirs, name: 'THEIRS' });
  t.equal(await told(), 'changed; 1:1 checked');
  t.end();
});

test('a version edited, or gone', async (t) => {
  for (const column of [
    'rules',
    'setBy',
    'setAt',
    'keyId',
    'reason',
    'cause',
    'actionId',
    'prevHash',
    'took',
    'people',
    'setAside',
  ]) {
    await history(1, 2, 3);
    const row = await rowOf(3);
    const edited =
      column === 'rules' ? row.rules.replace('"3"', '"9"') : 'edited';
    await knex(APPROVAL_RULE_SET)
      .where({ version: 3 })
      .update({ [column]: edited });
    t.equal(await told(), 'changed; 2:2 checked', `the newest's ${column}`);
    await history(1, 2, 3);
    await knex(APPROVAL_RULE_SET)
      .where({ version: 2 })
      .update({ [column]: edited });
    t.equal(await told(), 'changed; 3:3 checked', `the middle's ${column}`);
  }

  await history(1, 2, 3, 4);
  await knex(APPROVAL_RULE_SET).where({ version: 2 }).del();
  t.equal(await told(), 'changed; 4:4 checked', 'one gone in the middle');
  await confirm();
  t.equal(
    await told(),
    'in force 5:4',
    'a new chain, above every version the key verifies'
  );
  await save(5);
  t.equal(await told(), 'in force 6:5');
  await history(1, 2, 3, 4);
  await knex(APPROVAL_RULE_SET).where({ version: 1 }).del();
  await confirm();
  t.equal(await told(), 'in force 5:4', 'the first one gone');

  await history(1, 2, 3);
  await knex(APPROVAL_RULE_SET).where({ version: 3 }).del();
  t.equal(
    await told(),
    'older; 2:2 checked',
    'the newest gone: its recorded change names it'
  );
  t.deepEqual((await unverified()).missing, { version: 3, known: false });

  await history(1, 2);
  await knex(APPROVAL_RULE_SET).del();
  t.equal(await told(), 'older; ', 'all gone: nothing to offer');
  t.equal(await refusal(() => save(3)), 'APPROVAL_RULES_UNVERIFIED');
  await confirm({ rules: above(2) });
  t.equal(await told(), 'in force 1:2', 'typed in');
  t.end();
});

test('a copied row says nothing new', async (t) => {
  const rename = {
    name: 'COPY',
    created: '2020-01-01T00:00:00.000Z',
    modified: '2020-01-01T00:00:00.000Z',
    createdBy: 'somebody',
  };
  for (const version of [3, 2]) {
    await history(1, 2, 3);
    await knex(APPROVAL_RULE_SET).insert({
      ...(await rowOf(version)),
      ...rename,
    });
    t.equal(await told(), 'in force 3:3', `version ${version} twice`);
    t.equal((await rulesHistory(fyo)).length, 3, 'shown once');
  }
  const [action] = await knex('ApproverAction').where({ rulesVersion: 2 });
  await knex('ApproverAction').insert({ ...action, name: 'APA-COPY' });
  t.equal(await told(), 'in force 3:3', 'a recorded change twice');

  // The head in another form is no second head: it isn't verified.
  const forms: [string, (row: Any) => Any][] = [
    [
      'the signature in capitals',
      (r) => ({ signature: r.signature.toUpperCase() }),
    ],
    ['an empty text for nothing', () => ({ took: '' })],
    ['a longer signature', (r) => ({ signature: `${r.signature}00` })],
    ['a line end', (r) => ({ signature: `${r.signature}\n` })],
    ['spaces in the rules', (r) => ({ rules: r.rules.replace(':', ': ') })],
    [
      'another order in the rules',
      (r) => ({
        rules: JSON.stringify(
          JSON.parse(r.rules).map((x: Any) =>
            Object.fromEntries(Object.entries(x).reverse())
          )
        ),
      }),
    ],
    [
      'another key id in the row',
      (r) => ({ keyId: String(r.keyId).toUpperCase() + 'F' }),
    ],
  ];
  for (const [what, change] of forms) {
    await history(1, 2, 3);
    const head = await rowOf(3);
    await knex(APPROVAL_RULE_SET).insert({
      ...head,
      ...rename,
      ...change(head),
    });
    t.equal(await told(), 'changed; 3:3 checked', what);
    await confirm();
    t.equal(await told(), 'in force 4:3', `${what}: confirmed`);
  }
  // SQLite keeps "3" and 3.0 as the number 3 here: the same row.
  for (const version of ['3', 3.0]) {
    await history(1, 2, 3);
    await knex(APPROVAL_RULE_SET).insert({
      ...(await rowOf(3)),
      ...rename,
      version,
    });
    t.equal(await told(), 'in force 3:3', `the version as ${typeof version}`);
  }
  t.end();
});

test('the approver key is replaced', async (t) => {
  await history(1, 2);
  useKey(KEY_B);
  await noteApproverKey(fyo, KEY_B);
  t.equal(
    (await knex(APPROVAL_RULE_SET)).length,
    2,
    'Pacioli signs no version by itself'
  );
  t.equal(await told(), 'cannot_check; 2:2 not checked, 1:1 not checked');
  await forge(2);
  t.equal(
    await told(),
    'cannot_check; 3:999999 not checked, 2:2 not checked, 1:1 not checked',
    'a forged one cannot be told from the others, and is not called checked'
  );
  const { offered } = await unverified();
  const { version, hash } = offered[1];
  await confirm({ version, hash });
  t.equal(await told(), 'in force 1:2', "the owner's choice, numbered from 1");
  t.deepEqual(
    (await rulesHistory(fyo)).map((h) => [h.version, h.standing]).sort(),
    [
      [1, 'checked'],
      [1, 'unchecked'],
      [2, 'unchecked'],
      [3, 'unchecked'],
    ],
    'what could not be checked is called that, and stays so'
  );
  const head = (await rulesHistory(fyo)).find((h) => h.standing === 'checked')!;
  t.equal(head.cause, 'cannot_check');
  t.equal(head.reason, 'these are mine');
  t.deepEqual(head.took, { from: 'file', version, hash });
  t.ok(
    (await rulesHistory(fyo))
      .filter((h) => h.standing === 'unchecked')
      .every((h) => h.confirmedAt === head.setAt),
    'with when the owner confirmed'
  );
  await save(4);
  t.equal(await told(), 'in force 2:4');
  t.equal(
    (await rulesHistory(fyo)).filter((h) => h.standing === 'unchecked').length,
    3,
    'also after a later version'
  );

  useKey(KEY_C);
  t.match(await told(), /^cannot_check; .*2:4 not checked/, 'replaced again');
  const mine = (await unverified()).offered.find((o) => amountOf(o) === '4')!;
  await confirm({ version: mine.version, hash: mine.hash });
  t.equal(await told(), 'in force 1:4');

  useKey(KEY_B);
  t.equal(
    await told(),
    'changed; 2:4 checked',
    'the key before is back: only what it signed is offered'
  );
  await confirm();
  t.equal(await told(), 'in force 3:4');
  t.end();
});

test('what a decision names', async (t) => {
  await history(1, 2);
  const h1 = (await rulesHistory(fyo))[1].hash;
  await decision('APR-1', 1, h1);
  t.equal(await told(), 'in force 2:2', 'a version in the file');
  const others: [string, unknown, unknown][] = [
    ['a later version', 5, 'f'.repeat(64)],
    ['another version 1', 1, 'f'.repeat(64)],
    ['version 1 without its hash', 1, null],
    ['a hash without a number', null, h1],
    ['zero with a hash', 0, h1],
    ['the limit', MAX_RULES_VERSION, 'x'],
    ['above the limit', MAX_RULES_VERSION + 1, 'x'],
    ['where numbers are inexact', 9007199254740991, 'x'],
    ['a text', 'five', 'x'],
    ['one and a half', 1.5, 'x'],
  ];
  for (const [i, [what, version, hash]] of others.entries()) {
    await history(1, 2);
    const at = (await rulesHistory(fyo))[1].hash;
    await decision(`APR-9${i}`, version, hash === h1 ? at : hash);
    t.equal(await told(), 'older; 2:2 checked', what);
    await confirm();
    t.equal(await told(), 'in force 3:2', `${what}: confirmed`);
    await save(3);
    t.equal(await told(), 'in force 4:3', `${what}: and carried on`);
    await decision(`APR-8${i}`, version, hash === h1 ? at : hash);
    t.equal(
      await told(),
      'in force 4:3',
      `${what}: another row that names the same proves nothing new`
    );
  }
  t.end();
});

test('an older file is put back', async (t) => {
  await history(1, 2, 3);
  const old = await backup();
  await save(4);
  await save(5);
  const lateDecision = (await rulesHistory(fyo))[0].hash;
  const full = await backup();

  await putBack(old);
  t.equal(
    await told(),
    'in force 3:3',
    'nothing in the file names a later version: only the copy beside it can'
  );
  await decision('APR-1', 5, lateDecision);
  t.equal(await told(), 'older; 3:3 checked');
  await confirm();
  await save(50);
  t.equal(await told(), 'in force 5:50', 'numbers go on, and repeat');
  await decision('APR-2', 5, lateDecision);
  t.equal(
    await told(),
    'in force 5:50',
    'the earlier version 5 was put aside: it stops nothing, nor posts'
  );
  await knex('AgentApproval').where({ name: 'APR-2' }).del();

  // Signed rows of the earlier 4 and 5, from a backup, beside today's.
  const confirmed = await backup();
  for (const row of full[APPROVAL_RULE_SET].filter((r: Any) => r.version > 3))
    await knex(APPROVAL_RULE_SET).insert(row);
  t.match(await told(), /^changed; /, "beside today's versions");
  await confirm();
  t.match(await told(), /^in force 6:/, 'two heads: the owner chooses one');
  await putBack(confirmed);
  await knex(APPROVAL_RULE_SET).where('version', '>', 3).del();
  for (const row of full[APPROVAL_RULE_SET].filter((r: Any) => r.version > 3))
    await knex(APPROVAL_RULE_SET).insert(row);
  t.equal(
    await told(),
    'older; 5:5 checked',
    "instead of today's: the recorded changes name those"
  );
  t.end();
});

test("an older row's list of rows put aside frees nothing", async (t) => {
  await history(1);
  await forge(1);
  await confirm();
  const withList = (await rowsOf(2)).find((r) => r.setAside);
  t.equal(await told(), 'in force 2:1');
  // The head's list is signed: taken out, or edited, it isn't the head.
  await knex(APPROVAL_RULE_SET)
    .where({ name: withList.name })
    .update({ setAside: null });
  t.equal(await told(), 'changed; 1:1 checked');
  await knex(APPROVAL_RULE_SET)
    .where({ name: withList.name })
    .update({ setAside: withList.setAside });
  await save(3);
  const head = await rowOf(3);
  t.equal(head.setAside, withList.setAside, 'the next version carries it on');
  t.end();
});

test('a confirmation is for what was shown', async (t) => {
  await history(1);
  t.equal(
    await refusal(() =>
      confirmRules(fyo, {
        choice: { rules: [] },
        seen: '',
        ...owner,
        reason: 'r',
      })
    ),
    'CONFLICT',
    'nothing to confirm'
  );
  await forge(1);
  const shown = await unverified();
  const [good] = shown.offered;
  await forge(1, { reason: 'later' });
  const act = { ...owner, reason: 'r' };
  const { version, hash } = good;
  t.equal(
    await refusal(() =>
      confirmRules(fyo, {
        ...act,
        choice: { version, hash },
        seen: shown.seen,
      })
    ),
    'CONFLICT',
    'the file changed since'
  );
  const { seen } = await unverified();
  const forged = (await rulesHistory(fyo)).find((h) => h.version === 2)!;
  t.equal(
    await refusal(() =>
      confirmRules(fyo, {
        ...act,
        choice: { version: 2, hash: forged.hash },
        seen,
      })
    ),
    'VALIDATION_ERROR',
    'the forged one, which was not offered'
  );
  t.match(await told(), /^changed; 1:1 checked$/, 'nothing was written');
  t.end();
});

test('a decision signs the version it names', (t) => {
  const approval = {
    id: 'APR-0001',
    schemaName: 'JournalEntry',
    name: 'JV-0001',
    contentHash: '1'.repeat(64),
    status: 'approved',
    approverId: 'Synthetic Owner',
    approverKind: 'human',
    decisionReason: 'fine',
    decidedAt: '2026-12-01T00:00:00.000Z',
  };
  const batch = {
    ...approval,
    id: 'APB-0001',
    action: 'submit',
    batchHash: '2'.repeat(64),
    itemCount: 2,
  };
  const none = { rulesVersion: null, rulesHash: null };
  const named = { rulesVersion: 2, rulesHash: 'a'.repeat(64) };
  // As signed on master 71c447d8, before there were rules.
  const before = (payload: Any) =>
    createHmac('sha256', KEY_A).update(canonical(payload)).digest('hex');
  const single = before({
    v: 2,
    decisionReason: 'fine',
    id: 'APR-0001',
    schemaName: 'JournalEntry',
    name: 'JV-0001',
    contentHash: '1'.repeat(64),
    status: 'approved',
    approverId: 'Synthetic Owner',
    approverKind: 'human',
    decidedAt: '2026-12-01T00:00:00.000Z',
  });
  const many = before({
    v: 'batch-1',
    id: 'APB-0001',
    action: 'submit',
    batchHash: '2'.repeat(64),
    itemCount: 2,
    status: 'approved',
    approverId: 'Synthetic Owner',
    approverKind: 'human',
    decisionReason: 'fine',
    decidedAt: '2026-12-01T00:00:00.000Z',
  });
  for (const [what, record, signature, valid] of [
    ['an approval', approval, single, signatureValid],
    ['a batch', batch, many, batchSignatureValid],
  ] as [string, Any, string, Any][]) {
    t.ok(
      valid(KEY_A, { ...record, ...none, signature }),
      `${what} without rules is signed as before`
    );
    t.notOk(
      valid(KEY_A, { ...record, ...named, signature }),
      `${what}: a version added later is not signed`
    );
    t.notOk(
      valid(KEY_A, { ...record, ...none, rulesHash: 'a', signature }),
      `${what}: nor a hash alone`
    );
  }
  t.end();
});

const act = { ...owner, reason: 'synthetic' };
const CRED = 'ApproverCredential';
/** The owner makes a sign-in; its row as the file has it. */
async function make(
  fullName: string,
  kind: 'approver' | 'viewer' = 'approver'
) {
  await loadPersonCredentials(fyo);
  const { credential } = await makeCredential(fyo, { kind, fullName }, act);
  made.add(credential.id);
  return (await knex(CRED).where({ name: credential.id }).first()) as Any;
}
/** As after a new start: who can sign in is read again. */
const swap = async (row: Any, change: Any) => {
  await knex(CRED).where({ name: row.name }).del();
  const now = { ...row, ...change };
  await knex(CRED).insert(now);
  notePersonCredential(fyo, now);
};
const naming = (...approvers: string[]) =>
  saveApprovalRules(fyo, {
    rules: [
      { kinds: [{ schemaName: 'Payment', action: 'submit' }], approvers },
    ],
    ...act,
  });
const reasonOf = async (fn: () => Promise<unknown>) => {
  try {
    await fn();
  } catch (err) {
    return String((err as Any).details?.reason ?? (err as Any).code ?? err);
  }
  return 'accepted';
};
const people = async () => ((await state()) as InForce).people;
const signIns = async () =>
  (await namedPeople(fyo, await people()))
    .map((p) => `${p.name}: ${p.signIn}`)
    .join(', ');
const LAN = 'Lan (synthetic)';
const OTHER = { tokenDigest: 'b2'.repeat(32) };

test('who a named approver is, is signed too', async (t) => {
  await clean();
  const lan = await make(LAN);
  t.equal(await reasonOf(() => naming(lan.name)), 'accepted');
  const entry = { id: lan.name, name: LAN, digest: lan.tokenDigest };
  t.deepEqual(await people(), [entry]);
  t.equal(await signIns(), `${LAN}: same`);

  const swaps: [string, Any][] = [
    ['the token', OTHER],
    ['the name', { fullName: 'Somebody Else' }],
  ];
  for (const [what, change] of swaps) {
    await swap(lan, change);
    t.equal(await signIns(), `${LAN}: changed`, `${what} swapped`);
    t.equal((await state()).state, 'inForce', 'the rules stay in force');
    t.equal(
      await reasonOf(() => naming('owner', lan.name)),
      'SIGN_IN_CHANGED',
      `${what}: the owner's next save doesn't sign it`
    );
    t.deepEqual(await people(), [entry]);

    await save(5);
    t.deepEqual(await people(), [entry], 'no longer named, and still known');
    t.equal(await reasonOf(() => naming(lan.name)), 'SIGN_IN_CHANGED');
    await forge(((await state()) as InForce).version);
    const [offer] = (await unverified()).offered;
    t.equal(offer.people[0].signIn, 'changed', 'the owner is shown it');
    await confirm();
    t.deepEqual(await people(), [entry], `${what}: a confirmation keeps it`);
    await swap(lan, {});
    t.equal(await reasonOf(() => naming(lan.name)), 'accepted', 'as it was');
    t.deepEqual(await people(), [entry]);
  }

  // Swapped only until Pacioli has read who can sign in.
  await swap(lan, OTHER);
  await knex(CRED).where({ name: lan.name }).update(lan);
  t.equal(
    await signIns(),
    `${LAN}: changed`,
    'put back in the file, but the other token still lets somebody in'
  );

  await swap(lan, {});
  await knex(CRED).where({ name: lan.name }).del();
  t.equal(await signIns(), `${LAN}: gone`);
  const next = await make('Minh (synthetic)');
  t.notEqual(next.name, lan.name, 'the next sign-in never gets her id');
  await swap(next, { name: lan.name });
  t.equal(await signIns(), `${LAN}: changed`, 'nor is it hers if it does');
  t.end();
});

test('named for the first time: only a sign-in that is signed', async (t) => {
  await clean();
  const lan = await make(LAN);
  const minh = await make('Minh (synthetic)');
  const viewer = await make('Viewer (synthetic)', 'viewer');
  const wrong: [string, Any, Any][] = [
    ['the token swapped', lan, OTHER],
    ['the name swapped', lan, { fullName: 'Somebody Else' }],
    ['another date', lan, { madeAt: '2020-01-01T00:00:00.000Z' }],
    ['from before sign-ins were signed', lan, { signature: null, keyId: null }],
    ["somebody else's signature", lan, { signature: minh.signature }],
    ['in capitals', lan, { signature: lan.signature.toUpperCase() }],
    ['a viewer made an approver', viewer, { credentialKind: 'approver' }],
  ];
  for (const [what, row, change] of wrong) {
    await swap(row, change);
    t.equal(await reasonOf(() => naming(row.name)), 'SIGN_IN_UNCHECKED', what);
    await swap(row, {});
  }
  t.equal(await told(), 'none', 'nothing was saved');

  await revokeCredential(fyo, lan.name, act);
  const revoked = await knex(CRED).where({ name: lan.name }).first();
  t.notEqual(revoked.signature, lan.signature, 'a revoke signs it again');
  t.equal(await reasonOf(() => naming(lan.name)), 'SIGN_IN_REVOKED');
  await swap(revoked, { revokedAt: null });
  t.equal(
    await reasonOf(() => naming(lan.name)),
    'SIGN_IN_UNCHECKED',
    'the revoke cleared'
  );
  await swap(revoked, { revokedAt: null, revokedBy: null });
  t.equal(await reasonOf(() => naming(lan.name)), 'SIGN_IN_UNCHECKED');

  useKey(KEY_B);
  t.equal(
    await reasonOf(() => naming(minh.name)),
    'SIGN_IN_UNCHECKED',
    'signed with a key replaced since'
  );
  const again = await make('Minh the second (synthetic)');
  t.equal(await reasonOf(() => naming(again.name)), 'accepted', 'a new one');
  t.end();
});

test('a revoke is a version of the rules', async (t) => {
  const start = async () => {
    await clean();
    const lan = await make(LAN);
    await naming('owner', lan.name);
    return lan;
  };
  let lan = await start();
  await revokeCredential(fyo, lan.name, act);
  const s = (await state()) as InForce;
  t.deepEqual([s.version, s.cause], [2, 'revoke']);
  t.deepEqual(s.rules[0].approvers, ['owner', lan.name], 'the same rules');
  t.ok(s.people[0].revokedAt);
  const [action] = await knex('ApproverAction').where({ rulesVersion: 2 });
  t.equal(action.action, 'credential_revoke', 'one record, which names it');
  t.ok(await approverActionVerifies(fyo, KEY_A, action.name));
  await swap(lan, {});
  t.equal(await signIns(), `${LAN}: revoked`, 'cleared in the sign-in');
  t.equal(await reasonOf(() => naming(lan.name)), 'SIGN_IN_REVOKED');
  await save(9);
  t.ok((await people())[0].revokedAt, 'and in every later version');
  await knex(APPROVAL_RULE_SET).where({ version: 3 }).del();
  await knex(APPROVAL_RULE_SET).where({ version: 2 }).del();
  t.match(await told(), /^older; 1:/, "the revoke's version removed");

  await start();
  await make('Not Named (synthetic)').then((r) =>
    revokeCredential(fyo, r.name, act)
  );
  t.equal(((await state()) as InForce).version, 1, 'of somebody not named');

  lan = await start();
  await forge(1);
  await revokeCredential(fyo, lan.name, act);
  t.equal((await state()).state, 'unverified');
  t.equal((await unverified()).offered[0].people[0].signIn, 'revoked');
  await confirm();
  t.ok((await people())[0].revokedAt, "a revoke didn't wait for the rules");

  lan = await start();
  await swap(lan, { revokedAt: '2026-12-02T00:00:00.000Z' });
  t.equal(await signIns(), `${LAN}: revoked`, 'only in the sign-in');
  t.equal(
    await reasonOf(() => revokeCredential(fyo, lan.name, act)),
    'accepted',
    "written by somebody else, it doesn't keep the owner from revoking"
  );
  t.ok((await people())[0].revokedAt);
  t.equal(
    await reasonOf(() => revokeCredential(fyo, lan.name, act)),
    'CONFLICT',
    'but only once'
  );

  lan = await start();
  await swap(lan, { revokedAt: '2026-12-02T00:00:00.000Z' });
  await forge(1);
  await confirm();
  await swap(lan, {});
  t.equal(await signIns(), `${LAN}: revoked`, 'a confirmation takes it over');

  // Revoked while the rules weren't verified, and taken out again.
  lan = await start();
  await forge(1);
  await revokeCredential(fyo, lan.name, act);
  await swap(lan, {});
  await knex(APPROVAL_RULE_SET).where({ version: 2 }).del();
  t.equal(await signIns(), `${LAN}: same`, 'an old signed row says nothing');
  await forge(1);
  t.equal(
    (await unverified()).offered[0].people[0].signIn,
    'revoked',
    'the recorded revoke does'
  );
  await confirm();
  t.equal(await signIns(), `${LAN}: revoked`, 'at the confirmation');
  lan = await start();
  await swap(lan, { revokedAt: '2026-12-02T00:00:00.000Z', revokedBy: 'x' });
  await swap(lan, { madeBy: 'x' });
  t.equal(await signIns(), `${LAN}: changed`, "today's key didn't sign it");
  t.equal(
    await reasonOf(() => revokeCredential(fyo, lan.name, act)),
    'accepted'
  );
  t.end();
});

test("confirmed unchecked, a sign-in isn't", async (t) => {
  /** Rules that name Lan, and then today's key is another one. */
  const replaced = async () => {
    await clean();
    const lan = await make(LAN);
    await naming('owner', lan.name);
    useKey(KEY_B);
    return lan;
  };
  const byRules = { rules: above(7) };
  for (const how of ['a version', 'rules typed in'] as const)
    for (const what of ['honest', "somebody else's token"] as const) {
      const lan = await replaced();
      if (what !== 'honest') {
        // Their own token, in the sign-in and in a newer version.
        const row = await rowOf(1);
        await swap(lan, OTHER);
        await forge(1, {
          people: row.people.replace(lan.tokenDigest, OTHER.tokenDigest),
        });
      }
      const shown = await unverified();
      t.equal(shown.offered[0].people[0].signIn, 'ends', 'as it will be');
      t.deepEqual(
        shown.endsSignIns,
        [{ id: lan.name, name: LAN }],
        'the owner is told whose sign-in ends'
      );
      await confirm(how === 'a version' ? undefined : byRules);
      t.equal(
        await signIns(),
        `${LAN}: revoked`,
        `${how}, ${what}: known, and ended`
      );
      t.equal(await reasonOf(() => naming(lan.name)), 'SIGN_IN_REVOKED');
      const again = await make('Lan again (synthetic)');
      t.notEqual(again.name, lan.name);
      t.equal(
        await reasonOf(() => naming(again.name)),
        'accepted',
        'a new one'
      );
    }

  // Every version that names her made unreadable.
  const spoilt: [string, (row: Any) => Any][] = [
    ['a space in the people', (r) => ({ people: `${r.people} ` })],
    ['no people', () => ({ people: null })],
    ['the rules spoilt', (r) => ({ rules: `${r.rules} ` })],
  ];
  for (const [what, change] of spoilt)
    for (const how of ['a version', 'rules typed in'] as const) {
      const lan = await replaced();
      await swap(lan, OTHER);
      const row = await rowOf(1);
      if (how === 'a version')
        await forge(1, {
          rules: canonical(parseRules(above(9), [])),
          people: null,
        });
      await knex(APPROVAL_RULE_SET)
        .where({ name: row.name })
        .update(change(row));
      t.deepEqual(
        (await unverified()).endsSignIns,
        [{ id: lan.name, name: LAN }],
        `${what}: she is still named`
      );
      await confirm(how === 'a version' ? undefined : byRules);
      t.equal(await signIns(), `${LAN}: revoked`, `${how}: and ended`);
    }

  const lan = await replaced();
  const next = await make('Lan again (synthetic)');
  await confirm({
    rules: [
      {
        kinds: [{ schemaName: 'Payment', action: 'submit' }],
        approvers: [next.name],
      },
    ],
  });
  t.equal(
    await signIns(),
    `${LAN}: revoked, Lan again (synthetic): same`,
    'one made before the confirmation can be named in it'
  );

  // A version nobody signed names a sign-in that today's key did sign.
  await replaced();
  const good = await make('Minh (synthetic)');
  const row = await rowOf(1);
  await forge(1, {
    people: canonical([
      ...JSON.parse(row.people),
      {
        id: good.name,
        name: 'x',
        digest: 'c'.repeat(64),
        revokedAt: '2026-12-01T00:00:00.000Z',
      },
      { id: 'APC-9000', name: 'x', digest: 'c'.repeat(64) },
    ]),
  });
  await confirm(byRules);
  t.equal(
    await signIns(),
    `${LAN}: revoked, Minh (synthetic): same, x: revoked`,
    'that one is taken from the sign-in itself'
  );
  await knex(CRED).where({ name: good.name }).update({ name: 'APC-8999' });
  t.equal(
    (await make('Later (synthetic)')).name,
    'APC-9001',
    'and a number the rules name is never given to somebody else'
  );
  t.ok(lan);
  t.end();
});

test('only the owner, as a Human', async (t) => {
  await history(1);
  await forge(1);
  const { seen, offered } = await unverified();
  const { version, hash } = offered[0];
  const others = [
    { ...act, approverKind: 'delegate' as const },
    { ...act, credential: 'APC-0001' },
    { ...act, credential: '' },
  ];
  for (const who of others) {
    t.equal(
      await refusal(() =>
        confirmRules(fyo, { ...who, choice: { version, hash }, seen })
      ),
      'FORBIDDEN'
    );
    t.equal(
      await refusal(() => saveApprovalRules(fyo, { ...who, rules: [] })),
      'FORBIDDEN'
    );
  }
  t.end();
});

/** A version signed with `key`, as Pacioli writes it. */
async function signedVersion(key: string, change: Any) {
  const [state1] = await rulesHistory(fyo);
  const like = await rowOf(1);
  const row = { ...like, version: 2, prevHash: state1.hash, ...change };
  const signed: Any = { v: 'rules-1' };
  for (const c of [
    'version',
    'rules',
    'people',
    'prevHash',
    'cause',
    'reason',
    'took',
    'setAside',
    'setBy',
    'setAt',
    'actionId',
    'keyId',
  ])
    signed[c] = row[c] ?? undefined;
  const signature = createHmac('sha256', key)
    .update(canonical(signed))
    .digest('hex');
  await knex(APPROVAL_RULE_SET).insert({ ...row, name: 'NEWER', signature });
}

test("a newer Pacioli's rules", async (t) => {
  const parts: [string, (rules: string) => Any][] = [
    [
      'a part of a rule',
      (r) => ({ rules: r.replace('"together"', '"ofLater":true,"together"') }),
    ],
    [
      'a part of a person',
      () => ({
        people: canonical([
          { id: 'APC-0001', name: LAN, digest: 'a1'.repeat(32), key: 'x' },
        ]),
      }),
    ],
  ];
  for (const [what, change] of parts) {
    await history(1);
    const { rules } = await rowOf(1);
    await signedVersion(KEY_A, {});
    t.equal(await told(), 'in force 2:1', 'the version this test signs');
    await knex(APPROVAL_RULE_SET).where({ version: 2 }).del();
    await signedVersion(KEY_A, change(rules));
    t.equal(await told(), 'unknown_rule; ', `${what}: nothing is offered`);
    t.match(
      unverifiedRules(await unverified()).message,
      /A newer Pacioli set .* until Pacioli is updated/
    );
    t.equal(
      await refusal(() => confirm({ rules: above(5) })),
      'APPROVAL_RULES_UNVERIFIED',
      'nor can any be typed in over it'
    );
    await forge(1);
    t.equal(await told(), 'unknown_rule; ', 'nor with a forged one beside it');
    t.equal(await refusal(() => save(5)), 'APPROVAL_RULES_UNVERIFIED');
  }
  t.end();
});

test('each version once, and none skipped', async (t) => {
  await history(1, 2);
  const { hash } = (await rulesHistory(fyo)).find((v) => v.version === 2)!;
  const { rules } = await rowOf(2);
  const next = (version: number) =>
    signedVersion(KEY_A, {
      version,
      prevHash: hash,
      rules: rules.replace('"2"', '"9"'),
    });
  await next(3);
  t.equal(await told(), 'in force 3:9', 'the next number: believed');
  for (const [version, what] of [
    [4, 'one that skips a number, though its hash joins'],
    [2, 'a second one with the same number'],
  ] as const) {
    await knex(APPROVAL_RULE_SET).where({ name: 'NEWER' }).del();
    t.equal(await told(), 'in force 2:2');
    await next(version);
    t.doesNotMatch(await told(), /^in force/, `${what}: not in force`);
    t.equal(
      await refusal(() => save(5)),
      'APPROVAL_RULES_UNVERIFIED',
      'and nothing is saved on top of it'
    );
  }
  t.end();
});

test('a confirmation has room for the versions after it', async (t) => {
  for (const version of [999_999, MAX_RULES_VERSION]) {
    await history(1, 2);
    useKey(KEY_B);
    await forge(2, { version, prevHash: null });
    const [first] = (await unverified()).offered;
    t.equal(first.version, version, 'the forged one is offered, unchecked');
    t.notOk(first.checked);
    await confirm();
    t.equal(await told(), 'in force 1:999999', 'picked, but the count is ours');
  }
  await history(1);
  for (const n of [
    '99999999999999999999',
    '9007199254740990',
    '1000000000000',
    '1000000000001',
  ])
    await knex('ApproverAction').insert({
      ...(await knex('ApproverAction').first()),
      name: `APA-${n}`,
    });
  await save(2);
  await save(3);
  await forge(3);
  await confirm();
  t.equal(await told(), 'in force 4:3', 'whatever numbers the actions have');
  t.end();
});

test('many forged versions, and which are named', async (t) => {
  await history(1);
  useKey(KEY_B);
  for (let i = 0; i < 30; i++) await forge(1, { setBy: `writer ${i}` });
  const { offered, more } = await unverified();
  t.deepEqual([offered.length, more], [20, 11], 'a page stays readable');

  await history(1);
  await decision('APR-1', 1, 'f'.repeat(64));
  const s = await unverified();
  t.deepEqual(s.missing, { version: 1, known: true });
  t.match(unverifiedRules(s).message, /a version 1 .* with other content/);
  await decision('APR-2', 7, 'f'.repeat(64));
  t.match(
    unverifiedRules(await unverified()).message,
    /version 7 of the approval rules, which the file doesn't have/
  );
  t.end();
});

test('20,000 decisions', async (t) => {
  await history(1);
  const { hash } = (await rulesHistory(fyo))[0];
  const [like] = await (async () => {
    await decision('APR-0', 1, hash);
    return knex('AgentApproval').select();
  })();
  const snapshot = 'x'.repeat(5000);
  for (let i = 0; i < 20; i++)
    await knex.batchInsert(
      'AgentApproval',
      Array.from({ length: 1000 }, (_, j) => ({
        ...like,
        name: `APR-${i}-${j}`,
        snapshot,
      })),
      20
    );
  const timed = async (fn: () => Promise<unknown>) => {
    let best = Infinity;
    for (let i = 0; i < 5; i++) {
      const start = performance.now();
      await fn();
      best = Math.min(best, performance.now() - start);
    }
    return best;
  };
  t.equal(await told(), 'in force 1:1');
  const ms = await timed(state);
  t.ok(ms < 60, `the rules are read in ${ms.toFixed(1)} ms`);
  useKey(KEY_B);
  const replaced = await timed(state);
  t.equal((await state()).state, 'unverified');
  t.ok(replaced < 60, `${replaced.toFixed(1)} ms after the key was replaced`);
  useKey(KEY_A);
  await knex(APPROVAL_RULE_SET).del();
  t.match(await told(), /^older/);
  await confirm({ rules: above(5) });
  const head = await rowOf(1);
  t.deepEqual(
    JSON.parse(head.setAside),
    [{ hash, version: 1 }],
    'put aside once, not 20,000 times'
  );
  const [action] = await knex('ApproverAction').where({
    name: head.actionId,
  });
  t.equal(JSON.parse(action.detail).rowsNamingThem, 20_002);
  t.equal(await told(), 'in force 1:5');
  t.end();
});

test('cleanup', (t) => {
  const restore = (k: string, v: string | undefined) =>
    v === undefined ? delete process.env[k] : (process.env[k] = v);
  restore('PACIOLI_APPROVER_TOKEN', saved.approver);
  restore('PACIOLI_AGENT_TOOL_TOKEN', saved.agent);
  t.end();
});
closeTestFyo(fyo, __filename);
