/**
 * Task ga9 (issue 169; Product/UX ga8 ask 5 S4-2, ga9 answer 1 §6; lead's
 * control 3): Household's book table is cards below 480 px (the shared
 * tbl-cards) and a table from 480 px, numbers and dates kept whole, the
 * description never under 9 rem; a book too wide for its frame from 480
 * px is cards there too (hh-book-cards, measured), never a sideways
 * scroll. Measured in Chromium (team/task/ga9/measure/): 0 px sideways and
 * no split SINV-… or date at 320, 390, 480 and 640 in en, vi and pl.
 * Product/UX ga9 answer 3: in either card layout a value wider than the
 * whole card (a very long voucher number) wraps inside its card as the
 * last resort; a value that fits stays whole; the table from 480 px and
 * print are unchanged (team/task/ga9/long-token/).
 *
 * Here, what a browser isn't needed for: the table stays a table for
 * screen readers (roles, the header clipped by CSS, not removed); each
 * cell names its column (data-label: the form's words and code); an empty
 * cell is left out of a card (cell-none); a number or date is a nowrap
 * span; the fixed rows keep their kind; the text reads as before; the
 * rules in the component's style.
 */
import fs from 'fs';
import path from 'path';
import test from 'tape';
import type { Lang } from '../src/lib/i18n';
import { HOUSEHOLD_NEAR, HOUSEHOLD_S2A } from '../gallery/sample/household';
import type { HouseholdView } from '../src/lib/household';
import { allNodes, forgetCompiled, mountPage, textOf } from './sfc';
import type { TestNode } from './sfc';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const src = path.resolve(__dirname, '../src');
const SHEET = path.join(src, 'components/HouseholdSheet.vue');

let shared: typeof import('../src/lib/session') | null = null;
function ses() {
  if (!shared) {
    const g = globalThis as Any;
    if (typeof navigator === 'undefined')
      Object.defineProperty(globalThis, 'navigator', {
        configurable: true,
        value: { language: 'en', clipboard: { writeText: async () => {} } },
      });
    if (!('window' in g))
      g.window = {
        addEventListener() {},
        removeEventListener() {},
        matchMedia: () => ({ matches: false }),
      };
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    shared =
      require('../src/lib/session') as typeof import('../src/lib/session');
  }
  return shared;
}
function asOwner(lang: Lang = 'en') {
  const s = ses();
  s.signIn('synthetic-owner-key', 'Sample Owner', 'approver', null, 'owner');
  Object.assign(s.session, {
    lang,
    company: {
      id: 'sample-hkd',
      name: 'Tạp Hóa Mẫu (sample)',
      currency: 'VND',
    },
    companyView: {
      companyName: 'Tạp Hóa Mẫu',
      currency: 'VND',
      country: 'Vietnam',
      organizationType: 'household',
    },
  });
}
const flat = (n: TestNode | null | undefined) =>
  n ? textOf(n).replace(/\s+/g, ' ').trim() : '';
const cls = (n: TestNode) => String(n.props.class ?? '');

/** S2a with invoice numbers, as the gallery's "invoiced" state. */
let invoice = 1000;
const INVOICED: HouseholdView = {
  ...HOUSEHOLD_S2A,
  book: {
    ...HOUSEHOLD_S2A.book,
    sections: HOUSEHOLD_S2A.book.sections.map((s) => ({
      ...s,
      rows: s.rows.map((r) =>
        r.kind === 'entry'
          ? { ...r, cells: { ...r.cells, voucherNo: `SINV-${++invoice}` } }
          : r
      ),
    })),
  },
};

async function sheet(h: HouseholdView, lang: Lang = 'en') {
  asOwner(lang);
  return mountPage(SHEET, { props: { h } });
}

test('task ga9: the book is the shared cards below 480 px and stays a table for screen readers', async (t) => {
  for (const lang of ['en', 'vi', 'pl'] as Lang[]) {
    const s = await sheet(INVOICED, lang);
    try {
      const table = s.one('household-book-table')!;
      t.ok(
        /\btbl-cards\b/.test(cls(table)),
        `${lang}: tbl-cards (cards below 480 px)`
      );
      t.ok(/\bhh-book\b/.test(cls(table)), `${lang}: hh-book (its own rules)`);
      t.notOk(
        /\bhh-book-cards\b/.test(cls(table)),
        `${lang}: no forced cards before a measure`
      );
      t.equal(table.props.role, 'table', `${lang}: role table`);
      const nodes = allNodes(table);
      t.ok(
        nodes.some((n) => n.tag === 'thead' && n.props.role === 'rowgroup'),
        `${lang}: the header kept, a rowgroup`
      );
      t.ok(
        nodes
          .filter((n) => n.tag === 'th' && n.props.scope === 'col')
          .every((n) => n.props.role === 'columnheader'),
        `${lang}: column headers`
      );
      t.ok(
        nodes
          .filter((n) => n.tag === 'tr')
          .every((n) => n.props.role === 'row'),
        `${lang}: rows`
      );
      t.ok(
        nodes
          .filter((n) => n.tag === 'th' && n.props.scope === 'rowgroup')
          .every((n) => n.props.role === 'rowheader'),
        `${lang}: section headings, row headers`
      );
      const cells = nodes.filter((n) => n.tag === 'td');
      t.ok(
        cells.length > 20 && cells.every((n) => n.props.role === 'cell'),
        `${lang}: cells (${cells.length})`
      );
      const heads = nodes
        .filter((n) => n.tag === 'th' && n.props.scope === 'col')
        .map(flat);
      const labels = [...new Set(cells.map((n) => n.props['data-label']))];
      t.deepEqual(
        labels,
        heads,
        `${lang}: each cell named by its column’s heading, the code with it`
      );
      t.ok(
        cells.every((n) => /\bcell-none\b/.test(cls(n)) === (flat(n) === '')),
        `${lang}: exactly the empty cells left out of a card`
      );
    } finally {
      s.unmount();
    }
  }
  forgetCompiled();
  t.end();
});

test('task ga9: numbers and dates are kept whole by spans; the description has the floor class; fixed rows keep their kind', async (t) => {
  const s = await sheet(INVOICED);
  try {
    const table = s.one('household-book-table')!;
    const rows = allNodes(table).filter(
      (n) => n.tag === 'tr' && n.props['data-kind'] === 'entry'
    );
    t.ok(rows.length >= 6, 'the entries');
    for (const r of rows) {
      const [no, date, desc] = allNodes(r).filter((n) => n.tag === 'td');
      const whole = (n: TestNode) =>
        allNodes(n)
          .filter((x) => /\bwhitespace-nowrap\b/.test(cls(x)))
          .map(flat);
      t.deepEqual(whole(no), [flat(no)], `${flat(no)}: whole`);
      t.deepEqual(whole(date), [flat(date)], `${flat(date)}: whole`);
      t.ok(
        /\bhh-book-text\b/.test(cls(desc)),
        'the description: its floor and wrap'
      );
    }
    const kinds = allNodes(table)
      .filter(
        (n) =>
          n.tag === 'tr' &&
          n.props['data-kind'] &&
          n.props['data-kind'] !== 'entry'
      )
      .map((n) => n.props['data-kind']);
    t.ok(
      ['heading', 'groupTotal', 'groupVat', 'groupPit'].every((k) =>
        kinds.includes(k)
      ),
      `fixed rows and headings keep their kind: ${[...new Set(kinds)].join(
        ', '
      )}`
    );
    const total = allNodes(table).find(
      (n) => n.tag === 'tr' && n.props['data-kind'] === 'groupTotal'
    )!;
    t.ok(/\bfont-semibold\b/.test(cls(total)), 'a fixed row stays bold');
  } finally {
    s.unmount();
  }
  forgetCompiled();
  t.end();
});

test('task ga9: a value and the reader’s words under it keep their space (“Tổng cộng Total”)', async (t) => {
  const s = await sheet(HOUSEHOLD_NEAR);
  try {
    const total = allNodes(s.one('household-book-table')!).find(
      (n) => n.tag === 'tr' && n.props['data-kind'] === 'total'
    )!;
    t.ok(
      allNodes(total)
        .filter((n) => n.tag === 'td')
        .map(flat)
        .includes('Tổng cộng Total'),
      'a real space between them'
    );
  } finally {
    s.unmount();
  }
  forgetCompiled();
  t.end();
});

test('task ga9: the rules: the floor only from 480 px, the forced cards as the shared ones, the fixed rows tinted on a card', (t) => {
  const sfc = fs.readFileSync(SHEET, 'utf8');
  const css = sfc.slice(sfc.indexOf('<style>'));
  t.ok(
    /@media \(min-width: 480px\) \{\s*\.hh-book \.hh-book-text \{\s*min-width: 9rem;\s*overflow-wrap: anywhere;/.test(
      css
    ),
    'from 480 px the description is never under 9 rem and wraps a long word'
  );
  t.notOk(
    /\.hh-book-text[^{]*\{[^}]*min-width: 9rem/.test(
      css.replace(/@media \(min-width: 480px\) \{[^]*?\n\}/, '')
    ),
    'nowhere else (a card is free)'
  );
  for (const rule of [
    /\.hh-book-cards thead \{[^}]*position: absolute;[^}]*clip: rect\(0 0 0 0\);/,
    /\.hh-book-cards,\s*\.hh-book-cards tbody,\s*\.hh-book-cards tfoot,\s*\.hh-book-cards tr,\s*\.hh-book-cards td \{\s*display: block;/,
    /\.hh-book-cards td\.cell-none \{\s*display: none;/,
    /\.hh-book-cards td\[data-label\]::before \{\s*content: attr\(data-label\) ': ';/,
    /\.hh-book\.hh-book-cards td \{[^}]*min-width: 0;/,
  ])
    t.ok(rule.test(css), `forced cards: ${rule.source.slice(0, 40)}…`);
  t.ok(
    /@media \(max-width: 479px\) \{[^]*\.hh-book tr\[data-kind\]:not\(\[data-kind='entry'\]\):not\(\[data-kind='heading'\]\) \{\s*background: var\(--color-surface-subtle\);/.test(
      css
    ),
    'below 480 px a fixed row is its own tinted card'
  );
  t.ok(
    /tableRef\(p\.from\)/.test(sfc) && /needed > frame \+ 1/.test(sfc),
    'from 480 px, a book wider than its frame is measured into cards'
  );
  t.end();
});

/** The text of every `@media <query> {…}` block in css, braces matched. */
function mediaBlocks(css: string, query: string): string[] {
  const out: string[] = [];
  const head = `@media ${query} {`;
  for (let at = css.indexOf(head); at >= 0; at = css.indexOf(head, at + 1)) {
    let depth = 0;
    for (let i = at + head.length - 1; i < css.length; i++) {
      if (css[i] === '{') depth++;
      else if (css[i] === '}' && --depth === 0) {
        out.push(css.slice(at, i + 1));
        break;
      }
    }
  }
  return out;
}

test('task ga9: the measured cards are screen only, so a printed book is always the table', (t) => {
  const sfc = fs.readFileSync(SHEET, 'utf8');
  const css = sfc.slice(sfc.indexOf('<style>'), sfc.indexOf('</style>'));
  const screen = mediaBlocks(css, 'screen');
  t.equal(screen.length, 1, 'one screen-only block');
  const inside = screen.join('\n');
  const outside = screen.reduce((rest, b) => rest.replace(b, ''), css);
  t.ok(
    (inside.match(/\.hh-book-cards/g) ?? []).length >= 10,
    'the measured card rules sit inside it'
  );
  t.notOk(
    /\.hh-book-cards/.test(outside),
    'no measured card rule outside @media screen (print keeps the table)'
  );
  t.notOk(/@media print/.test(css), 'and no print rule brings cards back');
  t.ok(
    /\.hh-book-cards,\s*\.hh-book-cards tbody,\s*\.hh-book-cards tfoot,\s*\.hh-book-cards tr,\s*\.hh-book-cards td \{\s*display: block;/.test(
      inside
    ) && /\.hh-book-cards td\[data-label\]::before/.test(inside),
    'the block display and the card labels are among the screen-only rules'
  );
  t.end();
});

test('task ga9 (Product/UX answer 3): in a card, only a value wider than the card wraps; tables and print unchanged', (t) => {
  const sfc = fs.readFileSync(SHEET, 'utf8');
  const css = sfc.slice(sfc.indexOf('<style>'), sfc.indexOf('</style>'));
  const lastResort =
    /\{\s*display: inline-block;\s*max-width: 100%;\s*vertical-align: top;\s*white-space: normal;\s*overflow-wrap: anywhere;\s*\}/;
  const screen = mediaBlocks(css, 'screen').join('\n');
  const phone = mediaBlocks(css, '(max-width: 479px)').join('\n');
  t.ok(
    new RegExp(
      '\\.hh-book-cards td \\.whitespace-nowrap ' + lastResort.source
    ).test(screen),
    'the measured cards (screen only): a whole value is an inline block no wider than its card, wrapping only inside it'
  );
  t.ok(
    new RegExp('\\.hh-book td \\.whitespace-nowrap ' + lastResort.source).test(
      phone
    ),
    'below 480 px (the shared cards): the same'
  );
  const elsewhere = [screen, phone].reduce(
    (rest, b) => rest.replace(b, ''),
    css
  );
  t.notOk(
    /whitespace-nowrap/.test(elsewhere),
    'nowhere else: the table from 480 px and print keep every value whole'
  );
  t.equal(
    (css.match(/whitespace-nowrap/g) ?? []).length,
    2,
    'two rules, one per card layout'
  );
  t.end();
});

test('task ga9 (Product/UX answer 3): a voucher number wider than any card is still one whole span, its text complete', async (t) => {
  const long = `SINV-${'0123456789'.repeat(6)}`;
  const view: HouseholdView = {
    ...INVOICED,
    book: {
      ...INVOICED.book,
      sections: INVOICED.book.sections.map((s, i) =>
        i === 0
          ? {
              ...s,
              rows: s.rows.map((r, j) =>
                j === s.rows.findIndex((x) => x.kind === 'entry')
                  ? { ...r, cells: { ...r.cells, voucherNo: long } }
                  : r
              ),
            }
          : s
      ),
    },
  };
  for (const lang of ['en', 'vi', 'pl'] as Lang[]) {
    const s = await sheet(view, lang);
    try {
      const table = s.one('household-book-table')!;
      const spans = allNodes(table).filter(
        (n) => n.tag === 'span' && /\bwhitespace-nowrap\b/.test(cls(n))
      );
      const mine = spans.filter((n) => flat(n) === long);
      t.equal(mine.length, 1, `${lang}: the long number is one whole span`);
      t.notOk(
        /[\u00ad\u200b\u2060]/.test(textOf(table)),
        `${lang}: nothing inserted in the book's text (it copies as written)`
      );
      t.ok(
        spans.some((n) => flat(n) === 'SINV-1002'),
        `${lang}: an ordinary number is still its own whole span`
      );
    } finally {
      s.unmount();
    }
  }
  forgetCompiled();
  t.end();
});
