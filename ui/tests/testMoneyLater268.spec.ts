/**
 * Issue 268, head 3: the page of a withdrawn payment asks again whether its
 * money was sent, with the server's own answers at every state. Names and
 * amounts are made up.
 */
/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-explicit-any */
import { DAY, withCompany } from '../../agent-tools/tests/rulesCompany359';
import { people } from '../../agent-tools/tests/withdrawPeople268';
import test from 'tape';
import { laterNext } from '../src/lib/withdraw';
import { approved, isWords, open, using } from './withdrawPage268';

type Any = any;
const PAY = 'Payment';

withCompany('268, page: not sent, then sent after all', async (t, c) => {
  const { an, binh, owner } = await people(c);
  const name = await c.payment('Pay', 75);
  const id = await approved(c, an, name, PAY);
  await using(await open(an, id), (p) => {
    t.notOk(p.m.one('money-later'), 'not before it is withdrawn');
    return Promise.resolve();
  });
  await an.withdraw(id, { money: 'unknown', then: 'change' });

  await using(await open(binh, id, { name: 'Binh' }), (p) => {
    t.notOk(p.m.one('money-later'), 'nothing to answer for somebody else');
    t.ok(p.m.one('withdrawn-check-money'), 'but it says what is open');
    return Promise.resolve();
  });
  await using(await open(an, id), async (p) => {
    t.match(p.said('money-later-document'), /75\.00.* to Seller/);
    t.equal(p.said('money-later-open'), 'Say whether it was sent');
    await p.press('money-later-open');
    await p.later.save();
    t.match(p.said('money-later-form'), /Choose an answer/);
    t.equal(p.sent.length, 0, 'nothing is chosen beforehand');
    await p.later.say('notSent');
    await p.later.save();
    t.equal(p.sent[0].money, 'notSent');
    t.notOk(p.m.one('money-later-form'), 'the form is gone');
    t.match(p.said('withdrawn-later'), /^An, .*wasn’t sent/);
    t.notOk(p.m.one('withdrawn-check-money'), 'nothing is open any more');
    t.equal(p.said('money-later-open'), 'Change the answer');
    t.equal(p.said('money-later-month-end'), 'Back to Month end');

    await p.press('money-later-open');
    await p.later.say('sent');
    await p.later.save();
    t.match(p.said('money-later-form'), /Enter the day/);
    t.equal(p.sent.length, 1, 'not without its day');
    await p.later.on(DAY);
    await p.later.save();
    t.deepEqual([p.sent[1].money, p.sent[1].on], ['sent', DAY]);
    t.match(p.said('withdrawn-later'), /was sent on/);
    t.match(p.said('money-later-next'), /request the approval again/);
    isWords(t, p, 'withdrawn');
    t.notOk(/moneyLater\.|[{}]/.test(p.said('money-later')), 'words');
  });
  // The next approver of the same payment.
  const next = await c.ask(name, PAY);
  await using(await open(owner, next, { name: 'Mai', isOwner: true }), (p) => {
    t.match(
      p.said('after-withdrawal-money'),
      /sent on .*Approve it for the books, and don’t send it again/
    );
    return Promise.resolve();
  });
});

withCompany('268, page: another amount, found in the books', async (t, c) => {
  const { an } = await people(c);
  const right = await c.payment('Pay', 91);
  await c.decide(await c.ask(right, PAY));
  await c.post(right, PAY);
  const name = await c.payment('Pay', 90);
  const id = await approved(c, an, name, PAY);
  await an.withdraw(id, { money: 'sentOther', then: 'change' });
  await using(await open(an, id), async (p) => {
    t.match(p.said('withdrawn-other-money'), new RegExp(name));
    await p.press('money-later-open');
    await p.later.say('sentOther');
    t.match(p.said('money-later-payments'), new RegExp(`${right}, .*91\\.00`));
    await p.later.save();
    t.deepEqual(p.sent[0].payments, [], 'not in the books yet');
    t.ok(p.m.one('withdrawn-other-money'), 'so it stays open');
    await p.press('money-later-open');
    await p.later.say('sentOther');
    await p.later.pick(0);
    await p.later.save();
    t.deepEqual(p.sent[1].payments, [{ schemaName: PAY, name: right }]);
    t.match(p.said('withdrawn-later'), new RegExp(`In the books: ${right}`));
    t.notOk(p.m.one('withdrawn-other-money'), 'nothing is open any more');
  });
});

withCompany('268, page: what waits already is named', async (t, c) => {
  const { an } = await people(c);
  const name = await c.payment('Pay', 88);
  const id = await approved(c, an, name, PAY);
  const { json } = await an.withdraw(id, { money: 'unknown', then: 'wait' });
  const next = json.withdrawn.newRequest.id as string;
  const say = (more: object) =>
    an.money(id, {
      ...{ withdrawal: json.withdrawn.number },
      ...{ document: { schemaName: PAY, name }, ...more },
    });
  const told = async () => {
    const p = await open(an, id);
    const text = p.said('money-later-next');
    p.m.unmount();
    return text;
  };
  t.equal(await told(), '', 'nothing said yet: the question alone');
  await say({ money: 'sent', on: DAY });
  t.match(await told(), new RegExp(`^${next} ?waits .*approve it`));
  await say({ money: 'sentOther', payments: [] });
  t.match(await told(), new RegExp(`^${next} ?still asks.*Reject it`));
  await an.decide(next, 'reject');
  t.equal(await told(), '', 'rejected: nothing to reject any more');
  await say({ money: 'sent', on: DAY });
  t.match(await told(), /^Ask your agent to request the approval again/);
});

withCompany('268, page: sent, and what the books have', async (t, c) => {
  const { an } = await people(c);
  const name = await c.payment('Pay', 66);
  const id = await approved(c, an, name, PAY);
  await an.withdraw(id, { money: 'unknown', then: 'change' });
  const ON = '2026-02-27';
  await using(await open(an, id), async (p) => {
    await p.press('money-later-open');
    await p.later.say('sent');
    await p.later.on('2036-01-01');
    await p.later.save();
    t.match(p.said('money-later-form'), /can’t be right/, 'a day to come');
    await p.later.on(ON);
    await p.later.save();
    t.notOk(p.m.one('money-later-form'), 'saved');
    await p.press('money-later-open');
    t.notOk(p.m.one('money-later-month-end'), 'no way out of a change begun');
  });
  // The next approver: this one has another date.
  const next = await c.ask(name, PAY);
  await using(await open(an, next), (p) => {
    t.match(p.said('after-withdrawal-money'), /dated .*Reject it/);
    t.match(
      p.said('notice-above'),
      /Sent already.*It left on .* but this request says .*Reject it/,
      'once more, right above the decision'
    );
    return Promise.resolve();
  });
  await an.decide(next);
  await c.post(name, PAY);
  await using(await open(an, id), async (p) => {
    t.match(p.said('money-later-next'), /payment of the same amount already/);
    t.match(
      p.said('money-later-next'),
      /button below\. If its day in the books is wrong.*leave the button alone/
    );
    t.equal(p.said('money-later-it-is'), `${name} is this money`);
    await p.press('money-later-it-is');
    const [body] = p.sent;
    t.deepEqual(
      [body.money, body.on, body.payments],
      ['sent', ON, [{ schemaName: PAY, name }]]
    );
    t.match(
      p.said('money-later-next'),
      /^The money left on .* but the books have it on another day: PAY.*cancel/,
      'the wrong day stays named'
    );
    t.notOk(p.m.one('money-later-it-is'));
    isWords(t, p, 'withdrawn');
  });
});

withCompany('268, page: entered twice, and one was sent', async (t, c) => {
  const { an } = await people(c);
  const first = await c.payment('Pay', 77);
  await c.decide(await c.ask(first, PAY));
  await c.post(first, PAY);
  const name = await c.payment('Pay', 77);
  const id = await approved(c, an, name, PAY);
  await using(await open(an, id), async (p) => {
    await p.press('withdraw-open');
    await p.money('sent');
    t.match(
      p.said('withdraw-as-much'),
      new RegExp(`same amount: ${first} .*answer “No”`),
      '“yes”: the books may have that money already'
    );
    await p.money('notSent');
    t.notOk(p.m.one('withdraw-as-much'));
  });
  const { json } = await an.withdraw(id, { money: 'unknown', then: 'wait' });
  await an.money(id, {
    ...{ withdrawal: json.withdrawn.number, money: 'sent', on: DAY },
    document: { schemaName: PAY, name },
  });
  const next = json.withdrawn.newRequest.id as string;
  await using(await open(an, next), (p) => {
    const words = new RegExp(`same amount already: ${first} `);
    t.match(p.said('after-withdrawal-money'), words);
    t.match(p.said('notice-above'), words);
    return Promise.resolve();
  });
  await using(await open(an, id), async (p) => {
    const said = p.said('money-later-next');
    t.match(said, new RegExp(`${next} ?waits`));
    t.notOk(/day in the books is wrong/.test(said), 'it is on that day');
    await p.press('money-later-it-is');
    t.match(p.said('money-later-next'), /have this payment already.*reject it/);
  });
  // Now it is known: who decides the second reads it at the decision.
  await using(await open(an, next), (p) => {
    t.match(p.said('notice-above'), /The books have that money already/);
    return Promise.resolve();
  });
});

withCompany(
  '268, page: “yes” for one of a batch, as much is posted',
  async (t, c) => {
    const { an } = await people(c);
    const first = await c.payment('Pay', 77);
    await c.decide(await c.ask(first, PAY));
    await c.post(first, PAY);
    const names: string[] = [];
    for (const amount of [77, 32, 33])
      names.push(await c.payment('Pay', amount));
    const documents = names.map((name) => ({ schemaName: PAY, name }));
    const { batch } = await c.tool('request_batch_approval', { documents });
    await an.decide(batch.id);
    await using(await open(an, batch.id), async (p) => {
      await p.press('withdraw-open');
      await p.answers('sent', 'notSent', 'unknown');
      const said = p.said('withdraw-outcome');
      const [a, b, d] = names;
      t.match(said, new RegExp(`still posts: ${a}\\.`));
      t.match(said, new RegExp(`isn’t sent or paid out either: ${b}`));
      t.match(said, new RegExp(`${d}`), 'what becomes of each is still said');
      t.match(
        p.said('withdraw-as-much'),
        new RegExp(`^${a}: But the books already have .*${first} `),
        'and of which one the books have as much'
      );
    });
    const lone = await approved(c, an, await c.payment('Pay', 11), PAY);
    await using(await open(an, lone), async (p) => {
      await p.press('withdraw-open');
      await p.money('sent');
      t.match(p.said('withdraw-outcome'), /can’t be withdrawn/);
      const posts = p.said('withdraw-outcome').match(/still posts/g);
      t.equal(posts?.length, 1, 'that it still posts is said once');
      t.notOk(p.m.one('withdraw-as-much'));
    });
  }
);

withCompany('268, page: cancelled for its day', async (t, c) => {
  const { an } = await people(c);
  const name = await c.payment('Pay', 66);
  const id = await approved(c, an, name, PAY);
  const { json } = await an.withdraw(id, { money: 'unknown', then: 'change' });
  const document = { schemaName: PAY, name };
  await an.decide(await c.ask(name, PAY));
  await c.post(name, PAY);
  await an.money(id, {
    ...{ withdrawal: json.withdrawn.number, document, money: 'sent' },
    ...{ on: '2026-02-27', payments: [document] },
  });
  const { approval } = await c.request(name, PAY, { action: 'cancel' });
  await an.decide(approval.id);
  await c.tool('cancel_document', document);
  await using(await open(an, id), (p) => {
    t.match(
      p.said('money-later-next'),
      /^Have your agent enter this payment as it was sent, with .*2026/
    );
    return Promise.resolve();
  });
  // Followed: it isn't to be entered a second time.
  const again = await c.payment('Pay', 66, { date: new Date('2026-02-27') });
  await using(await open(an, id), (p) => {
    t.match(
      p.said('money-later-next'),
      new RegExp(`^Entered since .*not posted yet: ${again}.*once more`)
    );
    isWords(t, p, 'money-later');
    return Promise.resolve();
  });
});

withCompany('268, page: entered again, the old draft is there', async (t, c) => {
  const { an } = await people(c);
  const name = await c.payment('Pay', 66);
  const id = await approved(c, an, name, PAY);
  const { json } = await an.withdraw(id, { money: 'unknown', then: 'change' });
  await an.money(id, {
    ...{ withdrawal: json.withdrawn.number, money: 'sent', on: '2026-02-27' },
    document: { schemaName: PAY, name },
  });
  const next = async () => {
    let said = '';
    await using(await open(an, id), (p) => {
      said = p.said('money-later-next');
      isWords(t, p, 'money-later');
      return Promise.resolve();
    });
    return said;
  };
  t.match(await next(), /^The draft is dated .* discard it, enter it again/);
  const again = await c.payment('Pay', 66, { date: new Date('2026-02-27') });
  const said = await next();
  t.match(said, new RegExp(`^Entered since .*: ${again}\\. .*once more`));
  t.match(said, new RegExp(`The draft ${name} would .*have your agent discard`));
  t.notOk(/enter it again/.test(said), 'not entered a second time');
  const request = await c.ask(name, PAY);
  const waits = await next();
  t.match(waits, new RegExp(`^Entered since .*Reject ${request}: it isn’t`));
  t.notOk(/enter it again/.test(waits), 'nor when the old one is asked for');
});

test('268, page: what is next, with one entered since and without', (t) => {
  const entered = [{ schemaName: PAY, name: 'PAY-2' }];
  const day = { said: 'sent' as const, on: '2026-02-27' };
  const next = (d: Any) =>
    [d, { ...d, entered }].map((x) =>
      laterNext({ ...day, ...x }).map((k) => k.replace('moneyLater.next.', ''))
    );
  const request = 'APR-2';
  const dated = DAY;
  for (const [d, without, withIt] of [
    [{ draft: 'gone' }, ['gone'], ['entered']],
    [{ draft: 'cancelled' }, ['enter'], ['entered']],
    [{ draft: 'changed' }, ['changed'], ['entered', 'spare']],
    [{ draft: 'same', dated }, ['sameDated'], ['entered', 'spare']],
    [
      { draft: 'same', dated, request },
      ['waitsDated'],
      ['entered', 'rejectOld'],
    ],
    [{ draft: 'changed', request }, ['waitsChanged'], ['entered', 'rejectOld']],
    // The old one has the right day: it is the one to post.
    [{ draft: 'same' }, ['same'], ['same']],
    [{ draft: 'same', request }, ['waits'], ['waits']],
    [{ draft: 'posted' }, ['posted'], ['posted']],
  ] as Any[])
    t.deepEqual(next(d), [without, withIt], JSON.stringify(d));
  const otherDay = [{ schemaName: PAY, name: 'PAY-3', date: DAY }];
  const asks = ['otherDay', 'otherDayYes', 'otherDayNo'];
  t.deepEqual(
    next({ draft: 'same', dated, otherDay }),
    [
      [...asks, 'sameDated'],
      [...asks, 'entered', 'spare'],
    ],
    'beside one of another day too'
  );
  t.end();
});
