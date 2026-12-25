/**
 * Issue 295: what a return in another currency takes of its invoice's rounding
 * is in what the approver sees and signs, and is what posts. Nothing else can
 * set it. Synthetic: 30.00 EUR at 1.1115, three returns of 10.00 EUR; the
 * last one posts 11.11, not 11.12.
 */
import { Invoice } from 'models/baseModels/Invoice/Invoice';
import { restoreForeignRest } from 'models/baseModels/Invoice/foreignRest';
import { fillForeignRest } from 'server/foreignRestOnOpen';
import {
  contentHashOf,
  documentContentOf,
  documentHash,
  getApproval,
} from '../approvals';
import { getBatchItems } from '../batches';
import { invokeAgentTool } from '../invoke';
import { finishDecision, startDecision } from '../passkeyDecisions';
import { knexOf } from './dbFailures';
import { Person } from './passkeyPerson360';
import { gate, gateOfTests, TOKEN, why } from './pointsBooks';
import { closingTest as test, returnsCompany, seeded } from './returnsWithin';
import type { Any } from './returnsWithin';

const REST = { largest: '0.01', lines: { 0: '0.01' }, taxes: {} };

/** As v0.4.55 worked a return out: nothing taken. */
async function asV0455<T>(run: () => Promise<T>): Promise<T> {
  const proto = Invoice.prototype as Any;
  Object.defineProperty(proto, '_foreignRest', {
    configurable: true,
    get: () => undefined,
    set: () => undefined,
  });
  try {
    return await run();
  } finally {
    delete proto._foreignRest;
  }
}

async function company(purchase = false) {
  const c = await returnsCompany('United States', { postingGate: gateOfTests });
  const [party, role, account] = purchase
    ? ['Maker abroad', 'Supplier', 'Maker']
    : ['Buyer abroad', 'Customer', 'Buyer'];
  await c.call('create_party', {
    name: party,
    role,
    currency: 'EUR',
    defaultAccount: await c.fyo.getValue('Party', account, 'defaultAccount'),
  });
  const schemaName = purchase ? 'PurchaseInvoice' : 'SalesInvoice';
  const g = gate({ fyo: c.fyo, write: c.call }, schemaName);
  const load = async (name: string) => {
    c.fyo.doc.removeFromCache(schemaName, name);
    return (await c.fyo.doc.getDoc(schemaName, name)) as Invoice;
  };
  const sell = (rate = 10) =>
    c.post([{ quantity: 3, rate }], { purchase, party, exchangeRate: 1.1115 });
  const drafts = async (invoice: Invoice, n: number) => {
    const names: string[] = [];
    for (let i = 0; i < n; i++) {
      const doc = await c.draftReturn(invoice, [1]);
      c.fyo.doc.removeFromCache(schemaName, doc.name!);
      names.push(doc.name!);
    }
    return names;
  };
  /** Its rows on the ledger, reversals too, in cents by account. */
  const net = async (...names: string[]) => {
    const out: Record<string, number> = {};
    for (const r of (await c.fyo.db.getAllRaw('AccountingLedgerEntry', {
      fields: ['account', 'debit', 'credit'],
      filters: { referenceName: ['in', names] },
    })) as Any[])
      out[r.account] =
        (out[r.account] ?? 0) + Math.round((r.debit - r.credit) * 100);
    return Object.fromEntries(Object.entries(out).filter(([, v]) => v));
  };
  const stored = async (name: string) =>
    (await c.fyo.db.getAllRaw(schemaName, {
      fields: ['foreignRest', 'baseGrandTotal'],
      filters: { name },
    })) as Any[];
  const cents = async (name: string) =>
    Math.round(Number((await stored(name))[0].baseGrandTotal) * 100);
  const rest = async (name: string) =>
    ((await stored(name))[0].foreignRest as string | null) ?? null;
  const signedOf = async (id: string) =>
    documentContentOf((await getApproval(c.fyo, id))!.snapshot as Any) as Any;
  const approveAndPost = async (name: string) => {
    const id = await g.ask(name);
    await g.decide(id);
    await g.post(name);
    return id;
  };
  return {
    ...c,
    g,
    load,
    sell,
    drafts,
    net,
    cents,
    rest,
    signedOf,
    approveAndPost,
    schemaName,
  };
}

for (const purchase of [false, true])
  test(`issue 295: asked for, approved and posted, ${
    purchase ? 'a bill' : 'a sale'
  }`, async (t) => {
    const c = await company(purchase);
    const invoice = await c.sell();
    const names = await c.drafts(invoice, 3);
    for (const name of names.slice(0, 2)) {
      const id = await c.approveAndPost(name);
      t.notOk('foreignRest' in (await c.signedOf(id)), `${name}: none signed`);
    }
    const before = await asV0455(async () =>
      documentHash(await c.load(names[1]))
    );
    t.equal(
      documentHash(await c.load(names[1])),
      before,
      'the hash of one that takes nothing is the one of v0.4.55'
    );
    const id = await c.g.ask(names[2]);
    const signed = await c.signedOf(id);
    t.deepEqual(signed.foreignRest, REST, 'the last: signed, by row');
    t.equal(Number(signed.baseGrandTotal), -11.11, 'and in its total');
    await c.g.decide(id);
    await c.g.post(names[2]);
    t.equal(await c.cents(names[2]), -1111, 'posted as approved');
    t.deepEqual(await c.net(invoice.name!, ...names), {}, 'nothing is left');
    await c.fyo.close();
    t.end();
  });

test('issue 295: a batch signs it on the return that takes it', async (t) => {
  const c = await company();
  const invoice = await c.sell();
  const names = await c.drafts(invoice, 3);
  const id = await c.g.askBatch(names);
  const items = (await getBatchItems(c.fyo, id)).map(
    (i) => documentContentOf(i.snapshot as Any) as Any
  );
  t.deepEqual(
    items.map((i) => i.foreignRest ?? null),
    [null, null, REST],
    'worked out after the ones the batch posts before it'
  );
  await c.g.decideBatch(id);
  t.notOk((await c.g.postBatch(id)).result.stoppedAt, 'it posts whole');
  t.deepEqual(await c.net(invoice.name!, ...names), {}, 'nothing is left');
  await c.fyo.close();
  t.end();
});

test('issue 295: approved before the update, posted after it', async (t) => {
  const c = await company();
  const invoice = await c.sell();
  const names = await c.drafts(invoice, 3);
  const ids = await asV0455(async () => {
    for (const name of names.slice(0, 1)) await c.approveAndPost(name);
    const second = await c.g.ask(names[1]);
    await c.g.decide(second);
    return second;
  });
  t.ok(ids);
  await c.g.post(names[1]);
  t.equal(await c.cents(names[1]), -1112, 'one that takes nothing posts');
  // The last one, asked for and approved in v0.4.55, at 11.12.
  await asV0455(async () => {
    const id = await c.g.ask(names[2]);
    t.equal(Number((await c.signedOf(id)).baseGrandTotal), -11.12);
    await c.g.decide(id);
  });
  const said = await why(() => c.g.post(names[2]));
  t.ok(said.length, `refused, as nobody saw 11.11: ${said}`);
  t.notOk((await c.load(names[2])).submitted, 'nothing posted');
  const again = await c.approveAndPost(names[2]);
  t.deepEqual((await c.signedOf(again)).foreignRest, REST, 'asked again');
  t.deepEqual(await c.net(invoice.name!, ...names), {});
  await c.fyo.close();
  t.end();
});

test('issue 295: another return moves between request and posting', async (t) => {
  const c = await company();
  const invoice = await c.sell();
  const [one, two, last] = await c.drafts(invoice, 3);
  await c.approveAndPost(one);
  const early = await c.g.ask(last);
  t.notOk('foreignRest' in (await c.signedOf(early)), 'one is still out');
  await c.g.decide(early);
  await c.approveAndPost(two);
  t.ok((await why(() => c.g.post(last))).length, 'posted since: refused');

  const now = await c.g.ask(last);
  t.deepEqual((await c.signedOf(now)).foreignRest, REST);
  await c.g.decide(now);
  await (await c.load(two)).cancel();
  // The first approval was for these very figures.
  await c.g.post(last);
  t.equal(await c.cents(last), -1112, 'back at what was approved first: posts');
  const [more] = await c.drafts(invoice, 1);
  await c.approveAndPost(more);
  t.equal(await c.cents(more), -1111, 'the one that is the last now does');
  t.deepEqual(await c.net(invoice.name!, one, two, last, more), {});

  // The same without that first approval.
  const other = await c.sell();
  const [first, second, third] = await c.drafts(other, 3);
  await c.approveAndPost(first);
  await c.approveAndPost(second);
  await c.g.decide(await c.g.ask(third));
  await (await c.load(second)).cancel();
  const said = await why(() => c.g.post(third));
  t.ok(
    said.includes(`${second} was cancelled`),
    `cancelled since: refused: ${said.slice(0, 200)}`
  );
  t.equal(await c.rest(third), null, 'nothing posted');
  await c.fyo.close();
  t.end();
});

test('issue 295: nothing but its posting sets it', async (t) => {
  const c = await company();
  const invoice = await c.sell();
  const given = '{"lines":{"0":"5.00"},"taxes":{}}';
  const [one, two, last] = await c.drafts(invoice, 3);

  const draft = await c.load(one);
  await draft.set('foreignRest', given);
  await draft.sync();
  t.equal(await c.rest(one), null, 'a draft: not kept');
  await draft.set('foreignRest', given);
  await draft.submit();
  t.deepEqual(
    [await c.rest(one), await c.cents(one)],
    [null, -1112],
    'nor at its posting'
  );
  const no = await why(() =>
    c.call('create_draft_credit_note', {
      invoiceType: c.schemaName,
      invoice: invoice.name,
      returnReason: 'test',
      foreignRest: given,
    })
  );
  t.ok(/foreignRest/.test(no), `a tool: refused: ${no.slice(0, 120)}`);
  await (await c.load(two)).submit();
  const ret = await c.load(last);
  await ret.submit();
  const kept = '{"lines":{"0":"0.01"},"taxes":{}}';
  t.equal(await c.rest(last), kept, 'the last one’s');
  const posted = await c.load(last);
  await posted.set('foreignRest', given);
  await why(() => posted.sync());
  t.equal(await c.rest(last), kept, 'a posted one keeps its own');
  const copy = (await c.load(last)).duplicate() as Invoice;
  t.notOk(copy.foreignRest, 'a copy has none');

  // Cancelled: exactly what it posted goes back, and the next one takes it.
  await (await c.load(last)).cancel();
  t.deepEqual(await c.net(last), {}, 'a cancel reverses all of it');
  t.equal(await c.rest(last), kept, 'and the cancelled one still reads so');
  const again = await c.postReturn(invoice, null);
  t.equal(await c.rest(again.name!), kept, 'made again: it takes it again');

  // An entry by hand on the customer's account changes nothing.
  const other = await c.sell();
  const [first, second, third] = await c.drafts(other, 3);
  await (await c.load(first)).submit();
  const accounts = Object.keys(await c.net(other.name!));
  const entry = c.fyo.doc.getNewDoc('JournalEntry', {
    entryType: 'Journal Entry',
    date: new Date(2026, 5, 1),
    accounts: [
      { account: accounts[1], debit: c.fyo.pesa(0.02) },
      { account: 'Cash', credit: c.fyo.pesa(0.02) },
    ],
  } as Any);
  await entry.sync();
  await entry.submit();
  await (await c.load(second)).submit();
  await (await c.load(third)).submit();
  t.equal(await c.rest(third), kept, 'an entry by hand: the same');
  await c.fyo.close();
  t.end();
});

test('issue 295: a posted one’s approval, once an older version dropped it', async (t) => {
  const c = await company();
  // The server's key, as when it opens a file.
  const was = process.env.PACIOLI_APPROVER_TOKEN;
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  // A second item on the income account of the first, as most companies have.
  const of = (field: string) => c.fyo.getValue('Item', 'One', field);
  await c.call('create_item', {
    name: 'Same',
    for: 'Both',
    itemType: 'Service',
    incomeAccount: await of('incomeAccount'),
    expenseAccount: await of('expenseAccount'),
    tax: null,
  });
  const says = async (id: string) => {
    const a = (await invokeAgentTool(c.fyo, 'get_approval', { id }))
      .result as Any;
    return [a.effectiveStatus, a.current];
  };
  const ten = { quantity: 3, rate: 10 };
  const taxed = { ...ten, tax: 'Test 9' };
  const same = { item: 'Same', quantity: 3, rate: 20 };
  const posted: Record<string, string[]> = {};
  for (const [what, lines, lost, upTo = '0.01'] of [
    ['one line', [ten], '{"lines":{"0":"0.01"},"taxes":{}}'],
    [
      'the first of two lines on one account',
      [taxed, same],
      '{"lines":{"0":"0.01"},"taxes":{}}',
    ],
    [
      'the last of two lines on one account',
      [same, taxed],
      '{"lines":{"1":"0.01"},"taxes":{}}',
    ],
    [
      'opposite cents on one account',
      [taxed, { quantity: 3, rate: 0.4 }],
      '{"lines":{"0":"0.01","1":"-0.01"},"taxes":{}}',
    ],
    [
      'a cent on each of two accounts, two on the total',
      [ten, { ...ten, item: 'Two' }],
      '{"lines":{"0":"0.01","1":"0.01"},"taxes":{}}',
      '0.02',
    ],
    [
      'two cents on one account, one on the total',
      [
        taxed,
        { ...ten, item: 'Same' },
        { item: 'Two', quantity: 3, rate: 0.4 },
      ],
      '{"lines":{"0":"0.01","1":"0.01","2":"-0.01"},"taxes":{}}',
      '0.02',
    ],
  ] as [string, Any[], string, string?][])
    for (const batch of [false, true]) {
      const label = `${what}${batch ? ', in a batch' : ''}`;
      const invoice = await c.post(lines, {
        party: 'Buyer abroad',
        exchangeRate: 1.1115,
      });
      const names: string[] = [];
      for (let i = 0; i < 3; i++) {
        const doc = await c.draftReturn(
          invoice,
          lines.map(() => 1)
        );
        c.fyo.doc.removeFromCache(c.schemaName, doc.name!);
        names.push(doc.name!);
      }
      const last = names[2];
      let id = '';
      if (batch) {
        const asked = await c.g.askBatch(names);
        await c.g.decideBatch(asked);
        await c.g.postBatch(asked);
      } else for (const name of names) id = await c.approveAndPost(name);
      t.equal(await c.rest(last), lost, `${label}: posted with`);
      if (!batch) {
        t.equal(
          (await c.signedOf(id)).foreignRest.largest,
          upTo,
          `${label}: it says up to ${upTo}`
        );
        t.deepEqual(await says(id), ['posted', true]);
      }
      posted[label] = names;
      const rows = await c.net(last);
      await c.fyo.db.update(c.schemaName, { name: last, foreignRest: null });
      c.fyo.doc.removeFromCache(c.schemaName, last);
      t.deepEqual(await fillForeignRest(c.fyo), [last], `${label}: filled`);
      c.fyo.doc.removeFromCache(c.schemaName, last);
      t.equal(await c.rest(last), lost, 'as it was, row by row');
      if (!batch) t.deepEqual(await says(id), ['posted', true], 'and current');
      t.deepEqual(await c.net(last), rows, 'the ledger as before');
    }

  // Its ledger can't tell two rows of one account apart. So only the approval
  // it was posted with is read, and only while its hash and signature hold.
  // This one took its cent on the first line; the ledger alone says the last.
  const { db } = c.fyo;
  const approvalOf = async (name: string) =>
    (
      (await db.getAllRaw('AgentApproval', {
        filters: { referenceName: name },
        fields: c.fyo.schemaMap
          .AgentApproval!.fields.filter((f) => f.fieldtype !== 'Table')
          .map((f) => f.fieldname),
      })) as Any[]
    )[0];
  const filledWith = async (name: string) => {
    await db.update(c.schemaName, { name, foreignRest: null });
    c.fyo.doc.removeFromCache(c.schemaName, name);
    await fillForeignRest(c.fyo);
    return c.rest(name);
  };
  const saying = (approval: Any, lines: Any) => {
    const snapshot = {
      ...JSON.parse(approval.snapshot),
      foreignRest: { largest: '0.01', lines, taxes: {} },
    };
    return {
      snapshot: JSON.stringify(snapshot),
      contentHash: contentHashOf(snapshot),
    };
  };
  const lineOne = '{"lines":{"0":"0.01"},"taxes":{}}';
  const lineTwo = '{"lines":{"1":"0.01"},"taxes":{}}';

  const [none, , first] = posted['the first of two lines on one account'];
  t.equal(await filledWith(first), lineOne, 'its approval: the first line');
  process.env.PACIOLI_APPROVER_TOKEN = 'another-approver-key-of-this-company';
  t.equal(await filledWith(first), lineTwo, 'another key now: the ledger');
  delete process.env.PACIOLI_APPROVER_TOKEN;
  t.equal(await filledWith(first), lineTwo, 'no key: the ledger');
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;

  const last = posted['the last of two lines on one account'][2];
  const its = await approvalOf(last);
  const { name, snapshot, contentHash } = its;
  const edited = saying(its, { 0: '0.01' });
  await db.update('AgentApproval', { name, snapshot: edited.snapshot });
  t.equal(await filledWith(last), lineTwo, 'edited: its hash fails');
  await db.update('AgentApproval', { name, ...edited });
  t.equal(await filledWith(last), lineTwo, 'its hash too: the signature fails');
  await db.update('AgentApproval', { name, snapshot, contentHash });

  // Others for the same return that it wasn't posted with, never used.
  for (const [of, lines, says, what] of [
    [first, { 1: '0.01' }, lineOne, 'says another line'],
    [none, { 0: '0.01', 1: '-0.01' }, null, 'says a cent; its own none'],
  ] as [string, Any, string | null, string][]) {
    const used = await approvalOf(of);
    for (const other of ['0 before', 'z after'])
      await db.insert('AgentApproval', {
        ...used,
        ...saying(used, lines),
        name: `${other} ${of}`,
        consumedAt: null,
      });
    t.equal(await filledWith(of), says, `one not used ${what}: not read`);
    for (const other of ['0 before', 'z after'])
      await db.delete('AgentApproval', `${other} ${of}`);
  }

  // Its approval says that it took nothing: no ledger row talks it into it.
  // And one that says what didn't post isn't believed, signed or not.
  const { name: id, snapshot: took } = await approvalOf(first);
  const { foreignRest: _, ...nothing } = JSON.parse(took);
  const tooMuch = { largest: '0.05', lines: { 0: '0.05' }, taxes: {} };
  for (const [what, genuine, content, says] of [
    ['none', true, nothing, null],
    ['none, not genuine', false, nothing, lineTwo],
    ['too much', true, { ...nothing, foreignRest: tooMuch }, lineTwo],
  ] as [string, boolean, Any, string | null][]) {
    await db.update('AgentApproval', {
      name: id,
      snapshot: JSON.stringify(content),
    });
    await db.update(c.schemaName, { name: first, foreignRest: null });
    c.fyo.doc.removeFromCache(c.schemaName, first);
    await restoreForeignRest(c.fyo, () => Promise.resolve(genuine));
    t.equal(await c.rest(first), says, `its approval says ${what}`);
  }
  await db.update('AgentApproval', { name: id, snapshot: took });
  t.equal(await filledWith(first), lineOne, 'and as it was');
  if (was === undefined) delete process.env.PACIOLI_APPROVER_TOKEN;
  else process.env.PACIOLI_APPROVER_TOKEN = was;
  await c.fyo.close();
  t.end();
});

test('issue 295: approved with a passkey, once an older version dropped it', async (t) => {
  const c = await company();
  const was = process.env.PACIOLI_APPROVER_TOKEN;
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  const of = (field: string) => c.fyo.getValue('Item', 'One', field);
  await c.call('create_item', {
    name: 'Same',
    for: 'Both',
    itemType: 'Service',
    incomeAccount: await of('incomeAccount'),
    expenseAccount: await of('expenseAccount'),
    tax: null,
  });
  // Two lines on one account: signed on the first; the ledger says the last.
  const returned = async () => {
    const invoice = await c.post(
      [
        { quantity: 3, rate: 10, tax: 'Test 9' },
        { item: 'Same', quantity: 3, rate: 20 },
      ],
      { party: 'Buyer abroad', exchangeRate: 1.1115 }
    );
    const names: string[] = [];
    for (let i = 0; i < 3; i++) {
      const doc = await c.draftReturn(invoice, [1, 1]);
      c.fyo.doc.removeFromCache(c.schemaName, doc.name!);
      names.push(doc.name!);
    }
    for (const name of names.slice(0, 2)) await c.approveAndPost(name);
    return names[2];
  };
  const plain = await returned();
  await c.approveAndPost(plain);
  const last = await returned();
  const owner = new Person(c.fyo, {
    approverCredential: 'owner',
    approverId: 'human-1',
  });
  const { device } = await owner.first();
  const id = await c.g.ask(last);
  const asked = await startDecision(owner.here, {
    id,
    by: await owner.name(device),
    reason: 'checked',
  });
  await finishDecision(
    owner.here,
    asked.ceremony,
    device.sign({
      challenge: Buffer.from(asked.options.challenge, 'base64url'),
      signCount: owner.counts.get(device) ?? 0,
    })
  );
  await c.g.post(last);

  const lineOne = '{"lines":{"0":"0.01"},"taxes":{}}';
  const lineTwo = '{"lines":{"1":"0.01"},"taxes":{}}';
  t.equal(await c.rest(last), lineOne, 'posted with');
  const knex = (await knexOf(c.fyo)) as Any;
  const open = async () => {
    c.fyo.doc.removeFromCache(c.schemaName, last);
    const filled = await fillForeignRest(c.fyo);
    return [filled, await c.rest(last)];
  };
  const drop = () =>
    c.fyo.db.update(c.schemaName, { name: last, foreignRest: null });
  await drop();
  t.deepEqual(await open(), [[last], lineOne], 'as the passkey signed it');

  const passkeys = () => knex('ApproverPasskey');
  const [{ addProof }] = await passkeys();
  await passkeys().update({ addProof: '{}' });
  await drop();
  t.deepEqual(await open(), [[], null], 'damaged: it waits');
  t.deepEqual(await open(), [[], null], 'at each opening');
  await c.fyo.db.update(c.schemaName, { name: plain, foreignRest: null });
  c.fyo.doc.removeFromCache(c.schemaName, plain);
  t.deepEqual(await open(), [[plain], null], 'one without a passkey does not');
  t.equal(await c.rest(plain), lineOne, 'as its approval says');
  await passkeys().update({ addProof });
  t.deepEqual(await open(), [[last], lineOne], 'repaired: as it was signed');

  const approval = () => knex('AgentApproval').where({ name: id });
  const [{ passkeyAssertion }] = await approval();
  await approval().update({ passkeyAssertion: '{}' });
  await drop();
  t.deepEqual(await open(), [[last], lineTwo], 'not its signature: the ledger');
  await approval().update({ passkeyAssertion });
  if (was === undefined) delete process.env.PACIOLI_APPROVER_TOKEN;
  else process.env.PACIOLI_APPROVER_TOKEN = was;
  await c.fyo.close();
  t.end();
});

test('issue 295: only rounding is taken', async (t) => {
  const c = await company();
  // The last unit is taken back with 10% off, so for 9.00 EUR.
  const invoice = await c.sell();
  const docs = [invoice.name!];
  while (docs.length < 3) docs.push((await c.postReturn(invoice, [1])).name!);
  const last = await c.postReturn(invoice, [1], async (doc) => {
    await doc.items![0].set('itemDiscountPercent', 10);
  });
  docs.push(last.name!);
  // 1.00 EUR is still owed: 1.11 at the rate. The books say no other amount.
  t.deepEqual(
    Object.values(await c.net(...docs)).map(Math.abs),
    [111, 111],
    'the 1.00 EUR stays on both accounts, and no cent beside it'
  );

  // One converted the other way (issue 276) can't be told apart from a fault.
  const real = await c.sell();
  const [one, two, three] = await c.drafts(real, 3);
  await (await c.load(one)).submit();
  await (await c.load(two)).submit();
  const was = (Invoice.prototype as Any).getSubmittedReturns;
  (Invoice.prototype as Any).getSubmittedReturns = async function (
    ...args: unknown[]
  ) {
    const list = (await was.apply(this, args)) as Invoice[];
    // More than rounding explains: a return whose rows posted 0.50 beside.
    if (list[0]) list[0].foreignRest = '{"lines":{"0":"0.50"},"taxes":{}}';
    return list;
  };
  try {
    await (await c.load(three)).submit();
  } finally {
    (Invoice.prototype as Any).getSubmittedReturns = was;
  }
  t.deepEqual(
    [await c.rest(three), await c.cents(three)],
    [null, -1112],
    'more than rounding: it posts as its rows are, and hides nothing'
  );
  await c.fyo.close();
  t.end();
});

/** More on request: PT1_ROUNDS=40, PT1_SEED=5. */
const ROUNDS = Number(process.env.PT1_ROUNDS ?? 8);
for (const purchase of [false, true])
  test(`issue 295: batches at random, ${
    purchase ? 'bills' : 'sales'
  }`, async (t) => {
    const c = await company(purchase);
    const r = seeded(Number(process.env.PT1_SEED ?? 2950));
    const wrong: string[] = [];
    let took = 0;
    for (let n = 0; n < ROUNDS; n++) {
      const invoice = await c.post(
        ['One', 'Two'].slice(0, r.int(1, 2)).map((item) => ({
          item,
          quantity: r.int(2, 4),
          rate: r.int(100, 9999) / 100,
          tax: r.of(c.taxes),
        })),
        {
          purchase,
          party: purchase ? 'Maker abroad' : 'Buyer abroad',
          exchangeRate: r.of([1.1115, 1.0837]),
          ...(r.int(0, 2) ? {} : { percent: 5 }),
        }
      );
      const left = await invoice.getReturnableByLine();
      const names: string[] = [];
      while (left.some((q) => q > 0)) {
        const take = left.map((q) =>
          names.length === 3 ? q : Math.min(q, r.int(0, 2))
        );
        if (!take.some((q) => q > 0)) continue;
        const doc = await c.draftReturn(invoice, take);
        take.forEach((q, k) => (left[k] -= q));
        c.fyo.doc.removeFromCache(c.schemaName, doc.name!);
        names.push(doc.name!);
      }
      const id = await c.g.askBatch(names);
      const asked = (await getBatchItems(c.fyo, id)).map(
        (i) => documentContentOf(i.snapshot as Any) as Any
      );
      await c.g.decideBatch(id);
      const { result } = await c.g.postBatch(id);
      if (result.stoppedAt) wrong.push(`#${n}: ${result.stoppedAt.error}`);
      for (const [i, name] of names.entries()) {
        const total = Math.round(Number(asked[i].baseGrandTotal) * 100);
        if (total !== (await c.cents(name)))
          wrong.push(`#${n} ${name}: approved ${total}`);
        const { largest, ...signed } = asked[i].foreignRest ?? {};
        if (largest) took++;
        const kept = await c.rest(name);
        if (JSON.stringify(largest ? signed : null) !== (kept ?? 'null'))
          wrong.push(`#${n} ${name}: ${JSON.stringify(signed)}, kept ${kept}`);
      }
      const net = await c.net(invoice.name!, ...names);
      if (net[invoice.account!]) wrong.push(`#${n}: ${JSON.stringify(net)}`);
    }
    t.deepEqual(wrong, [], 'each posts what was approved; nothing is owed');
    t.ok(took > 2, `${took} took something`);
    await c.fyo.close();
    t.end();
  });
