/**
 * Issue 407: an approval signs that a US sale counts as exempt from sales tax,
 * and the certificate.
 *
 * - Only when exempt: any other sale is signed as before, to the letter (the
 *   hash of v0.4.70's code).
 * - Came to count so, another certificate, or not exempt any more after the
 *   request: stale, alone, in a batch and under a rule, and the refusal says
 *   which.
 * - The customer's own mark changing leaves a draft as it is, and its approval
 *   unless tax may be due by it (testExemptionMoved407).
 *
 * A synthetic US company; all names and figures are made up (rule 9).
 */
/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-argument */
import { contentHashOf, postingContent } from 'models/posting/postingContent';
import test from 'tape';
import { describeApproval, getApproval } from '../approvals';
import { outdatedStop } from '../batchRest';
import { describeBatch, getBatch } from '../batches';
import { putLinesBack } from '../linesPutBack';
import { whyWords } from '../staleCause';
import { knexOf } from './dbFailures';
import { company, refusal, rule } from './rulesCompany359';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const SI = 'SalesInvoice';
type Mark = { certificate: string | null } | null;
const EX1 = { certificate: 'EX-1' };
const EX2 = { certificate: 'EX-2' };
const BARE = { certificate: null };
/** By v0.4.70's code (9ae45ba9), for the first sale here. */
const HASH = '353717f7c2670bec7507e9e6516234a048ba55d56a83e1d8cd763ca8b2952841';

async function usCompany() {
  const c = await company();
  await c.tool('create_party', { name: 'Other', role: 'Customer' });
  /** The customer's own mark, now. */
  const mark = async (to: Mark) => {
    const doc = await c.fyo.doc.getDoc('Party', 'Buyer');
    await doc.setAndSync({
      salesTaxExempt: !!to,
      exemptionCertificate: to?.certificate ?? null,
    });
  };
  const party = async (name: string, to: string) => {
    const doc = await c.fyo.doc.getDoc(SI, name);
    await doc.setAndSync({ party: to });
  };
  /** The draft takes the customer's mark: another customer, and back. */
  const take = async (name: string, to: Mark) => {
    await new Promise((r) => setTimeout(r, 5));
    await mark(to);
    await party(name, 'Other');
    await party(name, 'Buyer');
  };
  const sale = async (as: Mark) => {
    await mark(as);
    return c.sale(300);
  };
  const page = async (id: string) =>
    (await describeApproval(
      c.fyo,
      (await getApproval(c.fyo, id)) as Any
    )) as Any;
  const batchPage = async (id: string, checkCurrent: true | 'quick' = true) =>
    (await describeBatch(c.fyo, (await getBatch(c.fyo, id)) as Any, {
      checkCurrent,
      checkDisabled: true,
    })) as Any;
  /** Makes a stored request what v0.4.70 stored: no exemption in it. */
  const asBefore = async (table: string, id: string) => {
    const knex: Any = await knexOf(c.fyo);
    const row = await knex(table).where({ name: id }).first();
    const snapshot = JSON.parse(row.snapshot);
    const inner = snapshot.document ?? snapshot;
    if (!inner.customerTaxExempt) throw new Error('it isn’t exempt');
    delete inner.customerTaxExempt;
    delete inner.exemptionCertificate;
    await knex(table)
      .where({ name: id })
      .update({
        snapshot: JSON.stringify(snapshot),
        contentHash: contentHashOf(snapshot),
      });
  };
  return { ...c, mark, party, take, sale, page, batchPage, asBefore };
}
const why = (v: Any) => [v.staleCause ?? null, v.staleExemption ?? null];
const CASES: [Mark, Mark, Any][] = [
  [null, EX1, 'EXEMPTION_NOT_COVERED'],
  [null, BARE, 'EXEMPTION_NOT_COVERED'],
  [EX1, EX2, 'EXEMPTION_CHANGED'],
  [EX1, BARE, 'EXEMPTION_CHANGED'],
  [BARE, EX1, 'EXEMPTION_CHANGED'],
  [EX1, null, 'EXEMPTION_REMOVED'],
];

test('signed only when exempt, any other sale as before', async (t) => {
  const c = await usCompany();
  const signed = async (as: Mark) => {
    const doc = await c.fyo.doc.getDoc(SI, await c.sale(as));
    return postingContent(doc);
  };
  const none = await signed(null);
  t.equal(contentHashOf(none), HASH, 'not exempt: as v0.4.70 signs it');
  const keys = ({ customerTaxExempt, exemptionCertificate }: Any) => [
    customerTaxExempt,
    exemptionCertificate,
  ];
  t.deepEqual(keys(none), [undefined, undefined], 'and no key for it');
  t.deepEqual(keys(await signed(EX1)), [true, 'EX-1'], 'exempt, certificate');
  t.deepEqual(keys(await signed(BARE)), [true, undefined], 'no certificate');
  await c.fyo.close();
});

test('the customer’s mark alone, no tax due by it: the approval stays', async (t) => {
  const c = await usCompany();
  // Where tax may be due posting stops: testExemptionMoved407.
  const stays = CASES.filter(([from]) => !from?.certificate);
  for (const [from, to] of stays) {
    const name = await c.sale(from);
    const id = await c.ask(name);
    await c.mark(to);
    t.equal((await c.page(id)).effectiveStatus, 'pending', 'still in order');
    await c.decide(id);
    await c.post(name);
    t.ok(await c.posted(name), 'and it posts');
  }
  await c.fyo.close();
});

test('it moves after the approval: stale, and why', async (t) => {
  const c = await usCompany();
  for (const [signed, now, cause] of CASES) {
    const is = [cause, { signed, now }];
    const words = whyWords({ cause, exemption: { signed, now } });
    const name = await c.sale(signed);
    const id = await c.ask(name);
    await c.decide(id);
    await c.take(name, now);
    const seen = await c.page(id);
    t.equal(seen.effectiveStatus, 'stale', words);
    t.deepEqual(why(seen), is, 'the page has the cause and both');
    const e = await refusal(() => c.post(name));
    t.equal(e.code, 'APPROVAL_STALE', 'it doesn’t post');
    t.ok(e.message.includes(words), e.message);
    t.deepEqual(why(e.details), is, 'and says it in its details');
    await c.decide(await c.ask(name));
    await c.post(name);
    t.ok(await c.posted(name), 'asked again: posts');
  }
  t.ok(
    /exempt from sales tax \(EX-1\)/.test(
      whyWords({
        cause: 'EXEMPTION_NOT_COVERED',
        exemption: { signed: null, now: EX1 },
      })
    ),
    'the certificate in words'
  );
  await c.fyo.close();
});

test('it moves while the request waits; set back, the yes counts', async (t) => {
  const c = await usCompany();
  const name = await c.sale(null);
  const id = await c.ask(name);
  await c.take(name, EX1);
  const e = await refusal(() => c.decide(id));
  t.equal(e.code, 'APPROVAL_STALE', 'a yes is refused');
  t.ok(/exempt from sales tax \(EX-1\)/.test(e.message), e.message);
  await c.take(name, null);
  await c.decide(id);
  await c.post(name);
  t.ok(await c.posted(name), 'as at the request again: it posts');

  // Something else as well: no cause, as "nothing else changed" isn't so.
  const more = await c.sale(EX1);
  const other = await c.ask(more);
  await c.take(more, EX2);
  const doc = await c.fyo.doc.getDoc(SI, more);
  await doc.setAndSync({ date: new Date('2026-03-05') });
  t.deepEqual(why(await c.page(other)), [null, null], 'the page lists changes');
  await c.fyo.close();
});

test('in a batch: that one only', async (t) => {
  const c = await usCompany();
  const exemption = { signed: null, now: EX1 };
  const make = async () => {
    const [a, b] = [await c.sale(null), await c.sale(null)];
    return { a, b, id: (await c.askAll(a, b)).id as string };
  };
  const waiting = await make();
  await c.take(waiting.a, EX1);
  const cause = 'EXEMPTION_NOT_COVERED';
  for (const how of [true, 'quick'] as const)
    t.deepEqual(
      (await c.batchPage(waiting.id, how)).staleCauses,
      [{ schemaName: SI, name: waiting.a, cause, exemption }],
      `the page names it (${String(how)})`
    );
  const no = await refusal(() => c.decideAll(waiting.id));
  t.equal(no.code, 'APPROVAL_STALE', 'a yes is refused');
  t.ok(no.message.includes(whyWords({ cause, exemption })), no.message);

  await c.mark(null);
  const { a, b, id } = await make();
  await c.decideAll(id);
  await c.take(a, EX1);
  const e = await refusal(() => c.post(a));
  t.equal(e.code, 'APPROVAL_STALE', 'approved: that one doesn’t post');
  t.deepEqual(why(e.details), [cause, exemption], 'and says why');
  t.ok(e.message.includes(whyWords({ cause, exemption })), e.message);
  await c.post(b);
  t.ok(await c.posted(b), 'the other posts');
  await c.fyo.close();
});

test('an approved batch goes on once those are approved by themselves', async (t) => {
  const c = await usCompany();
  const make = async () => {
    const names: string[] = [];
    for (let i = 0; i < 4; i++) names.push(await c.sale(null));
    const id = (await c.askAll(...names)).id as string;
    await c.decideAll(id);
    return { names, id };
  };
  const { names, id } = await make();
  const [a, b, d, e] = names;
  await c.take(b, EX1);
  await c.take(d, EX1);
  const go = () => c.tool('submit_batch', { batchId: id });
  const staleCause = 'EXEMPTION_NOT_COVERED';
  const ref = (name: string) => ({
    schemaName: SI,
    name,
    staleCause,
    staleExemption: { signed: null, now: EX1 },
  });
  const first = await go();
  t.deepEqual([first.posted, first.remaining], [1, 3], 'the one before it');
  const { stoppedAt } = first;
  t.equal(stoppedAt.name, b, 'it stops at the first');
  t.deepEqual(stoppedAt.outdated, [ref(b), ref(d)], 'both, with why');
  t.ok(
    stoppedAt.error.includes(`No longer covered in this batch: ${b}, ${d}.`) &&
      /keep the approval unless they have changed too: .* Tell the Human why \(`staleCause`\), and ask for approval of each/.test(
        stoppedAt.error
      ),
    stoppedAt.error
  );
  // The later one has its own approval already: only the first is left.
  const batch = (await getBatch(c.fyo, id))!;
  const stop = (as = batch) => outdatedStop(c.fyo, as, stoppedAt);
  await c.decide(await c.ask(d));
  t.deepEqual((await stop())?.outdated, [ref(b)], 'not one approved since');
  for (const as of [{ till: { session: 'T' } }, { draftedBy: 'Owner' }])
    t.equal(
      await stop({ ...batch, ...as } as Any),
      null,
      'asked for elsewhere'
    );
  // A cause that the look at the others doesn't read (core-dev).
  const details = { staleCause: 'RETURN_GOODS_MOVED' };
  const unread = { ...stoppedAt, name: e, details };
  t.deepEqual(
    (await outdatedStop(c.fyo, batch, unread))?.outdated,
    [{ schemaName: SI, name: e, ...details }, ref(b)],
    'the one it stopped at is always named, and first'
  );
  await c.take(d, EX2);
  const ownOf = { b: await c.ask(b), d: '' };
  await c.decide(ownOf.b);
  const second = await go();
  const partly = await c.batchPage(id);
  t.deepEqual(
    [partly.effectiveStatus, partly.posted, partly.postedElsewhere],
    ['partly-posted', 1, 1],
    'b is posted, under its own approval'
  );
  t.deepEqual(
    [partly.stale, partly.staleCauses]
      .flatMap((x: Any) => (x ?? []).map((i: Any) => i.name))
      .filter((n: string) => n !== d),
    [],
    'and no reason to stop any more'
  );
  t.deepEqual(
    second.stoppedAt?.outdated,
    [
      {
        ...ref(d),
        staleCause: 'EXEMPTION_CHANGED',
        staleExemption: { signed: EX1, now: EX2 },
      },
    ],
    'only the one that is left, changed since its own approval'
  );
  t.ok(/of this one by itself/.test(second.stoppedAt.error), 'in words too');
  t.notOk(await c.posted(e), 'nothing after it posted');
  ownOf.d = await c.ask(d);
  await c.decide(ownOf.d);
  const last = await go();
  t.deepEqual([last.complete, last.stoppedAt], [true, null], 'and it ends');
  for (const how of [true, 'quick'] as const) {
    const seen = await c.batchPage(id, how);
    t.deepEqual(
      [seen.effectiveStatus, seen.posted, seen.postedElsewhere],
      ['posted', 2, 2],
      'all four are posted'
    );
  }
  const view = (await describeBatch(c.fyo, (await getBatch(c.fyo, id))!, {
    items: true,
  })) as Any;
  const under = view.items.map((i: Any) => [
    i.name,
    !!i.posted,
    i.postedElsewhere?.by ?? null,
  ]);
  t.deepEqual(
    under,
    [
      [a, true, null],
      [b, false, ownOf.b],
      [d, false, ownOf.d],
      [e, true, null],
    ],
    'each with the request it posted under'
  );
  for (const name of [a, b, d, e]) t.ok(await c.posted(name), `${name} posted`);
  await c.decide(await c.ask(b, SI, { action: 'cancel' }));
  await c.tool('cancel_document', { schemaName: SI, name: b });
  const less = await c.batchPage(id);
  t.deepEqual(
    [less.posted, less.postedElsewhere],
    [2, 1],
    'one cancelled since is not posted'
  );

  // An edit has no known cause: it says what it said.
  const other = await make();
  const doc = await c.fyo.doc.getDoc(SI, other.names[0]);
  await doc.setAndSync({ date: new Date('2026-03-05') });
  await c.take(other.names[1], EX1);
  const { stoppedAt: edited } = await c.tool('submit_batch', {
    batchId: other.id,
  });
  t.equal(edited.code, 'APPROVAL_STALE', 'an edited one stops it');
  t.equal(edited.outdated, undefined, 'without a cause, none is named');
  await c.fyo.close();
});

test('under a rule: while it waits, and after the yes', async (t) => {
  const c = await usCompany();
  await c.rules(rule([c.lan], '100'));
  const waiting = await c.sale(null);
  const id = await c.ask(waiting);
  t.notEqual((await refusal(() => c.decide(id))).code, 'accepted', 'the rule');
  await c.take(waiting, EX1);
  const e = await refusal(() => c.decide(id, c.lan));
  t.equal(e.code, 'APPROVAL_STALE', 'the approver’s yes is refused');
  const approved = await c.sale(EX1);
  await c.decide(await c.ask(approved), c.lan);
  await c.take(approved, null);
  t.equal(
    (await refusal(() => c.post(approved))).code,
    'APPROVAL_STALE',
    'after the yes: doesn’t post'
  );
  t.notOk(await c.posted(approved), 'nothing posted');
  await c.fyo.close();
});

test('requests stored before it was signed', async (t) => {
  const c = await usCompany();
  const exemption = { signed: null, now: EX1 };
  const cause = 'EXEMPTION_NOT_COVERED';
  const name = await c.sale(EX1);
  const id = await c.ask(name);
  await c.decide(id);
  await c.asBefore('AgentApproval', id);
  t.deepEqual(why(await c.page(id)), [cause, exemption], 'approved: why');
  t.equal((await refusal(() => c.post(name))).code, 'APPROVAL_STALE');
  const again = await c.ask(name);
  await c.decide(again);
  await c.post(name);
  t.ok(await c.posted(name), 'asked again: posts');

  // Posted under an old approval: read as before, and it can be cancelled.
  await c.asBefore('AgentApproval', again);
  const seen = await c.page(again);
  t.notEqual(seen.effectiveStatus, 'stale', 'its page: not out of date');
  t.deepEqual(why(seen), [null, null], 'and no cause');
  const cancel = () => c.tool('cancel_document', { schemaName: SI, name });
  const old = await c.ask(name, SI, { action: 'cancel' });
  await c.decide(old);
  await c.asBefore('AgentApproval', old);
  const e = await refusal(cancel);
  t.equal(e.code, 'APPROVAL_STALE', 'an old request to cancel: refused');
  t.deepEqual(why(e.details), [cause, exemption], 'and says why');
  await c.decide(await c.ask(name, SI, { action: 'cancel' }));
  await cancel();
  t.ok((await c.fyo.doc.getDoc(SI, name)).cancelled, 'asked again: cancelled');
  await c.fyo.close();
});

test('lines put back: approved before it was signed, or since', async (t) => {
  const c = await usCompany();
  const knex: Any = await knexOf(c.fyo);
  const row = (name: string) =>
    knex('SalesInvoiceItem').where({ parent: name });
  const who = { approverId: 'Owner', approverKind: 'human', reason: 'test' };
  for (const [signed, now, why] of [
    [null, EX1, null],
    [EX1, EX1, null],
    [EX1, EX2, 'otherAmounts'],
  ] as [Mark, Mark, string | null][]) {
    const name = await c.sale(signed);
    await c.decide(await c.ask(name));
    await c.post(name);
    const [{ rate }] = await row(name).select('rate');
    await row(name).update({ rate: '250' });
    await knex(SI)
      .where({ name })
      .update({ customerTaxExempt: 1, exemptionCertificate: now!.certificate });
    const [back] = await putLinesBack(c.fyo, {
      invoices: [{ schemaName: SI, name }],
      ...who,
    } as Any);
    t.equal(
      back.why,
      why,
      whyWords({ cause: 'EXEMPTION_CHANGED', exemption: { signed, now } })
    );
    const [{ rate: after }] = await row(name).select('rate');
    t.equal(Number(after), why ? 250 : Number(rate), 'the line');
  }
  await c.fyo.close();
});

test('a credit note has its sale’s; a later request names what changed', async (t) => {
  const c = await usCompany();
  const name = await c.sale(EX1);
  await c.decide(await c.ask(name));
  await c.post(name);
  await c.mark(null);
  const note = await c.tool('create_draft_credit_note', {
    invoiceType: SI,
    invoice: name,
    date: '2026-03-09',
    returnReason: 'synthetic',
  });
  const id = await c.ask(note.name as string);
  const { snapshot } = await c.page(id);
  t.equal(snapshot.exemptionCertificate, 'EX-1', 'signed with the credit note');

  const sale = await c.sale(null);
  await c.decide(await c.ask(sale), 'owner', 'reject');
  await c.take(sale, EX1);
  const { approval } = await c.request(sale);
  t.deepEqual(
    approval.rejectedBefore.last[0].changed,
    { exemption: { was: null, now: EX1 } },
    'since the rejection'
  );
  await c.fyo.close();
});
