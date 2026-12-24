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
import { savedRules } from '../approvalRuleShape';
import {
  APPROVAL_RULE_SET,
  approvalRules,
  confirmApprovalRules,
  MAX_RULES_VERSION,
  rulesHistory,
  RulesState,
  saveApprovalRules,
} from '../approvalRules';
import { keyIdFor, rulesSigned, signatureValid } from '../approvals';
import { noteApproverKey } from '../approverKeyLog';
import { batchSignatureValid } from '../batches';
import { approvalsPostingGate } from '../postingGate';
import { approverActionVerifies } from '../selfApproval';
import { canonical } from '../store';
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

const save = (amount: number) =>
  saveApprovalRules(fyo, {
    rules: above(amount),
    approverId: 'Synthetic Owner',
    reason: `above ${amount}`,
  });
const state = () => approvalRules(fyo);
type Unverified = Extract<RulesState, { state: 'unverified' }>;
const unverified = async () => (await state()) as Unverified;
/** `why`, and what is offered: `5:50 checked`. */
const told = async () => {
  const s = await state();
  if (s.state === 'none') return 'none';
  if (s.state === 'inForce') return `in force ${s.version}:${amountOf(s)}`;
  return `${s.why}; ${s.offered
    .map(
      (o) =>
        `${o.version}:${amountOf(o)}${o.checked ? ' checked' : ' not checked'}`
    )
    .join(', ')}`;
};
const confirm = async (choice?: Any) => {
  const s = await unverified();
  const { version, hash } = s.offered[0] ?? {};
  return confirmApprovalRules(fyo, {
    choice: choice ?? { version, hash },
    seen: s.seen,
    approverId: 'Synthetic Owner',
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

/** Back to a company without rules. */
async function clean(key = KEY_A) {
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
  const s = (await state()) as Extract<RulesState, { state: 'inForce' }>;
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
    approverId: 'Synthetic Owner',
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
    ['an unknown part', [{ ...rule, passkey: true }]],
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
        saveApprovalRules(fyo, { rules, approverId: 'O', reason: 'r' })
      ),
      'VALIDATION_ERROR',
      what
    );
  t.equal(await told(), 'none', 'nothing was written');
  await saveApprovalRules(fyo, {
    rules: [{ ...rule, above: '0050.500', together: 0 }],
    approverId: 'O',
    reason: 'r',
  });
  t.equal(await told(), 'in force 1:50.5', 'one way to write an amount');
  const { rules } = await rowOf(1);
  t.ok(savedRules(rules));
  t.equal(savedRules(rules.replace('{', '{ ')), null, 'other spaces');
  t.equal(
    savedRules(rules.replace('"together":0', '"passkey":true,"together":0')),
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
    'unchecked',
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
  t.equal((await unverified()).missing, 3);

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
  t.equal(await told(), 'in force 3:2', "built on the owner's choice");
  t.deepEqual(
    (await rulesHistory(fyo)).map((h) => [h.version, h.standing]).sort(),
    [
      [1, 'unchecked'],
      [2, 'unchecked'],
      [3, 'checked'],
      [3, 'setAside'],
    ],
    'the older ones stay unchecked, the forged one is put aside'
  );
  const head = (await rulesHistory(fyo)).find((h) => h.standing === 'checked')!;
  t.equal(head.cause, 'cannot_check');
  t.equal(head.reason, 'these are mine');
  t.deepEqual(head.took, { from: 'file', version, hash });
  await save(4);
  t.equal(await told(), 'in force 4:4');
  t.equal(
    (await rulesHistory(fyo)).filter((h) => h.standing === 'unchecked').length,
    2,
    'also after a later version'
  );

  useKey(KEY_C);
  t.match(await told(), /^cannot_check; 4:4 not checked/, 'replaced again');
  await confirm();
  t.equal(await told(), 'in force 5:4');

  useKey(KEY_B);
  t.equal(
    await told(),
    'changed; 4:4 checked',
    'the key before is back: only what it signed is offered'
  );
  await confirm();
  t.equal(await told(), 'in force 5:4');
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
    t.equal(await told(), 'older; 4:3 checked', `${what}: another row`);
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
    'older; 5:50 checked',
    'a decision under the earlier version 5 is not one under this 5'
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
      confirmApprovalRules(fyo, {
        choice: { rules: [] },
        seen: '',
        approverId: 'O',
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
  const act = { approverId: 'O', reason: 'r' };
  const { version, hash } = good;
  t.equal(
    await refusal(() =>
      confirmApprovalRules(fyo, {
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
      confirmApprovalRules(fyo, {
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

test('cleanup', (t) => {
  const restore = (k: string, v: string | undefined) =>
    v === undefined ? delete process.env[k] : (process.env[k] = v);
  restore('PACIOLI_APPROVER_TOKEN', saved.approver);
  restore('PACIOLI_AGENT_TOOL_TOKEN', saved.agent);
  t.end();
});
closeTestFyo(fyo, __filename);
