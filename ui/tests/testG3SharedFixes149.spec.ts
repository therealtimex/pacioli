/**
 * Task gp1 (issue 149): G3's shared files, the page migrations' follow-ups.
 *
 * - The sticky first column (`tbl-sticky`, ga3 follow-ups 1 and 5): only
 *   the account column sticks, the first header row's first cell, each
 *   body row's and the footer's, with a 1 px edge on its right. A second
 *   header row's first cell (Debit, Budget, a period) scrolls with its
 *   figures: the trial balance at 390, Budgets from 640 px.
 * - A lone action (one control shown, whatever wraps it) stays beside the
 *   title below 640 px of content (PageHeader, Product/UX ga2 S4-5 and
 *   gp1 Q2); two controls, even in one wrapper, still wrap below.
 * - A `box-hug-content` box around a `tbl-cards-md` table hugs from
 *   768 px (the party statement at 1024 with the sidebar, ga2 S4-2).
 * - `w-fit` builds `width: fit-content` (ga2 follow-up 5).
 * - FilterBar's `expanded` opens the filters while a filter is the way
 *   out (an empty period, ga2 S4-4); the toggle still closes them.
 *
 * The table checks render the app's own built CSS (ui/build.mjs, as
 * prebuilt) around a statement's markup in Chromium; PageHeader's are the
 * gallery's build (the component itself, counting its controls), served
 * as `yarn gallery:preview` serves it. Synthetic only: no company.
 */
import { spawn } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import test from 'tape';
import { defineComponent, h, nextTick, ref } from 'vue';
import type { DefineComponent } from 'vue';
import { prebuilt } from './prebuilt';
import { loadSfc, mountSfc, settle } from './sfc';

const UI = path.resolve(__dirname, '..');
const sfcPath = (p: string) => path.join(UI, 'src', p);

/* ----------------------------- FilterBar ----------------------------- */

test('task gp1 (issue 149, ga2 S4-4): FilterBar `expanded` opens the filters; the Filters button still closes them; they open again when it turns true', async (t) => {
  const FilterBar = loadSfc(sfcPath('components/ui/FilterBar.vue'));
  const expanded = ref(false);
  const Host = defineComponent({
    setup: () => () =>
      h(
        FilterBar as DefineComponent,
        { active: 1, idBase: 'f', expanded: expanded.value },
        { default: () => h('input', { 'data-test': 'field' }) }
      ),
  });
  const m = mountSfc(Host, {});
  const state = () => [
    m.byTest('filters-fields')?.props['data-open'] ?? null,
    m.byTest('filters-toggle')?.props['aria-expanded'] ?? null,
  ];
  t.deepEqual(state(), [null, 'false'], 'not expanded: closed, as before');
  expanded.value = true;
  await nextTick();
  await settle();
  t.deepEqual(
    state(),
    [true, 'true'],
    'expanded: open, and the button says so'
  );
  m.click('filters-toggle');
  await settle();
  t.deepEqual(state(), [null, 'false'], 'the Filters button still closes them');
  expanded.value = false;
  await settle();
  expanded.value = true;
  await settle();
  t.deepEqual(
    state(),
    [true, 'true'],
    'they open again the next time it turns true'
  );
  m.unmount();

  const m2 = mountSfc(FilterBar, { expanded: true });
  t.equal(
    m2.byTest('filters-fields')?.props['data-open'],
    true,
    'mounted expanded: open from the start'
  );
  m2.unmount();

  // The two call sites: the statement's and the general ledger's empty
  // period (both say "pick another period"); task vf1 (sw1 S4-1): or a
  // refused field (testFieldRefusalPages153 mounts it).
  for (const page of ['PartyStatement', 'GeneralLedger']) {
    const src = fs.readFileSync(sfcPath(`pages/${page}.vue`), 'utf8');
    t.ok(
      /<FilterBar[^>]*:expanded="block === 'empty'( \|\| refused)?"/.test(src),
      `${page}: the bar is expanded while its period is empty`
    );
  }
  t.end();
});

/* -------------------------- the built CSS -------------------------- */

const cell = (s: string) =>
  `<td class="num" style="white-space:nowrap">${s}</td>`;
/** A trial balance's shape: two header rows (the account spans both), a
 *  shaded row, a footer. */
const twoRowTable = (cls: string, test: string) => `
<div class="overflow-x-auto" data-test="${test}-frame">
<table class="${cls}" data-test="${test}">
  <thead>
    <tr><th rowspan="2" class="cell-account">Account</th>
      <th colspan="2">Opening</th><th colspan="2">Period</th><th colspan="2">Closing</th></tr>
    <tr><th class="num">Debit</th><th class="num">Credit</th><th class="num">Debit</th>
      <th class="num">Credit</th><th class="num">Debit</th><th class="num">Credit</th></tr>
  </thead>
  <tbody>
    <tr class="bg-surface-subtle"><td class="cell-account">Assets</td>${cell(
      ''
    ).repeat(6)}</tr>
    <tr><td class="cell-account">1111 Cash on hand (sample)</td>${cell(
      '1,234,567,890'
    ).repeat(6)}</tr>
  </tbody>
  <tfoot><tr><td>Total</td>${cell('9,876,543,210').repeat(6)}</tr></tfoot>
</table></div>`;

function page(width: number, theme: 'light' | 'dark') {
  return `<!doctype html><html data-theme="${theme}"><head><style>${CSS}</style></head>
<body><div data-test="content" style="container-type:inline-size;container-name:content;padding:0 12px;${
    // 1024 with the sidebar open: about 720 px of content.
    width === 1024 ? 'width:720px' : ''
  }">
<main>
${twoRowTable('tbl tbl-statement tbl-sticky', 'tb')}
${twoRowTable('tbl tbl-cards tbl-cards-wide tbl-sticky', 'budget')}
<div class="space-y-2 box-hug-content" data-test="hug">
  <p>Caption</p>
  <div class="overflow-x-auto"><table class="tbl tbl-cards tbl-cards-md" data-test="hug-table">
    <thead><tr><th>Date</th><th>Document</th><th class="num">Amount</th></tr></thead>
    <tbody><tr><td>2026-11-01</td><td>SINV-1001</td><td class="num">3,394</td></tr></tbody>
  </table></div>
</div>
<details><summary class="w-fit" data-test="summary">Show more</summary><p>x</p></details>
</main></div></body></html>`;
}

/** A Chromium as testGallery and testApprovalUi find one, or why not. */
async function findChromium() {
  const envChromium = process.env.PACIOLI_CHROMIUM ?? '';
  const { chromium } = await import('playwright');
  const linuxShell =
    process.platform === 'linux' &&
    !(envChromium && fs.existsSync(envChromium));
  let chromiumPath = envChromium;
  if (!linuxShell && (!chromiumPath || !fs.existsSync(chromiumPath))) {
    try {
      chromiumPath = chromium.executablePath();
    } catch {
      chromiumPath = '';
    }
  }
  const noChromium =
    'SKIP: no Chromium on this host (PACIOLI_CHROMIUM unset or missing; Playwright’s not downloaded): gp1’s layout checks did not run';
  if (!linuxShell && (!chromiumPath || !fs.existsSync(chromiumPath)))
    return noChromium;
  return { chromium, linuxShell, chromiumPath, noChromium };
}

let CSS = '';

test('task gp1 (issue 149): the built CSS: sticky account column only, with its edge; the statement box hugs from 768 px; w-fit', async (t) => {
  const found = await findChromium();
  if (typeof found === 'string') {
    t.skip(found);
    t.end();
    return;
  }
  const { chromium, linuxShell, chromiumPath, noChromium } = found;
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-gp1-ui-'));
  fs.rmdirSync(out);
  prebuilt('ui', out);
  const assets = path.join(out, 'assets');
  const cssFile = fs.readdirSync(assets).find((f) => f.endsWith('.css'));
  t.ok(cssFile, 'the UI build has its CSS');
  CSS = fs.readFileSync(path.join(assets, cssFile!), 'utf8');
  t.ok(
    /\.w-fit\{[^}]*width:fit-content/.test(CSS),
    'w-fit builds width: fit-content (ga2 follow-up 5)'
  );

  let browser: import('playwright').Browser;
  try {
    browser = await chromium.launch(
      linuxShell ? {} : { executablePath: chromiumPath }
    );
  } catch (err) {
    fs.rmSync(out, { recursive: true, force: true });
    if (linuxShell && /Executable doesn't exist/i.test(String(err))) {
      t.skip(noChromium);
      t.end();
      return;
    }
    throw err;
  }
  try {
    for (const theme of ['light', 'dark'] as const)
      for (const width of [390, 560, 1024, 1280]) {
        const p = await browser.newPage({ viewport: { width, height: 900 } });
        await p.setContent(page(width, theme));
        const r = await p.evaluate(() => {
          const q = (s: string) => document.querySelector(s) as HTMLElement;
          const L = (e: Element) => Math.round(e.getBoundingClientRect().left);
          const sticky = (tbl: string) => {
            const tb = q(`[data-test=${tbl}]`);
            const frame = q(`[data-test=${tbl}-frame]`);
            const cells = [
              tb.querySelector('thead tr:first-child > th:first-child')!,
              tb.querySelector('thead tr:nth-child(2) > th:first-child')!,
              tb.querySelector('tbody tr:nth-child(2) > td:first-child')!,
              tb.querySelector('tfoot td:first-child')!,
            ];
            const before = cells.map(L);
            const scrolls = frame.scrollWidth - frame.clientWidth;
            frame.scrollLeft = frame.scrollWidth;
            const after = cells.map(L);
            frame.scrollLeft = 0;
            const cs = getComputedStyle(cells[2]);
            return {
              cards: getComputedStyle(tb).display === 'block',
              scrolls,
              moved: before.map((b, i) => b !== after[i]),
              position: cells.map((c) => getComputedStyle(c).position),
              edge: cs.boxShadow,
              opaque: cs.backgroundColor !== 'rgba(0, 0, 0, 0)',
              shaded:
                getComputedStyle(
                  tb.querySelector('tbody tr:first-child > td:first-child')!
                ).backgroundColor !== cs.backgroundColor,
            };
          };
          const hug = q('[data-test=hug]').getBoundingClientRect().width;
          const hugTable = q('[data-test=hug-table]');
          return {
            tb: sticky('tb'),
            budget: sticky('budget'),
            hug: Math.round(hug),
            hugTable: Math.round(hugTable.getBoundingClientRect().width),
            hugCards: getComputedStyle(hugTable).display === 'block',
            summary: Math.round(
              q('[data-test=summary]').getBoundingClientRect().width
            ),
            page:
              document.documentElement.scrollWidth -
              document.documentElement.clientWidth,
          };
        });
        await p.close();
        const at = `${width} ${theme}`;
        t.equal(r.page, 0, `${at}: the page never scrolls sideways`);

        // The trial balance's shape: a table at every width.
        if (width < 640) {
          t.ok(r.tb.scrolls > 0, `${at}: the statement scrolls in its box`);
          t.deepEqual(
            r.tb.moved,
            [false, true, false, false],
            `${at}: scrolled, the account cell, a row's and Total stay; the second header row's first cell (Debit) moves with its figures`
          );
        }
        if (width < 640 || r.tb.scrolls > 0)
          t.deepEqual(
            r.tb.position,
            ['sticky', 'static', 'sticky', 'sticky'],
            `${at}: only the account column sticks`
          );
        t.deepEqual(
          [r.tb.position[0], r.tb.position[1]],
          ['sticky', 'static'],
          `${at}: the first header row's first cell sticks, the second row's never`
        );
        t.ok(
          /inset/.test(r.tb.edge) && /-1px 0px 0px/.test(r.tb.edge),
          `${at}: the sticky cell has a 1 px edge on its right (${r.tb.edge})`
        );
        t.ok(
          r.tb.opaque && r.tb.shaded,
          `${at}: sticky cells are opaque; a shaded row's stays shaded`
        );

        // Budgets' shape: cards to 639 px, a table with a sticky account from 640.
        if (width < 640) t.ok(r.budget.cards, `${at}: Budgets' table is cards`);
        else
          t.deepEqual(
            r.budget.position,
            ['sticky', 'static', 'sticky', 'sticky'],
            `${at}: Budgets from 640 px: the Budget heading under the totals no longer sticks`
          );

        // The statement's box: hugs from 768 px, where the table stops being cards.
        if (width >= 768) {
          t.notOk(r.hugCards, `${at}: tbl-cards-md is a table from 768 px`);
          t.ok(
            r.hug - r.hugTable <= 2,
            `${at}: its box hugs it (${r.hug} around ${r.hugTable})`
          );
        } else
          t.ok(
            r.hugCards,
            `${at}: below 768 px it is cards, its box the page's width`
          );

        t.ok(
          r.summary < 200,
          `${at}: a w-fit summary is as wide as its words (${r.summary} px)`
        );
      }
  } finally {
    await browser.close();
    fs.rmSync(out, { recursive: true, force: true });
  }
  t.end();
});

/* ---------------------- PageHeader, in the gallery ---------------------- */

/** `yarn gallery:preview` on a build, as testGallery serves it. */
async function preview(dir: string) {
  const child = spawn(
    process.execPath,
    [path.join(UI, 'gallery', 'preview.mjs'), '--dir', dir, '--port', '0'],
    { cwd: path.join(UI, '..'), stdio: ['ignore', 'pipe', 'pipe'] }
  );
  const base = await new Promise<string>((resolve, reject) => {
    let out = '';
    let err = '';
    child.stdout.on('data', (d: Buffer) => {
      out += String(d);
      if (out.includes('\n')) resolve(out.split('\n')[0].replace(/\/$/, ''));
    });
    child.stderr.on('data', (d: Buffer) => (err += String(d)));
    child.on('exit', (code) =>
      reject(new Error(`preview exited ${String(code)}: ${err}`))
    );
  });
  return { base, stop: () => child.kill() };
}

test('task gp1 (issue 149, Product/UX ga2 S4-5, gp1 Q2): PageHeader: one control shown, whatever wraps it, stays beside the title below 640 px at its own width, the intro under both; several controls (one wrapper or not) wrap below; counted again when the actions change', async (t) => {
  const found = await findChromium();
  if (typeof found === 'string') {
    t.skip(found);
    t.end();
    return;
  }
  const { chromium, linuxShell, chromiumPath, noChromium } = found;
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-gp1-gallery-'));
  fs.rmdirSync(out);
  prebuilt('gallery', out);
  const server = await preview(out);
  let browser: import('playwright').Browser;
  try {
    browser = await chromium.launch(
      linuxShell ? {} : { executablePath: chromiumPath }
    );
  } catch (err) {
    server.stop();
    fs.rmSync(out, { recursive: true, force: true });
    if (linuxShell && /Executable doesn't exist/i.test(String(err))) {
      t.skip(noChromium);
      t.end();
      return;
    }
    throw err;
  }
  const read = () => {
    const row = document.querySelector('.ui-page-header-row') as HTMLElement;
    const h1 = row.querySelector('h1')!.getBoundingClientRect();
    const acts = row.querySelector('.ui-page-header-actions') as HTMLElement;
    const ctrls = [...acts.querySelectorAll('.ui-btn')].map((b) =>
      b.getBoundingClientRect()
    );
    const intro = row.querySelector('.ui-page-header-intro');
    const ir = intro?.getBoundingClientRect();
    return {
      lone: row.hasAttribute('data-lone'),
      row: Math.round(row.getBoundingClientRect().width),
      // Beside: every control starts above the title's last line ends.
      beside: ctrls.every((c) => c.top < h1.bottom),
      firstLine: Math.abs(ctrls[0].top - h1.top) <= 8,
      // Its own width: the label on one line, the button not squeezed.
      oneLine: ctrls.every((c) => c.height <= 44),
      introUnder: ir ? ctrls.every((c) => ir.top >= c.bottom - 1) : null,
      introFull: ir
        ? Math.round(ir.width) >=
          Math.round(row.getBoundingClientRect().width) - 1
        : null,
      page:
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    };
  };
  try {
    for (const theme of ['light', 'dark'] as const)
      for (const width of [390, 560, 1024, 1280]) {
        const p = await browser.newPage({ viewport: { width, height: 800 } });
        const url = (scenario: string) =>
          `${server.base}/index.html?frame=1&page=page-header&scenario=${scenario}&theme=${theme}&width=${width}`;
        const at = `${width} ${theme}`;

        await p.goto(url('lone'));
        await p.waitForSelector('.ui-page-header-row');
        await p.waitForTimeout(100);
        const lone = await p.evaluate(read);
        t.ok(lone.lone, `${at}: one Refresh inside a wrapper counts as one`);
        t.ok(
          lone.beside && lone.firstLine && lone.oneLine,
          `${at}: it sits beside the title, at its first line, on one line`
        );
        t.equal(lone.page, 0, `${at}: nothing scrolls sideways`);
        if (lone.row < 640)
          t.ok(
            lone.introUnder && lone.introFull,
            `${at}: the intro runs under the title and the action, at the full width`
          );

        // A second control appears (a page's v-if): counted again.
        const more = await p.evaluate(async () => {
          const acts = document.querySelector(
            '.ui-page-header-actions'
          ) as HTMLElement;
          const b = document.createElement('button');
          b.className = 'ui-btn';
          b.textContent = 'Download CSV';
          acts.firstElementChild!.appendChild(b);
          await new Promise((r) => setTimeout(r, 50));
          const row = document.querySelector('.ui-page-header-row')!;
          const two = row.hasAttribute('data-lone');
          b.style.display = 'none';
          await new Promise((r) => setTimeout(r, 50));
          const hidden = row.hasAttribute('data-lone');
          b.remove();
          await new Promise((r) => setTimeout(r, 50));
          return { two, hidden, back: row.hasAttribute('data-lone') };
        });
        t.deepEqual(
          more,
          { two: false, hidden: true, back: true },
          `${at}: a second control makes two; hidden, it isn't counted; removed, one again`
        );

        // Product/UX gp1 ask 2 S4-1: a message shows beside the lone action
        // (CsvButton's failure): the button stays where it was clicked, the
        // message under it, nothing wider than the page.
        const msg = await p.evaluate(async () => {
          const btn = document.querySelector(
            '[data-test=lone-action]'
          ) as HTMLElement;
          const before = btn.getBoundingClientRect();
          const m = document.createElement('span');
          m.setAttribute('role', 'alert');
          m.textContent =
            'Không tải được tệp CSV: máy chủ không trả lời. Hãy thử lại sau ít phút.';
          btn.parentElement!.appendChild(m);
          await new Promise((r) => setTimeout(r, 50));
          const after = btn.getBoundingClientRect();
          const mr = m.getBoundingClientRect();
          const out = {
            right: Math.round(after.right - before.right),
            top: Math.round(after.top - before.top),
            under: mr.top >= after.bottom - 1,
            page:
              document.documentElement.scrollWidth -
              document.documentElement.clientWidth,
          };
          m.remove();
          return out;
        });
        if (lone.row < 640)
          t.deepEqual(
            msg,
            { right: 0, top: 0, under: true, page: 0 },
            `${at}: a message beside the lone action wraps under it; the button doesn't move`
          );

        for (const scenario of ['one-wrapper', 'actions']) {
          await p.goto(url(scenario));
          await p.waitForSelector('.ui-page-header-row');
          await p.waitForTimeout(100);
          const r = await p.evaluate(read);
          t.notOk(
            r.lone,
            `${at}: ${scenario}: three controls are not one action`
          );
          if (r.row < 640)
            t.notOk(r.beside, `${at}: ${scenario}: they wrap below the title`);
          t.equal(r.page, 0, `${at}: ${scenario}: nothing scrolls sideways`);
        }
        await p.close();
      }
  } finally {
    await browser.close();
    server.stop();
    fs.rmSync(out, { recursive: true, force: true });
  }
  t.end();
});
