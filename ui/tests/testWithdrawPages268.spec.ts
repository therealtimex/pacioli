/**
 * Issue 268, head 2: the pages with the server's own answers at every state: an
 * approval is withdrawn from its page, for a payment after the question about
 * its money, for some of a batch, and too late. Names and amounts are made up.
 */
/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-explicit-any */
import { withCompany } from '../../agent-tools/tests/rulesCompany359';
import { people } from '../../agent-tools/tests/withdrawPeople268';
import { allNodes, settle } from './sfc';
import type { Person } from './withdrawPage268';
import { approved, isWords, open, using } from './withdrawPage268';

withCompany('268, page: own approval, and the new request', async (t, c) => {
  const { an, binh, owner } = await people(c);
  const name = await c.sale(100);
  const id = await approved(c, an, name);
  let next = '';
  await using(await open(an, id), async (p) => {
    t.equal(p.said('withdraw'), 'Withdraw my approval', 'one button at first');
    await p.press('withdraw-open');
    t.match(
      p.said('withdraw-limits'),
      /Nothing outside Pacioli is stopped by it: no bank transfer/
    );
    t.notOk(p.m.one('withdraw-money'), 'a sale: no question about money');
    await p.send();
    t.match(p.said('withdraw'), /Give a reason/);
    t.equal(p.sent.length, 0, 'nothing went without a reason');
    t.match(p.said('withdraw-sale'), /missing from the books, its tax return/);
    t.match(
      p.said('withdraw-opens-from'),
      /^After this step, use Pacioli [\d.]+ or later for this company file\.$/
    );
    await p.write('wrong customer');
    await p.send();
    t.match(p.said('withdraw-then'), /Choose what happens to the draft/);
    t.equal(p.sent.length, 0, 'nor without that: nothing is chosen before');
    await p.next('wait');
    await p.send();
    t.deepEqual(p.sent, [
      { approverId: 'An', reason: 'wrong customer', then: 'wait' },
    ]);
    t.match(p.said('withdrawn-opens-from'), /Use Pacioli [\d.]+ or later for/);
    const said = p.said('withdrawn');
    t.match(said, /^Approval withdrawnAn, .*“wrong customer”/);
    t.match(said, /Asked again as APR-\d+ ?Only An or the owner/);
    t.notOk(p.m.one('withdraw'), 'the form is gone');
    t.notOk(p.m.one('cancel-overruled') || p.m.one('lapsed'), 'said once');
    t.match(p.said('decision-status'), /Approved/, 'the decision stays');
    t.ok(
      allNodes(p.m.root).some((n) => n.props['data-status'] === 'withdrawn'),
      'and the badge says it'
    );
    isWords(t, p, 'withdrawn');
    next = (await an.read(id)).withdrawn[0].newRequest.id;
  });
  // The new request says why, and Approve is only there for who may.
  const approve = async (who: Person, as: string, isOwner = false) => {
    const p = await open(who, next, { name: as, isOwner });
    try {
      t.match(p.said('after-withdrawal'), /^Asked again after .*An, /);
      t.match(p.said('after-withdrawal-who'), /Only An or the owner/);
      t.match(p.said('after-withdrawal-times'), /^First asked .*asked again/);
      isWords(t, p, 'after-withdrawal', 'decide');
      const [button] = p.m.byTest('approve');
      return !!button && !button.props.disabled;
    } finally {
      p.m.unmount();
    }
  };
  t.equal(await approve(binh, 'Binh'), false, 'not Binh');
  t.equal(await approve(an, 'An'), true);
  t.equal(await approve(owner, 'human-1', true), true);
});

withCompany('268, page: the owner stops it; it has to change', async (t, c) => {
  const { an, binh, owner } = await people(c);
  const id = await approved(c, an, await c.sale(100));
  await using(await open(binh, id, { name: 'Binh' }), async (p) => {
    t.notOk(p.m.one('withdraw'), 'nothing for another approver');
    await settle();
  });
  await using(
    await open(owner, id, { name: 'human-1', isOwner: true }),
    async (p) => {
      t.equal(p.said('withdraw'), 'Stop this from posting');
      await p.press('withdraw-open');
      t.match(p.said('withdraw-limits'), /An approved it; that decision stays/);
      await p.write('not agreed');
      await p.next('change');
      await p.send();
      t.match(p.said('withdrawn'), /^Posting stopped by ownerhuman-1, /);
      isWords(t, p, 'withdrawn');
    }
  );
});

withCompany('268, page: money of one that posts with others', async (t, c) => {
  const { owner } = await people(c);
  const cash = await c.leaf({ accountType: 'Cash' });
  const cost = await c.leaf({ rootType: 'Expense' });
  const names = [
    await c.journal([cost, 71, 0], [cash, 0, 71]),
    await c.journal([cost, 72, 0], [cash, 0, 72]),
  ];
  const { batch } = await c.tool('request_batch_approval', {
    documents: names.map((name) => ({ schemaName: 'JournalEntry', name })),
  });
  await owner.decide(batch.id);
  const as = { name: 'human-1', isOwner: true };
  await using(await open(owner, batch.id, as), async (p) => {
    await p.press('withdraw-open');
    await p.answers('sent', 'notSent');
    const said = p.said('withdraw-outcome');
    t.match(said, /can’t be withdrawn: its documents post together/);
    t.match(said, /doesn’t show that the others are right/, 'nothing more');
    t.notOk(p.m.one('withdraw-send'), 'no button');
    isWords(t, p, 'withdraw');
  });
});

withCompany('268, page: a payment, its money first', async (t, c) => {
  const { owner } = await people(c);
  const pay = async (amount: number) =>
    approved(c, owner, await c.payment('Pay', amount), 'Payment');
  const as = { name: 'human-1', isOwner: true };
  const id = await pay(75);
  await using(await open(owner, id, as), async (p) => {
    await p.press('withdraw-open');
    const money = p.said('withdraw-money');
    t.match(money, /already been sent, to this payee and in this amount\?/);
    t.match(money, /75\.00 to Seller/);
    t.notOk(p.m.one('withdraw-reason'), 'the reason waits for the answer');
    t.notOk(p.m.one('withdraw-send'), 'and so does the button');
    await p.money('sent');
    t.match(
      p.said('withdraw-outcome'),
      /can’t be withdrawn .*\. It stays approved and still posts.*Do not pay/
    );
    t.notOk(p.m.one('withdraw-reason') || p.m.one('withdraw-send'));
    await p.money('sentOther');
    t.match(p.said('withdraw-outcome'), /has to change/);
    t.notOk(p.m.one('withdraw-then'), 'so there is nothing to choose');
    await p.money('unknown');
    t.match(p.said('withdraw-outcome'), /find out whether the money was sent/);
    t.ok(p.m.one('withdraw-then'));
    await p.write('two of the same');
    await p.next('wait');
    isWords(t, p, 'withdraw');
    await p.send();
    t.deepEqual(p.sent[0], {
      ...{ approverId: 'human-1', reason: 'two of the same' },
      ...{ then: 'wait', money: 'unknown' },
    });
    t.match(p.said('withdrawn-check-money'), /Find out whether the money/);
  });
  // The next one who approves it must not have it sent a second time.
  const nextOf = async (of: string) =>
    (await owner.read(of)).withdrawn[0].newRequest.id as string;
  await using(await open(owner, await nextOf(id), as), async (p) => {
    t.match(
      p.said('after-withdrawal-money'),
      /^When the approval was withdrawn, nobody knew whether this money/
    );
    isWords(t, p, 'after-withdrawal');
    await settle();
  });
  const other = await pay(80);
  await using(await open(owner, other, as), async (p) => {
    await p.press('withdraw-open');
    await p.money('sentOther');
    await p.write('sent 8');
    await p.send();
    t.equal(p.sent[0].then, 'change');
    t.match(p.said('withdrawn'), /Another amount was sent.*has to change/);
    t.match(p.said('withdrawn-other-money'), /Tell your agent what the bank/);
  });
  // Made again with the right amount: beside it, that money left already.
  const again = await c.ask(await c.payment('Pay', 8), 'Payment');
  await using(await open(owner, again, as), async (p) => {
    t.match(
      p.said('withdrawn-nearby'),
      /sent 8.*Money had already been sent, in another amount/
    );
    isWords(t, p, 'withdrawn-nearby');
    await settle();
  });
});

withCompany('268, page: posting came first', async (t, c) => {
  const { an } = await people(c);
  const name = await c.sale(100);
  const id = await approved(c, an, name);
  const before = async () => void (await c.post(name));
  await using(await open(an, id, { before }), async (p) => {
    await p.press('withdraw-open');
    await p.write('wrong customer');
    await p.next('wait');
    await p.send();
    const late = p.said('withdraw-late');
    t.ok(late.includes(name), late);
    t.match(late, /^Too late to stop: .* posted before this/);
    t.match(late, /What you wrote: “wrong customer”/, 'it is kept');
    t.equal(p.m.byTest('withdraw-late-document').length, 1, 'the way there');
    t.notOk(p.m.one('withdraw') || p.m.one('withdrawn'), 'no "withdrawn"');
    isWords(t, p, 'withdraw-late');
  });
});

withCompany('268, page: some payments of a batch', async (t, c) => {
  const { owner } = await people(c);
  const names: string[] = [];
  for (const amount of [11, 12, 13]) names.push(await c.payment('Pay', amount));
  const { id } = (
    await c.tool('request_batch_approval', {
      documents: names.map((name) => ({ schemaName: 'Payment', name })),
      reason: 'the bills of the week',
    })
  ).batch;
  await owner.decide(id);
  const as = { name: 'human-1', isOwner: true };
  await using(await open(owner, id, as), async (p) => {
    await p.press('withdraw-open');
    await p.write('a double');
    await p.send();
    t.equal(p.sent.length, 0, 'each payment is asked about');
    t.match(p.said('withdraw'), /Answer this first/);
    await p.answers('sent', 'unknown', 'notSent');
    t.match(p.said('withdraw-outcome'), new RegExp(`still posts: ${names[0]}`));
    await p.tick(2, false);
    await p.next('wait');
    await p.send();
    t.deepEqual(p.sent[0].documents, [
      ...[{ schemaName: 'Payment', name: names[1], money: 'unknown' }].map(
        (d) => ({ ...d, then: 'wait' })
      ),
    ]);
    t.match(p.said('withdrawn-documents'), new RegExp(names[1]));
    t.ok(p.m.one('withdraw'), 'the others can still be stopped');
    const taken = p.said('batch-taken-back');
    t.match(taken, /Its approval was withdrawn/);
    t.notOk(/reject/i.test(taken), taken);
    isWords(t, p, 'withdrawn', 'batch-taken-back');
  });
  await c.tool('submit_batch', { batchId: id });
  t.deepEqual(
    [await c.posted(names[0], 'Payment'), await c.posted(names[1], 'Payment')],
    [true, false],
    'the doubtful one never posts'
  );
});

withCompany('268, page: what the books lack meanwhile', async (t, c) => {
  const { owner } = await people(c);
  const as = { name: 'human-1', isOwner: true };
  const sale = await c.sale(11);
  const money = await c.payment('Receive', 12);
  const { id } = (
    await c.tool('request_batch_approval', {
      documents: [
        { schemaName: 'SalesInvoice', name: sale },
        { schemaName: 'Payment', name: money },
      ],
      reason: 'the sales of the week',
    })
  ).batch;
  await owner.decide(id);
  await using(await open(owner, id, as), async (p) => {
    await p.press('withdraw-open');
    const said = () =>
      ['withdraw-sale', 'withdraw-receives'].map((x) => !!p.m.one(x));
    t.deepEqual(said(), [true, true]);
    await p.tick(0, false);
    t.deepEqual(said(), [false, true], 'only for what is ticked');
    await p.tick(1, false);
    t.deepEqual(said(), [false, false]);
  });
});

withCompany('268, page: a cancellation is stopped', async (t, c) => {
  const { owner } = await people(c);
  const name = await c.sale(100);
  await owner.decide(await c.ask(name));
  await c.post(name);
  const id = await c.ask(name, 'SalesInvoice', { action: 'cancel' });
  await owner.decide(id);
  await using(
    await open(owner, id, { name: 'human-1', isOwner: true }),
    async (p) => {
      await p.press('withdraw-open');
      t.match(p.said('withdraw-limits'), /nothing is cancelled with this/);
      t.notOk(p.m.one('withdraw-sale'), 'the sale is in the books');
      await p.write('it was right');
      await p.next('wait');
      await p.send();
      t.match(p.said('withdrawn'), /Nothing is cancelled with this approval/);
    }
  );
});
