/**
 * Issue 169 (task cl1): no page falls out of docs/design.md's page areas, and
 * every page in Reports' menu has a way back in its header. The table fell 17
 * pages behind, and two reports came without a back link, unnoticed.
 */
import fs from 'fs';
import path from 'path';
import test from 'tape';

const root = path.resolve(__dirname, '..', '..');
const read = (p: string) => fs.readFileSync(path.join(root, p), 'utf8');
const NAME = /\b[A-Z][A-Za-z0-9]+\b/g;

/** Names in the page column, and the areas whose count isn't theirs. */
function areas(doc: string) {
  const from = doc.indexOf('| #   | Area');
  const table = doc.slice(from, doc.indexOf('\n\n', from));
  const names: string[] = [];
  const miscounted: string[] = [];
  for (const row of table.split('\n').slice(2)) {
    const cells = row.split('|').map((c) => c.trim());
    const said = /^(.*) \((\d+)\)$/.exec(cells[2]);
    const pages = cells[4]?.match(NAME) ?? [];
    names.push(...pages);
    if (!said || Number(said[2]) !== pages.length)
      miscounted.push(`${cells[2]}: ${pages.length}`);
  }
  return { names, miscounted, rows: table.split('\n').length - 2 };
}

/** The section pages and the chooser, named in the sentence under the table. */
const BESIDE = ['Reports', 'Lists', 'Foundation', 'Detail'];

test('issue 169: docs/design.md’s page areas name every page, once, and count them', (t) => {
  const pages = fs
    .readdirSync(path.join(root, 'ui/src/pages'))
    .filter((f) => f.endsWith('.vue'))
    .map((f) => f.slice(0, -4));
  t.ok(pages.length > 100, `it reads the pages (${pages.length})`);
  const doc = read('docs/design.md');
  const { names, miscounted, rows } = areas(doc);
  t.equal(rows, 8, 'eight areas');
  t.deepEqual(
    pages.filter((p) => !names.includes(p) && !BESIDE.includes(p)),
    [],
    'every page is in an area: add a new page to the table in docs/design.md (Page templates) in the same change'
  );
  t.deepEqual(
    [...names, ...BESIDE].filter((n) => !pages.includes(n)),
    [],
    'the table names only pages there are'
  );
  t.deepEqual(
    names.filter((n, i) => names.indexOf(n) !== i || BESIDE.includes(n)),
    [],
    'each page is named once'
  );
  t.deepEqual(miscounted, [], 'each area’s count is its pages’');
  const under = doc.slice(doc.indexOf('Areas 1 to 6 are the order'));
  const sentence = under.slice(0, under.indexOf('\n'));
  t.deepEqual(
    BESIDE.filter((n) => !sentence.includes(n)),
    [],
    'the pages beside the areas are named under the table'
  );
  t.end();
});

/** Whether a page's own header, tag by tag, is given `back`. */
const hasBack = (vue: string) =>
  /<PageHeader\b(?:[^>"]|"[^"]*")*\s:back="/.test(vue);

test('issue 169: every page in Reports’ menu has a way back in its header', (t) => {
  const nav = read('ui/src/lib/nav.ts');
  const from = nav.indexOf('const REPORTS: Link[] = [');
  const block = nav.slice(from, nav.indexOf('\n];', from));
  const paths = [
    ...new Set([...block.matchAll(/\bto: '([^'?]+)/g)].map((m) => m[1])),
  ];
  t.ok(paths.length > 30, `it reads the menu (${paths.length} pages)`);
  const router = read('ui/src/router.ts');
  const without: string[] = [];
  for (const to of paths) {
    const at = router.indexOf(`path: '${to}',`);
    const page = /component: (\w+)/.exec(at < 0 ? '' : router.slice(at))?.[1];
    const file = `ui/src/pages/${page ?? ''}.vue`;
    if (!page || !fs.existsSync(path.join(root, file)))
      without.push(`${to}: its page isn't found`);
    else if (!hasBack(read(file))) without.push(`${to}: ${page}`);
  }
  t.deepEqual(
    without,
    [],
    'give PageHeader :back="reportsBack()" (lib/reportPage), or back to where the page was opened from'
  );
  t.deepEqual(
    [
      '<PageHeader\n  :title="t(\'x\')"\n  :back="reportsBack()"\n/>',
      '<PageHeader :title="a > b ? c : d" :back="back">',
      '<PageHeader :title="t(\'x\')" />\n<Card :back="b" />',
    ].map(hasBack),
    [true, true, false],
    'a back link is read on the header itself, not on what comes after it'
  );
  t.end();
});

test('issue 169: the two pages for tax on revenue go back to where their owner’s menu has them', (t) => {
  if (typeof navigator === 'undefined')
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: { language: 'en' },
    });
  /* eslint-disable @typescript-eslint/no-var-requires */
  const { session } =
    require('../src/lib/session') as typeof import('../src/lib/session');
  const { backFrom } =
    require('../src/lib/nav') as typeof import('../src/lib/nav');
  /* eslint-enable @typescript-eslint/no-var-requires */
  const label = (organizationType: string, page: string) => {
    Object.assign(session, {
      role: 'approver',
      lang: 'en',
      companyView: { country: 'Vietnam', currency: 'VND', organizationType },
    });
    return backFrom(page)?.label;
  };
  t.equal(
    label('micro', '/revenue-tax'),
    'Tax',
    'a micro-enterprise’s owner: Tax, as the CIT return beside it'
  );
  t.equal(
    label('cooperative', '/cooperative-revenue-tax'),
    'Reports',
    'a cooperative’s owner: Reports'
  );
  for (const page of ['RevenueTax', 'CooperativeRevenueTax'])
    t.ok(
      read(`ui/src/pages/${page}.vue`).includes(':back="reportsBack()"'),
      `${page} asks the menu`
    );
  t.end();
});
