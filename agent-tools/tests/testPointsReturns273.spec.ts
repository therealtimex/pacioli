/**
 * Issue 273: two returns of one sale paid with points. The second, drafted
 * before the first posts, is worked out again when approval is asked for, and
 * posts what was approved. In a batch: testPointsReturnsBatch273.
 */
import { clearPostedReadingCaches } from 'models/baseModels/Invoice/Invoice';
import { describeApproval, getApproval } from '../approvals';
import { pointsBackOf } from '../pointsBack';
import { returnsMovedSentence, returnsMovedSince } from '../returnsMoved';
import {
  asBefore273,
  books,
  gate,
  inOrder,
  pages,
  signed,
  storedRows,
  threeUnits,
  why,
} from './pointsBooks';
import { closingTest as test } from './returnsWithin';
import type { Any } from './returnsWithin';

const figuresOf = (back: Any) => [
  -Number(back.money),
  back.points,
  Number(back.value),
];

for (const country of ['United States', 'Vietnam']) {
  test(`issue 273: ${country}, the second return posts what was approved`, async (t) => {
    const b = await books(country);
    const g = gate(b);
    const page = pages(b);
    const { sale, names } = await threeUnits(b);
    const [first, second, last] = inOrder(b);
    const sign = async (id: string) =>
      signed((await getApproval(b.fyo, id))!.snapshot);

    const one = await g.ask(names[0]);
    t.notOk(
      (await page.open(one)).approval.pointsBack.drafted,
      'the first is as it was drafted: nothing to say'
    );
    await g.decide(one);
    await g.post(names[0]);

    const { approval } = (await b.write('request_approval', {
      schemaName: 'SalesInvoice',
      name: names[1],
      action: 'submit',
    })) as Any;
    const two = approval.id as string;
    t.deepEqual(await sign(two), second, 'worked out again, and signed');
    t.deepEqual(
      figuresOf(approval.pointsBack),
      second,
      'the agent’s answer has the money, the points and their worth'
    );
    t.deepEqual(
      figuresOf(approval.pointsBack.drafted),
      first,
      'and what the draft had'
    );
    const shown = (await page.open(two)).approval.pointsBack;
    t.deepEqual(
      [figuresOf(shown), figuresOf(shown.drafted), shown.now],
      [second, first, undefined],
      'and so has its page'
    );
    await g.decide(two);
    await g.post(names[1]);
    t.deepEqual(
      await g.figures(names[1]),
      { posted: true, of: second },
      'it posts what was approved'
    );
    t.notOk(
      (await page.open(two)).approval.pointsBack.drafted,
      'posted: the draft’s figures are gone'
    );

    const rest = await b.draft(sale, [1]);
    const three = await g.ask(rest.name, 'submit', 'Dee');
    await g.decide(three);
    t.equal((await page.post(three)).status, 200, 'posted from its page');
    t.deepEqual((await g.figures(rest.name)).of, last, 'the last, the rest');
    t.deepEqual(
      [...(await b.ledger([sale.name, ...names, rest.name]))].filter(
        ([, net]) => net
      ),
      [],
      'every account is back where it was'
    );
    await b.fyo.close();
    t.end();
  });
}

test('issue 273: another return posts while the page is open', async (t) => {
  const b = await books('United States');
  const g = gate(b);
  const page = pages(b);
  const [first, second] = inOrder(b);
  for (const kind of ['human', 'delegate']) {
    const { names } = await threeUnits(b);
    const ids = [await g.ask(names[0]), await g.ask(names[1])];
    const seen = (await page.open(ids[1])).approval;
    t.deepEqual(
      [figuresOf(seen.pointsBack), seen.effectiveStatus],
      [first, 'pending'],
      `${kind}: opened, it reads as asked for`
    );
    await g.decide(ids[0]);
    await g.post(names[0]);
    const no = await page.decide(ids[1], kind);
    t.deepEqual(
      [no.status, no.payload.code],
      [409, 'APPROVAL_STALE'],
      `${kind}: approving what was seen is refused`
    );
    t.ok(
      no.payload.error.includes(`${names[0]} posted`),
      'and names the return that posted since'
    );
    const now = (await page.open(ids[1])).approval;
    t.deepEqual(
      [now.status, now.effectiveStatus, figuresOf(now.pointsBack)],
      ['pending', 'stale', first],
      'nothing was decided, and what was asked for still reads as it was'
    );
    t.deepEqual(
      figuresOf(now.pointsBack.now),
      second,
      'with the figures it has now'
    );
    t.ok((await why(() => g.post(names[1]))).length, 'and it can’t post');

    const again = await g.ask(names[1]);
    t.notEqual(again, ids[1], 'asked for again, it is another approval');
    t.equal((await page.decide(again, kind)).status, 200, 'approved');
    await g.post(names[1]);
    t.deepEqual(await g.figures(names[1]), { posted: true, of: second });
  }
  await b.fyo.close();
  t.end();
});

test('issue 273: an approval of the old figures never posts the new', async (t) => {
  const b = await books('United States');
  const g = gate(b);
  const page = pages(b);
  const [first, second] = inOrder(b);
  for (const older of [false, true]) {
    const said = older ? 'asked for before the update' : 'approved together';
    const as = older
      ? asBefore273
      : <T>(run: () => Promise<T>): Promise<T> => run();
    const { names } = await threeUnits(b);
    const one = await as(() => g.ask(names[0]));
    await as(() => g.decide(one));
    let two = '';
    if (older) {
      await g.post(names[0]);
      two = await as(() => g.ask(names[1]));
      await as(() => g.decide(two));
    } else {
      two = await g.ask(names[1]);
      await g.decide(two);
      await g.post(names[0]);
    }
    t.deepEqual((await g.figures(names[0])).of, first, `${said}: one posts`);
    const was = await getApproval(b.fyo, two);
    const refused = await why(() => g.post(names[1]));
    t.ok(refused.includes('would not post'), `${said}: the other is refused`);
    // Before the update it was asked for after the first had posted.
    t.equal(refused.includes(`${names[0]} posted`), !older, 'and says why');
    t.equal(
      refused.includes('the draft was edited'),
      older,
      'with no guess at a reason beside the real one'
    );
    t.equal((await page.open(two)).approval.effectiveStatus, 'stale', 'stale');
    const asked = (await b.write('request_approval', {
      schemaName: 'SalesInvoice',
      name: names[1],
      action: 'submit',
    })) as Any;
    const again = asked.approval.id as string;
    t.deepEqual(
      [asked.alreadyRequested, again === two, asked.approval.status],
      [false, false, 'pending'],
      `${said}: asking again is a new request, not the approved one`
    );
    await g.decide(again);
    await g.post(names[1]);
    t.deepEqual(
      await g.figures(names[1]),
      { posted: true, of: second },
      `${said}: asked for again, it posts`
    );
    const now = (await getApproval(b.fyo, two))!;
    t.deepEqual(
      [now.snapshot, now.contentHash, now.approverId, now.decidedAt],
      [was!.snapshot, was!.contentHash, was!.approverId, was!.decidedAt],
      'the old approval keeps its figures and its decision'
    );
  }
  await b.fyo.close();
  t.end();
});

test('issue 273: asking, refusing and rejecting write no document', async (t) => {
  const b = await books('United States');
  const g = gate(b);
  const page = pages(b);
  const { sale, names } = await threeUnits(b);
  const pending = await g.ask(names[1]);
  await g.decide(await g.ask(names[0]));
  await g.post(names[0]);
  const rows = () => storedRows(b, [sale.name, ...names]);
  const before = await rows();
  t.equal((await page.decide(pending)).status, 409, 'refused');
  t.equal(await rows(), before, 'a refused decision writes no document');
  const asked = await g.ask(names[1]);
  t.equal(await rows(), before, 'nor does asking for approval');
  await page.open(asked);
  t.equal(await rows(), before, 'nor opening its page');
  t.equal((await page.decide(asked, 'human', 'reject')).status, 200);
  t.equal(await rows(), before, 'nor rejecting it');

  // The draft's own page: all three as drafted, not today's worth beside them.
  const draft = await b.fyo.doc.getDoc('SalesInvoice', names[1], {
    skipDocumentCache: true,
  });
  t.deepEqual(
    figuresOf(await pointsBackOf(b.fyo, draft)),
    inOrder(b)[0],
    'the draft’s page reads as it was drafted'
  );
  await b.fyo.close();
  t.end();
});

test('issue 273: the submit itself works the worth out', async (t) => {
  const b = await books('United States');
  const { names } = await threeUnits(b);
  // The gate is open here: no request, and no save before the submit.
  for (const [i, name] of names.entries()) {
    const ret = (await b.fyo.doc.getDoc('SalesInvoice', name, {
      skipDocumentCache: true,
    })) as Any;
    await ret.submit();
    t.deepEqual((await gate(b).figures(name)).of, inOrder(b)[i], `${i + 1}`);
  }
  await b.fyo.close();
  t.end();
});

test('issue 273: cancelled after the last has posted, and made again', async (t) => {
  const b = await books('United States');
  const g = gate(b);
  const { sale, names } = await threeUnits(b, 3);
  const through = async (name: string) => {
    await g.decide(await g.ask(name));
    await g.post(name);
    return (await g.figures(name)).of;
  };
  for (const [i, name] of names.entries())
    t.deepEqual(await through(name), inOrder(b)[i], `return ${i + 1}`);
  const others = await storedRows(b, names.slice(1));
  b.fyo.doc.removeFromCache('SalesInvoice', names[0]);
  await ((await b.fyo.doc.getDoc('SalesInvoice', names[0])) as Any).cancel();
  const again = await b.draft(sale, [1]);
  t.deepEqual(
    await through(again.name),
    inOrder(b)[0],
    'it gives back what the cancelled one gave'
  );
  t.equal(await storedRows(b, names.slice(1)), others, 'the others don’t move');
  await b.fyo.close();
  t.end();
});

test('issue 273: drafts whose worth isn’t stored, or wasn’t known', async (t) => {
  const b = await books('United States');
  const g = gate(b);
  const store = async (name: string, value: string | null) => {
    await b.fyo.db.update('SalesInvoice', { name, postedLoyaltyValue: value });
    clearPostedReadingCaches();
    b.fyo.doc.removeFromCache('SalesInvoice', name);
  };
  const old = await threeUnits(b);
  await store(old.names[0], null);
  t.ok(
    (await why(() => g.ask(old.names[0]))).includes(
      'was drafted before returns could give loyalty points back'
    ),
    'from before v0.4.29: still refused'
  );
  const unknown = await threeUnits(b);
  await store(unknown.sale.name, 'Unknown');
  await store(unknown.names[0], 'Unknown');
  t.ok(
    (await why(() => g.ask(unknown.names[0]))).includes("It isn't known"),
    'the sale’s worth still unknown: still refused'
  );
  await store(unknown.sale.name, '2');
  const id = await g.ask(unknown.names[0]);
  await g.decide(id);
  await g.post(unknown.names[0]);
  t.deepEqual(
    await g.figures(unknown.names[0]),
    { posted: true, of: inOrder(b)[0] },
    'known since: worked out, approved and posted'
  );
  t.equal(
    (await describeApproval(b.fyo, (await getApproval(b.fyo, id))!))
      .effectiveStatus,
    'posted'
  );
  await store(unknown.names[0], 'Unknown');
  t.ok(
    (await why(() => g.ask(unknown.names[1]))).includes("It isn't known"),
    'the worth of a return before it unknown: refused'
  );
  await b.fyo.close();
  t.end();
});

test('issue 273: what a request that is over still says', async (t) => {
  const b = await books('United States');
  const g = gate(b);
  const page = pages(b);
  const [first, second, last] = inOrder(b);
  const { names } = await threeUnits(b, 3);
  const card = async (id: string) =>
    (await page.open(id)).approval.pointsBack as Any;
  const through = async (name: string) => {
    await g.decide(await g.ask(name));
    await g.post(name);
  };

  const rejected = await g.ask(names[1]);
  await g.decide(rejected, 'reject');
  await through(names[0]);
  t.deepEqual(figuresOf(await card(rejected)), first, 'rejected: as asked for');
  t.notOk((await card(rejected)).now, 'and not what it would give back now');

  const waiting = await g.ask(names[2]);
  await through(names[1]);
  t.deepEqual(
    [figuresOf(await card(waiting)), figuresOf((await card(waiting)).now)],
    [second, last],
    'still open: both'
  );
  await through(names[2]);
  t.deepEqual((await g.figures(names[2])).of, last, 'posted by another one');
  t.notOk(await card(waiting), 'so it no longer says what this one gave back');
  await b.fyo.close();
  t.end();
});

test('issue 273: a return posted and then cancelled is named once', async (t) => {
  const b = await books('United States');
  const { sale, names } = await threeUnits(b);
  const load = (name: string) =>
    b.fyo.doc.getDoc('SalesInvoice', name, { skipDocumentCache: true });
  const since = new Date(Date.now() - 1000).toISOString();
  await ((await load(names[0])) as Any).submit();
  const moved = async () =>
    await returnsMovedSince(await load(names[1]), since);
  t.deepEqual(await moved(), {
    sale: sale.name,
    posted: [names[0]],
    cancelled: [],
    points: true,
  });
  await ((await load(names[0])) as Any).cancel();
  t.deepEqual(
    await moved(),
    { sale: sale.name, posted: [], cancelled: [names[0]], points: true },
    'as cancelled, not as posted too'
  );
  await b.fyo.close();
  t.end();
});

test('issue 273: the refusal names every return that moved', (t) => {
  const said = (posted: string[], cancelled: string[]) =>
    returnsMovedSentence({ sale: 'S', posted, cancelled, points: true }).split(
      '. '
    )[0];
  const since = ' Since approval was asked for, ';
  t.equal(said(['A'], []), `${since}another return of S changed: A posted`);
  t.equal(
    said(['A', 'B'], []),
    `${since}other returns of S changed: A, B posted`
  );
  t.equal(
    said(['A'], ['B']),
    `${since}other returns of S changed: A posted, and B was cancelled`
  );
  t.equal(returnsMovedSentence(null), '', 'nothing moved, nothing said');
  t.end();
});
