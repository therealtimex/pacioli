/**
 * Task ga8 (G3's last pages, issue 169): the completeness check's fixes
 * that are facts of the source (the pages' behaviour is pinned in their
 * own specs: testFoundationPage, testIncomeDistribution113).
 * - Settings: the cooperative row's preview is an attention at its item,
 *   as on the members page (Notices: a warn Alert box is Notice's).
 * - Overdue (§3c, measured): each party's table is cards up to 639 px
 *   (`tbl-cards-wide`): as a table from 480 px it scrolled sideways at
 *   480. So at 480 it is cards, and from 640 a table.
 * - IncomeDistribution: its two tables use the shared classes (cards up to
 *   639 px, `tbl-cards-wide`), with no hand-made card copy beside them and
 *   no stretched `w-full` table; the headline is in the figure size.
 */
import fs from 'fs';
import path from 'path';
import test from 'tape';

const pages = path.resolve(__dirname, '../src/pages');
const read = (f: string) => fs.readFileSync(path.join(pages, f), 'utf8');
const tag = (text: string, name: string, testId: string) =>
  [...text.matchAll(new RegExp(`<${name}\\b[^>]*>`, 'g'))]
    .map((m) => m[0])
    .find((x) => x.includes(`data-test="${testId}"`)) ?? '';

test('task ga8: Settings’ cooperative preview is a Notice at the attention level, not a warn Alert', (t) => {
  // Issue 247: Settings' company content is CompanySettings.vue now.
  const s = fs.readFileSync(
    path.resolve(__dirname, '../src/components/CompanySettings.vue'),
    'utf8'
  );
  t.ok(
    /level="attention"/.test(tag(s, 'Notice', 'coop-preview')),
    'Notice level="attention"'
  );
  t.equal(tag(s, 'Alert', 'coop-preview'), '', 'no Alert with that test id');
  t.end();
});

test('task ga8: IncomeDistribution’s funds and members tables use the shared table classes, one copy each', (t) => {
  const s = read('IncomeDistribution.vue');
  for (const id of ['dist-funds-table', 'dist-members-table']) {
    const table = tag(s, 'table', id);
    t.ok(/class="tbl tbl-cards-wide"/.test(table), `${id}: tbl tbl-cards-wide`);
    t.notOk(/w-full/.test(table), `${id}: as wide as its columns`);
  }
  t.deepEqual(
    [
      /data-test="dist-(funds|members)-cards/.test(s),
      /sm:hidden|hidden sm:block/.test(s),
    ],
    [false, false],
    'no hand-made cards beside the tables, nothing shown or hidden by width'
  );
  t.ok(
    /class="text-figure font-semibold tnum"/.test(tag(s, 'p', 'dist-heading')),
    'the headline amount in the figure size'
  );
  t.end();
});

test('task ga8 (§3c): Overdue’s party tables are cards up to 639 px: cards at 480 (no sideways scroll there), a table from 640', (t) => {
  const s = read('Overdue.vue');
  const table = tag(s, 'table', 'overdue-party-table');
  t.ok(/class="tbl tbl-cards-wide"/.test(table), 'tbl tbl-cards-wide');
  t.notOk(
    /class="tbl tbl-cards"/.test(s),
    'no table left on tbl-cards (cards only below 480)'
  );
  const styles = fs.readFileSync(
    path.resolve(__dirname, '../src/styles.css'),
    'utf8'
  );
  const wide = /@media \(max-width: (\d+)px\) \{\s*\.tbl-cards-wide thead/.exec(
    styles
  );
  const bp = Number(wide?.[1]);
  t.deepEqual(
    [bp >= 480, bp < 640],
    [true, true],
    `tbl-cards-wide is cards up to ${bp} px: 480 is cards, 640 a table`
  );
  t.end();
});

test('task ga8 (verifier v1 S4): the income distribution’s rows keep their name as the row header (a figure is read with its fund or member), a block in the cards', (t) => {
  const s = read('IncomeDistribution.vue');
  const heads =
    s.match(
      /<th\s+scope="row"\s+role="rowheader"\s+class="th-row block text-left sm:table-cell[^"]*"/g
    ) ?? [];
  t.equal(
    heads.length,
    5,
    'fund, funds total, member, members shown, all members'
  );
  t.notOk(
    /<td role="cell">\s*(\{\{ t\('dist\.(fundsTotal|rowsTotal|allMembers)'\)|<span class="break-words font-medium)/.test(
      s
    ),
    'no name cell left as a td'
  );
  t.end();
});
