/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-argument */
/**
 * Issue 268: what a withdrawal refuses and holds, one case for each line of it
 * that nothing else sees when it is missing. Names and amounts are made up.
 */
import { revokeCredential } from '../../server/credentials';
import { decideApproval, getApproval } from '../approvals';
import { postUiBatch } from '../approverPost';
import { getBatch } from '../batches';
import { invokeAgentTool } from '../invoke';
import { AGENT_TOOLS } from '../registry';
import { setOwnerApproverName } from '../selfApproval';
import { closeSession, openSession, recordSale } from '../till/tillWrites';
import { withdrawApproval } from '../withdraw';
import { withdrawView } from '../withdrawOffer';
import { withdrawalsIn } from '../withdrawals';
import type { Company } from './rulesCompany359';
import { INVOICE, rule, told, withCompany } from './rulesCompany359';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const SALE = 'SalesInvoice';
const ENTRY = 'JournalEntry';
const who = { approverKind: 'human' as const, reason: 'wrong' };
const withdraw = async (
  c: Company,
  id: string,
  by = c.lan,
  more: Any = {},
  ...passkey: Any[]
) =>
  (
    await withdrawApproval(
      c.fyo,
      id,
      { ...who, approverId: by === c.lan ? 'Lan' : 'human-1', ...more },
      by,
      ...passkey
    )
  ).withdrawal;
const approved = async (
  c: Company,
  name: string,
  schemaName = SALE,
  by = c.lan
) => {
  const id = await c.ask(name, schemaName);
  await c.decide(id, by);
  return id;
};
const change = (c: Company, name: string, rate: string) =>
  c.tool('update_draft_invoice', {
    ...{ schemaName: SALE, name, party: 'Buyer', date: '2026-03-02' },
    items: [{ item: 'Service', quantity: 1, rate, tax: null }],
  });
const entry = async (c: Company, amount = 10) =>
  c.journal(
    [await c.leaf({ rootType: 'Expense' }), amount, 0],
    [await c.leaf({ rootType: 'Income' }), 0, amount]
  );

withCompany('268, rule 1: an ended sign-in and a name', async (t, c) => {
  const id = await approved(c, await c.sale(300));
  await setOwnerApproverName(c.fyo, {
    ...who,
    approverId: 'Olga',
    value: 'Olga',
  });
  t.equal(
    await told(() => withdraw(c, id, 'owner', { approverId: 'Somebody' })),
    'APPROVER_NAME_MISMATCH'
  );
  await revokeCredential(c.fyo, c.lan, { ...who, approverId: 'Olga' });
  t.equal(await told(() => withdraw(c, id)), 'APPROVER_TOKEN_INVALID');
  t.equal(
    await told(() => withdraw(c, id, 'owner', { approverId: 'Olga' })),
    'CONFLICT LAPSED',
    'it posts nothing already'
  );
  t.deepEqual(await withdrawalsIn(c.fyo), []);
});

withCompany('268, rule 8: signed with a passkey', async (t, c) => {
  const name = await c.sale(301);
  const id = await c.ask(name);
  const passkey = {
    passkey: 'pk-1',
    passkeyStatement: '{}',
    passkeyAssertion: '{}',
  };
  await decideApproval(
    c.fyo,
    id,
    { ...who, decision: 'approve', approverId: 'Lan' },
    process.env.PACIOLI_APPROVER_TOKEN!,
    c.lan,
    passkey
  );
  t.equal(await told(() => withdraw(c, id)), 'PASSKEY_REQUIRED');
  t.equal(
    await told(() => withdraw(c, id, c.lan, {}, passkey)),
    'accepted',
    'with one it is'
  );
});

withCompany('268: nothing to withdraw', async (t, c) => {
  const name = await c.sale(302);
  const id = await c.ask(name);
  t.equal(await told(() => withdraw(c, id)), 'CONFLICT NOT_APPROVED');
  await c.decide(id, c.lan);
  const [row] = await c.knex('AgentApproval').where({ name: id });
  await c.knex('AgentApproval').where({ name: id }).update({ signature: '0' });
  t.equal(await told(() => withdraw(c, id)), 'CONFLICT NOT_CHECKED');
  await c
    .knex('AgentApproval')
    .where({ name: id })
    .update({ signature: row.signature });
  t.equal(await told(() => withdraw(c, id)), 'accepted');

  await c.tool('set_budget', {
    ...{ name: 'Plan', fromDate: '2026-01-01', toDate: '2026-12-31' },
    annual: [{ account: await c.leaf({ rootType: 'Expense' }), amount: '12' }],
  });
  const plan = await c.ask('Plan', 'Budget');
  await c.decide(plan, c.lan);
  t.equal(await told(() => withdraw(c, plan)), 'CONFLICT IN_FORCE');
});

withCompany('268, rule 5: an entry that pays out', async (t, c) => {
  const expense = await c.leaf({ rootType: 'Expense' });
  const income = await c.leaf({ rootType: 'Income' });
  const cash = await c.leaf({ accountType: 'Cash' });
  const out = await approved(
    c,
    await c.journal([expense, 10, 0], [cash, 0, 10]),
    ENTRY
  );
  t.equal(
    await told(() => withdraw(c, out)),
    'VALIDATION_ERROR MONEY_NOT_ANSWERED'
  );
  const inn = await approved(
    c,
    await c.journal([cash, 11, 0], [income, 0, 11]),
    ENTRY
  );
  t.equal(await told(() => withdraw(c, inn)), 'accepted', 'money in');
  t.equal(
    await told(async () =>
      withdraw(c, await approved(c, await entry(c), ENTRY))
    ),
    'accepted',
    'no money'
  );
});

withCompany('268: a request from before it does not stand', async (t, c) => {
  const name = await c.sale(303);
  const id = await approved(c, name);
  await change(c, name, '1.00');
  const older = await c.ask(name);
  await change(c, name, '303.00');
  await withdraw(c, id, c.lan, { then: 'change' });
  await change(c, name, '1.00');
  const now = await c.ask(name);
  t.notEqual(now, older, 'nobody could approve that one');
  await c.decide(now, c.lan);
  await c.post(name);
  t.ok(await c.posted(name));

  const [a, b] = [await c.sale(304), await c.sale(305)];
  const batch = await c.askAll(a, b);
  await c.decideAll(batch.id, c.lan);
  await change(c, a, '2.00');
  const olderBatch = await c.askAll(a, b);
  await change(c, a, '304.00');
  await withdraw(c, batch.id, c.lan, { then: 'change' });
  await change(c, a, '2.00');
  t.notEqual((await c.askAll(a, b)).id, olderBatch.id, 'nor in a batch');
});

withCompany('268: one like it, older and later', async (t, c) => {
  const [first, second] = [await c.sale(90), await c.sale(90)];
  const id = await c.ask(first);
  const older = await c.ask(second);
  const batch = await c.askAll(await c.sale(90), await c.sale(5));
  await c.decide(id, c.lan);
  await withdraw(c, id);
  const inBatch = async () =>
    (await invokeAgentTool(c.fyo, 'get_batch_approval', { id: batch.id }))
      .result as Any;
  t.notOk((await c.view(older)).needsPerson, 'asked for before: as it was');
  t.notOk(JSON.stringify(await inBatch()).includes('"needsPerson":true'));
  const later = await c.view(await c.ask(await c.sale(90)));
  t.equal(later.needsPerson, true, 'after it: a person');
});

withCompany('268, rule 3: an entry made anew', async (t, c) => {
  const id = await approved(c, await entry(c, 44), ENTRY);
  const w = await withdraw(c, id, c.lan, { then: 'change' });
  await c.tool('discard_draft', {
    ...{ schemaName: ENTRY, name: w.documents[0].name },
  });
  const again = await c.ask(await entry(c, 44), ENTRY);
  t.equal(
    await told(() => c.decide(again, c.minh)),
    'BUSINESS_RULE_VIOLATION NEEDS_WITHDRAWER',
    'the same content, once the other draft is gone'
  );
  t.equal(await told(() => c.decide(again, c.lan)), 'accepted');
});

withCompany('268, rule 3: made anew after more than a week', async (t, c) => {
  const id = await approved(c, await entry(c, 45), ENTRY);
  const w = await withdraw(c, id, c.lan, { then: 'change' });
  await c.tool('discard_draft', {
    ...{ schemaName: ENTRY, name: w.documents[0].name },
  });
  await c
    .knex('ApproverAction')
    .where({ name: w.id })
    .update({ created: '2026-01-05T05:00:00.000Z' });
  const again = await c.ask(await entry(c, 45), ENTRY);
  t.equal(
    await told(() => c.decide(again, c.minh)),
    'BUSINESS_RULE_VIOLATION NEEDS_WITHDRAWER',
    'the same content has no end'
  );
});

withCompany('268: a new request that cannot be made', async (t, c) => {
  const name = await c.sale(306);
  const id = await approved(c, name);
  await c.knex('SalesInvoiceItem').where({ parent: name }).del();
  const cache = c.fyo.doc as Any;
  cache.docs = new cache.docs.constructor();
  const w = await withdraw(c, id);
  t.equal(w.newRequest, null, 'none');
  t.equal((await withdrawalsIn(c.fyo)).length, 1, 'and withdrawn all the same');
});

withCompany('268: an act that nobody signed', async (t, c) => {
  const w = await withdraw(c, await approved(c, await c.sale(307)));
  const unsign = (id: string) =>
    c.knex('ApproverAction').where({ name: id }).update({ signature: '0' });
  await unsign(w.id);
  t.equal(
    await told(() => c.decide(w.newRequest!.id, c.lan)),
    'BUSINESS_RULE_VIOLATION NEEDS_WITHDRAWER',
    'lets nobody but the owner approve'
  );
  t.equal(await told(() => c.decide(w.newRequest!.id)), 'accepted');

  // Its new request keeps the old place in the sums only if it is signed.
  await c.rules({ ...rule([c.minh], '1000', INVOICE), together: 30 });
  const place = async (isSigned: boolean, more: Any) => {
    const first = await approved(c, await c.sale(600, more), SALE, 'owner');
    await approved(c, await c.sale(500, more), SALE, c.minh);
    const v = await withdraw(c, first, 'owner');
    if (!isSigned) await unsign(v.id);
    return told(() => c.decide(v.newRequest!.id));
  };
  for (const name of ['Buyer2', 'Buyer3'])
    await c.tool('create_party', { name, role: 'Customer' });
  const [signed, unsigned] = [
    await place(true, { party: 'Buyer3' }),
    await place(false, { party: 'Buyer2' }),
  ];
  t.deepEqual([signed, unsigned], ['accepted', 'RULE_NOT_MET']);
});

withCompany('268, rule 6: the event alone, in a batch', async (t, c) => {
  const [a, b] = [await c.sale(308), await c.sale(309)];
  const batch = await c.askAll(a, b);
  await c.decideAll(batch.id, c.lan);
  await withdraw(c, batch.id, c.lan, { then: 'change' });
  await c.knex('ApproverAction').where({ action: 'approval_withdrawn' }).del();
  t.equal(await told(() => c.post(a)), 'APPROVAL_WITHDRAWN WITHDRAWN');
  t.notOk(await c.posted(a));
});

withCompany('268: a credit note after a withdrawn cancel', async (t, c) => {
  const credit = async (total: number, isWithdrawn: boolean) => {
    const name = await c.sale(total);
    await c.decide(await c.ask(name));
    await c.post(name);
    if (isWithdrawn) {
      const id = await c.ask(name, SALE, { action: 'cancel' });
      await c.decide(id, c.lan);
      await withdraw(c, id);
    }
    const doc = (await (
      (await c.fyo.doc.getDoc(SALE, name)) as Any
    ).getReturnDoc()) as Any;
    doc.date = new Date('2026-03-03');
    doc.returnReason = 'given back';
    await doc.sync();
    const id = await c.ask(String(doc.name));
    return told(() => c.decide(id, 'owner', 'approve', 'delegate'));
  };
  t.equal(await credit(310, false), 'accepted', 'without one: a Delegate can');
  t.notEqual(await credit(311, true), 'accepted', 'not another way round it');
});

/** Rule 9. A new tool that writes a draft has to be put in one of the two. */
const HELD = [
  'attach_source',
  'discard_draft',
  'set_journal_links',
  'update_draft_invoice',
  'update_draft_order',
  'update_draft_stock_document',
];
/** A quote and a budget draft aren't approved so; an answer may still come. */
const OPEN = [
  'discard_budget_draft',
  'link_question_draft',
  'update_draft_quote',
];
withCompany('268, rule 9: every tool that writes a draft', async (t, c) => {
  const writing = Object.values(AGENT_TOOLS)
    .filter(
      (x) => x.kind === 'write' && !/^(create_|draft_|redraft)/.test(x.name)
    )
    .map((x) => x.name)
    .filter((x) => /draft|^set_journal|^attach/.test(x));
  t.deepEqual(writing.sort(), [...HELD, ...OPEN].sort(), 'none is missing');
  const ref = { schemaName: ENTRY, name: await entry(c) };
  const source = (seq: number) => ({
    ...{ fileName: `a${seq}.csv`, mediaType: 'text/csv' },
    contentBase64: Buffer.from(`a,b\n1,${seq}\n`).toString('base64'),
  });
  const ok = 'accepted';
  const held = 'APPROVAL_WITHDRAWN WAITS_AFTER_WITHDRAWAL';
  const attach = (n: number) =>
    told(() => c.tool('attach_source', { ...ref, ...source(n) }));
  const links = () =>
    told(() => c.tool('set_journal_links', { name: ref.name, links: [] }));
  const before = [await attach(1), await links()];
  t.notOk(before.includes(held), 'free before');
  await withdraw(c, await approved(c, ref.name, ENTRY));
  t.deepEqual([await attach(2), await links()], [held, held]);

  const order = {
    ...{ party: 'Seller', date: '2026-03-02' },
    items: [{ item: 'Service', quantity: 1, rate: '40.00', tax: null }],
  };
  const { name } = await c.tool('create_draft_purchase_order', order);
  await (
    await c.fyo.doc.getDoc('AccountingSettings')
  ).setAndSync('purchaseOrderApprovalAbove', c.fyo.pesa(1));
  const update = () =>
    told(() => c.tool('update_draft_order', { name, ...order }));
  t.equal(await update(), ok);
  const id = await c.ask(name, 'PurchaseOrder', { action: 'confirm' });
  await c.decide(id, c.lan);
  await withdraw(c, id);
  t.equal(await update(), held);

  await c.tool('create_item', {
    ...{ name: 'Goods', for: 'Both', itemType: 'Product', tax: null },
    ...{ trackItem: true },
    incomeAccount: await c.leaf({ rootType: 'Income' }),
  });
  const [{ name: location }] = (await c.fyo.db.getAllRaw('Location', {
    fields: ['name'],
  })) as { name: string }[];
  const goods = {
    ...{ party: 'Seller', date: '2026-03-02' },
    items: [{ item: 'Goods', quantity: 1, rate: '40.00', location }],
  };
  const receipt = (await c.tool('create_draft_purchase_receipt', goods)).name;
  const pr = { schemaName: 'PurchaseReceipt', name: receipt };
  const stock = () =>
    told(() => c.tool('update_draft_stock_document', { ...pr, ...goods }));
  t.equal(await stock(), ok);
  await withdraw(c, await approved(c, receipt, 'PurchaseReceipt'));
  t.equal(await stock(), held);
});

withCompany('268, rule 6: a till session', async (t, c) => {
  const { fyo } = c;
  const item = await fyo.doc.getDoc('Item', 'Service');
  await item.setAndSync('rate', fyo.pesa(100));
  const [{ name: location }] = (await fyo.db.getAllRaw('Location', {
    fields: ['name'],
  })) as { name: string }[];
  await c.tool('set_till_settings', {
    ...{ till: 'Main till', customer: 'Buyer', location },
  });
  let n = 0;
  const key = () => ({ idempotencyKey: `till-holds-268-${++n}-abcdefgh` });
  const count = (notes: number) => [{ denomination: '100', count: notes }];
  const { session } = (await openSession(fyo, {
    ...{ ...key(), till: 'Main till', openedBy: 'Dee', openingCount: count(1) },
  })) as Any;
  const id = String(session.name ?? session.id ?? session);
  const sell = async (quantity: number) =>
    (
      (await recordSale(fyo, id, {
        ...{ ...key(), draftedBy: 'Dee', customer: 'Buyer' },
        lines: [{ item: 'Service', quantity }],
        payments: [{ method: 'Cash', amount: String(100 * quantity) }],
      } as Any)) as Any
    ).sale.invoice as string;
  const first = await sell(1);
  await sell(2);
  const close = async () =>
    (
      (await closeSession(fyo, id, {
        ...{ ...key(), closingCount: count(4), cashOut: null },
        ...{ closedBy: 'Dee', expectedDifference: '0' },
      } as Any)) as Any
    ).batch.id as string;
  const batch = await close();
  await c.decideAll(batch, c.lan);
  t.equal(
    await told(() =>
      withdraw(c, batch, c.lan, {
        documents: [{ schemaName: SALE, name: first }],
      })
    ),
    'BUSINESS_RULE_VIOLATION WHOLE_BATCH',
    'its documents post together'
  );
  const { withdraw: offer } = await withdrawView(fyo, batch, 'owner');
  t.ok(offer!.documents.length > 1);
  t.notOk(
    offer!.documents.some((d) => d.pays || d.receives),
    'nobody is asked whether a till’s money was sent'
  );
  const w = await withdraw(c, batch);
  t.equal(w.newRequest, null, 'its cashier asks again, from its page');
  await told(() => postUiBatch(fyo, batch, 'Dee'));
  t.notOk(await c.posted(first));
  const again = await close();
  t.notEqual(again, batch);
  t.notEqual(await told(() => c.decideAll(again, c.minh)), 'accepted');
  await c.decideAll(again, c.lan);
  await postUiBatch(fyo, again, 'Dee');
  t.ok(await c.posted(first));
  t.equal((await getBatch(fyo, batch))!.status, 'approved');
  t.equal(await getApproval(fyo, batch), null);
});
