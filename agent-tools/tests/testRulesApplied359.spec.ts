/**
 * Issue 359, part 2: the approval rules are held against a document when its
 * approval is asked for, decided and used (agent-tools/ruleJudgement.ts).
 * Whoever isn't in the list of every rule that applies can't approve it, and
 * nothing posts on such an approval, however it came about.
 *
 * All names and figures are made up (shared rule 9).
 */
import type { Fyo } from 'fyo';
import { hasApprovalRules } from 'models/posting/approvalRulesNamed';
import { checkPostingGate } from 'models/posting/gate';
import setupInstance from 'setup/setupInstance';
import { resolveSetupWizardOptions } from 'server/core';
import test, { Test } from 'tape';
import { getTestFyo } from 'tests/helpers';
import { makeCredential, revokeCredential } from '../../server/credentials';
import {
  APPROVAL_RULE_SET,
  rulesToConfirm,
  saveApprovalRules,
} from '../approvalRules';
import { decideApproval, describeApproval, getApproval } from '../approvals';
import { decideBatch, describeBatch, getBatch } from '../batches';
import { invokeAgentTool } from '../invoke';
import { loadPersonCredentials } from '../personCredential';
import { approvalsPostingGate } from '../postingGate';
import {
  assertSomebodyCanApprove,
  judge,
  rulesInForce,
} from '../ruleJudgement';
import { signInRows, signatureOf } from '../signInRow';
import { knexOf } from './dbFailures';
import {
  DAY,
  INVOICE,
  OWNER,
  refusal,
  rule,
  told,
  TOKEN,
  withCompany,
} from './rulesCompany359';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const rowOf = async (fyo: Fyo, id: string) =>
  (
    await fyo.db.getAllRaw('AgentApproval', {
      fields: ['status', 'rulesVersion', 'rulesHash'],
      filters: { name: id },
    })
  )[0] as Any;

withCompany('359: without rules, everything is as before', async (t, c) => {
  const name = await c.sale(1000);
  const { approval } = await c.request(name);
  for (const field of [
    'rulesApply',
    'counted',
    'whoCanApprove',
    'signInsChanged',
    'rulesNotMet',
    'rulesUnverified',
  ])
    t.notOk(field in approval, `the answer has no ${field}`);
  await c.decide(approval.id);
  const row = await rowOf(c.fyo, approval.id);
  t.notOk(row.rulesVersion, 'the approval names no version');
  t.equal(row.rulesHash ?? null, null);
  await c.post(name);
  t.ok(await c.posted(name), 'and posts');
  t.notOk(await hasApprovalRules(c.fyo), 'the core sees no rules');
  t.notOk(
    'approvalRules' in
      ((await invokeAgentTool(c.fyo, 'get_company_context', {})).result as Any),
    'nor does the agent'
  );
});

withCompany('359: above the limit, only who the rule names', async (t, c) => {
  await c.rules(rule([c.lan], '500'));
  t.ok(await hasApprovalRules(c.fyo), 'the core sees that there are rules');
  const context = async () =>
    (await invokeAgentTool(c.fyo, 'get_company_context', {})).result as Any;
  t.deepEqual(
    (await context()).approvalRules,
    {
      state: 'inForce',
      version: 1,
      rules: [
        {
          rule: 'R1',
          kinds: [INVOICE],
          // Issue 375: each kind in the page's words.
          covers: ['Sales invoice, and its credit notes.'],
          above: '500',
          together: 0,
          approvers: [{ id: c.lan, name: 'Lan' }],
        },
      ],
    },
    'the agent can read them'
  );

  const small = await c.sale(500);
  const under = (await c.request(small)).approval;
  t.notOk(under.rulesApply, 'exactly at the limit, it does not apply');
  await c.decide(under.id);
  t.ok((await rowOf(c.fyo, under.id)).rulesVersion, 'signed with the version');
  await c.post(small);
  t.ok(await c.posted(small), 'the owner approves that');

  const big = await c.sale(501);
  const { approval } = await c.request(big);
  t.deepEqual(approval.rulesApply, [
    { rule: 'R1', above: '500', approvers: [c.lan] },
  ]);
  t.deepEqual(approval.counted, { what: 'total', amount: '501.00' });
  t.deepEqual(approval.whoCanApprove, [{ id: c.lan, name: 'Lan' }]);
  const e = await refusal(() => c.decide(approval.id));
  t.equal(e.code, 'RULE_NOT_MET', 'the owner is not in the list');
  t.match(e.message, /can only be approved by Lan\. Nothing was approved/);
  t.equal(await told(() => c.decide(approval.id, c.minh)), 'RULE_NOT_MET');
  t.equal((await rowOf(c.fyo, approval.id)).status, 'pending', 'it waits');
  t.notEqual(await told(() => c.post(big)), 'accepted', 'and does not post');
  await c.decide(approval.id, c.lan);
  await c.post(big);
  t.ok(await c.posted(big), 'with Lan’s approval it posts');

  const no = await c.ask(await c.sale(900));
  await c.decide(no, 'owner', 'reject');
  t.equal((await rowOf(c.fyo, no)).status, 'rejected', 'anybody can reject');
});

withCompany('359: a Delegate never meets a rule', async (t, c) => {
  await c.rules(rule(['owner'], '500'));
  const id = await c.ask(await c.sale(900));
  t.equal(
    await told(() => c.decide(id, 'owner', 'approve', 'delegate')),
    'RULE_NOT_MET',
    'though the owner is in the list'
  );
  await c.decide(id);
  t.equal((await rowOf(c.fyo, id)).status, 'approved', 'the owner can');
});

withCompany('359: one person has to be in every list', async (t, c) => {
  await c.rules(
    rule(['owner', c.lan], null),
    rule([c.lan, c.minh], '500'),
    rule(['owner', c.minh], '5000')
  );
  const id = await c.ask(await c.sale(900));
  t.equal(await told(() => c.decide(id)), 'RULE_NOT_MET', 'not in the second');
  t.equal(await told(() => c.decide(id, c.minh)), 'RULE_NOT_MET', 'nor first');
  await c.decide(id, c.lan);
  t.equal((await rowOf(c.fyo, id)).status, 'approved', 'Lan is in both');

  const huge = await c.sale(6000);
  const before = await c.fyo.db.count('AgentApproval');
  const e = await refusal(() => c.ask(huge));
  t.equal(e.code, 'BUSINESS_RULE_VIOLATION');
  t.equal(e.details.reason, 'NOBODY_CAN_APPROVE', 'nobody is in all three');
  t.match(e.message, /approval rules R1 and R2 and R3/);
  t.equal(await c.fyo.db.count('AgentApproval'), before, 'nothing is asked');
});

withCompany('359: rules made after the approval', async (t, c) => {
  const name = await c.sale(900);
  const id = await c.ask(name);
  await c.decide(id);
  await c.rules(rule(['owner'], '500'));
  t.equal(
    await told(() => c.post(name)),
    'APPROVAL_RULES_NOT_MET BEFORE_RULES',
    'it was not decided under any rule'
  );
  t.match(
    (await c.view(id)).rulesNotMet,
    /without the approval rules \(before there were any, or with an older Pacioli\)/
  );
  const again = await c.ask(name);
  t.notEqual(again, id, 'asked again, it is a new request');
  await c.decide(again);

  await c.rules(rule([c.lan], '500'));
  t.equal(
    await told(() => c.post(name)),
    'APPROVAL_RULES_NOT_MET NOT_MET',
    'the rule now asks for somebody else'
  );
  await c.decide(await c.ask(name), c.lan);
  await c.rules(rule([c.lan], '400'));
  await c.post(name);
  t.ok(await c.posted(name), 'an earlier version of the chain is good');

  const small = await c.sale(100);
  await c.knex(APPROVAL_RULE_SET).select();
  const plain = await c.ask(small);
  await c.decide(plain);
  await c.post(small);
  t.ok(await c.posted(small), 'what no rule covers goes on as before');
});

withCompany('359: while the rules can’t be trusted', async (t, c) => {
  await c.rules(rule([c.lan], '500'));
  const ready = await c.sale(100);
  await c.decide(await c.ask(ready));
  await c.forge();
  const name = await c.sale(200);
  const { approval } = await c.request(name);
  t.ok(approval.rulesUnverified, 'asking works, and says so');
  t.equal(
    await told(() => c.decide(approval.id)),
    'APPROVAL_RULES_UNVERIFIED changed',
    'nothing is approved'
  );
  t.match(
    await told(() => c.post(ready)),
    /^APPROVAL_RULES_UNVERIFIED/,
    'nothing posts, approved or not, covered or not'
  );
  t.notOk(await c.posted(ready));
  const no = await c.ask(await c.sale(300));
  await c.decide(no, c.minh, 'reject');
  t.equal((await rowOf(c.fyo, no)).status, 'rejected', 'rejecting works');
  await c.confirm();
  await c.post(ready);
  t.ok(await c.posted(ready), 'after the owner’s confirmation it goes on');
  await c.decide(approval.id);
});

withCompany('359: under rules that were put aside', async (t, c) => {
  await c.rules(rule([c.lan], '500'));
  const big = await c.sale(900);
  const small = await c.sale(100);
  const id = await c.ask(big);
  await c.decide(id, c.lan);
  await c.decide(await c.ask(small));
  await c.knex(APPROVAL_RULE_SET).del();
  t.equal(await told(() => c.post(big)), 'APPROVAL_RULES_UNVERIFIED unsigned');
  await c.confirm({ rules: [rule([c.lan], '700')] });
  for (const name of [big, small])
    t.equal(
      await told(() => c.post(name)),
      'APPROVAL_RULES_NOT_MET PUT_ASIDE',
      'signed by the right person, but not under rules that count'
    );
  t.match((await c.view(id)).rulesNotMet, /put aside/);
  const again = await c.ask(big);
  t.notEqual(again, id);
  await c.decide(again, c.lan);
  await c.post(big);
  t.ok(await c.posted(big), 'asked and approved again, it posts');
});

withCompany('359: a sign-in changed in the file', async (t, c) => {
  await c.rules(rule([c.lan, c.minh], '500'));
  const big = await c.ask(await c.sale(900));
  const small = await c.ask(await c.sale(100));
  await c
    .knex('ApproverCredential')
    .where({ name: c.lan })
    .update({ tokenDigest: 'a'.repeat(64) });
  await loadPersonCredentials(c.fyo);
  const tries = async (code: string) => {
    for (const id of [big, small])
      for (const decision of ['approve', 'reject'] as const)
        t.equal(
          await told(() => c.decide(id, c.lan, decision)),
          code,
          `Lan’s sign-in can’t ${decision}, covered or not`
        );
  };
  await tries('SIGN_IN_UNVERIFIED');
  // Issue 365: even with the key's signature on it, the rules know another.
  const [changed] = await signInRows(c.fyo, c.lan);
  await c
    .knex('ApproverCredential')
    .where({ name: c.lan })
    .update({ signature: signatureOf(TOKEN, changed) });
  await tries('FORBIDDEN SIGN_IN_CHANGED');
  const v = await c.view(big);
  t.deepEqual(v.whoCanApprove, [{ id: c.minh, name: 'Minh' }]);
  t.deepEqual(v.signInsChanged, [{ id: c.lan, name: 'Lan' }]);
  await c.decide(big, c.minh);
  await c.decide(small);
  t.pass('everybody else goes on');
  // No rule names Lan any more; the sign-in is still known.
  await c.rules(rule([c.minh], '500'));
  t.equal(
    await told(async () => c.decide(await c.ask(await c.sale(50)), c.lan)),
    'FORBIDDEN SIGN_IN_CHANGED',
    'held to it after no rule names them'
  );
});

withCompany('359: a sign-in revoked', async (t, c) => {
  await c.rules(rule([c.lan], '500'));
  await revokeCredential(c.fyo, c.lan, c.who);
  // Put back in the file by hand: the rules still know.
  await c
    .knex('ApproverCredential')
    .where({ name: c.lan })
    .update({ revokedAt: null, revokedBy: null });
  await loadPersonCredentials(c.fyo);
  const id = await c.ask(await c.sale(100));
  t.equal(
    await told(() => c.decide(id, c.lan)),
    'APPROVER_TOKEN_INVALID',
    'the revoke holds'
  );
  t.equal(
    await told(async () => c.ask(await c.sale(900))),
    'BUSINESS_RULE_VIOLATION NOBODY_CAN_APPROVE',
    'and the rule is left with nobody'
  );
});

withCompany('359: what is counted', async (t, c) => {
  const cash = await c.leaf({ accountType: 'Cash' });
  const bank = await c.leaf({ accountType: 'Bank' });
  await c.rules(
    rule([c.lan], '500', {
      schemaName: 'Payment',
      action: 'submit',
      paymentType: 'pay',
    }),
    rule([c.lan], '500', { schemaName: 'JournalEntry', action: 'submit' }),
    rule([c.minh], '500', { schemaName: 'any', action: 'cancel' })
  );
  const applied = async (name: string, schemaName: string, more?: Any) => {
    const { approval } = await c.request(name, schemaName, more);
    return [
      (approval.rulesApply ?? []).map((r: Any) => r.rule).join(),
      approval.counted?.what,
      approval.counted?.amount,
    ];
  };
  t.deepEqual(await applied(await c.payment('Pay', 501), 'Payment'), [
    'R1',
    'payment',
    '501.00',
  ]);
  t.deepEqual(
    (await applied(await c.payment('Receive', 501), 'Payment'))[0],
    '',
    'money in: the rule is for money out'
  );
  t.deepEqual(
    await applied(
      await c.journal(
        [cash, 300, 0],
        [cash, 0, 300],
        [bank, 300, 0],
        [cash, 0, 300]
      ),
      'JournalEntry'
    ),
    // Issue 375: money leaves the cash account, so it is a payment made too.
    ['R1,R2', 'moneyOut', '600.00'],
    'a journal entry can’t be made smaller by netting'
  );
  const [untyped] = await judge(c.fyo, (await rulesInForce(c.fyo))!, [
    {
      schemaName: 'Payment',
      name: 'PAY-X',
      action: 'submit',
      content: { amount: '501.00', paymentType: null },
      posting: () => [],
      asked: null,
    },
  ]);
  t.equal(untyped.applies[0]?.rule, 'R1', 'a payment without a type is both');
  const name = await c.sale(900);
  await c.decide(await c.ask(name));
  await c.post(name);
  const { approval } = await c.request(name, 'SalesInvoice', {
    action: 'cancel',
  });
  t.deepEqual(approval.rulesApply[0].rule, 'R3', 'a cancel, of any kind');
  t.deepEqual(approval.counted, { what: 'total', amount: '900.00' });
  t.equal(await told(() => c.decide(approval.id)), 'RULE_NOT_MET');
  await c.decide(approval.id, c.minh);
  await c.tool('cancel_document', { schemaName: 'SalesInvoice', name });

  const entry = await c.journal([bank, 400, 0], [cash, 0, 400]);
  await c.decide(await c.ask(entry, 'JournalEntry'));
  await c.post(entry, 'JournalEntry');
  t.equal(
    (await applied(entry, 'JournalEntry', { action: 'cancel' }))[0],
    '',
    'its debits, read from the ledger, are not above the limit'
  );
});

withCompany('359: a batch', async (t, c) => {
  await c.rules(rule([c.lan], '500'), rule([c.minh], '5000'));
  const names = [await c.sale(100), await c.sale(900)];
  const batch = await c.askAll(...names);
  t.deepEqual(batch.whoCanApprove, [{ id: c.lan, name: 'Lan' }]);
  const e = await refusal(() => c.decideAll(batch.id));
  t.equal(e.code, 'RULE_NOT_MET', 'one document is enough');
  t.match(e.message, /1 of its 2 documents, such as SalesInvoice/);
  t.equal((await getBatch(c.fyo, batch.id))!.status, 'pending');
  await c.decideAll(batch.id, c.lan);
  t.ok((await getBatch(c.fyo, batch.id))!.rulesVersion, 'signed with it');
  await c.rules(rule([c.minh], '500'));
  t.equal(
    await told(() => c.post(names[1])),
    'APPROVAL_RULES_NOT_MET NOT_MET',
    'the rule changed since'
  );
  t.ok(
    ((await describeBatch(c.fyo, (await getBatch(c.fyo, batch.id))!)) as Any)
      .rulesNotMet,
    'and the batch says so'
  );
  const again = await c.askAll(...names);
  t.notEqual(again.id, batch.id, 'asked again, it is a new batch');
  await c.decideAll(again.id, c.minh);
  await c.tool('submit_batch', { batchId: again.id });
  t.ok((await c.posted(names[0])) && (await c.posted(names[1])), 'posted');

  await c.rules(rule([c.lan, c.minh], '500'));
  t.deepEqual(
    (await c.askAll(await c.sale(900), await c.sale(901))).whoCanApprove.map(
      (p: Any) => p.name
    ),
    ['Lan', 'Minh'],
    'two people who could each approve all of it'
  );

  await c.rules(
    rule([c.lan], '500'),
    rule([c.minh], null, { schemaName: 'Payment', action: 'submit' })
  );
  const mixed = [
    { schemaName: 'SalesInvoice', name: await c.sale(900) },
    { schemaName: 'Payment', name: await c.payment('Pay', 10) },
  ];
  const none = await refusal(() =>
    c.tool('request_batch_approval', { documents: mixed })
  );
  t.equal(none.details?.reason, 'NOBODY_CAN_APPROVE_ALL');
  t.match(none.message, /separate batches/);
});

withCompany('359: a batch posted halfway', async (t, c) => {
  await c.rules(rule(['owner'], '500'));
  const names: string[] = [];
  for (let i = 0; i < 4; i++) names.push(await c.sale(900 + i));
  const batch = await c.askAll(...names);
  await c.decideAll(batch.id);
  await c.post(names[0]);
  await c.rules(rule([c.lan], '500'));
  const out = await c.tool('submit_batch', { batchId: batch.id });
  t.equal(out.complete, false, 'the rest of it stops');
  t.equal(out.stoppedAt.code, 'APPROVAL_RULES_NOT_MET');
  t.match(
    JSON.stringify(out.stoppedAt),
    /asks for: Lan\. Request a new approval/
  );
  const view = (await describeBatch(
    c.fyo,
    (await getBatch(c.fyo, batch.id))!
  )) as Any;
  t.match(view.rulesNotMet, /asks for: Lan/, 'the batch says so');
  const again = await c.askAll(...names.slice(1));
  t.notEqual(again.id, batch.id, 'the three left are asked for again');
  await c.decideAll(again.id, c.lan);
  await c.tool('submit_batch', { batchId: again.id });
  for (const name of names) t.ok(await c.posted(name), `${name} posted`);
});

withCompany('359: nobody who can sign in now', async (t, c) => {
  await c.rules(rule([c.lan], '500'));
  const id = await c.ask(await c.sale(900));
  await revokeCredential(c.fyo, c.lan, c.who);
  const e = await refusal(() => c.decide(id));
  t.equal(e.code, 'RULE_NOT_MET');
  t.match(e.message, /by nobody who can sign in now: the owner has to change/);
});

test('359: a till session can’t be split', async (t) => {
  const js = ['Lan', 'Minh'].map((name, i) => ({
    of: { schemaName: 'SalesInvoice', name: `SINV-${i}` },
    counted: { what: 'total', amount: '900.00' },
    applies: [{ rule: `R${i + 1}`, above: null, approvers: [name] }],
    whoCanApprove: [{ id: name, name }],
    signInsChanged: [],
  })) as Any;
  const words = async (till: boolean) =>
    (
      await refusal(async () =>
        assertSomebodyCanApprove(null as Any, js, 'documents', till)
      )
    ).message as string;
  t.match(await words(false), /Ask for them in separate batches/);
  t.match(await words(true), /the owner, who has to change the rules so that/);
  t.notOk(/separate batches/.test(await words(true)));
  t.end();
});

withCompany('359: a purchase order’s confirm', async (t, c) => {
  await c.rules(
    rule([c.lan], '500', { schemaName: 'PurchaseOrder', action: 'confirm' })
  );
  const order = async (rate: number) =>
    (
      await c.tool('create_draft_purchase_order', {
        party: 'Seller',
        date: DAY,
        items: [
          { item: 'Service', quantity: 1, rate: `${rate}.00`, tax: null },
        ],
      })
    ).name as string;
  const signOff = async (name: string) =>
    ((await invokeAgentTool(c.fyo, 'get_order', { order: name })).result as Any)
      .order.signOff.required;
  const small = await order(500);
  t.equal(await signOff(small), false);
  await c.tool('confirm_order', { order: small });
  t.pass('not above the limit: no sign-off, as no threshold is set');
  const big = await order(501);
  t.equal(await signOff(big), true, 'above it: the rule asks');
  t.notEqual(
    await told(() => c.tool('confirm_order', { order: big })),
    'accepted'
  );
  const id = await c.ask(big, 'PurchaseOrder', { action: 'confirm' });
  t.equal(await told(() => c.decide(id)), 'RULE_NOT_MET');
  await c.decide(id, c.lan);
  await c.tool('confirm_order', { order: big });
  t.pass('confirmed with Lan’s sign-off');
  await c.forge();
  t.notEqual(
    await told(async () => c.tool('confirm_order', { order: await order(1) })),
    'accepted',
    'none is confirmed while the rules can’t be trusted'
  );
});

test('359: an app without the approval gate', async (t) => {
  const fyo = getTestFyo({ postingGate: null });
  await setupInstance(
    ':memory:',
    await resolveSetupWizardOptions(fyo, {
      companyName: 'Rules Test Co',
      bankName: 'Bank',
      country: 'United States',
      fiscalYearStart: '2026-01-01',
    } as Any),
    fyo
  );
  const knex: Any = await knexOf(fyo);
  await knex('SingleValue')
    .where({ fieldname: 'requirePostingApproval' })
    .update({ value: '0' });
  const settings = await fyo.doc.getDoc('AccountingSettings');
  await settings.load();
  const entry = fyo.doc.getNewDoc('JournalEntry', {
    entryType: 'Journal Entry',
    date: new Date(DAY),
    accounts: [
      { account: 'Cash', debit: fyo.pesa(1), credit: fyo.pesa(0) },
      { account: 'Sales', debit: fyo.pesa(0), credit: fyo.pesa(1) },
    ],
  });
  await entry.sync();
  const check = () => told(() => checkPostingGate(entry, 'submit'));
  t.equal(await check(), 'accepted', 'without rules, the setting decides');
  const row = {
    name: 'RULES-1',
    version: 1,
    rules: '[]',
    created: DAY,
    modified: DAY,
    createdBy: 'x',
    modifiedBy: 'x',
  };
  const columns = await knex(APPROVAL_RULE_SET).columnInfo();
  for (const [column, info] of Object.entries<Any>(columns))
    if (!(column in row) && !info.nullable && info.defaultValue === null)
      (row as Any)[column] = '';
  await knex(APPROVAL_RULE_SET).insert(row);
  t.equal(await check(), 'POSTING_GATE_MISSING', 'a rule, signed or not');
  await knex(APPROVAL_RULE_SET).del();
  await knex('ApproverAction').insert({
    name: 'APA-1',
    approverId: 'x',
    approverKind: 'human',
    reason: 'x',
    action: 'set_approval_rules',
    rulesVersion: 1,
    rulesHash: 'a'.repeat(64),
    created: DAY,
    modified: DAY,
    createdBy: 'x',
    modifiedBy: 'x',
  });
  t.equal(await check(), 'POSTING_GATE_MISSING', 'or something naming one');
  await fyo.close();
});
