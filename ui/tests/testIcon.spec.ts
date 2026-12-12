/**
 * G3 S5 (D1): Icon draws Phosphor Icons (regular weight) from path data
 * vendored in ui/src/components/ui/icons/phosphor.ts by ui/scripts/icons.mjs,
 * with no icon package. Every name Icon took before keeps drawing; the
 * MIT notice travels with the data and in NOTICE.
 */
import fs from 'fs';
import path from 'path';
import test from 'tape';
import { createSSRApp, h } from 'vue';
import type { DefineComponent } from 'vue';
import { renderToString } from '@vue/server-renderer';
import { ALIASES, PATHS } from '../src/components/ui/icons/phosphor';
import { loadSfc } from './sfc';

const ROOT = path.resolve(__dirname, '../..');
const read = (file: string) => fs.readFileSync(path.join(ROOT, file), 'utf8');
const PHOSPHOR = 'ui/src/components/ui/icons/phosphor.ts';
const Icon = loadSfc(
  path.join(ROOT, 'ui/src/components/ui/Icon.vue')
) as DefineComponent;

const paths: Record<string, string> = PATHS;
const aliases: Record<string, string> = ALIASES;
const draws = (name: string) => paths[aliases[name] ?? name];

/** Every .vue and .ts file under a folder of ui/. */
function files(dir: string): string[] {
  return fs
    .readdirSync(path.join(ROOT, dir), { withFileTypes: true })
    .flatMap((d) => {
      const rel = `${dir}/${d.name}`;
      if (d.isDirectory()) return d.name === 'dist' ? [] : files(rel);
      return /\.(vue|ts)$/.test(d.name) ? [rel] : [];
    });
}

/** The icon names written in the code: on <Icon>, and icon props. */
function namesUsed(): Map<string, string> {
  const used = new Map<string, string>();
  // A bound value's names: its quoted strings, less those it compares to.
  const quoted = (value: string) =>
    [
      ...value.replace(/[!=]==\s*'[^']*'/g, '').matchAll(/'([a-z][a-z-]*)'/g),
    ].map((m) => m[1]);
  for (const file of [...files('ui/src'), ...files('ui/gallery')]) {
    const text = read(file);
    for (const [tag] of text.matchAll(/<Icon\b[^>]*>/g)) {
      for (const m of tag.matchAll(/(:?)name="([^"]+)"/g)) {
        for (const n of m[1] ? quoted(m[2]) : [m[2]]) used.set(n, file);
      }
    }
    for (const m of text.matchAll(
      /(?<![\w-])(:?)(?:icon|empty-icon)="([^"]+)"/g
    )) {
      for (const n of m[1] ? quoted(m[2]) : [m[2]]) used.set(n, file);
    }
    for (const m of text.matchAll(/\b(?:icon|emptyIcon): '([a-z][a-z-]*)'/g)) {
      used.set(m[1], file);
    }
  }
  return used;
}

test('Icon G3 S5: every name Icon took before S5, and every name the code writes, draws a Phosphor icon', (t) => {
  const before = [
    'info',
    'check-circle',
    'warning',
    'warning-circle',
    'x',
    'user',
    'agent',
    'shield',
    'spinner',
    'folder-open',
    'sun',
    'moon',
    'monitor',
    'calendar',
  ];
  t.deepEqual(
    before.filter((n) => !draws(n)),
    [],
    'the 14 names of before still draw'
  );
  t.deepEqual(
    Object.entries(aliases).filter(([a, n]) => !paths[n] || paths[a]),
    [],
    'each older name points at a Phosphor icon and hides none'
  );
  const used = namesUsed();
  t.ok(
    ['spinner', 'calendar', 'folder-open', 'x', 'shield', 'user'].every((n) =>
      used.has(n)
    ),
    `the scan finds the names in use: ${[...used.keys()].sort().join(', ')}`
  );
  t.deepEqual(
    [...used].filter(([n]) => !draws(n)).map(([n, f]) => `${n} (${f})`),
    [],
    'every name written in ui/src and ui/gallery draws'
  );
  t.deepEqual(
    Object.entries(paths)
      .filter(([, d]) => !/^M[MmLlHhVvCcSsQqTtAaZz0-9.,\s-]+$/.test(d))
      .map(([n]) => n),
    [],
    'each icon is plain path data'
  );
  const script = read('ui/scripts/icons.mjs');
  const list = /export const NAMES = \[([^\]]+)\]/.exec(script)?.[1] ?? '';
  t.deepEqual(
    [...list.matchAll(/'([a-z-]+)'/g)].map((m) => m[1]),
    Object.keys(paths),
    'phosphor.ts holds exactly the names in the script, in its order'
  );
  t.end();
});

test('Icon G3 S5: Phosphor’s MIT notice is in phosphor.ts and NOTICE, and no icon package is installed', (t) => {
  const header = read(PHOSPHOR).split('*/')[0];
  for (const words of [
    'Phosphor Icons 2.1.1',
    'MIT License',
    'Copyright (c) 2023 Phosphor Icons',
    'Permission is hereby granted, free of charge',
    'THE SOFTWARE IS PROVIDED "AS IS"',
  ]) {
    t.ok(header.includes(words), `phosphor.ts's header: ${words}`);
  }
  const notice = read('NOTICE').replace(/\s+/g, ' ');
  for (const words of [
    'Phosphor Icons 2.1.1',
    'Copyright (c) 2023 Phosphor Icons',
    'Permission is hereby granted, free of charge',
    'THE SOFTWARE IS PROVIDED "AS IS"',
  ]) {
    t.ok(notice.includes(words), `NOTICE: ${words}`);
  }
  const pkg = JSON.parse(read('package.json')) as Record<string, unknown>;
  const deps = [
    'dependencies',
    'devDependencies',
    'optionalDependencies',
    'peerDependencies',
  ].flatMap((k) => Object.keys((pkg[k] ?? {}) as Record<string, string>));
  t.deepEqual(
    deps.filter((d) => d.startsWith('@phosphor-icons/')),
    [],
    'package.json has no @phosphor-icons package'
  );
  t.notOk(read('yarn.lock').includes('@phosphor-icons/'), 'nor yarn.lock');
  t.end();
});

test('Icon G3 S5: one filled path on the 256 grid, hidden from screen readers, data-icon as given; only the spinner turns', async (t) => {
  for (const name of ['info', 'calendar', 'spinner', 'agent', 'house']) {
    const out = await renderToString(
      createSSRApp({ render: () => h(Icon, { name }) })
    );
    const d = draws(name);
    t.ok(
      out.includes('viewBox="0 0 256 256"') &&
        out.includes('fill="currentColor"') &&
        out.includes('aria-hidden="true"') &&
        out.includes('focusable="false"') &&
        out.includes(`data-icon="${name}"`) &&
        !out.includes('stroke'),
      `${name}: viewBox, fill, aria-hidden, focusable, data-icon`
    );
    t.deepEqual(
      [...out.matchAll(/<path d="([^"]+)"/g)].map((m) => m[1]),
      [d],
      `${name}: its one path`
    );
    t.equal(
      out.includes('ui-icon-spin'),
      name === 'spinner',
      `${name}: ${name === 'spinner' ? 'turns' : 'still'}`
    );
  }
  t.end();
});
