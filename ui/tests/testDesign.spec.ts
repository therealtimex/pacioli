/**
 * Pacioli's design system (Spike 07 WP2), checked as RealTimeX checks its
 * own pages (docs/design.md):
 *
 * - colours come from ui/src/theme.css only: no Tailwind palette class
 *   (gray-*, red-* …) and no hex, rgb() or hsl() value anywhere else in
 *   ui/src, and no palette in the Tailwind config;
 * - every token used is defined, in light and in dark; the two dark blocks
 *   (the device's preference, the Human's choice) are identical;
 * - the font is bundled with its licence and nothing loads from the network;
 * - the theme choice is a preference only: one localStorage key, values
 *   light or dark, never anything else;
 * - #77, the design gallery (ui/gallery/): every component has an entry
 *   with its states, prototype pages use only gallery components and
 *   sample data (a closed set), and the sample data is pure data.
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import { parse as parseTemplate } from '@vue/compiler-dom';
import test from 'tape';
import { ref } from 'vue';
import { applyTheme, storedTheme, THEME_KEY } from '../src/lib/theme';
import { SHOW_MS, watchScrolling } from '../src/lib/scrollReveal';
import { allNodes, loadSfc, mountSfc, settle, textOf } from './sfc';
import type { TestNode } from './sfc';

const ui = path.resolve(__dirname, '..');
const src = path.join(ui, 'src');
const THEME = path.join(src, 'theme.css');
const gallery = path.join(ui, 'gallery');

test('sweep 12-19: templates use built Tailwind 2 classes or named grid CSS', (t) => {
  const dead =
    /(?:^|\s)(?:sm:)?(?:shrink-0|ps-\d+|ms-\d+|grid-cols-\[[^\s]+|text-\[var\(--color-text-muted\)\])/;
  const misses: string[] = [];
  for (const file of [...files(src), ...files(gallery)].filter((f) =>
    f.endsWith('.vue')
  )) {
    const source = fs.readFileSync(file, 'utf8');
    for (const match of source.matchAll(/\bclass="([^"]*)"/g)) {
      if (dead.test(match[1]))
        misses.push(`${path.relative(ui, file)}: ${match[1].trim()}`);
    }
  }
  t.deepEqual(misses, [], 'no known unbuilt Tailwind 2 class in a template');
  t.match(
    fs.readFileSync(
      path.join(src, 'components/FoundationValuesForm.vue'),
      'utf8'
    ),
    /\.foundation-values-grid\s*\{\s*grid-template-columns:/,
    'the foundation grid has its own columns'
  );
  t.match(
    fs.readFileSync(path.join(src, 'components/Form1065Sheet.vue'), 'utf8'),
    /\.f1065-item-l\s*\{\s*grid-template-columns:/,
    'the Form 1065 grid has its own columns'
  );
  t.end();
});
/** The gallery's own sources (its build output aside). */
const galleryFiles = () =>
  files(gallery).filter((f) => !f.startsWith(path.join(gallery, 'dist')));

function files(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return files(p);
    return /\.(vue|ts|css)$/.test(e.name) ? [p] : [];
  });
}

const PALETTE =
  /(?<![\w-])(?:[a-z-]+:)*(?:bg|text|border(?:-[trblxy])?|divide|ring|ring-offset|placeholder|from|via|to|fill|stroke|outline|shadow|accent|caret|decoration)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|white|black)(?:-\d{2,3})?(?:\/\d+)?(?![\w-])/g;
const COLOUR = /(?<![&\w])#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?)\(/g;

/** Every raw colour in a source text, as "line: match". */
function rawColours(text: string): string[] {
  const out: string[] = [];
  text.split('\n').forEach((line, i) => {
    for (const m of line.matchAll(PALETTE)) out.push(`${i + 1}: ${m[0]}`);
    for (const m of line.matchAll(COLOUR)) out.push(`${i + 1}: ${m[0]}`);
  });
  return out;
}

function block(css: string, selector: string): Map<string, string> {
  const at = css.indexOf(selector);
  if (at < 0) return new Map();
  const open = css.indexOf('{', at);
  const close = css.indexOf('}', open);
  return new Map(
    [...css.slice(open + 1, close).matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)].map(
      (m) => [m[1], m[2].replace(/\s+/g, ' ').trim()]
    )
  );
}

test('design: no raw palette class or colour value outside theme.css', (t) => {
  const found: string[] = [];
  for (const f of [...files(src), ...galleryFiles()]) {
    if (f === THEME) continue;
    for (const hit of rawColours(fs.readFileSync(f, 'utf8')))
      found.push(`${path.relative(ui, f)}:${hit}`);
  }
  t.deepEqual(found, [], 'ui/src and ui/gallery use theme tokens only');

  // The check itself catches what it is for.
  t.deepEqual(
    rawColours('<p class="text-gray-600 sm:hover:bg-red-50/50">').length,
    2,
    'palette classes, with variants and opacity, are caught'
  );
  t.deepEqual(
    rawColours("const c = '#1b1b1e'; x = rgb(0 0 0); y = hsl(1 2% 3%)").length,
    3,
    'hex, rgb() and hsl() are caught'
  );
  t.deepEqual(
    rawColours(
      "router.push('#/a/APB-0001'); '&#x2713;' text-text-muted bg-status-danger-surface"
    ),
    [],
    'hash routes, entities and semantic names pass'
  );

  const config = fs.readFileSync(path.join(ui, 'tailwind.config.cjs'), 'utf8');
  t.deepEqual(rawColours(config), [], 'the Tailwind config has no palette');
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const tw = require(path.join(ui, 'tailwind.config.cjs')) as {
    theme: { colors: Record<string, string> };
  };
  const names = Object.keys(tw.theme.colors).sort();
  for (const n of ['bg', 'surface', 'text', 'text-muted', 'border', 'accent'])
    t.ok(names.includes(n), `Tailwind has the semantic colour "${n}"`);
  for (const s of ['success', 'info', 'warn', 'danger'])
    for (const p of ['surface', 'fg', 'border'])
      t.ok(names.includes(`status-${s}-${p}`), `status-${s}-${p}`);
  t.end();
});

/**
 * Issue 202: the `@page` rules that set the paper of every page in the app.
 * `@page` is never limited by a selector, `scoped` or a media query, so one
 * without a name (`@page`, `@page :first`) reaches every page. Comments
 * aside; a rule in a script's string counts.
 */
function barePaper(text: string): string[] {
  const code = text
    .replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, ' '))
    .replace(/<!--[\s\S]*?-->/g, (c) => c.replace(/[^\n]/g, ' '))
    .replace(/(^|\s)\/\/.*$/gm, '$1');
  return [...code.matchAll(/@page\b(?!\s+[A-Za-z_-])[^{]*\{?/g)].map(
    (m) => `${code.slice(0, m.index).split('\n').length}: ${m[0].trim()}`
  );
}

/** Issue 376: the one rule for every page (lib/companyCopy). */
const COPY_LINE = path.join('src', 'lib', 'companyCopy.ts');

test('design (issue 202): no page sets the paper for the whole app; a page that needs its own paper names it', (t) => {
  t.deepEqual(
    [
      '@page { size: A4 landscape; }',
      '@page{margin:0}',
      '@page :first { margin: 0; }',
      "el.textContent = '@page { size: A4 }';",
      '/* a note */\n@media print { @page\n{ size: A4; } }',
    ].map((x) => barePaper(x).length),
    [1, 1, 1, 1, 1],
    'each way of writing it is found'
  );
  t.deepEqual(
    [
      '@page fct-form { size: A4 landscape; }',
      '@page wide:first { margin: 0; }',
      '/* A bare @page { } sets every page. */',
      '// @page { size: A4 }',
      '<!-- @page { } -->',
    ].flatMap(barePaper),
    [],
    'a named page, or a comment, is not'
  );
  const used = files(src).map((f) => ({
    f: path.relative(ui, f),
    text: fs.readFileSync(f, 'utf8'),
  }));
  t.deepEqual(
    used
      .filter(({ f }) => f !== COPY_LINE)
      .flatMap(({ f, text }) => barePaper(text).map((x) => `${f}:${x}`)),
    [],
    'write `@page <name>` and give the printed element `page: <name>`'
  );
  // Issue 376: a copy's line is for every page that is printed, whatever its
  // paper: one rule, and it sets no paper.
  const line = used.find(({ f }) => f === COPY_LINE)!.text;
  t.equal(barePaper(line).length, 1, 'the copy’s line: one rule');
  t.match(
    line,
    /^@page \{ @top-center \{ content: [^;]*; font: [^;]*; \} \}$/m,
    'text in the top margin, and nothing else'
  );
  // A named page nobody asks for does nothing.
  const all = used.map((x) => x.text).join('\n');
  const names = [...all.matchAll(/^@page ([\w-]+)/gm)].map((m) => m[1]);
  t.deepEqual(names.sort(), [
    'copy-stamped',
    'fct-form',
    'pc-landscape',
    'pit-annex',
    'pit-year',
  ]);
  for (const n of names)
    t.ok(new RegExp(`^\\s+page: ${n};`, 'm').test(all), `${n} is used`);
  t.end();
});

test('design: every token is defined in light and dark, dark twice alike', (t) => {
  const css = fs.readFileSync(THEME, 'utf8');
  const light = block(css, ":root[data-theme='light']");
  const darkDevice = block(css, ':root:not([data-theme])');
  const darkChosen = block(css, ":root[data-theme='dark']");
  t.ok(light.size > 40, `light has ${light.size} tokens`);
  t.deepEqual(
    [...darkDevice.entries()],
    [...darkChosen.entries()],
    'the device-dark and chosen-dark blocks are identical'
  );
  const darkOnly = [...darkChosen.keys()].filter((k) => !light.has(k));
  t.deepEqual(darkOnly, [], 'no token is dark-only');
  const notInDark = [...light.keys()].filter(
    (k) => k.startsWith('--color-') && !darkChosen.has(k)
  );
  t.deepEqual(notInDark, [], 'every colour token has a dark value');

  const defined = new Set([
    ...light.keys(),
    ...block(css, ':root {').keys(),
    ...[...css.matchAll(/^\s*(--[\w-]+)\s*:/gm)].map((m) => m[1]),
  ]);
  const used = new Set<string>();
  for (const f of [...files(src), path.join(ui, 'tailwind.config.cjs')])
    for (const m of fs
      .readFileSync(f, 'utf8')
      .matchAll(/var\(\s*(--[\w-]+)|v\('([\w-]+)'\)/g))
      used.add(m[1] ?? `--color-${m[2]}`);
  // Tailwind's helper builds status and role names from parts.
  for (const s of ['info', 'success', 'warn', 'danger'])
    for (const p of ['fg', 'surface', 'border'])
      used.add(`--color-status-${s}-${p}`);
  const missing = [...used].filter(
    (u) => !defined.has(u) && !u.startsWith('--tw-') && !u.endsWith('-')
  );
  t.deepEqual(missing, [], 'every var(--…) used is defined in theme.css');
  t.end();
});

type Rgba = [number, number, number, number];
function rgba(v: string): Rgba {
  const hex = /^#([0-9a-f]{6})$/i.exec(v.trim());
  if (hex) {
    const h = hex[1];
    return [0, 2, 4]
      .map((i) => parseInt(h.slice(i, i + 2), 16))
      .concat(1) as Rgba;
  }
  const fn = /^rgba?\(([^)]+)\)$/.exec(v.trim());
  if (!fn) throw new Error(`not a colour: ${v}`);
  const p = fn[1]
    .split(/[\s,/]+/)
    .filter(Boolean)
    .map(Number);
  return [p[0], p[1], p[2], p.length > 3 ? p[3] : 1];
}
function over(fg: Rgba, bg: Rgba): Rgba {
  const a = fg[3];
  return [0, 1, 2].map((i) => fg[i] * a + bg[i] * (1 - a)).concat(1) as Rgba;
}
function luminance(c: Rgba) {
  const [r, g, b] = c
    .slice(0, 3)
    .map((x) => x / 255)
    .map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function ratio(a: Rgba, b: Rgba) {
  const [lo, hi] = [luminance(a), luminance(b)].sort((x, y) => x - y);
  return (hi + 0.05) / (lo + 0.05);
}

/** Text tokens and the surfaces each is drawn on (docs/design.md). */
const ON_PAGE = [
  'bg',
  'surface',
  'surface-subtle',
  'chrome',
  'input',
  'secondary',
  'accent-subtle',
  'status-warn-surface',
  'status-danger-surface',
  'status-success-surface',
  'status-info-surface',
];
const TEXT_PAIRS: [string, string[]][] = [
  ['text', [...ON_PAGE, 'chrome-selected', 'chrome-hover', 'tabs-active-bg']],
  ['text-muted', ON_PAGE],
  ['accent-text', ON_PAGE],
  ['status-info-fg', ['status-info-surface', 'bg']],
  ['status-success-fg', ['status-success-surface', 'bg']],
  ['status-warn-fg', ['status-warn-surface', 'bg']],
  ['status-danger-fg', ['status-danger-surface', 'bg']],
  ['role-human-fg', ['role-human-surface', 'bg']],
  ['role-agent-fg', ['role-agent-surface', 'bg']],
  ['tabs-fg', ['tabs-bg']],
  ['tabs-active-fg', ['tabs-active-bg']],
  ['accent-fg', ['accent', 'accent-hover']],
  ['destructive-fg', ['destructive']],
  ['placeholder', ['input']],
];
/** Rows that can be under the pointer: plain rows, a pending row, the
 *  selected bank account. Their text must stay readable when hovered. */
const HOVERABLE = new Set([
  'bg',
  'surface',
  'status-warn-surface',
  'accent-subtle',
]);

test('design: every text pair is WCAG AA (4.5:1) in light and dark, hovered too', (t) => {
  const css = fs.readFileSync(THEME, 'utf8');
  for (const [mode, sel] of [
    ['light', ":root[data-theme='light']"],
    ['dark', ":root[data-theme='dark']"],
  ] as const) {
    const tokens = block(css, sel);
    const get = (n: string) => {
      const v = tokens.get(`--color-${n}`);
      if (!v) throw new Error(`${mode}: no --color-${n}`);
      return rgba(v);
    };
    const page = get('bg');
    const below: string[] = [];
    let pairs = 0;
    for (const [fg, bgs] of TEXT_PAIRS)
      for (const bg of bgs)
        for (const hovered of HOVERABLE.has(bg) ? [false, true] : [false]) {
          let back = over(get(bg), page);
          if (hovered) back = over(get('hover'), back);
          const r = ratio(over(get(fg), back), back);
          pairs++;
          if (r < 4.5)
            below.push(
              `${fg} on ${bg}${hovered ? ' (hovered)' : ''}: ${r.toFixed(2)}`
            );
        }
    t.deepEqual(below, [], `${mode}: ${pairs} text pairs at 4.5:1 or more`);
  }
  // The check catches the r1 light accent (4.12:1 on a pending row).
  const r1 = ratio(rgba('#0b79a8'), over(rgba('#f7eadd'), rgba('#f8fafc')));
  t.ok(r1 < 4.5, `the old light accent on a pending row: ${r1.toFixed(2)}`);
  t.end();
});

/** Chart marks (#26): non-text contrast, 3:1 against what they are drawn on. */
test('design: chart marks are 3:1 or more in light and dark', (t) => {
  const css = fs.readFileSync(THEME, 'utf8');
  for (const [mode, sel] of [
    ['light', ":root[data-theme='light']"],
    ['dark', ":root[data-theme='dark']"],
  ] as const) {
    const tokens = block(css, sel);
    const get = (n: string) => {
      const v = tokens.get(`--color-${n}`);
      if (!v) throw new Error(`${mode}: no --color-${n}`);
      return rgba(v);
    };
    const below: string[] = [];
    for (const mark of ['chart-1', 'chart-2', 'chart-3'])
      for (const bg of ['surface', 'surface-subtle']) {
        const back = over(get(bg), get('bg'));
        const r = ratio(over(get(mark), back), back);
        if (r < 3) below.push(`${mark} on ${bg}: ${r.toFixed(2)}`);
      }
    t.deepEqual(below, [], `${mode}: 3 chart colours at 3:1 or more`);
  }
  t.end();
});

/**
 * #76 v2 (Product/UX S4 2): the switch's edge, off and on, is 3:1 or more
 * against the card it sits on (surface over the page), in light and dark:
 * the tokens are read from ui/Switch.vue itself.
 */
test('design: the switch (ui/Switch.vue) is 3:1 or more against the card, off and on, in light and dark', (t) => {
  const css = fs.readFileSync(THEME, 'utf8');
  const sw = fs.readFileSync(
    path.join(__dirname, '../src/components/ui/Switch.vue'),
    'utf8'
  );
  const offEdge = /\.ui-switch \{[^}]*border:[^;]*var\(--color-([\w-]+)\)/.exec(
    sw
  )?.[1];
  const onFill =
    /\.ui-switch\[aria-checked='true'\] \{[^}]*background: var\(--color-([\w-]+)\)/.exec(
      sw
    )?.[1];
  t.ok(offEdge && onFill, `read: off edge ${offEdge}, on fill ${onFill}`);
  for (const [mode, sel] of [
    ['light', ":root[data-theme='light']"],
    ['dark', ":root[data-theme='dark']"],
  ] as const) {
    const tokens = block(css, sel);
    const get = (n: string) => {
      const v = tokens.get(`--color-${n}`);
      if (!v) throw new Error(`${mode}: no --color-${n}`);
      return rgba(v);
    };
    const card = over(get('surface'), get('bg'));
    const read = [offEdge!, onFill!].map((n) =>
      Number(ratio(over(get(n), card), card).toFixed(2))
    );
    t.ok(
      read.every((r) => r >= 3),
      `${mode}: off edge ${read[0]}:1, on ${read[1]}:1 (3:1 or more)`
    );
  }
  t.end();
});

/*
 * What a screen reader reads: two pieces of inline text in the same flow
 * (a label and a link, a date and a tool) must have a real space between
 * them. A margin only looks like one; and Vue's default whitespace mode
 * ("condense", which ui/ uses) drops the line break between two elements
 * on separate template lines, so "Settles" and "PurchaseInvoice" were
 * read as one word. Block, flex and grid children are separate to a
 * screen reader already, so only inline neighbours count.
 */
type TplNode = {
  type: number;
  tag?: string;
  content?: unknown;
  children?: TplNode[];
  props?: { type: number; name: string; value?: { content: string } }[];
  loc: { start: { line: number }; source: string };
};
const INLINE = new Set([
  'span',
  'a',
  'router-link',
  'RouterLink',
  'strong',
  'em',
  'b',
  'i',
  'code',
  'small',
  'abbr',
  'Badge',
  'StatusBadge',
  'DeciderLabel',
]);
/** Components whose root is inline-flex: their slot content is flex items. */
const FLEX_ROOT = new Set(['Badge', 'Button', 'StatusBadge', 'DeciderLabel']);
/** Renders no text (an icon, a control). */
const NO_TEXT = new Set([
  'Icon',
  'svg',
  'input',
  'textarea',
  'select',
  'br',
  'Input',
  'Textarea',
  'Skeleton',
]);
const classOf = (n: TplNode) =>
  n.props?.find((p) => p.type === 6 && p.name === 'class')?.value?.content ??
  '';
const inline = (n: TplNode) =>
  n.type !== 1 ||
  (INLINE.has(n.tag ?? '') &&
    !/(^|\s)(block|flex|inline-flex|grid|w-full)(\s|$)/.test(classOf(n)));
const flexBox = (n: TplNode) =>
  n.type === 1 &&
  (FLEX_ROOT.has(n.tag ?? '') ||
    /(^|\s)(flex|inline-flex|grid)(\s|$)/.test(classOf(n)));
function edge(n: TplNode, side: 'start' | 'end'): 'text' | 'space' | 'none' {
  if (n.type === 2) {
    const text = String(n.content ?? '');
    if (!text) return 'none';
    return /\s/.test(side === 'start' ? text[0] : text[text.length - 1])
      ? 'space'
      : 'text';
  }
  if (n.type === 5) {
    const expr = (n.content as { content?: string })?.content ?? '';
    return /^\s*(['"`])\s+\1\s*$/.test(expr) ? 'space' : 'text';
  }
  if (n.type === 1) {
    if (NO_TEXT.has(n.tag ?? '')) return 'none';
    const kids = (n.children ?? []).filter((k) => k.type !== 3);
    if (!kids.length) return 'none';
    return edge(side === 'start' ? kids[0] : kids[kids.length - 1], side);
  }
  return 'none';
}
/** Inline neighbours whose text would be read as one word: "line: a | b". */
function gluedText(template: string): string[] {
  const out: string[] = [];
  const visit = (n: TplNode) => {
    const kids = (n.children ?? []).filter((k) => k.type !== 3);
    for (let i = 0; i + 1 < kids.length; i++) {
      const [a, b] = [kids[i], kids[i + 1]];
      if (a.type !== 1 && b.type !== 1) continue;
      if (b.props?.some((p) => p.type === 7 && /^else/.test(p.name))) continue;
      if (flexBox(n) || !inline(a) || !inline(b)) continue;
      // Issue 120 L36: closing punctuation in a static text right after an
      // element is read with it ("CN-1," as in running text), when a space
      // or the text's end follows it; a word, an opening bracket, text
      // before an element, and an interpolation still count.
      if (
        a.type === 1 &&
        b.type === 2 &&
        /^[,.;:)!?]+(\s|$)/.test(String(b.content ?? ''))
      )
        continue;
      if (edge(a, 'end') === 'text' && edge(b, 'start') === 'text')
        out.push(
          `${b.loc.start.line}: ${a.loc.source.slice(
            -30
          )} | ${b.loc.source.slice(0, 40)}`.replace(/\s+/g, ' ')
        );
    }
    kids.forEach(visit);
  };
  visit(
    parseTemplate(template, { whitespace: 'condense' }) as unknown as TplNode
  );
  return out;
}
const templateOf = (file: string) => {
  const text = fs.readFileSync(file, 'utf8');
  const start = text.indexOf('<template>');
  const end = text.lastIndexOf('</template>');
  return start < 0 ? '' : text.slice(start + '<template>'.length, end);
};

test('design: no two pieces of inline text run together for a screen reader', (t) => {
  const found: string[] = [];
  const vue = files(src).filter((f) => f.endsWith('.vue'));
  for (const f of vue)
    for (const g of gluedText(templateOf(f)))
      found.push(`${path.relative(ui, f)}:${g}`);
  t.deepEqual(
    found,
    [],
    `${vue.length} templates: every label is spaced by a real space`
  );

  // The r3 settles label (a margin only) is caught; the r4 one reads right.
  t.equal(
    gluedText(
      `<span class="block"><span class="mr-1">{{ t('settles.label') }}</span>
         <router-link :to="x">{{ ref.schemaName }}</router-link></span>`
    ).length,
    1,
    'a label spaced by a margin only, the next element on its own line: caught'
  );
  t.deepEqual(
    gluedText(
      `<span class="block"><span>{{ t('settles.label') }}</span
         >{{ ' ' }}<router-link :to="x">{{ ref.schemaName }}</router-link></span>`
    ),
    [],
    'with a real space: passes'
  );
  t.deepEqual(
    gluedText(
      `<li class="flex gap-2"><span>Settles</span>\n<a>PINV-1</a></li>`
    ),
    [],
    'flex items are separate already'
  );
  // Issue 120 L36: closing punctuation right after an element passes; a
  // word after it, or text right before it, is still caught.
  t.deepEqual(
    gluedText(`<p><a>x</a>, <a>y</a></p>`),
    [],
    'a comma right after a link, a space before the next: passes'
  );
  t.deepEqual(
    [gluedText(`<p><a>x</a>.</p>`), gluedText(`<p><a>x</a>)</p>`)],
    [[], []],
    'a full stop or a closing bracket right after a link: passes'
  );
  t.equal(
    gluedText(`<p><a>x</a>word</p>`).length,
    1,
    'a word right after a link: caught'
  );
  // Issue 120 L36 tightened: the punctuation passes only when a space or
  // the text's end follows it.
  t.deepEqual(
    [
      gluedText(`<p><a>x</a>(y</p>`).length,
      gluedText(`<p><a>x</a>(<b>y</b>)</p>`).length,
    ],
    [1, 2],
    'an opening bracket right after a link, before a word or as the whole text before another element: caught'
  );
  t.equal(
    gluedText(`<p><a>x</a>,y</p>`).length,
    1,
    'a comma with no space after it, right after a link: caught'
  );
  t.deepEqual(
    [';', ':', '!', '?'].map((c) => gluedText(`<p><a>x</a>${c} y</p>`)),
    [[], [], [], []],
    '“;”, “:”, “!” or “?” then a space, right after a link: passes'
  );
  t.deepEqual(
    [gluedText(`<p><a>x</a>), <b>y</b></p>`), gluedText(`<p><a>x</a>?! y</p>`)],
    [[], []],
    'repeated punctuation then a space (“), ”, “?! ”), right after a link: passes'
  );
  t.deepEqual(
    gluedText(
      `<p><span class="inline-block"><router-link :to="x">{{ n }}</router-link
        >,</span
      >{{ ' ' }}<span class="inline-block">{{ m }}</span></p>`
    ),
    [],
    'a comma as its box’s whole text after a link (the reversed list’s note), the space outside the box: passes'
  );
  t.equal(
    gluedText(`<p>(<a>x</a></p>`).length,
    1,
    'an opening bracket right before a link: caught'
  );
  t.equal(
    gluedText(`<p><a>x</a>{{ ',' }}</p>`).length,
    1,
    'an interpolation right after a link, even a comma: caught as before'
  );
  const content = templateOf(
    path.join(src, 'components', 'DocumentContent.vue')
  );
  t.ok(
    /t\('settles\.label'\) \}\}<\/span\s*>\{\{\s*' '\s*\}\}<router-link/.test(
      content
    ),
    'the line reference reads "Settles PurchaseInvoice PINV-…" (a real space before the link)'
  );
  t.end();
});

test('design: the font is bundled, licensed, and nothing is fetched', (t) => {
  const fonts = path.join(src, 'assets', 'fonts');
  t.ok(fs.existsSync(path.join(fonts, 'PlusJakartaSans.ttf')), 'font file');
  const ofl = fs.readFileSync(path.join(fonts, 'OFL.txt'), 'utf8');
  t.ok(/SIL OPEN FONT LICENSE Version 1\.1/.test(ofl), 'OFL 1.1 beside it');
  t.ok(/Plus Jakarta Sans Project Authors/.test(ofl), 'with its copyright');
  const remote: string[] = [];
  for (const f of [
    ...files(src),
    ...galleryFiles(),
    path.join(ui, 'index.html'),
    path.join(gallery, 'index.html'),
  ]) {
    const text = fs.readFileSync(f, 'utf8');
    for (const m of text.matchAll(
      /url\(\s*['"]?(?:https?:)?\/\/|@import\s+(?:url\()?['"]?(?:https?:)?\/\/|<link[^>]+href=["']https?:/g
    ))
      remote.push(`${path.relative(ui, f)}: ${m[0]}`);
  }
  t.deepEqual(remote, [], 'no font, stylesheet or image from the network');
  t.end();
});

test('design: the theme choice is a preference only', (t) => {
  const attrs = new Map<string, string>();
  const store = new Map<string, string>();
  const env = {
    root: {
      setAttribute: (n: string, v: string) => void attrs.set(n, v),
      removeAttribute: (n: string) => void attrs.delete(n),
    },
    storage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    },
  };
  t.equal(storedTheme(env), 'system', 'nothing stored: like the device');
  applyTheme('dark', env);
  t.equal(attrs.get('data-theme'), 'dark', 'dark shown');
  t.deepEqual([...store.entries()], [[THEME_KEY, 'dark']], 'one key, "dark"');
  t.equal(storedTheme(env), 'dark', 'read back');
  applyTheme('light', env);
  t.deepEqual([...store.entries()], [[THEME_KEY, 'light']], 'now "light"');
  applyTheme('system', env);
  t.notOk(
    attrs.has('data-theme'),
    'system: no attribute, CSS follows the device'
  );
  t.equal(store.size, 0, 'system: nothing stored');
  store.set(THEME_KEY, 'eyJ0b2tlbiI6Ii4uLiJ9');
  t.equal(storedTheme(env), 'system', 'anything else stored is ignored');
  const blocked = {
    root: env.root,
    storage: {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
      removeItem: () => {
        throw new Error('blocked');
      },
    },
  };
  t.equal(storedTheme(blocked), 'system', 'blocked storage: like the device');
  applyTheme('dark', blocked);
  t.equal(attrs.get('data-theme'), 'dark', 'blocked storage: still shown');

  // The only localStorage use in the UI is this key, the language and
  // (#71, ui r94) whether the sidebar is hidden (lib/sidebar.ts), and
  // (#76, task 76) the last sign-in name used on this device
  // (lib/signinName.ts; never the key, testOwnerPages76), and (#97, task
  // 97) whether the till's owner line was seen (lib/ownerRunSeen.ts: a flag
  // per company, testTillSelling97), and (issue 168, task cur2) whether
  // this person dismissed Home's note on a currency no longer in use
  // (lib/withdrawnCurrency.ts: a flag per company, person and code), and
  // (issue 247, task st247) whether this device stores at all
  // (lib/deviceSettings.ts: one throwaway key, written and removed), and
  // (issue 360) which passkey signed here last (lib/device.ts: its PK-… name),
  // and (issue 394) what this device saw of the passkeys and the approval rules
  // (lib/deviceMemory.ts: hashes, ids, names; never a key, testDeviceMemory394),
  // and up to when the owner read that keys were shown at a web address
  // (lib/keysShownSeen.ts: a time, testKeyReleaseUi).
  const uses: string[] = [];
  for (const f of files(src))
    if (/localStorage/.test(fs.readFileSync(f, 'utf8')))
      uses.push(path.relative(src, f));
  t.deepEqual(
    uses.sort(),
    [
      'lib/device.ts',
      'lib/deviceMemory.ts',
      'lib/deviceSettings.ts',
      'lib/keysShownSeen.ts',
      'lib/ownerRunSeen.ts',
      'lib/session.ts',
      'lib/sidebar.ts',
      'lib/signinName.ts',
      'lib/theme.ts',
      'lib/withdrawnCurrency.ts',
    ],
    'localStorage only in session.ts (language), theme.ts, sidebar.ts (Hide), signinName.ts (#76: the last sign-in name), ownerRunSeen.ts (#97: the owner line seen) and deviceMemory.ts (issue 394: what this device saw)'
  );
  t.end();
});

test('design #77 (the Human, 12-13): the theme switch is three icons, each a named radio button, and every switch in the page shows the same choice', async (t) => {
  const applied: string[] = [];
  const sharedTheme = ref<string | null>(null);
  const comp = loadSfc(path.join(src, 'components', 'ThemeSwitch.vue'), {
    // Issue 247: the choice is lib/theme's (shared with Settings' This
    // device): read from storage once, then one value for every switch.
    '../lib/theme': {
      THEMES: ['system', 'light', 'dark'],
      themeChoice: sharedTheme,
      currentTheme: () => {
        if (sharedTheme.value === null) sharedTheme.value = 'dark';
        return sharedTheme.value;
      },
      pickTheme: (c: string) => {
        sharedTheme.value = c;
        applied.push(c);
        return true;
      },
    },
    '../lib/session': { t: (k: string) => `[${k}]` },
  });
  // The sidebar's and the panel's account menus are both in the page.
  const a = mountSfc(comp, {});
  const b = mountSfc(comp, {});
  const options = (m: ReturnType<typeof mountSfc>) =>
    ['system', 'light', 'dark'].map((c) => {
      const label = m.byTest(`theme-${c}`) as TestNode;
      const input = allNodes(label).find((n) => n.tag === 'input') as TestNode;
      const icon = allNodes(label).find((n) => n.tag === 'svg') as TestNode;
      return { c, label, input, icon };
    });
  const seen = (m: ReturnType<typeof mountSfc>) =>
    options(m).map(({ c, label, input, icon }) => [
      c,
      label.props.title,
      textOf(label).trim(),
      input.props.type,
      input.props.value,
      Boolean(input.props.checked),
      icon.props['data-icon'],
      icon.props['aria-hidden'],
    ]);
  const group = a.byTest('theme') as TestNode;
  t.deepEqual(
    [
      group.tag,
      textOf(allNodes(group).find((n) => n.tag === 'legend') as TestNode),
      seen(a),
    ],
    [
      'fieldset',
      '[app.theme]',
      [
        [
          'system',
          '[app.theme.system]',
          '[app.theme.system]',
          'radio',
          'system',
          false,
          'monitor',
          'true',
        ],
        [
          'light',
          '[app.theme.light]',
          '[app.theme.light]',
          'radio',
          'light',
          false,
          'sun',
          'true',
        ],
        [
          'dark',
          '[app.theme.dark]',
          '[app.theme.dark]',
          'radio',
          'dark',
          true,
          'moon',
          'true',
        ],
      ],
    ],
    'a group named Theme (its legend); a monitor, a sun and a moon, each a radio button whose name (read out, and its tooltip) is its choice, the icon hidden from screen readers; the stored choice (dark) is checked'
  );
  const names = (m: ReturnType<typeof mountSfc>) =>
    new Set(options(m).map((o) => o.input.props.name));
  t.ok(
    names(a).size === 1 &&
      names(b).size === 1 &&
      [...names(a)][0] !== [...names(b)][0],
    'each switch has its own radio name, so the two in the page are two groups (the arrow keys stay in one)'
  );
  (options(a)[1].input.props.onChange as () => void)();
  await settle();
  t.deepEqual(
    [
      applied,
      options(a).map((o) => Boolean(o.input.props.checked)),
      options(b).map((o) => Boolean(o.input.props.checked)),
    ],
    [['light'], [false, true, false], [false, true, false]],
    'choosing the sun shows and keeps light (lib/theme applyTheme), and the other switch in the page shows light too'
  );
  a.unmount();
  b.unmount();
  t.end();
});

test('design #77 (the Human, 12-13): Menu and Hide menu each start with their icon, before the word', (t) => {
  type Node = {
    type: number;
    tag?: string;
    props?: { type: number; name: string; value?: { content: string } }[];
    children?: Node[];
  };
  const firstChildOf = (file: string, dataTest: string) => {
    let found: Node | undefined;
    const visit = (n: Node) => {
      if (
        n.props?.some(
          (p) =>
            p.type === 6 &&
            p.name === 'data-test' &&
            p.value?.content === dataTest
        )
      )
        found = n;
      (n.children ?? []).forEach(visit);
    };
    visit(
      parseTemplate(templateOf(file), {
        whitespace: 'condense',
      }) as unknown as Node
    );
    const first = (found?.children ?? []).find((k) => k.type !== 3);
    return first?.type === 1
      ? `${first.tag} ${
          first.props?.find((p) => p.name === 'name')?.value?.content ?? ''
        }`
      : String(first?.type);
  };
  t.deepEqual(
    [
      firstChildOf(path.join(src, 'components', 'AppShell.vue'), 'menu-button'),
      firstChildOf(
        path.join(src, 'components', 'ShellNav.vue'),
        'sidebar-hide'
      ),
    ],
    ['Icon list', 'Icon sidebar-simple'],
    "Menu shows the menu's three lines (list) and Hide menu a sidebar (sidebar-simple), each before its word (docs/design.md, Icons)"
  );
  t.end();
});

test('design #77 (the Human, 12-13): scrollbars are thin everywhere; what scrolls down hides its own until needed, and a table that scrolls sideways keeps it', (t) => {
  const styles = fs.readFileSync(path.join(src, 'styles.css'), 'utf8');
  const rule = (selector: string) => {
    const at = styles.indexOf(`\n${selector} {`);
    if (at < 0) return null;
    const open = styles.indexOf('{', at);
    return styles
      .slice(open + 1, styles.indexOf('}', open))
      .replace(/\s+/g, ' ')
      .trim();
  };
  const thumb = 'scrollbar-color: var(--color-scrollbar) transparent;';
  const hidden = 'scrollbar-color: transparent transparent;';
  t.deepEqual(
    [
      rule(':where(*)'),
      rule(':root'),
      rule(':root[data-scrolling]'),
      rule('body,\n.scroll-reveal :where(*)'),
      rule('.scroll-reveal'),
      rule(
        '.scroll-reveal:hover,\n.scroll-reveal:focus-within,\n.scroll-reveal[data-scrolling]'
      ),
    ],
    ['scrollbar-width: thin;', hidden, thumb, thumb, hidden, thumb],
    'every element thin; the page (the root) hidden until it scrolls; everything in the page shows a faint thumb (--color-scrollbar) on no track, so a table that scrolls sideways says so; scroll-reveal hides it, keeping its space, until the pointer is over it, focus is in it or it scrolls'
  );

  // Every box that scrolls down is scroll-reveal; nothing else is.
  type Node = {
    type: number;
    props?: { type: number; name: string; value?: { content: string } }[];
    children?: Node[];
  };
  const revealed: string[] = [];
  const missing: string[] = [];
  for (const f of files(src).filter((x) => x.endsWith('.vue'))) {
    const text = fs.readFileSync(f, 'utf8');
    const rel = path.relative(ui, f);
    const classLists: string[][] = [];
    const visit = (n: Node) => {
      const attr = (name: string) =>
        n.props?.find((p) => p.type === 6 && p.name === name)?.value?.content;
      const classes = (attr('class') ?? '').split(/\s+/).filter(Boolean);
      classLists.push(classes);
      if (classes.includes('scroll-reveal'))
        revealed.push(
          `${rel}:${
            attr('data-test') ??
            attr('id') ??
            classes.find((c) => c !== 'scroll-reveal')
          }`
        );
      if (
        classes.some((c) => /^overflow-(y-)?(auto|scroll)$/.test(c)) &&
        !classes.includes('scroll-reveal')
      )
        missing.push(`${rel}: <… class="${classes.join(' ')}">`);
      (n.children ?? []).forEach(visit);
    };
    visit(
      parseTemplate(templateOf(f), {
        whitespace: 'condense',
      }) as unknown as Node
    );
    const style = text.slice(text.indexOf('<style'));
    for (const m of style.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      if (!/overflow(-y)?:\s*(auto|scroll)/.test(m[2])) continue;
      const cls = [...m[1].matchAll(/\.([\w-]+)/g)].pop()?.[1];
      if (
        !cls ||
        !classLists.some((c) => c.includes(cls) && c.includes('scroll-reveal'))
      )
        missing.push(`${rel}: .${cls ?? m[1].trim()} scrolls down`);
    }
  }
  t.deepEqual(
    missing,
    [],
    'every box that scrolls down (overflow-y auto or scroll, in its class or its CSS) has scroll-reveal'
  );
  t.deepEqual(
    revealed.sort(),
    [
      'src/components/AppShell.vue:sidebar',
      // issue 241 (task vn10): a lender's covenant account boxes.
      'src/components/CovenantsRow.vue:covenants-box',
      // issue 205 (task vn10): the statutory forms' interest accounts.
      'src/components/LoanInterestAccounts.vue:max-h-48',
      'src/components/MenuDrawer.vue:app-menu',
      // issue 268 (task pt1): the payments that could be what was sent.
      'src/components/MoneyLater.vue:max-h-60',
      // issue 317 (task rf1): the refunds to check above a batch's decision.
      'src/components/RefundCheckAbove.vue:refund-above-list',
      'src/components/ReviewLayout.vue:review-aside',
      // issue 120 (task cs1): Settings' Form C-S account lists, one box each.
      'src/components/SgCitListsRow.vue:sg-cit-box',
      // issue 268 (task pt1): what of a batch is stopped, one box each.
      'src/components/WithdrawPanel.vue:max-h-60',
      'src/components/till/ScanField.vue:till-results',
      'src/components/ui/Dialog.vue:ui-dialog-body',
      'src/pages/CitReturn.vue:max-h-48',
      'src/pages/CitReturn.vue:max-h-64',
    ],
    "scroll-reveal: the sidebar, the Menu panel, a document's side panel, a dialog's body, the CIT return's two lists in a box, the statutory forms' interest accounts, Singapore's Form C-S lists in Settings, a lender's covenant accounts, the refunds to check above a decision, what of a batch is stopped, the payments that could be what was sent and the till's search results"
  );

  const hiding: string[] = [];
  for (const f of files(src)) {
    const text = fs.readFileSync(f, 'utf8');
    for (const m of text.matchAll(
      /scrollbar-width:\s*none|::-webkit-scrollbar|scrollbar-color:\s*transparent/g
    ))
      hiding.push(`${path.relative(ui, f)}: ${m[0]}`);
  }
  t.deepEqual(
    hiding,
    [
      'src/styles.css: scrollbar-color: transparent',
      'src/styles.css: scrollbar-color: transparent',
    ],
    'nothing else hides or restyles a scrollbar: the two transparent thumbs are the page at rest and scroll-reveal at rest'
  );

  for (const entry of ['src/main.ts', 'gallery/main.ts'])
    t.ok(
      /\bwatchScrolling\(\)/.test(
        fs.readFileSync(path.join(ui, entry), 'utf8')
      ),
      `${entry} starts lib/scrollReveal's watchScrolling, so what is hidden until needed shows while it scrolls`
    );
  t.end();
});

test('design #77: lib/scrollReveal marks the page or a scroll-reveal box while it scrolls, for a second after the last scroll', (t) => {
  const attrs = (o: { a: Map<string, string> }) => [...o.a.keys()];
  const el = (classes: string[] = []) => {
    const a = new Map<string, string>();
    return {
      a,
      classList: { contains: (c: string) => classes.includes(c) },
      setAttribute: (n: string, v: string) => void a.set(n, v),
      removeAttribute: (n: string) => void a.delete(n),
    };
  };
  const root = el();
  const body = el();
  const box = el(['scroll-reveal', 'ui-dialog-body']);
  const table = el(['overflow-x-auto']);
  let listener: ((e: { target: unknown }) => void) | null = null;
  let options: unknown = null;
  const doc = {
    documentElement: root,
    body,
    addEventListener: (
      _: 'scroll',
      fn: (e: { target: unknown }) => void,
      o: unknown
    ) => {
      listener = fn;
      options = o;
    },
    removeEventListener: () => {
      listener = null;
    },
  };
  let now = 0;
  let next = 1;
  const due = new Map<number, { at: number; fn: () => void }>();
  const timers = {
    setTimeout: (fn: () => void, ms: number) => {
      due.set(next, { at: now + ms, fn });
      return next++;
    },
    clearTimeout: (id: number) => void due.delete(id),
  };
  const tick = (ms: number) => {
    now += ms;
    for (const [id, d] of [...due])
      if (d.at <= now) {
        due.delete(id);
        d.fn();
      }
  };
  const stop = watchScrolling(doc, timers);
  const scroll = (target: unknown) => listener?.({ target });
  t.deepEqual(
    options,
    { capture: true, passive: true },
    'on capture (scroll events do not bubble), passive'
  );
  scroll(doc);
  scroll(box);
  scroll(table);
  t.deepEqual(
    [attrs(root), attrs(box), attrs(table)],
    [['data-scrolling'], ['data-scrolling'], []],
    "the page's scroll marks <html>; a scroll-reveal box is marked; a table that scrolls sideways is left alone (it keeps its scrollbar)"
  );
  tick(SHOW_MS - 100);
  scroll(doc);
  tick(500);
  t.deepEqual(
    [attrs(root), attrs(box)],
    [['data-scrolling'], []],
    'the box stops a second after its last scroll; the page, scrolled again, stays'
  );
  tick(SHOW_MS);
  t.deepEqual(attrs(root), [], 'the page stops a second after its last scroll');
  scroll(body);
  t.deepEqual(
    attrs(root),
    ['data-scrolling'],
    "a scroll on <body> is the page's"
  );
  stop();
  t.deepEqual(
    [attrs(root), due.size, listener],
    [[], 0, null],
    'stopping takes every mark off, clears the timers and stops listening'
  );
  t.end();
});

/* ------------------------------------------------------------------ */
/* #77: the Pacioli design gallery (ui/gallery/)                        */
/* ------------------------------------------------------------------ */

const components = path.join(src, 'components');
const entriesDir = path.join(gallery, 'entries');
const STATE_KINDS = [
  'default',
  'focus',
  'disabled',
  'loading',
  'error',
  'long',
] as const;

/**
 * Components from before the gallery (G1), each due with the increment
 * that next works on it (lead r97: G2's shell entries fold into A1). The
 * list only shrinks: a new component lands with its entry (docs/design.md,
 * Gallery), and one that gets its entry leaves this list in that change.
 */
const PENDING: Record<string, string> = {
  'PdfPrint.vue': "can't be drawn in the gallery: pdf.js holds a fetch",
  'PdfFrame.vue': "can't be drawn in the gallery: pdf.js holds a fetch",
  // G3 S10c: the gallery answers server calls (sampleApi); these three
  // still can't be drawn there.
  'till/ReceiptPrint.vue':
    "can't be drawn in the gallery: its receipt link is an /api/ address (check.cjs), and it prints through PdfPrint",
};

/**
 * #77 G2 (task 77): the shell (part 2), the general patterns (part 3) and
 * the till (part 7). Their entries show every state kind or say why not,
 * as the base components' do.
 */
const G2_GROUP = /\bgroup:\s*'(Shell|Patterns|Till)'/;
const G2_COMPONENTS = [
  'AppShell.vue',
  'ShellNav.vue',
  'NavBar.vue',
  'MenuDrawer.vue',
  'AccountMenu.vue',
  'ThemeSwitch.vue',
  'StatusBadge.vue',
  'till/PayFields.vue',
  'till/PayBar.vue',
  'till/CountTable.vue',
  'till/SalesList.vue',
  'till/TillReceipt.vue',
  'till/CashierMark.vue',
  'till/OwnerRunLine.vue',
  'till/NotRecorded.vue',
];
/**
 * The patterns (ui/gallery/entries/patterns/): not one component but the
 * app's shared classes and helpers; `source` is their file under ui/src.
 */
const G2_PATTERNS = [
  'money-dates',
  'badges',
  'agent-note-facts',
  'notices',
  'data-table',
  'states',
];
/**
 * The states Product/UX asked for (G2 plan input) and the roles the brief
 * names, by entry file: each a regression picture.
 */
const G2_STATES: Record<string, string[]> = {
  'AppShell.ts': [
    'owner',
    'sidebar-hidden',
    'menu-open',
    'cashier',
    'viewer',
    'named-approver',
    'pl',
    'new-build',
    'zone-loading',
    'widths',
  ],
  'StatusBadge.ts': ['every-status', 'pl-long'],
  'till/CountTable.ts': ['vnd-large', 'by-total', 'no-notes'],
  'till/PayFields.ts': ['focus', 'disabled', 'change', 'short', 'loading'],
  // #97 at the rebase (task 77 v2): the selling half as master has it.
  'till/PayBar.ts': ['due', 'why', 'done', 'error'],
  'till/OwnerRunLine.ts': ['focus', 'named-approver'],
  'patterns/money-dates.ts': ['usd', 'vnd', 'minus-total', 'company-zone'],
  'patterns/data-table.ts': ['cards', 'group-total', 'statement-scroll'],
  'patterns/states.ts': ['loading', 'error', 'empty'],
};

/** Each entry file's own facts, read from its text. */
function entryFacts(text: string) {
  const na = /notApplicable:\s*\{([\s\S]*?)\n\s*\},?/.exec(text)?.[1] ?? '';
  return {
    source: /\bsource:\s*'([^']+)'/.exec(text)?.[1] ?? null,
    imports: [...text.matchAll(/from\s+'([^']+)'/g)].map((m) => m[1]),
    kinds: new Set([...text.matchAll(/\bkind:\s*'(\w+)'/g)].map((m) => m[1])),
    notApplicable: new Set(
      [...na.matchAll(/^\s*(\w+):\s*['`]/gm)].map((m) => m[1])
    ),
  };
}

/** What an entry still lacks, in words a contributor can act on. */
function entryProblems(
  rel: string,
  text: string,
  base = rel.startsWith('ui/') || G2_GROUP.test(text)
): string[] {
  const f = entryFacts(text);
  const out: string[] = [];
  const where = `ui/gallery/entries/${rel.replace(/\.vue$/, '.ts')}`;
  if (f.source !== rel) out.push(`${where}: source should be '${rel}'`);
  if (!f.imports.some((i) => i.endsWith(`/src/components/${rel}`)))
    out.push(`${where}: doesn't import ui/src/components/${rel}`);
  if (base)
    for (const k of STATE_KINDS)
      if (!f.kinds.has(k) && !f.notApplicable.has(k))
        out.push(
          `${where}: no '${k}' state; add one (kind: '${k}') or say why in notApplicable.${k}`
        );
  return out;
}

/**
 * G3 S10a: a Screen's import (ui/gallery/screens/X.vue) that isn't in its
 * set, if any. A Screen is made of real parts: Vue and its router, real
 * components that have a gallery entry, lib helpers, sample data, and a
 * proposed component through its own file (one with an entry). Never an
 * app page, a component without an entry, or a proposed component's
 * insides. (What calls the server is refused apart: networkChain.)
 */
function outsideClosedSet(
  imports: string[],
  withEntry: Set<string>,
  proposed: Set<string> = new Set()
): string[] {
  return imports.filter((i) => {
    if (i === 'vue' || i === 'vue-router') return false;
    if (/^\.\.\/(sample\/[\w-]+|demo|types)$/.test(i)) return false;
    if (/^\.\.\/\.\.\/src\/lib\/[\w-]+$/.test(i)) return false;
    const p = /^\.\.\/proposed\/([\w-]+\.vue)$/.exec(i)?.[1];
    if (p) return !proposed.has(p);
    const c = /^\.\.\/\.\.\/src\/components\/(.+\.vue)$/.exec(i)?.[1];
    return !(c && withEntry.has(c));
  });
}

/**
 * G3 S10a: a proposed component's import (ui/gallery/proposed/X.vue)
 * outside its set: Vue and the base components (ui/src/components/ui, and
 * their types), nothing else, so it is made of base parts and tokens.
 */
const outsideProposedSet = (imports: string[]) =>
  imports.filter(
    (i) =>
      i !== 'vue' &&
      !/^\.\.\/\.\.\/src\/components\/ui\/[\w-]+(\.vue)?$/.test(i)
  );

/**
 * A call to the server, in source: a fetch or other request, or an
 * Authorization header (check.cjs refuses the same in the build, and an
 * /api/ address too, which a path pattern in source may name harmlessly).
 */
const NETWORK =
  /\bfetch\s*\(|\bBearer\s|\bnew\s+(?:XMLHttpRequest|WebSocket|EventSource)\b|\bsendBeacon\s*\(/;
/** A file's text without its comments (a comment may name /api/…). */
const uncommented = (text: string) =>
  text
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:'"`\\])\/\/[^\n]*/g, '$1');
/** The file an import names (a .vue, or a module without its .ts). */
function resolveImport(from: string, spec: string): string | null {
  const base = path.resolve(path.dirname(from), spec);
  for (const f of [base, `${base}.ts`, path.join(base, 'index.ts')])
    if (fs.existsSync(f) && fs.statSync(f).isFile()) return f;
  return null;
}
/**
 * G3 S10a follow-up: every module a file's code loads, by the name it
 * gives: `import … from`, a bare `import '…'` (run for its effects),
 * `export … from` (a re-export loads the module too) and a dynamic
 * `import('…')` named by a literal. A type-only import or export loads
 * nothing (TypeScript erases it), so it isn't one; nor is a dynamic import
 * whose name is worked out when it runs.
 */
function moduleSpecs(text: string): string[] {
  const forms = [
    /^\s*import\s+(?!type\b)[^;'"`]*?\bfrom\s*(['"])([^'"]+)\1/gm,
    /^\s*import\s*(['"])([^'"]+)\1/gm,
    /^\s*export\s+(?!type\b)[^;'"`]*?\bfrom\s*(['"])([^'"]+)\1/gm,
    /\bimport\s*\(\s*(['"`])([^'"`$]+)\1\s*\)/g,
  ];
  return forms.flatMap((re) => [...text.matchAll(re)].map((m) => m[2]));
}
/**
 * G3 S10a: a server call within two steps of `file`: the file itself, a
 * module it loads (moduleSpecs: every form), or one that module loads (the
 * API client and what wraps it, lib/useApi), as the chain of files; else
 * null. Deeper links are other modules' own (the shell's menu reaches
 * lib/api through lib/nav, for functions the build leaves out); check.cjs
 * on the build (testGallery) refuses whatever reaches the bundle.
 *
 * G3 S10c: `vetted` files aren't followed: a real component with its own
 * gallery entry. Its server calls go through lib/useApi, which the
 * gallery's build answers from sample data (ui/gallery/sampleApi.ts), and
 * check.cjs on the build refuses anything else it would bring.
 */
function networkChain(
  file: string,
  steps = 2,
  vetted: ReadonlySet<string> = new Set()
): string[] | null {
  const text = uncommented(fs.readFileSync(file, 'utf8'));
  if (NETWORK.test(text)) return [file];
  if (steps === 0) return null;
  for (const spec of moduleSpecs(text).filter((x) => x.startsWith('.'))) {
    const next = resolveImport(file, spec);
    if (next && vetted.has(next)) continue;
    const chain = next && networkChain(next, steps - 1, vetted);
    if (chain) return [file, ...chain];
  }
  return null;
}

test('design #77: every component has a gallery entry with its states; a new one without fails with what to add', (t) => {
  const vue = files(components)
    .filter((f) => f.endsWith('.vue'))
    .map((f) => path.relative(components, f).split(path.sep).join('/'));
  const entryOf = (rel: string) =>
    path.join(entriesDir, rel.replace(/\.vue$/, '.ts'));
  const withEntry = vue.filter((rel) => fs.existsSync(entryOf(rel)));
  const missing = vue
    .filter((rel) => !withEntry.includes(rel) && !(rel in PENDING))
    .map(
      (rel) =>
        `ui/src/components/${rel} has no gallery entry: add ui/gallery/entries/${rel.replace(
          /\.vue$/,
          '.ts'
        )} with its states and sample data, in the same change (docs/design.md, Gallery)`
    );
  t.deepEqual(
    missing,
    [],
    `${vue.length} components: each has an entry or is listed as due`
  );
  t.deepEqual(
    Object.keys(PENDING).filter(
      (rel) => !vue.includes(rel) || withEntry.includes(rel)
    ),
    [],
    'the due list names only components that exist and still have no entry (drop a name once its entry lands)'
  );
  const base = vue.filter((rel) => rel.startsWith('ui/'));
  t.deepEqual(
    base.filter((rel) => !withEntry.includes(rel)),
    [],
    `the ${base.length} base components (ui/src/components/ui) all have entries`
  );
  // Every entry file documents a component that exists.
  const entryFiles = files(entriesDir)
    .filter((f) => f.endsWith('.ts'))
    .map((f) => path.relative(entriesDir, f).split(path.sep).join('/'));
  t.deepEqual(
    entryFiles.filter(
      (e) =>
        !e.startsWith('patterns/') &&
        // G3 S10a: a Screen's or a proposed component's entry is named
        // after its file in ui/gallery/screens/ or ui/gallery/proposed/.
        !(
          /^(screens|proposed)\//.test(e) &&
          fs.existsSync(path.join(gallery, e.replace(/\.ts$/, '.vue')))
        ) &&
        !vue.includes(e.replace(/\.ts$/, '.vue'))
    ),
    [],
    'each entry file is named after its component (patterns/ aside; screens/ and proposed/ after their file in ui/gallery)'
  );
  const problems = withEntry.flatMap((rel) =>
    entryProblems(rel, fs.readFileSync(entryOf(rel), 'utf8'))
  );
  t.deepEqual(
    problems,
    [],
    'each entry names and imports its component; each base entry shows default, focus, disabled, loading, error and long text, or says why not'
  );

  // The check catches what it is for.
  t.deepEqual(
    entryProblems(
      'ui/Button.vue',
      `import Button from '../../../src/components/ui/Button.vue';
       defineEntry({ source: 'ui/Button.vue', states: [
         { kind: 'default' }, { kind: 'focus' }, { kind: 'disabled' },
         { kind: 'loading' }, { kind: 'long' } ],
         notApplicable: {
           focus: 'x',
         },
       })`
    ),
    [
      "ui/gallery/entries/ui/Button.ts: no 'error' state; add one (kind: 'error') or say why in notApplicable.error",
    ],
    'a missing state is named, with what to add'
  );
  t.equal(
    entryProblems('ui/Card.vue', `source: 'ui/Badge.vue'`).length,
    2 + STATE_KINDS.length,
    'a wrong source, a missing import and no states: each caught'
  );

  // #77 G2: the shell, the patterns and the till.
  t.deepEqual(
    G2_COMPONENTS.filter((rel) => !withEntry.includes(rel)),
    [],
    `G2: the ${G2_COMPONENTS.length} shell and till components have entries`
  );
  const patternFiles = G2_PATTERNS.map((p) =>
    path.join(entriesDir, 'patterns', `${p}.ts`)
  );
  t.deepEqual(
    patternFiles
      .filter((f) => !fs.existsSync(f))
      .map((f) => path.relative(ui, f)),
    [],
    `G2: the ${G2_PATTERNS.length} patterns have entries`
  );
  const patternProblems = patternFiles
    .filter((f) => fs.existsSync(f))
    .flatMap((f) => {
      const text = fs.readFileSync(f, 'utf8');
      const where = path.relative(ui, f);
      const facts = entryFacts(text);
      const out: string[] = [];
      if (!/\bgroup:\s*'Patterns'/.test(text))
        out.push(`${where}: group should be 'Patterns'`);
      if (!facts.source || !fs.existsSync(path.join(src, facts.source)))
        out.push(
          `${where}: source '${facts.source}' is not a file under ui/src`
        );
      for (const k of STATE_KINDS)
        if (!facts.kinds.has(k) && !facts.notApplicable.has(k))
          out.push(
            `${where}: no '${k}' state; add one (kind: '${k}') or say why in notApplicable.${k}`
          );
      return out;
    });
  t.deepEqual(
    patternProblems,
    [],
    'each pattern names its real file under ui/src and shows every state kind, or says why not'
  );
  const stateIds = (text: string) =>
    new Set([...text.matchAll(/\bid:\s*'([a-z0-9-]+)'/g)].map((m) => m[1]));
  t.deepEqual(
    Object.entries(G2_STATES).flatMap(([rel, ids]) => {
      const f = path.join(entriesDir, rel);
      const have = fs.existsSync(f)
        ? stateIds(fs.readFileSync(f, 'utf8'))
        : new Set<string>();
      return ids
        .filter((id) => !have.has(id))
        .map((id) => `ui/gallery/entries/${rel}: no '${id}' state`);
    }),
    [],
    "the states Product/UX asked for: each role's shell, pl at the bar and the badges, USD and VND, the true minus in a total row, a company zone, the count by note in VND"
  );
  t.end();
});

test('design #77 G2: the gallery’s routes are the app’s, by path and name (ui/gallery/routes.ts and ui/src/router.ts)', (t) => {
  const pairs = (text: string) =>
    [...text.matchAll(/path:\s*'([^']+)',\s*name:\s*'([^']+)'/g)].map(
      (m) => `${m[1]} ${m[2]}`
    );
  const app = pairs(fs.readFileSync(path.join(src, 'router.ts'), 'utf8'));
  const ours = [
    ...fs
      .readFileSync(path.join(gallery, 'routes.ts'), 'utf8')
      .matchAll(/\['([^']+)', '([^']+)'\]/g),
  ].map((m) => `${m[1]} ${m[2]}`);
  t.ok(app.length > 50, `${app.length} app routes read`);
  t.deepEqual(ours, app, 'the same routes, in the same order');
  t.end();
});

test('design #77, G3 S10a: Screens and proposed components keep to their sets and never call the server; sample data is pure data; the gallery stores nothing', (t) => {
  const rel = (f: string) =>
    path.relative(path.dirname(ui), f).split(path.sep).join('/');
  // Type-only imports count here too (the set is what a Screen may name);
  // a bare, dynamic or re-exported import as well (moduleSpecs).
  const importsOf = (f: string) => {
    const text = fs.readFileSync(f, 'utf8');
    return [
      ...new Set([
        ...[...text.matchAll(/from\s+'([^']+)'/g)].map((m) => m[1]),
        ...moduleSpecs(uncommented(text)),
      ]),
    ];
  };
  const withEntry = new Set(
    files(path.join(entriesDir))
      .filter((f) => f.endsWith('.ts'))
      .map((f) =>
        path
          .relative(entriesDir, f)
          .split(path.sep)
          .join('/')
          .replace(/\.ts$/, '.vue')
      )
  );
  const dirFiles = (d: string) =>
    fs.existsSync(path.join(gallery, d)) ? files(path.join(gallery, d)) : [];
  const screens = dirFiles('screens');
  const proposed = dirFiles('proposed');
  // The proposed components with an entry, by file name.
  const proposedOk = new Set(
    proposed
      .filter((f) => withEntry.has(`proposed/${path.basename(f)}`))
      .map((f) => path.basename(f))
  );

  // Where each lives: one .vue per Screen or proposed component, each with
  // its entry (entries/screens/X.ts, entries/proposed/X.ts) in its group,
  // naming its file and drawing it; a group's entries only there.
  const placed: string[] = [];
  for (const [dir, group, list] of [
    ['screens', 'Screens', screens],
    ['proposed', 'Proposed', proposed],
  ] as const) {
    for (const f of list) {
      const name = path.basename(f);
      if (path.dirname(f) !== path.join(gallery, dir) || !name.endsWith('.vue'))
        placed.push(`${rel(f)}: only ${dir}/<Name>.vue files live here`);
      else if (!withEntry.has(`${dir}/${name}`))
        placed.push(
          `${rel(f)}: no entry; add ui/gallery/entries/${dir}/${name.replace(
            /\.vue$/,
            '.ts'
          )}`
        );
    }
    for (const f of dirFiles(`entries/${dir}`)) {
      const text = fs.readFileSync(f, 'utf8');
      const name = path.basename(f).replace(/\.ts$/, '.vue');
      const facts = entryFacts(text);
      if (!new RegExp(`\\bgroup:\\s*'${group}'`).test(text))
        placed.push(`${rel(f)}: group should be '${group}'`);
      if (facts.source !== `${dir}/${name}`)
        placed.push(`${rel(f)}: source should be '${dir}/${name}'`);
      if (!facts.imports.includes(`../../${dir}/${name}`))
        placed.push(`${rel(f)}: doesn't import ui/gallery/${dir}/${name}`);
      for (const k of STATE_KINDS)
        if (!facts.kinds.has(k) && !facts.notApplicable.has(k))
          placed.push(
            `${rel(
              f
            )}: no '${k}' state; add one (kind: '${k}') or say why in notApplicable.${k}`
          );
    }
  }
  for (const f of files(entriesDir).filter((x) => x.endsWith('.ts'))) {
    const g = /\bgroup:\s*'(Screens|Proposed)'/.exec(
      fs.readFileSync(f, 'utf8')
    )?.[1];
    const want = g === 'Screens' ? 'screens' : 'proposed';
    if (g && path.dirname(f) !== path.join(entriesDir, want))
      placed.push(`${rel(f)}: a ${g} entry lives in entries/${want}/`);
  }
  // A proposed component never ships: nothing in ui/src imports the
  // gallery (when it is built for real, it moves to ui/src/components).
  for (const f of files(src))
    if (importsOf(f).some((i) => /(^|\/)gallery\//.test(i)))
      placed.push(`${rel(f)}: imports from ui/gallery`);
  t.deepEqual(
    placed,
    [],
    `${screens.length} Screens (ui/gallery/screens/) and ${proposed.length} proposed components (ui/gallery/proposed/): each with its entry in its group; nothing in ui/src imports the gallery`
  );

  // What each may import.
  const outside = [
    ...screens.flatMap((f) =>
      outsideClosedSet(importsOf(f), withEntry, proposedOk).map(
        (i) => `${rel(f)}: ${i}`
      )
    ),
    ...proposed.flatMap((f) =>
      outsideProposedSet(importsOf(f)).map((i) => `${rel(f)}: ${i}`)
    ),
  ];
  t.deepEqual(
    outside,
    [],
    'a Screen imports real components with an entry, lib helpers, sample data and proposed components (their own file only); a proposed component imports Vue and base components only'
  );
  // G3 S10c: real components with their own entry (their calls answered
  // in the gallery from sample data, the build checked by check.cjs).
  const drawn = new Set(
    [...withEntry]
      .filter((c) => !c.startsWith('screens/') && !c.startsWith('proposed/'))
      .map((c) => path.join(components, c))
  );
  // …and the gallery's own stand-in for lib/useApi, which answers from
  // sample data (testGallery checks it makes no request).
  drawn.add(path.join(gallery, 'sampleApi.ts'));
  const network = [
    ...screens,
    ...proposed,
    ...dirFiles('entries/screens'),
    ...dirFiles('entries/proposed'),
    path.join(gallery, 'screenShell.ts'),
  ].flatMap((f) => {
    const chain = networkChain(f, 2, drawn);
    return chain ? [chain.map(rel).join(' → ')] : [];
  });
  t.deepEqual(
    network,
    [],
    'no Screen, proposed component, their entries or the Screen shell calls the server, or imports what does or wraps it (the API client, lib/useApi); a real component with its own entry may (G3 S10c: the gallery answers it from sample data)'
  );

  // The checks catch what they are for.
  t.deepEqual(
    outsideClosedSet(
      [
        'vue',
        '../../src/components/ui/Button.vue',
        '../sample/decided',
        '../../src/lib/format',
        '../proposed/NeedsYou.vue',
        '../../src/pages/ApprovalList.vue',
        '../../src/components/DecidePanel.vue',
        '../proposed/icons',
        '../proposed/Other.vue',
      ],
      new Set(['ui/Button.vue']),
      new Set(['NeedsYou.vue'])
    ),
    [
      '../../src/pages/ApprovalList.vue',
      '../../src/components/DecidePanel.vue',
      '../proposed/icons',
      '../proposed/Other.vue',
    ],
    'a Screen’s set refuses an app page, a component without an entry, a proposed component’s insides and one without an entry'
  );
  t.deepEqual(
    outsideProposedSet([
      'vue',
      '../../src/components/ui/Card.vue',
      '../../src/components/ui/types',
      '../../src/components/StatusBadge.vue',
      '../../src/lib/session',
      './Other.vue',
    ]),
    [
      '../../src/components/StatusBadge.vue',
      '../../src/lib/session',
      './Other.vue',
    ],
    'a proposed component’s set refuses an app component, a lib helper and another proposed component'
  );
  t.deepEqual(
    [
      networkChain(path.join(src, 'lib/useApi.ts'))?.map(rel),
      networkChain(path.join(src, 'lib/paging.ts')),
    ],
    [['ui/src/lib/useApi.ts', 'ui/src/lib/api.ts'], null],
    'the network check follows imports to the API client, and passes a helper that calls nothing'
  );
  // G3 S10a follow-up: every form that loads a module, on made-up
  // sources; the type-only forms and a name worked out at run time load
  // nothing.
  t.deepEqual(
    [
      "import { a } from './x';",
      "import A, { b } from '../y.vue';",
      "import {\n  c,\n  d,\n} from './multi';",
      "import '../../src/lib/api';",
      'import "./dq";',
      "export * from './re';",
      "export { e } from './re2';",
      "const m = await import('./dyn');",
      'const n = import(`./tpl`);',
      "import type { T } from './t';",
      "export type { U } from './u';",
      'const o = import(`./${name}`);',
    ].map(moduleSpecs),
    [
      ['./x'],
      ['../y.vue'],
      ['./multi'],
      ['../../src/lib/api'],
      ['./dq'],
      ['./re'],
      ['./re2'],
      ['./dyn'],
      ['./tpl'],
      [],
      [],
      [],
    ],
    'a module is loaded by import … from, a bare import, export … from and a dynamic import of a literal name; not by a type-only import or export'
  );
  // And the check follows each of them to a made-up client that calls the
  // server, in a folder of its own.
  const made = fs.mkdtempSync(path.join(os.tmpdir(), 'design-network-'));
  try {
    fs.writeFileSync(
      path.join(made, 'client.ts'),
      "export const get = () => fetch('/x');\n"
    );
    fs.writeFileSync(
      path.join(made, 'wraps.ts'),
      "export * from './client';\n"
    );
    const forms: [string, string][] = [
      ['static', "import { get } from './client';\nget();\n"],
      ['bare', "import './client';\n"],
      ['reexport', "export { get } from './client';\n"],
      ['dynamic', "void import('./client');\n"],
      ['through a re-export', "import './wraps';\n"],
      ['type-only', "import type { get } from './client';\n"],
      ['commented', "// import './client';\n"],
    ];
    const chains = forms.map(([name, text]) => {
      const f = path.join(made, `${name.replace(/\W+/g, '-')}.ts`);
      fs.writeFileSync(f, text);
      return [name, networkChain(f)?.map((x) => path.basename(x)) ?? null];
    });
    t.deepEqual(
      chains,
      [
        ['static', ['static.ts', 'client.ts']],
        ['bare', ['bare.ts', 'client.ts']],
        ['reexport', ['reexport.ts', 'client.ts']],
        ['dynamic', ['dynamic.ts', 'client.ts']],
        [
          'through a re-export',
          ['through-a-re-export.ts', 'wraps.ts', 'client.ts'],
        ],
        ['type-only', null],
        ['commented', null],
      ],
      'the network check follows a static, bare, re-exported and dynamic import to the client (and a re-export in between); a type-only or commented-out import passes'
    );
    // G3 S10c: a vetted module (a real component with its own entry) isn't
    // followed; the API client wrapper imported by the Screen itself is.
    const direct = path.join(made, 'direct.ts');
    fs.writeFileSync(
      direct,
      `import { api } from '${path
        .relative(made, path.join(src, 'lib/useApi'))
        .split(path.sep)
        .join('/')}';\nvoid api;\n`
    );
    t.deepEqual(
      [
        networkChain(
          path.join(made, 'through-a-re-export.ts'),
          2,
          new Set([path.join(made, 'wraps.ts')])
        ),
        networkChain(direct, 2, drawn)?.map((x) => path.basename(x)),
      ],
      [null, ['direct.ts', 'useApi.ts', 'api.ts']],
      'a real component with its own entry isn’t followed (the gallery answers it); a Screen that imports lib/useApi itself is still refused'
    );
  } finally {
    fs.rmSync(made, { recursive: true, force: true });
  }

  // Sample data: only `import type` from outside sample/ (erased), so a
  // test can load it with no UI runtime (lead r97).
  const sampleDir = path.join(gallery, 'sample');
  const runtime = files(sampleDir).flatMap((f) =>
    [
      ...fs
        .readFileSync(f, 'utf8')
        .matchAll(/^import\s+(?!type\b)[^;]*?from\s+'([^']+)'/gm),
    ]
      .map((m) => m[1])
      .filter((i) => !i.startsWith('./'))
      .map((i) => `${path.relative(ui, f)}: ${i}`)
  );
  t.deepEqual(
    runtime,
    [],
    `${
      files(sampleDir).length
    } sample modules: no runtime import from outside sample/`
  );

  // The gallery keeps nothing: no storage, no cookie, no request.
  const keeps = galleryFiles().filter((f) =>
    /localStorage|sessionStorage|document\.cookie|indexedDB|\bfetch\s*\(/.test(
      fs.readFileSync(f, 'utf8')
    )
  );
  t.deepEqual(
    keeps.map((f) => path.relative(ui, f)),
    [],
    'no storage, cookie or fetch anywhere in ui/gallery'
  );
  t.end();
});

/**
 * Lead r114: the repository holds RealTimeX's design values only and never
 * names the outside reference they came from: not its name, nor its short
 * forms (with "the", or possessive), also across a wrapped comment line.
 * Written in pieces, so this file doesn't match itself.
 */
const GAP = String.raw`(?:\s|\*|//|#)+`;
const KIT_NAME = new RegExp(
  [
    String.raw`\bprototype${GAP}kit\b`,
    String.raw`\bthe${GAP}kit\b`,
    String.raw`\bkit['’]s\b`,
  ].join('|'),
  'i'
);

/** Every text file under a folder, the build output and modules aside. */
function textFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    if (e.isDirectory())
      return /^(node_modules|dist|\.git)$/.test(e.name) ? [] : textFiles(p);
    return /\.(vue|ts|mjs|cjs|js|css|md|html|json|ya?ml|svg)$/.test(e.name)
      ? [p]
      : [];
  });
}

test('design (lead r114, r117): no file in docs/, ui/ or plugin/ names the outside design reference', (t) => {
  const root = path.resolve(ui, '..');
  // r117: plugin/ too (the Marketplace listing and its icon's comment).
  const read = [path.join(root, 'docs'), ui, path.join(root, 'plugin')]
    .flatMap(textFiles)
    .map((f) => path.relative(root, f));
  const hits = read.filter((f) =>
    KIT_NAME.test(fs.readFileSync(path.join(root, f), 'utf8'))
  );
  t.deepEqual(hits, [], 'RealTimeX’s design, by its values only');
  t.deepEqual(
    ['plugin/LISTING.md', 'plugin/listing/icon.svg'].filter(
      (f) => !read.includes(f)
    ),
    [],
    'the Marketplace listing and its icon are read too'
  );
  // The check catches what it is for.
  const p = 'prototype';
  const k = 'kit';
  t.deepEqual(
    [
      `RealTimeX's ${p} ${k} 1.0.1`,
      `RealTimeX's ${p}\n * ${k} lints its pages`,
      `as in the ${k}`,
      `The ${k}’s Button`,
      `RealTimeX's design values, RealTimeX's Button, a Survey ${k} item, ${p} pages`,
    ].map((x) => KIT_NAME.test(x)),
    [true, true, true, true, false],
    'the name (also wrapped) and its short forms are caught; RealTimeX’s design and the gallery’s prototype pages are not'
  );
  t.end();
});

/**
 * G3 S0: a page's title is PageHeader's h1 (ui/src/components/ui/PageHeader.vue),
 * so every page has the same header: title, intro, link back, status and
 * actions. The pages below still write their own `<h1>`; each moves onto
 * PageHeader with its area's migration. The list only shrinks: a new page
 * uses PageHeader, and a page that moves leaves this list in that change.
 * Task ga9 (issue 169): GST F5, the last, moved; the list is empty and
 * stays so. The scan still runs over every page and component, and is
 * itself pinned below (it finds an h1 written in a page, in any form), so
 * an empty list never passes by scanning nothing.
 */
const OWN_H1: string[] = [];

test('design G3 S0: a page’s title is PageHeader’s h1; the pages that still write their own are listed, and the list only shrinks', (t) => {
  const H1 = /<h1[\s>]/;
  const vue = (dir: string) =>
    files(dir)
      .filter((f) => f.endsWith('.vue'))
      .map((f) => path.relative(src, f).split(path.sep).join('/'));
  const own = vue(src).filter(
    (rel) =>
      rel !== 'components/ui/PageHeader.vue' &&
      H1.test(fs.readFileSync(path.join(src, rel), 'utf8'))
  );
  const listed = new Set(OWN_H1.map((p) => `pages/${p}`));
  t.deepEqual(
    own.filter((rel) => !listed.has(rel)),
    [],
    'no page or component writes its own <h1>: use PageHeader (ui/src/components/ui/PageHeader.vue) for the title'
  );
  t.deepEqual(
    [...listed].filter((rel) => !own.includes(rel)),
    [],
    'the list names only pages that still write their own <h1> (drop a page once it uses PageHeader)'
  );
  t.equal(new Set(OWN_H1).size, OWN_H1.length, 'each page is listed once');
  // Task ga9 (lead's control 6): the scan is not vacuous.
  t.ok(vue(src).length > 150, `it reads every .vue (${vue(src).length})`);
  t.ok(
    vue(src).includes('pages/GstF5Return.vue') &&
      vue(src).includes('pages/Landlord.vue'),
    'the pages moved last among them'
  );
  t.deepEqual(
    [
      '<h1 class="text-2xl font-semibold">GST F5</h1>',
      '<h1>Title</h1>',
      '<h1\n  class="x"\n>',
      '<PageHeader :title="t(\'x\')" />',
      '<h2 class="text-lg">x</h2>',
      '<header-h1-free />',
    ].map((x) => H1.test(x)),
    [true, true, true, false, false, false],
    'an h1 written in a page is caught, in any form; PageHeader and h2 are not'
  );
  t.ok(
    H1.test(
      fs.readFileSync(path.join(components, 'ui/PageHeader.vue'), 'utf8')
    ),
    'PageHeader draws the h1'
  );
  t.end();
});

/**
 * G3 S9, verdict v11 follow-up: ReviewLayout's default is still the
 * window's layout (the decision beside the review from 1024 px of window),
 * as before S9. `fit="content"` is the Document template's and opt-in.
 * Area 1 of the migration (task ga1, docs/design.md, Page templates) moved
 * the approval and document pages to that template, so exactly those pages
 * ask for it, each with the plain attribute. A page that moves to the
 * Document template later joins the list. The gallery's Screens may ask too.
 */
const REVIEW_LAYOUT_FIT_CONTENT = [
  'src/pages/ApprovalDetail.vue',
  'src/pages/BatchDetail.vue',
  'src/pages/DocumentPage.vue',
  'src/pages/QuoteDetail.vue',
];

test('design #77 G3 S9: ReviewLayout keeps the window-width layout by default, and only the Document template\'s pages pass fit="content"', (t) => {
  const file = path.join(components, 'ReviewLayout.vue');
  const m = mountSfc(file, {});
  t.equal(
    m.byTest('review-layout')?.props['data-fit'],
    'viewport',
    'ReviewLayout without `fit` lays out by the window (data-fit="viewport"), as before S9; the content-box layout is asked for with fit="content". Changing the default moves every page that uses ReviewLayout without `fit` at once.'
  );
  m.unmount();
  const asks: string[] = [];
  const notContent: string[] = [];
  for (const f of files(src).filter((x) => x !== file)) {
    const text = fs.readFileSync(f, 'utf8');
    const tags = [...text.matchAll(/<ReviewLayout\b[^>]*>/g)]
      .map((x) => x[0])
      .filter((x) => /(?:^|\s)(?::|v-bind:)?fit\b/.test(x));
    const calls = /\bh\(\s*ReviewLayout\s*,\s*\{[^}]*\bfit\s*:/.test(text);
    if (!tags.length && !calls) continue;
    const rel = path.relative(ui, f);
    asks.push(rel);
    if (calls || tags.some((x) => !/(?:^|\s)fit="content"/.test(x)))
      notContent.push(rel);
  }
  t.deepEqual(
    asks.sort(),
    REVIEW_LAYOUT_FIT_CONTENT,
    'only the pages area 1 moved to the Document template (docs/design.md, Page templates) pass `fit` to ReviewLayout; a page that moves to that template later is added to REVIEW_LAYOUT_FIT_CONTENT'
  );
  t.deepEqual(
    notContent,
    [],
    'each of those pages passes the plain attribute fit="content", not a bound value or a render-function prop'
  );
  t.end();
});

test('task gp1 (issue 149): the shared sticky rule sticks the account column only, with its 1 px edge, at both widths; `fit` is on the width scale; design.md’s widths agree with PAGE_WIDTHS for quotes and orders', (t) => {
  const styles = fs.readFileSync(path.join(src, 'styles.css'), 'utf8');
  t.notOk(
    /\.tbl-sticky\s+t[hd]:first-child|\.tbl-sticky\)?\s*(?:\n\s*)?t[hd]:first-child/.test(
      styles
    ) || /:not\(\.tbl-cards-wide\)\s+t[hd]:first-child/.test(styles),
    'no bare `.tbl-sticky th:first-child` / `td:first-child`: a second header row’s first cell (Debit, Budget, a period) is a figure’s heading and scrolls'
  );
  const sticky = [
    ...styles.matchAll(
      /([^{}]*>\s*thead\s*>\s*tr:first-child\s*>\s*th:first-child[^{}]*)\{([^}]*)\}/g
    ),
  ];
  t.equal(
    sticky.length,
    2,
    'two sticky rules (from 640 px, and the Report template’s below 640 px)'
  );
  for (const [, sel, body] of sticky) {
    t.ok(
      /tbody\s*>\s*tr\s*>\s*td:first-child/.test(sel) &&
        /tfoot\s*>\s*tr\s*>\s*td:first-child/.test(sel),
      'each sticks the first header row’s first cell, every body row’s and the footer’s (the trial balance’s Total)'
    );
    t.ok(
      /position:\s*sticky/.test(body) &&
        /box-shadow:\s*inset -1px 0 0 var\(--color-border-subtle\)/.test(body),
      'each has the 1 px edge on the right (a shadow: a collapsed border stays behind)'
    );
  }
  for (const p of ['ProfitAndLoss', 'TrialBalance'])
    t.notOk(
      /position:\s*static\s*!important/.test(
        fs.readFileSync(path.join(src, 'pages', `${p}.vue`), 'utf8')
      ),
      `${p}: no page-local override of the shared sticky rule`
    );
  t.ok(
    /width:\s*\{\s*fit:\s*'fit-content'/.test(
      fs.readFileSync(path.join(ui, 'tailwind.config.cjs'), 'utf8')
    ),
    'the theme’s width scale has `fit` (w-fit built nothing before)'
  );
  const design = fs.readFileSync(
    path.join(ui, '..', 'docs', 'design.md'),
    'utf8'
  );
  const widths = design.slice(design.indexOf('**Page widths**'));
  const full = widths.slice(
    widths.indexOf('- **Full width:**'),
    widths.indexOf('- **72 rem:**')
  );
  const rem72 = widths.slice(
    widths.indexOf('- **72 rem:**'),
    widths.indexOf('- **56 rem:**')
  );
  t.ok(
    !/quotes and orders/.test(full) && /quotes and orders/.test(rem72),
    'design.md: quotes and orders under 72 rem, as PAGE_WIDTHS has them (ga2 S3-3)'
  );
  t.end();
});
