/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-explicit-any */
/**
 * Issue 268 beside issue 383's clock: a withdrawal goes by the requests'
 * numbers, a rejection by its time and by who asked. Each of them stops, and
 * neither undoes the other. Names and amounts are made up.
 */
import type { Test } from 'tape';
import test from 'tape';
import { pinClock } from 'tests/pinClock';
import { requestFromUi } from '../approverPost';
import { getBatch } from '../batches';
import { invokeAgentTool } from '../invoke';
import type { Company } from './rulesCompany359';
import {
  company,
  DAY,
  refusal,
  TOKEN,
  told,
  withCompany,
} from './rulesCompany359';
import { people } from './withdrawPeople268';

type Any = any;
const SALE = 'SalesInvoice';
const HOUR = 3_600_000;
const clockAt = (ms: number) => pinClock(new Date(ms).toISOString());

/** The clock is an hour ahead at first, and right from `back()` on. */
function clocked(
  name: string,
  run: (t: Test, c: Company, back: () => void) => Promise<void>
) {
  test(`268, the clock: ${name}`, async (t) => {
    const right = Date.now();
    clockAt(right + HOUR);
    const c = await company();
    try {
      await run(t, c, () => clockAt(Date.now() - HOUR));
    } finally {
      process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
      await c.fyo.close();
      clockAt(right + 1000);
    }
    t.end();
  });
}
const row = async (c: Company, name: string): Promise<Any> => {
  const month = DAY.slice(0, 7);
  const { result } = await invokeAgentTool(c.fyo, 'get_period_close_check', {
    fromDate: `${month}-01`,
    toDate: `${month}-28`,
  });
  return (result as Any).withdrawnApprovals?.rows.find(
    (r: Any) => r.name === name
  );
};
const posts = async (c: Company, name: string) => {
  const said = await refusal(() => c.post(name));
  return (await c.posted(name)) ? 'posted' : String(said.details?.reason);
};
const batchOf = async (c: Company, name: string) =>
  (await c.askAll(name)).id as string;

clocked('withdrawn after it went back, approved anew', async (t, c, back) => {
  const { an, binh } = await people(c);
  const name = await c.sale(100);
  const id = await c.ask(name);
  await an.decide(id);
  back();
  const { status, json } = await an.withdraw(id);
  t.equal(status, 200);
  t.equal(await posts(c, name), 'WITHDRAWN', 'though the yes is dated later');
  const next = json.withdrawn.newRequest.id as string;
  t.deepEqual(
    await row(c, name).then((r) => [r.state, r.request]),
    ['waits', next],
    'the draft that was there, not another one of that number'
  );
  const other = await binh.decide(next);
  t.equal(other.json.details.reason, 'NEEDS_WITHDRAWER');
  t.equal((await an.decide(next)).status, 200, 'the withdrawn yes is no bar');
  t.equal((await row(c, name)).state, 'approvedAgain');
  t.equal(await posts(c, name), 'posted');
});

for (const asked of ['alone', 'in a batch'])
  clocked(
    `${asked}; its new request rejected; asked for again`,
    async (t, c, back) => {
      const { an, binh } = await people(c);
      const name = await c.sale(100);
      const id = await (asked === 'alone' ? c.ask(name) : batchOf(c, name));
      await an.decide(id);
      back();
      const { json } = await an.withdraw(id);
      const next = json.withdrawn.newRequest.id as string;
      t.equal((await binh.decide(next, 'reject')).status, 200, 'anybody may');
      t.ok(['WITHDRAWN', 'REJECTED_LATER'].includes(await posts(c, name)));
      // Alone, a rejected draft isn't asked for again as it is (issue 52).
      t.match(await told(() => c.ask(name)), /^APPROVAL_REJECTED/);
      const third = await batchOf(c, name);
      t.notEqual(third, id);
      const said = await an.decide(third);
      // The no got the time of the yes, so nothing approves before it.
      t.deepEqual(
        [said.json.details?.reason, said.json.details?.laterThanNow],
        ['REJECTED_LATER', true]
      );
      t.notOk(await c.posted(name));
      clockAt(Date.now() + HOUR + 1000);
      t.equal((await an.decide(third)).status, 200, 'once it is that late');
      t.equal(await posts(c, name), 'posted');
    }
  );

/** A yes, then a no that an older version dated an hour before it. */
for (const [yes, no] of [
  ['alone', 'in a batch'],
  ['in a batch', 'alone'],
  ['alone', 'on the page'],
])
  withCompany(
    `268, an older file: a yes ${yes}, an earlier dated no ${no}`,
    async (t, c) => {
      const { an, binh, owner } = await people(c);
      const ask = async (how: string, name: string) =>
        how === 'alone'
          ? c.ask(name)
          : how === 'in a batch'
          ? batchOf(c, name)
          : ((
              (await requestFromUi(c.fyo, {
                ...{ schemaName: SALE, name, draftedBy: 'Hoa' },
                reason: 'asked on the page',
              })) as Any
            ).approval.id as string);
      const made = async () => {
        const name = await c.sale(100);
        const id = await ask(yes, name);
        const other = await ask(no, name);
        await an.decide(id);
        await owner.decide(other, 'reject');
        const isBatch = no === 'in a batch';
        await c
          .knex(isBatch ? 'AgentApprovalBatch' : 'AgentApproval')
          .where({ name: other })
          .update({ decidedAt: new Date(Date.now() - HOUR).toISOString() });
        c.fyo.doc.removeFromCache(
          isBatch ? 'AgentApprovalBatch' : 'AgentApproval',
          other
        );
        return { name, id };
      };
      const left = await made();
      t.equal(await posts(c, left.name), 'posted', 'the limit: it still does');
      const { name, id } = await made();
      t.equal((await an.withdraw(id, { then: 'change' })).status, 200);
      t.equal(await posts(c, name), 'WITHDRAWN', 'withdrawing stops it');
      const third = await batchOf(c, name);
      t.notEqual((await binh.decide(third)).status, 200);
      t.equal((await an.decide(third)).status, 200);
      t.equal(await posts(c, name), 'posted', 'the last word');
    }
  );

withCompany('268: a batch of one, asked for twice after it', async (t, c) => {
  const { an } = await people(c);
  const name = await c.sale(100);
  const first = await c.ask(name);
  await an.decide(first);
  await an.withdraw(first, { then: 'change' });
  const batch = await batchOf(c, name);
  t.equal((await an.decide(batch)).status, 200);
  t.equal(await batchOf(c, name), batch, 'nobody is asked again for the same');
  t.equal((await getBatch(c.fyo, batch))!.status, 'approved');

  // But with a rejection too, it is decided anew, as in issue 383.
  const other = await c.sale(300);
  const no = await c.ask(other);
  await an.decide(no, 'reject');
  const yes = await batchOf(c, other);
  await an.decide(yes);
  t.notEqual(await batchOf(c, other), yes);
});

for (const [how, before] of [
  ['alone', 'withdrawn'],
  ['in a batch', 'withdrawn'],
  ['in a batch', 'rejected and withdrawn'],
])
  withCompany(
    `268, a draft approved ${how}, ${before} before: the way to discard it`,
    async (t, c) => {
      const { an, owner } = await people(c);
      const name = await c.sale(100);
      if (before !== 'withdrawn') {
        await owner.decide(await c.ask(name), 'reject');
        const yes = await batchOf(c, name);
        await an.decide(yes);
        await an.withdraw(yes, { then: 'change' });
      } else {
        const yes = await c.ask(name);
        await an.decide(yes);
        await an.withdraw(yes, { then: 'change' });
      }
      const ask = async (batch: boolean) =>
        batch ? batchOf(c, name) : c.ask(name);
      const held = await ask(how !== 'alone');
      t.equal((await an.decide(held)).status, 200);
      const discard = () =>
        c.tool('discard_draft', { schemaName: SALE, name }) as Promise<unknown>;
      const words = String((await refusal(discard)).message);
      // What the refusal names is done as it says.
      const named = /ask for this draft alone (in a batch )?\(request_/.exec(
        words
      );
      t.ok(named, `it names one way: ${words.slice(-420)}`);
      const next = await ask(Boolean(named?.[1]));
      t.notEqual(next, held, 'which is a new request');
      t.equal((await owner.decide(next, 'reject')).status, 200);
      t.equal(await posts(c, name).then((x) => x === 'posted'), false);
      await discard();
      const left = await c.knex(SALE).where({ name });
      t.equal(left.length, 0, 'and then it goes');
    }
  );

clocked('the last request after it, by its number', async (t, c, back) => {
  const { an } = await people(c);
  const name = await c.sale(100);
  const id = await c.ask(name);
  await an.decide(id);
  await an.withdraw(id, { then: 'change' });
  const no = await batchOf(c, name);
  await an.decide(no, 'reject');
  back();
  const next = await batchOf(c, name);
  const at = async (x: string) => (await getBatch(c.fyo, x))!.requestedAt!;
  t.ok((await at(next)) < (await at(no)), 'its time is the earlier one');
  t.equal((await row(c, name)).request, next, 'the one that waits');
  await an.decide(next, 'reject');
  const said = await row(c, name);
  t.deepEqual([said.state, said.request], ['rejected', next]);
  t.notEqual(await posts(c, name), 'posted');
});
