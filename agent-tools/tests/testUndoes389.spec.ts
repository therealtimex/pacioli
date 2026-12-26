/**
 * Issue 389: after a person rejected the cancel of a document, only a person
 * approves a draft that undoes it another way (undoesRejected.ts). All names
 * and figures are made up (shared rule 9).
 */
/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-argument */
import type { Test } from 'tape';
import { revokeCredential } from '../../server/credentials';
import { postingContent } from '../approvals';
import { decideBatch } from '../batches';
import { invokeAgentTool } from '../invoke';
import { finishDecision, startDecision } from '../passkeyDecisions';
import { rejectedUndone, undoesNote } from '../undoesRejected';
import { Person } from './passkeyPerson360';
import { signer } from './passkeyRules360';

import {
  Company,
  DAY,
  TOKEN,
  refusal,
  rule,
  withCompany,
} from './rulesCompany359';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const SALE = 'SalesInvoice';
const JE = 'JournalEntry';
const PAY = 'Payment';
const NEEDS = 'DRAFT_NEEDS_PERSON';

const steps = (c: Company) => {
  const wait = () => new Promise((done) => setTimeout(done, 5));
  const post = async (name: string, schemaName = SALE) => {
    await c.decide(await c.ask(name, schemaName));
    await c.post(name, schemaName);
    return name;
  };
  const posted = async (rate: number) => post(await c.sale(rate));
  /** Asked before the note is drafted: a draft note refuses the request. */
  const cancel = (name: string, schemaName = SALE) =>
    c.ask(name, schemaName, { action: 'cancel' });
  const reject = async (id: string, kind?: string) => {
    await wait();
    await c.decide(id, 'owner', 'reject', kind);
    await wait();
    return id;
  };
  /** A person's no to the cancel, or a Delegate's. */
  const no = async (name: string, schemaName = SALE, kind?: string) =>
    reject(await cancel(name, schemaName), kind);
  const line = (account: string, side: 'debit' | 'credit', of: number) => ({
    account,
    [side]: `${of}.00`,
  });
  const against = (name: string, schemaName = SALE) => ({
    against: { schemaName, name },
  });
  return {
    wait,
    post,
    posted,
    no,
    cancel,
    reject,
    line,
    against,
    note: (invoice: string, more: Any = {}) =>
      c.tool('create_draft_credit_note', {
        invoiceType: SALE,
        invoice,
        date: DAY,
        returnReason: 'made up',
        ...more,
      }),
    entry: (lines: Any[], more: Any = {}) =>
      c.tool('create_draft_journal_entry', { date: DAY, lines, ...more }),
    pay: (invoice: string, amount: number, more: Any = {}) =>
      c.tool('create_draft_payment', {
        invoiceType: SALE,
        invoice,
        amount: `${amount}.00`,
        date: DAY,
        paymentMethod: 'Cash',
        ...more,
      }),
    delegate: (id: string) => () =>
      c.decide(id, 'owner', 'approve', 'delegate'),
    batch: async (...documents: [string, string][]) =>
      (
        await c.tool('request_batch_approval', {
          documents: documents.map(([schemaName, name]) => ({
            schemaName,
            name,
          })),
        })
      ).batch.id as string,
    delegateAll: (id: string) =>
      decideBatch(
        c.fyo,
        id,
        {
          decision: 'approve',
          approverId: 'delegate-1',
          approverKind: 'delegate',
          reason: 'checked',
        },
        TOKEN
      ),
    readBatch: async (id: string): Promise<Any> =>
      (await invokeAgentTool(c.fyo, 'get_batch_approval', { id })).result,
    account: async (name: string, accountType: string | null, like: string) => {
      const [{ parentAccount }] = (await c.fyo.db.getAllRaw('Account', {
        fields: ['parentAccount'],
        filters: { name: like },
      })) as Any[];
      await c.tool('create_account', {
        name,
        parentAccount,
        isGroup: false,
        ...(accountType ? { accountType } : {}),
      });
      return name;
    },
  };
};
type Steps = ReturnType<typeof steps>;
const on = (
  name: string,
  run: (t: Test, c: Company, x: Steps) => Promise<void>
) => withCompany(`389: ${name}`, (t, c) => run(t, c, steps(c)));

/** What was found of one request: the document it undoes, or null. */
const undoes = async (c: Company, schemaName: string, name: string) => {
  const { approval } = await c.request(name, schemaName);
  const found = approval.rejectedBefore?.last[0]?.undoes ?? null;
  return { id: approval.id as string, person: !!approval.needsPerson, found };
};

on('a credit note for a rejected cancel', async (t, c, x) => {
  const sale = await x.posted(900);
  const free = await x.posted(800);
  const id = await x.no(sale);
  const note = await x.note(sale);
  t.deepEqual(
    note.undoes?.map((u: Any) => [u.schemaName, u.name, u.rejected, u.reason]),
    [[SALE, sale, id, 'checked']],
    'said when it is drafted'
  );
  t.match(
    note.undoes[0].words,
    /go on only if they want it: then a person has/
  );
  t.doesNotMatch(
    note.undoes[0].words,
    /don't undo/,
    'this draft is the other way'
  );
  const { approval } = await c.request(note.name);
  t.equal(approval.needsPerson, true);
  const last = approval.rejectedBefore.last[0];
  t.deepEqual(last.undoes, { schemaName: SALE, name: sale });
  t.equal(last.id, id);
  t.notOk('changed' in last || 'as' in last, 'nothing to compare it with');
  const said = await refusal(x.delegate(approval.id));
  t.equal(said.details?.reason, NEEDS);
  t.deepEqual(said.details?.documents[0].undoes, {
    schemaName: SALE,
    name: sale,
  });
  t.ok(
    said.message.includes(
      `${note.name}: a person rejected cancelling ${sale} in ${id}, and this draft takes ${sale} back`
    ),
    said.message
  );

  const other = await x.note(free);
  t.equal(other.undoes, undefined, 'another invoice: nothing to say');
  const all = await x.batch([SALE, other.name], [SALE, note.name]);
  const seen = await x.readBatch(all);
  t.equal(seen.needsPerson, true, 'in a batch too');
  t.deepEqual(seen.rejectedBefore.documents[0].undoes?.name, sale);
  t.equal((await refusal(() => x.delegateAll(all))).details?.reason, NEEDS);

  await c.decide(approval.id);
  await c.post(note.name);
  t.ok(await c.posted(note.name), 'a person can approve it');
});

on('a Delegate approved it before the no', async (t, c, x) => {
  const sale = await x.posted(900);
  const no = await x.cancel(sale);
  const note = (await x.note(sale)).name as string;
  const id = await c.ask(note);
  await x.delegate(id)();
  await x.reject(no);
  const said = await refusal(() => c.post(note));
  t.equal(said.code, 'APPROVAL_REJECTED');
  t.equal(said.details?.reason, 'NEEDS_PERSON');
  t.equal(said.details?.overruledBy?.undoes?.name, sale);
  t.ok(
    said.message.includes(`A person rejected cancelling ${sale} (${no}, `) &&
      said.message.includes(`don't undo ${sale} another way`),
    said.message
  );
  t.notOk(/Change the draft/.test(said.message), 'a change is no answer');
  t.notOk(await c.posted(note));
  t.equal((await c.view(id)).overruled?.undoes?.name, sale);
  const again = await c.request(note);
  t.equal(again.alreadyRequested, false);
  await c.decide(again.approval.id);
  await c.post(note);
  t.ok(await c.posted(note));
});

on('a batch leaves it out', async (t, c, x) => {
  const sale = await x.posted(900);
  const no = await x.cancel(sale);
  const note = (await x.note(sale)).name as string;
  const other = await c.sale(700);
  const all = await x.batch([SALE, note], [SALE, other]);
  await x.delegateAll(all);
  await x.reject(no);
  const out = await c.tool('submit_batch', { batchId: all });
  t.deepEqual(out.notPosted, [
    {
      schemaName: SALE,
      name: note,
      why: 'overruled',
      by: no,
      undoes: { schemaName: SALE, name: sale },
    },
  ]);
  t.ok(
    out.notPostedWords.includes(
      `${note} takes ${sale} back, adjusts it or settles it other than with money in an account from before the rejection, and a person rejected cancelling that in ${no}`
    ),
    out.notPostedWords
  );
  t.ok(/Don't undo another way/.test(out.notPostedWords));
  t.notOk(/change that draft first/.test(out.notPostedWords));
  t.ok(await c.posted(other), 'the other posts');
  t.notOk(await c.posted(note));
});

on('no rejection of a person that stands', async (t, c, x) => {
  const never = await x.posted(900);
  const byDelegate = await x.posted(800);
  await x.no(byDelegate, SALE, 'delegate');
  for (const sale of [never, byDelegate]) {
    const { id, person, found } = await undoes(
      c,
      SALE,
      (
        await x.note(sale)
      ).name
    );
    t.deepEqual([person, found], [false, null]);
    t.equal((await refusal(x.delegate(id))).code, 'accepted');
  }
});

on('what ends it: a person’s later yes', async (t, c, x) => {
  const sale = await x.posted(900);
  const no = await x.no(sale);
  const { approval } = await c.request(sale, SALE, {
    action: 'cancel',
    rejected: no,
    reason: 'The customer asked for it in writing.',
  });
  const note = (await x.note(sale)).name as string;
  const asked = await undoes(c, SALE, note);
  t.equal(asked.person, true, 'not a new request');
  t.equal(
    (await refusal(x.delegate(approval.id))).details?.reason,
    'CANCEL_NEEDS_PERSON',
    'a Delegate can’t give it'
  );
  // A person's no to the note would hold the next one (issue 383).
  await c.decide(asked.id, 'owner', 'reject', 'delegate');
  await c.tool('discard_draft', { schemaName: SALE, name: note });
  await c.decide(approval.id);
  const next = (await x.note(sale)).name as string;
  t.equal((await undoes(c, SALE, next)).person, false, 'but that yes');
  await c
    .knex('AgentApproval')
    .where({ name: approval.id })
    .update({ signature: '0'.repeat(64) });
  c.fyo.doc.removeFromCache('AgentApproval', approval.id);
  t.equal((await undoes(c, SALE, next)).person, true, 'one that is signed');
});

on('a yes that a passkey signed (issue 360)', async (t, c, x) => {
  const sale = await x.posted(900);
  const owner = new Person(c.fyo, {
    approverCredential: 'owner',
    approverId: 'human-1',
  });
  const { device: phone } = await owner.first();
  const cancels = { schemaName: SALE, action: 'cancel' };
  await signer(c, phone).save([
    { ...rule(['owner'], null, cancels), passkey: true },
  ]);
  // Rejecting needs no passkey, and stores none.
  const no = await x.no(sale);
  const { approval } = await c.request(sale, SALE, {
    action: 'cancel',
    rejected: no,
    reason: 'The customer asked for it in writing.',
  });
  const note = (await x.note(sale)).name as string;
  const held = await undoes(c, SALE, note);
  t.deepEqual(
    [held.person, held.found?.name],
    [true, sale],
    'the no counts in a company with passkeys'
  );
  t.equal((await refusal(x.delegate(held.id))).details?.reason, NEEDS);
  await c.decide(held.id, 'owner', 'reject', 'delegate');
  await c.tool('discard_draft', { schemaName: SALE, name: note });

  const byKey = await refusal(() => c.decide(approval.id));
  t.equal(byKey.code, 'PASSKEY_REQUIRED', 'the key alone is no yes');
  await x.wait();
  const asked = await startDecision(owner.here, {
    id: approval.id,
    by: await owner.name(phone),
    reason: 'checked',
  });
  const done = await finishDecision(
    owner.here,
    asked.ceremony,
    phone.sign({
      challenge: Buffer.from(asked.options.challenge, 'base64url'),
      signCount: owner.counts.get(phone) ?? 0,
    })
  );
  t.equal((done as Any).status, 'approved');
  const row = () => c.knex('AgentApproval').where({ name: approval.id });
  const [kept] = await row();
  t.ok(kept.passkey && kept.passkeyStatement, 'signed on the device');

  const next = (await x.note(sale)).name as string;
  const free = await undoes(c, SALE, next);
  t.equal(free.person, false, 'it ends the no, as one by the key does');
  await row().update({ passkey: null, passkeyStatement: null });
  c.fyo.doc.removeFromCache('AgentApproval', approval.id);
  t.equal((await undoes(c, SALE, next)).person, true, 'only as it was signed');
  await row().update({
    passkey: kept.passkey,
    passkeyStatement: kept.passkeyStatement,
  });
  c.fyo.doc.removeFromCache('AgentApproval', approval.id);
  await x.delegate(free.id)();

  // Revoked since: it could no longer cancel the invoice itself.
  const laptop = await owner.another(phone);
  const revoke = await owner.start({
    kind: 'revoke',
    by: await owner.name(laptop),
    revoked: await owner.name(phone),
  });
  await owner.sign(revoke, laptop);
  const since = await refusal(() => c.post(next));
  t.equal(since.details?.reason, 'NEEDS_PERSON', 'its passkey was revoked');
  t.notOk(await c.posted(next), 'the Delegate’s approval posts nothing');
  t.equal((await undoes(c, SALE, next)).person, true);
});

on('a yes that could no longer be used', async (t, c, x) => {
  const sale = await x.posted(900);
  const cancels = { schemaName: SALE, action: 'cancel' };
  const both = rule([c.minh, c.lan], null, cancels);
  await c.rules(both);
  const no = await x.no(sale);
  const { approval } = await c.request(sale, SALE, {
    action: 'cancel',
    rejected: no,
    reason: 'The customer asked for it in writing.',
  });
  await c.decide(approval.id, c.lan);
  const note = (await x.note(sale)).name as string;
  const draft = await c.fyo.doc.getDoc(SALE, note);
  const held = async () => !!(await undoesNote(c.fyo, draft)).undoes;
  t.equal(await held(), false, 'Lan’s yes ends the no');

  await c.rules(rule([c.minh], null, cancels));
  t.equal(await held(), true, 'not once the rules ask for somebody else');
  await c.rules(both);
  t.equal(await held(), false, 'they name Lan as well');
  const rules = () => c.knex('ApprovalRuleSet');
  const kept: Any[] = await rules();
  await rules().update({ signature: '0'.repeat(64) });
  t.equal(await held(), true, 'nor while the rules can’t be read');
  for (const { name, signature } of kept)
    await rules().where({ name }).update({ signature });
  t.equal(await held(), false, 'they can again');

  // From here no rule covers the cancel: only the revoking counts.
  await c.rules(rule([c.minh], null, { schemaName: PAY, action: 'submit' }));
  t.equal(await held(), false);
  const { approval: asked } = await c.request(note);
  await x.delegate(asked.id)();
  await revokeCredential(c.fyo, c.lan, c.who);
  const events = () =>
    c.knex('AgentApprovalEvent').where({ approval: approval.id });
  t.equal((await events()).length, 1, 'it lapsed');
  await events().update({ approval: 'APR-x' });
  t.equal(await held(), true, 'also where no lapse was written');
  await c.knex('AgentApprovalEvent').update({ approval: approval.id });
  const lan = () => c.knex('ApproverCredential').where({ name: c.lan });
  const [{ revokedAt }]: Any[] = await lan();
  await lan().update({ revokedAt: null });
  t.equal(await held(), true, 'and a lapse alone is enough');
  await lan().update({ revokedAt });
  const said = await refusal(() => c.post(note));
  t.equal(said.details?.reason, 'NEEDS_PERSON', 'Lan’s sign-in was revoked');
  t.notOk(await c.posted(note), 'the Delegate’s approval posts nothing');
  t.equal((await undoes(c, SALE, note)).person, true);
});

on('rejected twice', async (t, c, x) => {
  const cash = await c.leaf({ accountType: 'Cash' });
  const owed = await c.leaf({ accountType: 'Receivable' });
  const sale = await x.posted(900);
  const no = await x.no(sale);
  const between = await x.account('Third bank', 'Bank', cash);
  await x.wait();
  const { approval } = await c.request(sale, SALE, {
    action: 'cancel',
    rejected: no,
    reason: 'The customer asked for it in writing.',
  });
  await x.reject(approval.id);
  const { name } = await x.entry([
    x.line(between, 'debit', 900),
    { ...x.line(owed, 'credit', 900), party: 'Buyer', ...x.against(sale) },
  ]);
  const seen = await c.request(name, JE);
  t.equal(seen.approval.needsPerson, true, 'made after the first no');
  t.equal(seen.approval.rejectedBefore.count, 2, 'both are told');
});

on('an entry that names it', async (t, c, x) => {
  const cash = await c.leaf({ accountType: 'Cash' });
  const cost = await c.leaf({ rootType: 'Expense' });
  const wages = await x.post(
    await c.journal([cost, 900, 0], [cash, 0, 900]),
    JE
  );
  const no = await x.no(wages, JE);
  const lines = [x.line(cash, 'debit', 900), x.line(cost, 'credit', 900)];
  const linked = await x.entry(lines, {
    links: [{ schemaName: JE, name: wages }],
  });
  t.equal(linked.undoes?.[0].rejected, no, 'said when it is drafted');
  const seen = await undoes(c, JE, linked.name);
  t.deepEqual(seen.found, { schemaName: JE, name: wages });
  t.equal((await refusal(x.delegate(seen.id))).details?.reason, NEEDS);
  const words = await x.entry(lines, { userRemark: `Reversal of ${wages}` });
  t.equal(words.undoes, undefined);
  t.equal(
    (await undoes(c, JE, words.name)).found,
    null,
    'its words are not read: a known limit'
  );
});

on('an entry that settles it', async (t, c, x) => {
  const cash = await c.leaf({ accountType: 'Cash' });
  const cost = await c.leaf({ rootType: 'Expense' });
  const owed = await c.leaf({ accountType: 'Receivable' });
  const spare = await x.account('Till drawer', null, cash);
  const old = await x.account('Second bank', 'Bank', cash);
  await x.wait();
  const sale = await x.posted(900);
  await x.no(sale);
  const made = await x.account('Third bank', 'Bank', cash);
  await c.tool('change_account_type', { account: spare, accountType: 'Bank' });
  const settle = (...rows: [string, number][]) =>
    x.entry([
      ...rows.map(([account, of]) => x.line(account, 'debit', of)),
      {
        ...x.line(owed, 'credit', 900),
        party: 'Buyer',
        ...x.against(sale),
      },
    ]);
  const cases: [string, [string, number][], boolean][] = [
    ['money', [[cash, 900]], false],
    [
      'money on two accounts',
      [
        [cash, 1],
        [old, 899],
      ],
      false,
    ],
    ['written off', [[cost, 900]], true],
    [
      '1 in cash, the rest written off',
      [
        [cash, 1],
        [cost, 899],
      ],
      true,
    ],
    ['a bank account made since', [[made, 900]], true],
    ['one that got its type since', [[spare, 900]], true],
    [
      'one of them',
      [
        [cash, 1],
        [made, 899],
      ],
      true,
    ],
  ];
  for (const [what, rows, person] of cases) {
    const { name } = await settle(...rows);
    const seen = await undoes(c, JE, name);
    t.deepEqual(
      [seen.person, seen.found?.name ?? null],
      [person, person ? sale : null],
      what
    );
    t.equal(
      (await refusal(x.delegate(seen.id))).details?.reason,
      person ? NEEDS : undefined
    );
  }
});

on('a payment that writes it off', async (t, c, x) => {
  const cash = await c.leaf({ accountType: 'Cash' });
  const cost = await c.leaf({ rootType: 'Expense' });
  await c.fyo.singles.AccountingSettings!.setAndSync({
    writeOffAccount: cost,
    enablePartialPayment: true,
  } as Any);
  const sale = await x.posted(900);
  await x.no(sale);
  const made = await x.account('Third bank', 'Bank', cash);
  const nameOf = (r: Any) => (r.payment?.name ?? r.name) as string;
  const off = await x.pay(sale, 900, { cashAccount: cash, writeoff: '899.00' });
  t.equal(off.undoes?.[0].name, sale, 'said when it is drafted');
  const paid = await x.pay(sale, 900, { cashAccount: cash });
  t.equal(paid.undoes, undefined, 'paying isn’t undoing');
  const into = await x.pay(sale, 900, { cashAccount: made });
  for (const [what, draft, person] of [
    ['1 paid, the rest written off', off, true],
    ['paid', paid, false],
    ['into an account made since', into, true],
  ] as const) {
    const seen = await undoes(c, PAY, nameOf(draft));
    t.equal(seen.person, person, what);
    t.equal(
      (await refusal(x.delegate(seen.id))).details?.reason,
      person ? NEEDS : undefined
    );
  }
  // No tool drafts one between two money accounts; the rule holds it anyway.
  const bank = await c.leaf({ accountType: 'Bank' });
  const name = nameOf(paid);
  const content = postingContent(await c.fyo.doc.getDoc(PAY, name));
  const held = async (more: Any) => {
    const snapshot = { ...content, ...more };
    const draft = {
      schemaName: PAY,
      name,
      action: 'submit' as const,
      snapshot,
    };
    return (await rejectedUndone(c.fyo, [draft])).size > 0;
  };
  t.equal(await held({}), false, 'money and the party’s account');
  const both = { account: bank, paymentAccount: cash };
  t.equal(await held(both), true, 'two money accounts');

  const all = await x.batch([PAY, nameOf(off)], [SALE, await c.sale(5)]);
  t.equal((await refusal(() => x.delegateAll(all))).details?.reason, NEEDS);
});

on('known limits: money back, and goods of an invoice', async (t, c, x) => {
  const paid = await x.post(await c.payment('Receive', 300), PAY);
  await x.no(paid, PAY);
  const back = await undoes(
    c,
    PAY,
    await c.payment('Pay', 300, {
      party: 'Buyer',
      paymentAccount: await c.leaf({ accountType: 'Receivable' }),
    })
  );
  t.equal(back.person, false, 'paying the same money back isn’t held');
});

on('a return of goods', async (t, c, x) => {
  await c.fyo.singles.AccountingSettings!.setAndSync('enableInventory', true);
  await c.tool('create_item', {
    name: 'Gear',
    for: 'Both',
    itemType: 'Product',
    incomeAccount: await c.leaf({ rootType: 'Income' }),
    tax: null,
    trackItem: true,
  });
  const RECEIPT = 'PurchaseReceipt';
  const goods = async () =>
    x.post(
      (
        await c.tool('create_draft_purchase_receipt', {
          party: 'Seller',
          date: DAY,
          items: [
            { item: 'Gear', quantity: 2, location: 'Stores', rate: '10.00' },
          ],
        })
      ).name,
      RECEIPT
    );
  const back = async (name: string) =>
    c.tool('draft_stock_return', {
      against: { schemaName: RECEIPT, name },
      lines: [{ item: 'Gear', quantity: 1 }],
      date: DAY,
    });
  const [kept, free] = [await goods(), await goods()];
  const no = await x.no(kept, RECEIPT);
  const held = await back(kept);
  t.equal(held.undoes?.[0].rejected, no, 'said when it is drafted');
  const seen = await undoes(c, RECEIPT, held.name);
  t.deepEqual(seen.found, { schemaName: RECEIPT, name: kept });
  t.equal((await refusal(x.delegate(seen.id))).details?.reason, NEEDS);
  t.equal((await undoes(c, RECEIPT, (await back(free)).name)).person, false);
});

/** Issue 389, BE of the check of v0.4.62: the two refusals named each other. */
on('the yes to a credit note, then the cancel after all', async (t, c, x) => {
  const sale = await x.posted(900);
  const no = await x.no(sale);
  const note = (await x.note(sale)).name as string;
  const yes = await c.ask(note);
  await c.decide(yes);
  const cancel = () =>
    c.request(sale, SALE, {
      action: 'cancel',
      rejected: no,
      reason: 'the owner wants it after all',
    });
  const discard = () =>
    c.tool('discard_draft', { schemaName: SALE, name: note });

  const held = await refusal(cancel);
  t.ok(
    held.message.includes(`First discard the draft SalesInvoice ${note}`) &&
      held.message.includes(
        `${note} is in ${yes} (approved), so discard_draft refuses it for now.`
      ),
    held.message
  );
  const way = `request_batch_approval { documents: [{ schemaName: "SalesInvoice", name: "${note}" }] }`;
  t.ok(held.message.includes(way), 'and how it is freed');
  t.deepEqual(held.details?.inTheWay[0].held.by, [`${yes} (approved)`]);
  const refused = await refusal(discard);
  t.equal(refused.details?.draftCode, 'DRAFT_IN_APPROVAL');
  t.ok(refused.message.includes(way), refused.message);

  const same = await c.request(note);
  t.equal(same.approval.id, yes, 'asked the same way: only the old yes again');
  await x.wait();
  const again = await x.batch([SALE, note]);
  const waits = await refusal(discard);
  t.match(waits.message, /A pending one must be rejected first\./);
  await c.decideAll(again, 'owner', 'reject');
  await discard();
  t.notOk(await c.fyo.db.exists(SALE, note), 'the draft is gone');
  t.ok((await cancel()).approval.id, 'and the cancel is asked for');
});

on('the same with a yes to a batch', async (t, c, x) => {
  const note = await c.sale(900);
  const yes = await x.batch([SALE, note], [SALE, await c.sale(800)]);
  await c.decideAll(yes);
  const discard = () =>
    c.tool('discard_draft', { schemaName: SALE, name: note });
  const refused = await refusal(discard);
  t.ok(
    refused.message.includes(
      `(request_approval { schemaName: "SalesInvoice", name: "${note}" })`
    ),
    refused.message
  );
  await x.wait();
  await c.decide(await c.ask(note), 'owner', 'reject');
  await discard();
  t.notOk(await c.fyo.db.exists(SALE, note));
});

on('approved both ways, one of them by mistake', async (t, c, x) => {
  const note = await c.sale(900);
  const other = await c.sale(800);
  await c.decide(await c.ask(note));
  const alone = await x.batch([SALE, note]);
  const discard = () =>
    c.tool('discard_draft', { schemaName: SALE, name: note });
  const waits = await refusal(discard);
  t.ok(
    waits.message.endsWith(
      'A pending one must be rejected first. That takes the approved one back too.'
    ),
    waits.message
  );
  await c.decideAll(alone);
  const said = await refusal(discard);
  t.ok(
    said.message.includes(
      `one other in one batch (request_batch_approval { documents: [{ schemaName: "SalesInvoice", name: "${note}" }, …] }`
    ),
    said.message
  );
  await x.wait();
  const both = await x.batch([SALE, note], [SALE, other]);
  await c.decideAll(both, 'owner', 'reject');
  await discard();
  t.notOk(await c.fyo.db.exists(SALE, note), 'gone');
  await x.wait();
  await c.decide(await c.ask(other));
  await c.post(other);
  t.ok(await c.posted(other), 'and the other can still be approved');
});

on('approved singly, and in a batch with others', async (t, c, x) => {
  const note = await c.sale(900);
  await c.decide(await c.ask(note));
  await c.decideAll(await x.batch([SALE, note], [SALE, await c.sale(800)]));
  const said = await refusal(() =>
    c.tool('discard_draft', { schemaName: SALE, name: note })
  );
  t.ok(said.message.includes('ask for this draft alone in a batch ('));
});

on('the yes to a cancel, with an approved note in its way', async (t, c, x) => {
  const sale = await x.posted(900);
  const waits = await x.cancel(sale);
  const note = (await x.note(sale)).name as string;
  await c.decide(await c.ask(note));
  const said = await refusal(() => c.decide(waits));
  t.ok(
    said.message.includes(
      `ask for this draft alone in a batch (request_batch_approval { documents: [{ schemaName: "SalesInvoice", name: "${note}" }] })`
    ),
    said.message
  );
  await x.wait();
  await c.decideAll(await x.batch([SALE, note]), 'owner', 'reject');
  await c.tool('discard_draft', { schemaName: SALE, name: note });
  await c.decide(waits);
});
