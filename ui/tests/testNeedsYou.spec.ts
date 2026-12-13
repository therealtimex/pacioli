/**
 * G3 S8 (D2, audit finding 1): Home's parts. NeedsYouCard's markup (its
 * one link, the link's name with the title, the figure; the card itself
 * not a link; the attention tone); NeedsYou (up to four cards in a list
 * under its heading, or one plain line and no list when nothing waits, in
 * the session's language); StatusBand (a named region of facts, a warning
 * with the warning icon and never for a normal fact); ChartSvg's
 * lossTone (a bar below zero in the danger colour, only when asked).
 */
import path from 'path';
import test from 'tape';
import { createSSRApp, h } from 'vue';
import type { DefineComponent } from 'vue';
import { renderToString } from '@vue/server-renderer';
import { session } from '../src/lib/session';
import { allNodes, loadSfc, mountSfc, textOf } from './sfc';
import type { TestNode } from './sfc';

const UI = path.resolve(__dirname, '../src/components/ui');
const Card = loadSfc(path.join(UI, 'NeedsYouCard.vue')) as DefineComponent;
const Strip = loadSfc(path.join(UI, 'NeedsYou.vue')) as DefineComponent;
const Band = loadSfc(path.join(UI, 'StatusBand.vue')) as DefineComponent;
const Chart = loadSfc(
  path.resolve(__dirname, '../src/components/ChartSvg.vue')
) as DefineComponent;

const APPROVAL = {
  icon: 'seal-check',
  title: '1 approval waiting',
  figure: '35,790,000',
  unit: 'VND',
  detail: 'Payment made to Nông trại Đồi Thông (sample), asked at 18:32.',
  action: 'Review it',
  to: '/approvals',
};
const item = (key: string, more: Record<string, unknown> = {}) => ({
  key,
  ...APPROVAL,
  ...more,
});

const find = (root: TestNode, pred: (n: TestNode) => boolean) =>
  allNodes(root).filter(pred);
const byTest = (root: TestNode, id: string) =>
  find(root, (n) => n.props['data-test'] === id);
/** A link: a router-link (no router here, so it stays one node) or an a. */
const links = (root: TestNode) =>
  find(root, (n) => n.tag === 'router-link' || n.tag === 'a');

test('NeedsYouCard G3 S8: one link, named with the title; the figure in the figure size; the card itself not a link', (t) => {
  const m = mountSfc(Card, APPROVAL);
  try {
    const card = byTest(m.root, 'needs-you-card')[0];
    const ls = links(m.root);
    const link = ls[0];
    const arrow = link ? find(link, (n) => n.tag === 'span')[0] : undefined;
    t.deepEqual(
      [
        card?.tag,
        ls.length,
        link?.props['data-test'],
        link?.props.to,
        link?.props['aria-label'],
        link ? textOf(link) : null,
        arrow?.props['aria-hidden'],
      ],
      [
        'div',
        1,
        'needs-you-action',
        '/approvals',
        'Review it: 1 approval waiting',
        'Review it →',
        'true',
      ],
      'a div with one link, the action: “Review it →” on screen (the arrow hidden), “Review it: 1 approval waiting” as its name'
    );
    const figure = byTest(m.root, 'needs-you-figure')[0];
    const h3 = find(m.root, (n) => n.tag === 'h3')[0];
    t.deepEqual(
      [
        figure ? textOf(figure).replace(/\s+/g, ' ').trim() : null,
        String(figure?.props.class ?? ''),
        h3 ? textOf(h3) : null,
        card?.props['data-tone'],
        find(m.root, (n) => n.props['data-icon'] === 'seal-check').length,
      ],
      [
        '35,790,000 VND',
        'ui-needs-card-figure',
        '1 approval waiting',
        undefined,
        1,
      ],
      'the figure and its unit; the title a heading; no tone by default; its icon'
    );
  } finally {
    m.unmount();
  }
  const attention = mountSfc(Card, {
    ...APPROVAL,
    figure: '',
    tone: 'attention',
    as: 'li',
  });
  try {
    const card = byTest(attention.root, 'needs-you-card')[0];
    t.deepEqual(
      [
        card?.tag,
        card?.props['data-tone'],
        byTest(attention.root, 'needs-you-figure').length,
        links(attention.root).length,
      ],
      ['li', 'attention', 0, 1],
      'attention: marked for its warn edge; no figure, no figure line; still one link; an li when NeedsYou asks'
    );
  } finally {
    attention.unmount();
  }
  t.end();
});

test('NeedsYou G3 S8: up to four cards in a list under “Needs you”; nothing waiting is one plain line and no list, in the session’s language', (t) => {
  const five = ['a', 'b', 'c', 'd', 'e'].map((k) =>
    item(k, { title: `Card ${k}` })
  );
  const m = mountSfc(Strip, { items: five });
  try {
    const section = byTest(m.root, 'needs-you')[0];
    const h2 = find(m.root, (n) => n.tag === 'h2')[0];
    const ul = find(m.root, (n) => n.tag === 'ul');
    const cards = byTest(m.root, 'needs-you-card');
    t.deepEqual(
      [
        section?.tag,
        section?.props['aria-labelledby'] === h2?.props.id,
        h2 ? textOf(h2).trim() : null,
        ul.length,
        cards.map((c) => [c.tag, c.parent === ul[0]]),
        cards.map((c) => textOf(find(c, (n) => n.tag === 'h3')[0])),
        byTest(m.root, 'needs-you-none').length,
      ],
      [
        'section',
        true,
        'Needs you',
        1,
        Array(4).fill(['li', true]),
        ['Card a', 'Card b', 'Card c', 'Card d'],
        0,
      ],
      'a section named by its heading; the first four of five, each an li of the one list'
    );
  } finally {
    m.unmount();
  }
  const none = mountSfc(Strip, { items: [] });
  try {
    const line = byTest(none.root, 'needs-you-none')[0];
    t.deepEqual(
      [
        find(none.root, (n) => n.tag === 'ul').length,
        byTest(none.root, 'needs-you-card').length,
        line?.tag,
        line ? textOf(line).trim() : null,
      ],
      [0, 0, 'p', 'Nothing needs you right now.'],
      'nothing waiting: one line, no list and no card'
    );
  } finally {
    none.unmount();
  }
  const was = session.lang;
  session.lang = 'vi';
  const vi = mountSfc(Strip, { items: [] });
  try {
    const line = byTest(vi.root, 'needs-you-none')[0];
    const h2 = find(vi.root, (n) => n.tag === 'h2')[0];
    t.deepEqual(
      [h2 ? textOf(h2).trim() : null, line ? textOf(line).trim() : null],
      ['Việc cần bạn', 'Hiện không có việc gì cần bạn.'],
      'in Vietnamese: the heading and the line'
    );
  } finally {
    vi.unmount();
    session.lang = was;
  }
  t.end();
});

test('StatusBand G3 S8: a region of facts; a warning has the warning icon and says so; a normal fact is never a warning', (t) => {
  const m = mountSfc(Band, {
    items: [
      {
        key: 'closed',
        icon: 'lock-simple',
        label: 'Books closed',
        value: 'To 2026-10-31',
        note: 'November still open',
        warn: true,
      },
      {
        key: 'bank',
        icon: 'bank',
        label: 'Bank reconciled',
        value: 'To 2026-11-28',
      },
      {
        key: 'filing',
        icon: 'calendar-blank',
        label: 'Next filing',
        value: 'Due 2026-12-20',
        note: 'VAT return 01/GTGT, November 2026',
      },
      {
        key: 'agent',
        icon: 'robot',
        label: 'Your agent',
        value: 'Today, 18:32',
      },
    ],
  });
  try {
    const band = byTest(m.root, 'status-band')[0];
    const items = byTest(m.root, 'status-item');
    const facts = items.map((it) => [
      it.props['data-warn'] ?? false,
      find(it, (n) => n.props['data-icon'] !== undefined)[0]?.props[
        'data-icon'
      ],
      find(it, (n) => n.tag === 'dt').map((n) => textOf(n).trim()),
      find(it, (n) => n.tag === 'dd').map((n) => textOf(n).trim()),
    ]);
    t.deepEqual(
      [
        band?.tag,
        band?.props['aria-label'],
        find(m.root, (n) => n.tag === 'dl').length,
      ],
      ['section', 'Where your books are', 1],
      'a region named “Where your books are”, one description list'
    );
    t.deepEqual(
      facts,
      [
        [
          true,
          'warning',
          ['Books closed'],
          ['To 2026-10-31', 'November still open'],
        ],
        [false, 'bank', ['Bank reconciled'], ['To 2026-11-28']],
        [
          false,
          'calendar-blank',
          ['Next filing'],
          ['Due 2026-12-20', 'VAT return 01/GTGT, November 2026'],
        ],
        [false, 'robot', ['Your agent'], ['Today, 18:32']],
      ],
      'the warning: the warning icon and its words; the rest their own icons, no warning'
    );
    t.equal(
      find(m.root, (n) => /danger/.test(String(n.props.class ?? ''))).length,
      0,
      'nothing in the band in the danger colour'
    );
  } finally {
    m.unmount();
  }
  t.end();
});

test('ChartSvg G3 S8: lossTone draws a bar below zero in the danger colour; without it, the series’ tone', async (t) => {
  const bars = async (lossTone?: 'danger') => {
    const html = await renderToString(
      createSSRApp({
        render: () =>
          h(Chart, {
            idBase: 'c',
            labelledby: 'cap',
            categories: ['Jan', 'Feb', 'Mar', 'Apr'].map((m) => ({
              short: m,
              long: `${m} 2026`,
            })),
            series: [
              {
                key: 'net',
                label: 'Net profit',
                kind: 'bar',
                tone: 3,
                ...(lossTone ? { lossTone } : {}),
                values: ['100', '-50', '', '0'],
              },
            ],
            tick: String,
            format: String,
          }),
      })
    );
    return [...html.matchAll(/<rect\b[^>]*>/g)].map((r) => ({
      cls: /class="([^"]*)"/.exec(r[0])?.[1] ?? '',
      loss: /data-loss="true"/.test(r[0]),
    }));
  };
  t.deepEqual(
    await bars('danger'),
    [
      { cls: 'chart-fill-3 chart-stroke-3', loss: false },
      { cls: 'chart-fill-loss chart-stroke-loss', loss: true },
      { cls: 'chart-fill-3 chart-stroke-3', loss: false },
    ],
    'a profit and a zero in the chart’s tone; the loss in the danger colour, marked; no bar for a month with no figure'
  );
  t.deepEqual(
    (await bars()).map((b) => b.cls),
    Array(3).fill('chart-fill-3 chart-stroke-3'),
    'without lossTone a loss keeps the series’ tone'
  );
  t.end();
});
