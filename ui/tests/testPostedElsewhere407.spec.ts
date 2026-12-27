/**
 * Issue 407: a batch whose document was asked for and posted by itself says
 * that it is posted, and under which request. Issue 408: the till's screen
 * says what the session's page says. Synthetic data.
 */
/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument */
import test from 'tape';
import { inboxRow } from '../src/lib/inbox';
import { translate } from '../src/lib/i18n';
import { allPosted, postingNotice, postsBefore } from '../src/lib/view';

const decision = { decision: 'approve' };
const row = (more: Record<string, unknown> = {}): any => ({
  documents: 3,
  posted: 2,
  effectiveStatus: 'partly-posted',
  decision,
  ...more,
});

test('issue 407: counted as posted, whichever request it posted under', (t) => {
  t.equal(allPosted(row()), 2);
  t.equal(allPosted(row({ postedElsewhere: 1 })), 3);
  t.deepEqual(postingNotice(row()), {
    key: 'posting.advancing',
    posted: 2,
    documents: 3,
  });
  t.equal(postingNotice(row({ postedElsewhere: 1 })), null, 'nothing is left');
  t.equal(
    postingNotice(row({ posted: 0, postedElsewhere: 1 }))?.key,
    'posting.advancing'
  );
  t.end();
});

test('issue 407: it isn’t one of those that post before the stop', (t) => {
  const item = (name: string, more = {}) => ({
    schemaName: 'SalesInvoice',
    name,
    posted: null,
    ...more,
  });
  const items = [
    item('S-1', { postedElsewhere: { by: 'APR-4' } }),
    item('S-2'),
  ];
  const cantPost = [{ schemaName: 'SalesInvoice', name: 'S-2' }];
  t.equal(postsBefore({ items, cantPost } as any), 0);
  t.end();
});

test('issue 407: the inbox counts it too', (t) => {
  const inbox = inboxRow({
    ...row({ postedElsewhere: 1, effectiveStatus: 'posted' }),
    kind: 'batch',
    id: 'APB-0001',
    status: 'approved',
    summary: { bySchema: { SalesInvoice: 3 }, totals: [] },
    overview: { postedCount: 2 },
  } as any);
  t.equal(inbox.posted, 3);
  t.end();
});

test('issues 407, 408, 310: the words, in each language', (t) => {
  for (const lang of ['en', 'vi', 'pl'] as const)
    for (const [key, vars] of [
      ['batch.postedElsewhere', { count: '1' }],
      ['batch.postedUnder', { id: 'APR-0004' }],
      ['till.wait.needsRequestApprover', { session: 'TILL-0001' }],
      ['asking.answers.why.noMessageYet', {}],
    ] as [string, Record<string, string>][]) {
      const said = translate(lang, key, vars);
      t.notEqual(said, key, `${lang} ${key}`);
      t.notOk(/[{}]/.test(said));
      for (const v of Object.values(vars)) t.ok(said.includes(v), said);
    }
  t.end();
});
