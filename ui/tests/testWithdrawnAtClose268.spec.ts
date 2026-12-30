/**
 * Issue 268, head 3: what Month end says of the approvals withdrawn. Rendered
 * on the server, in each language; names and amounts are the gallery's.
 */
import path from 'path';
import { renderToString } from '@vue/server-renderer';
import test from 'tape';
import type { DefineComponent } from 'vue';
import { createSSRApp, h } from 'vue';
import type { WithdrawnRow } from '../../agent-tools/viewTypes';
import {
  listOf,
  OPEN_MONEY,
  SETTLED,
  WRONG_DAY,
} from '../gallery/sample/withdrawnAtClose';
import { moneyAbove } from '../src/lib/withdraw';
import { setLang } from '../src/lib/session';
import { loadSfc } from './sfc';

async function said(rows: WithdrawnRow[], more = 0) {
  const links: string[] = [];
  const notice = loadSfc(
    path.resolve(__dirname, '../src/components/WithdrawnAtCloseNotice.vue')
  ) as DefineComponent;
  const app = createSSRApp({
    render: () => h(notice, { list: listOf(rows, more), currency: 'VND' }),
  });
  app.component('RouterLink', {
    props: ['to'],
    setup(props: Record<string, unknown>, { slots }) {
      const { params } = props.to as { params: { name?: string; id?: string } };
      links.push(params.name ?? params.id ?? '');
      return () => h('a', slots.default?.());
    },
  });
  const text = (await renderToString(app))
    .replace(/<!--.*?-->/g, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\u2060/g, '')
    .replace(/\s+/g, ' ');
  return { text, links };
}

test('268: open money first, with the way to its answer', async (t) => {
  const { text, links } = await said([...OPEN_MONEY, ...SETTLED]);
  t.match(text, /money isn’t settled yet: 5\. It stops nothing/);
  t.match(text, /Nobody knows yet whether the money was sent/);
  t.match(text, /Whether it was sent once or twice isn’t known/);
  t.match(text, /or the owner can answer on APR-1021/);
  t.match(text, /same amount already: PAY-1019 \(.*Say whether that is/);
  t.ok(links.includes('PAY-1019'));
  t.ok(links.includes('APR-1021') && links.includes('PAY-1016'));
  const owners = await said([
    { ...OPEN_MONEY[0], withdrawn: { by: 'Lan', at: null } },
  ]);
  t.match(owners.text, /The owner can answer on APR-1021/);
  t.notOk(links.includes('PAY-1010'), 'one that is gone has no page');
  t.match(text, /Show other withdrawals \(4\)/);
  t.ok(text.indexOf('PAY-1011') < text.indexOf('SINV-1040'), 'open ones first');
  t.end();
});

test('268: a wrong day in the books is never folded away', async (t) => {
  const { text, links } = await said([WRONG_DAY, ...SETTLED]);
  const at = text.indexOf('on another day: PAY-1013');
  t.ok(at > 0 && at < text.indexOf('Show other withdrawals (4)'));
  t.ok(links.includes('PAY-1013'));
  t.match(text, /withdrawn for this period: 5\./, 'its money is settled');
  t.end();
});

test('268: the others, and what differs', async (t) => {
  const { text } = await said(SETTLED, 3);
  t.match(text, /withdrawn for this period: 7\./);
  t.match(text, /Its date was .* and is now .*If it belongs to 2026-08/);
  t.match(text, /Its amount was .*12,000,000.* and is now .*11,500,000/);
  t.match(text, /before Công ty Hoa Sen, now Công ty Bình Minh/);
  t.match(text, /withdrew the approval to cancel it.*still in the books/);
  t.match(text, /And 3 more\./);
  t.notOk(/can answer on/.test(text), 'nobody is asked anything');
  const [first] = SETTLED;
  const within = { from: '2026-08-12', to: '2026-08-20' };
  const same = await said([{ ...first, changed: { date: within } }]);
  t.notOk(/If it belongs to/.test(same.text), 'moved within the period');
  t.end();
});

test('268: directly above the decision, what was sent already', (t) => {
  const key = (k: string, v?: Record<string, string>) =>
    `${k.split('.').pop()!}(${v?.payments ?? ''})`;
  const it = { name: 'PAY-1', said: 'sent' as const, on: '2026-08-14' };
  const books = [{ schemaName: 'Payment', name: 'PAY-9', date: '2026-08-14' }];
  const above = (more: object, as?: string, isBatch = false) =>
    moneyAbove(
      [
        {
          ...{ approval: 'APR-1', askedAt: null, by: 'Lan', at: null },
          ...{ reason: 'x', scope: 'own', mayDecide: null },
          ...(as ? { as } : {}),
          money: [{ ...it, ...more }],
        },
      ],
      key,
      isBatch
    );
  t.equal(moneyAbove(undefined, key), '');
  t.equal(above({}), '', 'as it was sent: approve it');
  t.equal(above({ said: 'unknown' }), '', 'said in the notice');
  const dated = { dated: '2026-08-12' };
  t.equal(above(dated), 'dated()');
  t.match(above({ ...dated, otherDay: books }), /^dated/, 'rejected anyway');
  t.equal(above(dated, 'PAY-0'), '', 'another draft has its own day');
  t.match(above({ otherDay: books }), /^maybe\(PAY-9 \(.+\)\)$/);
  t.equal(above({ ...dated, inBooks: ['PAY-9'] }), 'inBooks(PAY-9)');
  t.equal(above(dated, undefined, true), 'PAY-1: dated()', 'of a batch');
  t.end();
});

test('268: words in every language, for every state', async (t) => {
  const states: WithdrawnRow['state'][] = [
    ...(['waits', 'blocked', 'approvedAgain', 'posted', 'confirmed'] as const),
    ...(['cancelled', 'rejected', 'draft', 'gone'] as const),
    ...(['otherDocument', 'stands'] as const),
  ];
  const rows = [
    ...states.map((state) => ({ ...SETTLED[2], state })),
    ...[...OPEN_MONEY, WRONG_DAY],
    {
      ...OPEN_MONEY[0],
      money: {
        said: 'unknown' as const,
        isOpen: true as const,
        noAnswer: true as const,
      },
    },
  ];
  for (const lang of ['en', 'vi', 'pl'] as const) {
    setLang(lang);
    const { text } = await said(rows, 1);
    t.notOk(/close\.withdrawn|[{}]|undefined/.test(text), lang);
  }
  setLang('en');
  t.end();
});
