/**
 * Task set3 P3b (issue 142; G3 S10e items 1–6, Product/UX sketch S3-1), on
 * synthetic data only:
 * 1. Unbroken words wrap; the tables that can still scroll sideways do it in
 *    a named box the keyboard can reach.
 * 2. Those tables are as wide as their columns.
 * 3. A foundation's refusals that aren't at a field are said in words, not
 *    as "BUSINESS_RULE_VIOLATION: …".
 * 4. PartnersCard's dates never split at the dash.
 * 5. The members register switches table/cards by the content's width.
 * And Product/UX S3: the cards hosted in a Settings row (h3) head their
 * parts with h4.
 * The layout is the browser's: these read the components' markup, which is
 * what the rules are (the as-built screenshots show the result).
 */
import fs from 'fs';
import path from 'path';
import test from 'tape';
import { effectScope, nextTick, shallowRef } from 'vue';
import { foundationRefusal } from '../src/lib/foundation';
import { useScrollStop } from '../src/lib/scrollStop';
import { formatDay, translate } from '../src/lib/i18n';
import type { Lang } from '../src/lib/i18n';

const components = path.resolve(__dirname, '../src/components');
test('the card clearing method select keeps the shown method while a new read is pending', (t) => {
  const page = fs.readFileSync(
    path.resolve(__dirname, '../src/pages/CardClearing.vue'),
    'utf8'
  );
  t.ok(
    /:model-value="shown \|\| method"/.test(page),
    'the Select shows the last read method until the route method is ready'
  );
  t.end();
});
const LANGS: Lang[] = ['en', 'vi', 'pl'];
const T =
  (lang: Lang) =>
  (k: string, p?: Record<string, string | number>): string =>
    translate(lang, k, p);

test('set3 P3b 3 (G3 S10e item 3): a foundation’s refusals in the reader’s words, never the server’s code', (t) => {
  for (const lang of LANGS) {
    const tt = T(lang);
    const said = (reason: string, extra: Record<string, unknown> = {}) =>
      foundationRefusal({ reason, ...extra }, tt, {
        date: '2026-03-31',
        year: '2026',
        lang,
      });
    const from = (iso: string) =>
      said('VALUATION_NOT_A_FOUNDATION', { foundationFrom: iso });
    t.deepEqual(
      [
        said('VALUATION_NOT_A_FOUNDATION'),
        said('FORM_990PF_NOT_A_FOUNDATION_YEAR'),
        said('FORM_990PF_NO_SUCH_YEAR'),
        said('FORM_990PF_YEAR_BEFORE_THE_FORM'),
        said('SOMETHING_ELSE'),
      ],
      [
        tt('foundation.refused.notOnDay', {
          date: formatDay(lang, '2026-03-31'),
        }),
        tt('foundation.refused.notInYear', { year: '2026' }),
        tt('foundation.refused.noSuchYear', { year: '2026' }),
        tt('foundation.refused.beforeTheForm', { year: '2026' }),
        null,
      ],
      `${lang}: each reason in words; another error shown as it comes (null)`
    );
    t.equal(
      from('2026-07-01'),
      `${tt('foundation.refused.notOnDay', {
        date: formatDay(lang, '2026-03-31'),
      })} ${tt('foundation.refused.from', {
        date: formatDay(lang, '2026-07-01'),
      })}`,
      `${lang}: the day it becomes one, when the server knows it`
    );
    t.notOk(
      [
        'VALUATION_NOT_A_FOUNDATION',
        'FORM_990PF_NOT_A_FOUNDATION_YEAR',
        'FORM_990PF_NO_SUCH_YEAR',
        'FORM_990PF_YEAR_BEFORE_THE_FORM',
      ].some((r) => /[A-Z]{4,}_/.test(said(r) ?? '')),
      `${lang}: no code in the words`
    );
  }
  for (const f of ['FoundationValuesForm.vue', 'FoundationFiguresCard.vue']) {
    const src = fs.readFileSync(path.join(components, f), 'utf8');
    t.ok(
      /foundationRefusal\(/.test(src) &&
        /foundationRefusal\([\s\S]*?\?\? handleError\(err\)/.test(src),
      `${f}: a refusal not at a field goes through foundationRefusal first`
    );
  }
  t.end();
});

const src = (f: string) => fs.readFileSync(path.join(components, f), 'utf8');
/** The element (its opening tag) whose attributes include `marker`. */
const tagWith = (text: string, marker: string): string => {
  const at = text.indexOf(marker);
  if (at < 0) return '';
  const open = text.lastIndexOf('<', at);
  return text.slice(open, text.indexOf('>', at) + 1);
};

test('set3 P3b 1-2 (G3 S10e items 1-2): the tables that may scroll do it in a named, focusable box; as wide as their columns; names wrap in their cells', (t) => {
  const boxes: [string, string, string][] = [
    [
      'SCorpCard.vue',
      'data-test="s-corp-holders-box"',
      'aria-labelledby="s-corp-holders-title"',
    ],
    [
      'PartnersCard.vue',
      'data-test="partners-table-box"',
      'aria-labelledby="partners-today-title"',
    ],
    [
      'CoopMembersRegister.vue',
      'data-test="coop-members-table-box"',
      ':aria-label="t(\'coop.members.title\')"',
    ],
  ];
  for (const [f, box, name] of boxes) {
    const tag = tagWith(src(f), box);
    // task set3 P3b v2 (Product/UX P3b S4-2): a Tab stop while it scrolls.
    const stop = /ref="(\w+)"/.exec(tag)?.[1] ?? '';
    t.ok(
      /overflow-x-auto/.test(tag) &&
        /role="region"/.test(tag) &&
        tag.includes(`:tabindex="${stop}Stop ? 0 : undefined"`) &&
        src(f).includes(`const ${stop}Stop = useScrollStop(${stop});`) &&
        tag.includes(name),
      `${f}: the scroll box is a named region the keyboard reaches while it scrolls`
    );
  }
  for (const id of ['s-corp-holders-title', 'partners-today-title'])
    t.ok(
      [src('SCorpCard.vue'), src('PartnersCard.vue')].some((x) =>
        // task set5 (Product/UX set5 S3-1): its level by the card's
        // `level` (h2 on the register's page, h4 in Settings).
        x.includes(`<component :is="hTag" id="${id}"`)
      ),
      `${id}: the heading that names the box`
    );
  const tables: [string, string][] = [
    ['SCorpCard.vue', 'data-test="s-corp-holders"'],
    ['CoopCharterCard.vue', 'data-test="coop-charter-funds"'],
    ['CoopMembersRegister.vue', 'data-test="coop-members-table"'],
  ];
  for (const [f, table] of tables) {
    const tag = tagWith(src(f), table);
    t.ok(
      /w-auto/.test(tag) && !/w-full/.test(tag),
      `${f}: as wide as its columns`
    );
  }
  t.ok(
    /<td class="py-1 pr-3 wrap-anywhere">\{\{ h\.party \}\}<\/td>/.test(
      src('SCorpCard.vue')
    ) &&
      // task set5 (Product/UX ask 2 S3-1): its cells carry table roles and
      // card labels now, so attributes may follow the class.
      /<td class="py-1 pr-3 wrap-anywhere"[^>]*>\s*\{\{ p\.party \}\}\s*<\/td>/.test(
        src('PartnersCard.vue')
      ) &&
      /font-normal wrap-anywhere/.test(src('CoopMembersRegister.vue')),
    'a name with one unbroken word wraps in its cell'
  );
  const values = src('FoundationValuesForm.vue');
  t.ok(
    /class="foundation-values-grid grid gap-2 sm:items-start"/.test(values) &&
      /\.foundation-values-grid\s*\{\s*grid-template-columns:\s*minmax\(0,\s*1fr\)/.test(values) &&
      /min-w-0 wrap-anywhere sm:pt-2">\{\{ r\.account \}\}/.test(values),
    'FoundationValuesForm: the one column below 640 px can narrow; the account wraps'
  );
  t.ok(
    /<form\s+class="[^"]*min-w-0/.test(src('CoopMemberForm.vue')) &&
      /id="coop-member-form-title" class="font-semibold wrap-anywhere"/.test(
        src('CoopMemberForm.vue')
      ),
    'the register’s form: its title (a member’s name) wraps, in a table cell too'
  );
  t.end();
});

test('set3 P3b 4 (G3 S10e item 4): a partner’s date never splits at its dash', (t) => {
  t.ok(
    /<td\s+class="py-1 tabular-nums whitespace-nowrap"[^>]*>\s*\{\{ day\(p\.since\) \}\}/.test(
      src('PartnersCard.vue')
    ),
    'the since cell is nowrap'
  );
  t.end();
});

test('set3 P3b 5 (G3 S10e item 5, the S1b rule): the members register places its form by the content’s width, not the window’s', (t) => {
  const r = src('CoopMembersRegister.vue');
  t.ok(
    /closest<HTMLElement>\('\.shell-content'\)/.test(r) &&
      /new ResizeObserver\(measure\)/.test(r) &&
      /getBoundingClientRect\(\)\.width < NARROW_BELOW/.test(r),
    'narrow is the content box’s width (the shell’s container)'
  );
  // Task ga6 (Product/UX ga6 S3-2): the switch moved to 720 px, so the
  // table's dates stay whole; the CSS follows NARROW_BELOW, whatever it is.
  const below = Number(/const NARROW_BELOW = (\d+);/.exec(r)?.[1]);
  t.ok(
    below > 0 &&
      r.includes(`@container content (max-width: ${below - 1}px)`) &&
      r.includes(`@media (min-width: ${below}px)`) &&
      !/sm:hidden|hidden sm:block/.test(r),
    'the table and the cards switch on the same box, not on the window'
  );
  t.ok(
    /observer\?\.disconnect\(\)/.test(r),
    'the observer stops with the register'
  );
  t.end();
});

test('set3 P3b (Product/UX S3): the cards a Settings row hosts head their parts with h4, under the row’s h3', (t) => {
  const x = src('CoopCharterCard.vue');
  t.ok(!/<h3\b/.test(x) && /<h4\b/.test(x), 'CoopCharterCard.vue: h4, no h3');
  // task set5 (Product/UX set5 S3-1): the shareholders' and partners'
  // cards have a register's page too: their headings are `level`, h4 by
  // default (Settings), h2 on the page (testSet5Registers mounts both).
  for (const f of ['SCorpCard.vue', 'PartnersCard.vue']) {
    const y = src(f);
    t.ok(
      !/<h[1-6]\b/.test(y) &&
        y.includes('const hTag = computed(() => `h${props.level ?? 4}`);') &&
        y.includes(':is="hTag"'),
      `${f}: no fixed heading; h4 unless the page asks for h2`
    );
  }
  t.end();
});

test('set3 P3b v2 (Product/UX P3b S4-2): a scroll box is a Tab stop only while it scrolls sideways; without a ResizeObserver it stays one', async (t) => {
  const g = globalThis as { ResizeObserver?: unknown };
  const had = g.ResizeObserver;
  type Fake = {
    scrollWidth: number;
    clientWidth: number;
    firstElementChild: object | null;
  };
  const run = async (el: Fake | null) => {
    const box = shallowRef(el as unknown as HTMLElement | null);
    const scope = effectScope();
    const stop = scope.run(() => useScrollStop(box))!;
    await nextTick();
    return { box, scope, stop };
  };
  try {
    delete g.ResizeObserver;
    let r = await run({
      scrollWidth: 300,
      clientWidth: 300,
      firstElementChild: null,
    });
    t.equal(
      r.stop.value,
      true,
      'no ResizeObserver: a stop (the keyboard must reach a box that may scroll)'
    );
    r.scope.stop();

    const observers: { cb: () => void; seen: unknown[]; off: boolean }[] = [];
    g.ResizeObserver = class {
      o: { cb: () => void; seen: unknown[]; off: boolean };
      constructor(cb: () => void) {
        this.o = { cb, seen: [], off: false };
        observers.push(this.o);
      }
      observe(x: unknown) {
        this.o.seen.push(x);
      }
      disconnect() {
        this.o.off = true;
      }
    };
    const table = {};
    const el: Fake = {
      scrollWidth: 300,
      clientWidth: 300,
      firstElementChild: table,
    };
    r = await run(el);
    t.deepEqual(
      [
        r.stop.value,
        observers[0]?.seen.length,
        observers[0]?.seen[1] === table,
      ],
      [false, 2, true],
      'fits: no stop; the box and its table are watched'
    );
    el.scrollWidth = 520;
    observers[0].cb();
    t.equal(
      r.stop.value,
      true,
      'wider than its box (a narrow screen, more rows): a stop'
    );
    el.scrollWidth = 301;
    observers[0].cb();
    t.equal(r.stop.value, false, 'a pixel of rounding is not scrolling');
    r.box.value = null;
    await nextTick();
    t.deepEqual(
      [observers[0].off, r.stop.value],
      [true, true],
      'the box gone: let go; a stop again'
    );
    r.scope.stop();
    r = await run({
      scrollWidth: 300,
      clientWidth: 300,
      firstElementChild: null,
    });
    r.scope.stop();
    t.equal(
      observers[observers.length - 1]?.off,
      true,
      'unmounted: the observer lets go'
    );
  } finally {
    if (had === undefined) delete g.ResizeObserver;
    else g.ResizeObserver = had;
  }
  t.end();
});
