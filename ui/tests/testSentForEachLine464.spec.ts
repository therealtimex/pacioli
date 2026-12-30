/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 464: Month end names the returns that the till's old page sent for
 * each line of an item, from the requests as they are kept: posted or not, in
 * their own month, and no other return. A made-up shop.
 */
import path from 'path';
import test from 'tape';
import { shop } from '../../agent-tools/tests/tillPrices325';
import { session } from '../src/lib/session';
import { allNodes, mountPage, textOf } from './sfc';

type Any = any;
const c = shop(__filename);
const { fyo } = c;
const NOTICE = path.resolve(
  __dirname,
  '../src/components/SentForEachLineNotice.vue'
);
const give = async (at: string, sale: string, lines: Any[]) => {
  const r = await c.till([at, 'returns'], {
    idempotencyKey: c.key(),
    draftedBy: 'Mai',
    returnAgainst: sale,
    lines,
    refundMethod: 'Cash',
  });
  if (r.status !== 200) throw new Error(JSON.stringify(r.payload));
  const made = r.payload.sale.invoice as string;
  const [doc] = (await fyo.db.getAllRaw('SalesInvoice', {
    fields: ['grandTotal'],
    filters: { name: made },
  })) as Any[];
  c.drawer.add(Number(doc.grandTotal));
  return made;
};
/** The request as the old page sent it, before a line was named. */
async function asOldPage(name: string, lines: Any[]) {
  const [call] = (await fyo.db.getAllRaw('AgentToolCall', {
    fields: ['name', 'request'],
    filters: { referenceName: name, tool: 'till_return' },
  })) as Any[];
  await fyo.db.update('AgentToolCall', {
    name: call.name,
    request: JSON.stringify({ ...JSON.parse(call.request), lines }),
  });
}
const finish = async (at: string) => {
  const batch = await c.close(at);
  await c.decide(batch);
  return (await c.post(batch)).complete as boolean;
};
const named = async (fromDate: string, toDate: string) =>
  (await c.tool('get_period_close_check', { fromDate, toDate }))
    .returnsSentForEachLine;
let linked: string[] = [];
const words = async (list: Any, lang = 'en') => {
  session.lang = lang as Any;
  const m = (await mountPage(NOTICE, {
    props: { list, currency: 'VND' },
  })) as Any;
  linked = allNodes(m.byTest('sent-for-each-line')[0])
    .map((n: Any) => String(n.props?.href ?? ''))
    .filter(Boolean);
  const text = textOf(m.byTest('sent-for-each-line')[0])
    .replace(/\s+/g, ' ')
    .trim();
  m.unmount?.();
  return text;
};

test('issue 464: returns sent for each line of an item, posted and not; not one that names its line', async (t) => {
  await c.setup();
  const { today } = c;
  const year = today.slice(0, 4);
  const [cup, tea] = [await c.item(), await c.item()];
  let at = await c.open();
  const sale = await c.sell(at, [
    [cup, 3],
    [cup, 2],
    [tea, 4],
  ]);
  t.ok(await finish(at), 'the sale posts');

  at = await c.open();
  const one = await give(at, sale, [{ item: cup, line: 1, quantity: 2 }]);
  await asOldPage(one, [
    { item: cup, quantity: '1' },
    { item: cup, quantity: '1' },
  ]);
  const right = await give(at, sale, [
    { item: cup, line: 1, quantity: 1 },
    { item: tea, line: 3, quantity: 1 },
  ]);
  // Not one box for two lines: other quantities, a line named, or one line.
  for (const lines of [
    [
      { item: cup, quantity: '1' },
      { item: cup, quantity: '0.5' },
    ],
    [
      { item: cup, line: 1, quantity: '1' },
      { item: cup, line: 2, quantity: '1' },
    ],
    [{ item: tea, quantity: '1' }],
  ])
    await asOldPage(
      await give(at, sale, [{ item: tea, line: 3, quantity: 1 }]),
      lines
    );
  t.equal(
    (await named(today, today)).returns[0].posted,
    false,
    'while its session is open'
  );
  t.match(
    await words(await named(today, today)),
    new RegExp(`Till session ${at} isn’t posted yet\\.`),
    'that is said'
  );
  t.match(
    await words(await named(today, today)),
    /have the approver reject it.*don’t pay the customer again/,
    'and what to do once the drawer is counted'
  );
  t.ok(
    linked.some((x) => x.endsWith(`/till/sessions/${at}`)),
    `${at} is a link: ${linked.join(', ')}`
  );
  t.ok(await finish(at), 'the returns post');
  const list = await named(today, today);
  t.deepEqual(
    list,
    {
      count: 1,
      returns: [
        {
          name: one,
          date: today,
          returnAgainst: sale,
          session: at,
          posted: true,
          total: '200000.00',
          goods: [{ item: cup, typed: 1, recorded: 2 }],
        },
      ],
    },
    `the one, not ${right}, which names its lines`
  );
  const text = await words(list);
  t.ok(
    text.includes(
      `a return of ${sale}: ${cup}, 1 typed and 2 recorded. The return came to 200,000 VND.`
    ),
    text.slice(0, 200)
  );
  t.match(text, /The session is posted: enter nothing yourself\./);
  t.doesNotMatch(text, /have the approver reject/, 'no open session here');
  for (const lang of ['vi', 'pl'])
    t.notOk(
      (await words(list, lang)).includes('close.eachLine'),
      `${lang}: its words are there`
    );
  t.equal(
    await named(`${Number(year) - 1}-01-01`, `${Number(year) - 1}-12-31`),
    undefined,
    'not in another period'
  );
  await c.cleanup();
  t.end();
});
