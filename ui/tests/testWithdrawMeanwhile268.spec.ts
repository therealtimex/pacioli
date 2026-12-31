/**
 * Issue 268: what the page says when something else happened while the form was
 * open: never "withdrawn" for what still posts, never "posted" for what never
 * did. By the documents, not by how many withdrawals there are (74ded1b8).
 */
/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-explicit-any */
import {
  finishDecision,
  startDecision,
} from '../../agent-tools/passkeyDecisions';
import {
  finishWithdrawal,
  startWithdrawal,
} from '../../agent-tools/passkeyWithdrawals';
import { Person as OnDevice } from '../../agent-tools/tests/passkeyPerson360';
import { signer } from '../../agent-tools/tests/passkeyRules360';
import type { Company } from '../../agent-tools/tests/rulesCompany359';
import { rule, withCompany } from '../../agent-tools/tests/rulesCompany359';
import { people } from '../../agent-tools/tests/withdrawPeople268';
import { withdrawnView } from '../../agent-tools/withdrawnViews';
import { revokeCredential } from '../../server/credentials';
import { ApiError } from '../src/lib/api';
import type { Any, Page } from './withdrawPage268';
import { approved, isWords, open, using } from './withdrawPage268';

const asOwner = { name: 'human-1', isOwner: true };
const fill = async (p: Page, reason = 'wrong') => {
  await p.press('withdraw-open');
  await p.write(reason);
  await p.next('wait');
};
const payments = async (c: Company, ...amounts: number[]) => {
  const names: string[] = [];
  for (const n of amounts) names.push(await c.payment('Pay', n));
  const { batch } = await c.tool('request_batch_approval', {
    documents: names.map((name) => ({ schemaName: 'Payment', name })),
    reason: 'the bills of the week',
  });
  return { id: batch.id as string, names };
};
const discard = (c: Company, name: string) =>
  c.tool('discard_draft', {
    ...{ schemaName: 'SalesInvoice', name, reason: 'a double' },
  });

withCompany(
  '268, meanwhile: an answer that isn’t kept is said',
  async (t, c) => {
    const { an, owner } = await people(c);
    for (const [n, mine, says] of [
      [
        41,
        'unknown',
        /money had been sent: “No”\. Your answer: “I don’t know”/,
      ],
      [42, 'sentOther', /money had been sent: “No”\. Your answer: “Yes, but/],
      [43, 'notSent', null],
    ] as const) {
      const name = await c.payment('Pay', n);
      const id = await approved(c, an, name, 'Payment');
      const before = async () =>
        void (await owner.withdraw(id, { money: 'notSent', then: 'wait' }));
      await using(await open(an, id, { before }), async (p) => {
        await p.press('withdraw-open');
        await p.money(mine);
        await p.write('the bank says otherwise');
        if (mine !== 'sentOther') await p.next('wait');
        await p.send();
        t.ok(p.m.one('withdrawn'), `${mine}: it is withdrawn`);
        t.notOk(p.m.one('withdraw-reason'), `${mine}: the form is closed`);
        const said = p.said('withdraw-not-kept');
        if (!says) return t.equal(said, '', 'the same answer: nothing to say');
        t.match(said, says, mine);
        t.ok(said.includes(name), 'by its name');
        t.match(said, /before this is approved again or any money is sent/);
        t.match(said, /“the bank says otherwise”/, 'and the reason is there');
        isWords(t, p, 'withdraw-not-kept');
      });
    }
  }
);

withCompany('268, meanwhile: too late for one, then the rest', async (t, c) => {
  const { an } = await people(c);
  const sales = [await c.sale(51), await c.sale(52), await c.sale(53)];
  const { id } = await c.askAll(...sales);
  const alone = await c.ask(sales[0]);
  await an.decide(id);
  await an.decide(alone);
  let isPosted = false;
  const before = async () => {
    if (!isPosted) await c.post(sales[0]);
    isPosted = true;
  };
  await using(await open(an, id, { before }), async (p) => {
    await fill(p, 'both wrong');
    await p.tick(2, false);
    await p.send();
    t.match(p.said('withdraw-late'), /Nothing was withdrawn/);
    await p.send();
    t.ok(p.m.one('withdrawn'), 'the rest is withdrawn');
    t.notOk(p.m.one('withdraw-late'), 'and nothing says that it wasn’t');
  });
  t.notOk(await c.posted(sales[1]));
});

withCompany('268, meanwhile: another one was withdrawn', async (t, c) => {
  const { an, owner } = await people(c);
  // The owner took the first with other answers, so the server refuses An's.
  const { id, names } = await payments(c, 11, 12);
  await an.decide(id);
  const first = [{ schemaName: 'Payment', name: names[0], money: 'notSent' }];
  const before = async () =>
    void (await owner.withdraw(id, {
      documents: first.map((d) => ({ ...d, then: 'change' })),
    }));
  await using(await open(an, id, { before }), async (p) => {
    await fill(p, 'both wrong');
    await p.answers('unknown', 'notSent');
    await p.send();
    const error = p.said('withdraw-error');
    t.match(
      error,
      new RegExp(`^Not stopped: ${names[1]}\\. .*still be posted`)
    );
    t.match(error, new RegExp(`Already withdrawn .*: ${names[0]}\\.`));
    isWords(t, p, 'withdraw-error', 'withdraw-not-kept');
    t.match(p.said('withdraw-not-kept'), /been sent: “No”.*answer: “I don’t/);
    t.ok(p.m.one('withdraw-reason'), 'the form and what was written stay');
    await p.send();
    t.ok(p.m.one('withdraw-not-kept'), 'still said: nobody else knows it');
    t.notOk(p.m.one('withdraw-error'), 'and the rest can be sent again');
    t.match(p.said('withdrawn'), /“both wrong”/);
  });
  await c.tool('submit_batch', { batchId: id }).catch(() => undefined);
  t.notOk(await c.posted(names[1], 'Payment'), 'now it doesn’t post');

  // The same, and An's never arrives.
  const sales = [await c.sale(21), await c.sale(22)];
  const batch = await c.askAll(...sales);
  await an.decide(batch.id);
  const other = async () =>
    void (await owner.withdraw(batch.id, {
      documents: [{ schemaName: 'SalesInvoice', name: sales[0] }],
    }));
  await using(
    await open(an, batch.id, { before: other, lost: 'request' }),
    async (p) => {
      await fill(p);
      await p.tick(0, false);
      await p.send();
      t.ok(p.m.one('withdraw-error'), 'not closed as if it was done');
      t.ok(p.m.one('withdraw-reason'));
    }
  );
});

withCompany('268, meanwhile: one was withdrawn, both sent', async (t, c) => {
  const { an, owner } = await people(c);
  for (const [n, mine] of [
    [71, 'unknown'],
    [73, 'notSent'],
  ] as const) {
    const { id, names } = await payments(c, n, n + 1);
    await an.decide(id);
    let isFirst = true;
    const before = async () => {
      if (isFirst) {
        isFirst = false;
        await owner.withdraw(id, {
          documents: [
            {
              ...{ schemaName: 'Payment', name: names[0] },
              ...{ money: 'notSent', then: 'wait' },
            },
          ],
        });
      }
    };
    await using(await open(an, id, { before }), async (p) => {
      await fill(p, 'the bank says otherwise');
      await p.answers(mine, mine);
      await p.send();
      t.ok(p.m.one('withdrawn'), 'the other one is withdrawn');
      t.notOk(p.m.one('withdraw-reason'), 'the form is closed');
      const said = p.said('withdraw-not-kept');
      if (mine === 'notSent') return t.equal(said, '', 'the same: nothing');
      t.ok(said.includes(names[0]), 'its own answer isn’t kept');
      t.notOk(said.includes(names[1]), 'this one’s is');
      t.match(said, /“No”.*“I don’t know”/);
      t.notOk(p.m.one('withdraw-late'));
    });
  }
});

withCompany('268, meanwhile: no answer', async (t, c) => {
  const { an } = await people(c);
  const cases = [
    ['request', /Not stopped\. The approval still counts/, false],
    ['answer', null, true],
    ['page', /it isn’t known whether this was stopped/, true],
  ] as const;
  for (const [lost, words, isDone] of cases) {
    const id = await approved(c, an, await c.sale(100));
    await using(await open(an, id, { lost }), async (p) => {
      await fill(p);
      await p.send();
      if (words) t.match(p.said('withdraw-error'), words, lost);
      else t.ok(p.m.one('withdrawn') && !p.m.one('withdraw-error'), lost);
    });
    t.equal(!!(await an.read(id)).withdrawn, isDone, `${lost}: the control`);
  }
});

withCompany('268, meanwhile: half of a close posted', async (t, c) => {
  const { owner } = await people(c);
  const cash = await c.leaf({ accountType: 'Cash' });
  const cost = await c.leaf({ rootType: 'Expense' });
  const entry = (n: number) => c.journal([cash, n, 0], [cost, 0, n]);
  const [x, y] = [await entry(71), await entry(72)];
  const { batch } = await c.tool('request_batch_approval', {
    documents: [x, y].map((name) => ({ schemaName: 'JournalEntry', name })),
    reason: 'the close',
  });
  const one = await c.ask(x, 'JournalEntry');
  await owner.decide(batch.id);
  await owner.decide(one);
  const before = async () => void (await c.post(x, 'JournalEntry'));
  await using(
    await open(owner, batch.id, { ...asOwner, before }),
    async (p) => {
      await fill(p);
      await p.answers('notSent', 'notSent');
      await p.send();
      const [posted, rest] = p.said('withdraw-late').split('Not stopped');
      t.ok(posted.includes(x) && !posted.includes(y), posted);
      t.match(
        rest,
        new RegExp(`still be posted: ${y}\\. These documents belong together`)
      );
      isWords(t, p, 'withdraw-late');
    }
  );
  t.notOk(await c.posted(y, 'JournalEntry'), 'the control: still a draft');
});

withCompany('268, meanwhile: it never posted', async (t, c) => {
  const { an, owner } = await people(c);
  const lateOf = async (id: string, before: () => Promise<void>) => {
    let said = '';
    await using(await open(owner, id, { ...asOwner, before }), async (p) => {
      await fill(p);
      await p.send();
      said = p.said('withdraw-late');
      isWords(t, p, 'withdraw-late');
      t.notOk(p.m.one('withdrawn'));
      t.equal(p.m.byTest('withdraw-late-document').length, 0);
    });
    return said;
  };
  const gone = await c.sale(100);
  const beside = await c.askAll(gone, await c.sale(101));
  const goneSaid = await lateOf(await approved(c, an, gone), async () => {
    await owner.decide(beside.id, 'reject');
    await discard(c, gone);
  });
  t.match(goneSaid, /the draft was discarded before this/, goneSaid);
  t.notOk(/posted before/.test(goneSaid));

  // A payment: its money can have left all the same.
  const pay = await c.payment('Pay', 77);
  const { batch } = await c.tool('request_batch_approval', {
    documents: [pay, await c.payment('Pay', 78)].map((name) => ({
      ...{ schemaName: 'Payment', name },
    })),
    reason: 'the bills',
  });
  const alone = await approved(c, owner, pay, 'Payment');
  const drop = async () => {
    await owner.decide(batch.id, 'reject');
    await c.tool('discard_draft', {
      ...{ schemaName: 'Payment', name: pay, reason: 'a double' },
    });
  };
  await using(
    await open(owner, alone, { ...asOwner, before: drop }),
    async (p) => {
      await p.press('withdraw-open');
      await p.money('unknown');
      await p.write('wrong');
      await p.next('wait');
      await p.send();
      t.match(p.said('withdraw-late'), /discarded before this\. Nothing was/);
      t.match(
        p.said('withdraw-late-money'),
        /Was the money sent\?.*record it once/
      );
    }
  );

  const held = await c.sale(110);
  const heldSaid = await lateOf(await approved(c, an, held), async () => {
    const [{ name }] = await c
      .knex('ApproverCredential')
      .where({ fullName: 'An' });
    await revokeCredential(c.fyo, name, c.who);
  });
  t.match(heldSaid, /changed meanwhile, and you can’t withdraw it any more/);
  t.match(heldSaid, new RegExp(`Not posted yet: ${held}`));
  t.notOk(/posted before/.test(heldSaid));
  t.notOk(await c.posted(held), 'the control');
});

withCompany(
  '268, meanwhile: one of them posted, the rest not',
  async (t, c) => {
    const { an } = await people(c);
    const sales = [await c.sale(11), await c.sale(12)];
    const { id } = await c.askAll(...sales);
    const alone = await c.ask(sales[0]);
    await an.decide(id);
    await an.decide(alone);
    const before = async () => void (await c.post(sales[0]));
    await using(await open(an, id, { before, lost: 'answer' }), async (p) => {
      await fill(p);
      await p.send();
      // The answer got lost, too: it was withdrawn all the same.
      t.notOk(p.m.one('withdraw-late'), 'not "nothing was withdrawn"');
      const said = p.said('withdrawn-documents');
      t.ok(said.includes(sales[1]) && !said.includes(sales[0]), said);
      t.match(
        p.said('withdrawn-posted'),
        new RegExp(`Posted already, and stays posted: ${sales[0]}`)
      );
      t.match(p.said('withdrawn'), /These don’t post with this approval/);
    });
  }
);

withCompany('268, page: what is sent for a batch', async (t, c) => {
  const { owner } = await people(c);
  const { id, names } = await payments(c, 11, 12);
  await owner.decide(id);
  await using(await open(owner, id, asOwner), async (p) => {
    await fill(p);
    await p.answers('unknown', 'notSent');
    await p.send();
    t.deepEqual(
      p.sent[0].documents?.map((d: Any) => [d.name, d.money]),
      [
        [names[0], 'unknown'],
        [names[1], 'notSent'],
      ],
      'each with its own answer'
    );
  });
  const sales = [await c.sale(11), await c.sale(12)];
  const batch = await c.askAll(...sales);
  await owner.decide(batch.id);
  await using(await open(owner, batch.id, asOwner), async (p) => {
    await fill(p);
    await p.tick(1, false);
    await p.send();
    t.deepEqual(
      p.sent[0].documents?.map((d: Any) => d.name),
      [sales[0]],
      'only what is ticked'
    );
  });
  await c.tool('submit_batch', { batchId: batch.id });
  t.ok(await c.posted(sales[1]), 'the other one posts');
});

withCompany('268, page: with a passkey, on the device', async (t, c) => {
  const { owner: key } = await people(c);
  const owner = new OnDevice(c.fyo, {
    ...{ approverCredential: 'owner', approverId: 'human-1' },
  });
  const { device: phone } = await owner.first();
  await signer(c, phone).save([{ ...rule(['owner'], '100'), passkey: true }]);
  const by = await owner.name(phone);
  const sign = (options: Any) =>
    phone.sign({
      challenge: Buffer.from(options.challenge, 'base64url'),
      signCount: owner.counts.get(phone) ?? 0,
    });
  const yes = async (name: string, of?: string) => {
    const id = await c.ask(name, of);
    const asked = await startDecision(owner.here, { id, by, reason: 'ok' });
    await finishDecision(owner.here, asked.ceremony, sign(asked.options));
    return id;
  };
  const passOn = (e: Any) => {
    throw new ApiError(409, e.code, String(e.message), e.details);
  };
  let onDevice = () => Promise.resolve();
  let statement: Any = null;
  const device = {
    sign: async (options: Any) => {
      await onDevice();
      return sign(options);
    },
    api: (sent: Any[]) => ({
      device: () =>
        Promise.resolve({
          who: { approverCredential: 'owner' },
          passkeys: [
            {
              ...{ name: by, deviceName: 'Phone', counts: true },
              approverCredential: 'owner',
            },
          ],
        }),
      startWithdrawalOnDevice: async (
        _token: string,
        id: string,
        { by: passkey, ...said }: Any
      ) => {
        sent.push(said);
        const asked = await startWithdrawal(owner.here, {
          ...{ id, by: passkey, said },
        }).catch(passOn);
        statement = asked!.statement;
        return asked;
      },
      withdrawOnDevice: async (
        _token: string,
        ceremony: string,
        signature: Any
      ) => {
        const done = await finishWithdrawal(
          owner.here,
          ceremony,
          signature
        ).catch(passOn);
        return { withdrawn: withdrawnView(done!.withdrawal) };
      },
    }),
  };
  const as = { ...asOwner, device };

  const pay = await yes(await c.payment('Pay', 510), 'Payment');
  await using(await open(key, pay, as), async (p) => {
    await p.press('withdraw-open');
    await p.money('unknown');
    await p.write('twice');
    await p.next('wait');
    await p.send();
    t.ok(p.m.one('withdrawn-check-money'), 'withdrawn, with its answer');
  });
  t.equal(statement.reason, 'twice', 'the device signs the reason');
  t.deepEqual(
    statement.documents.map((d: Any) => [d.money, d.then]),
    [['unknown', 'wait']],
    'and what was said of the money'
  );

  const cancelled = await yes(await c.sale(520));
  onDevice = () => Promise.reject(new Error('NotAllowedError'));
  await using(await open(key, cancelled, as), async (p) => {
    await fill(p);
    await p.send();
    t.ok(p.m.one('withdraw-error'), 'cancelled at the device: not stopped');
    t.notOk(p.m.one('withdrawn'));
  });

  const name = await c.sale(530);
  const late = await yes(name);
  onDevice = async () => void (await c.post(name));
  await using(await open(key, late, as), async (p) => {
    await fill(p);
    await p.send();
    t.match(p.said('withdraw-late'), /posted before this/);
  });

  const here = await yes(await c.sale(540));
  await using(await open(key, here, asOwner), async (p) => {
    t.ok(p.m.one('withdraw-needs-passkey'), 'at the computer: where to go');
    t.notOk(p.m.one('withdraw-open'));
    await Promise.resolve();
  });
});
