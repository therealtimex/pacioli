/**
 * Pacioli's design system (Spike 07 WP2), checked the way RealTimeX's
 * prototype kit lints its pages (docs/design.md):
 *
 * - colours come from ui/src/theme.css only: no Tailwind palette class
 *   (gray-*, red-* …) and no hex, rgb() or hsl() value anywhere else in
 *   ui/src, and no palette in the Tailwind config;
 * - every token used is defined, in light and in dark; the two dark blocks
 *   (the device's preference, the Human's choice) are identical;
 * - the font is bundled with its licence and nothing loads from the network;
 * - the theme choice is a preference only: one localStorage key, values
 *   light or dark, never anything else.
 */
import fs from 'fs';
import path from 'path';
import test from 'tape';
import { applyTheme, storedTheme, THEME_KEY } from '../src/lib/theme';

const ui = path.resolve(__dirname, '..');
const src = path.join(ui, 'src');
const THEME = path.join(src, 'theme.css');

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
  for (const f of files(src)) {
    if (f === THEME) continue;
    for (const hit of rawColours(fs.readFileSync(f, 'utf8')))
      found.push(`${path.relative(ui, f)}:${hit}`);
  }
  t.deepEqual(found, [], 'ui/src uses theme tokens only');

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

test('design: the font is bundled, licensed, and nothing is fetched', (t) => {
  const fonts = path.join(src, 'assets', 'fonts');
  t.ok(fs.existsSync(path.join(fonts, 'PlusJakartaSans.ttf')), 'font file');
  const ofl = fs.readFileSync(path.join(fonts, 'OFL.txt'), 'utf8');
  t.ok(/SIL OPEN FONT LICENSE Version 1\.1/.test(ofl), 'OFL 1.1 beside it');
  t.ok(/Plus Jakarta Sans Project Authors/.test(ofl), 'with its copyright');
  const remote: string[] = [];
  for (const f of [...files(src), path.join(ui, 'index.html')]) {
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

  // The only localStorage use in the UI is this key and the language.
  const uses: string[] = [];
  for (const f of files(src))
    if (/localStorage/.test(fs.readFileSync(f, 'utf8')))
      uses.push(path.relative(src, f));
  t.deepEqual(
    uses.sort(),
    ['lib/session.ts', 'lib/theme.ts'],
    'localStorage only in session.ts (language) and theme.ts'
  );
  t.end();
});
