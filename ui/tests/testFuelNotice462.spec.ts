/**
 * Issue 462: the notice on sales that may have fuel with the wrong VAT,
 * rendered on the server: the rule once, each sale's lines under its name, and
 * a reminder above the decision on both approval pages.
 */
import fs from 'fs';
import path from 'path';
import test from 'tape';
import { createSSRApp, h } from 'vue';
import type { DefineComponent } from 'vue';
import { renderToString } from '@vue/server-renderer';
import { fuelAbove } from '../src/lib/fuelVat';
import { loadSfc } from './sfc';

const SRC = path.resolve(__dirname, '../src');
const Notice = loadSfc(
  path.join(SRC, 'components/FuelNotice.vue')
) as DefineComponent;
const shown = async (notes: unknown[]) =>
  (await renderToString(createSSRApp({ render: () => h(Notice, { notes }) })))
    .replace(/<!--.*?-->/g, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
const words = (en: string) => ({ en, vi: 'vi', pl: 'pl' });
const note = (line: string, name?: string) => ({
  about: words('Is any of this petrol?'),
  lines: [{ line: 1, of: 'invoice', words: words(line) }],
  ...(name ? { name } : {}),
});

test('issue 462: the rule once, then each line', async (t) => {
  const one = await shown([note('Line 1, Diesel.')]);
  t.ok(one.endsWith('Is any of this petrol? Line 1, Diesel.'), one);
  const two = await shown([note('A.', 'SINV-1'), note('B.', 'SINV-2')]);
  t.ok(two.endsWith('Is any of this petrol? SINV-1 A. SINV-2 B.'), two);
  t.equal(await shown([]), '', 'nothing without one');
});

test('issue 462: above the decision, and on every page that can have it', (t) => {
  const say = (key: string, p?: Record<string, string | number>) =>
    `${key} ${Object.values(p ?? {}).join()}`;
  t.equal(fuelAbove(['A'], say), 'vatNotDeclared.above A');
  t.equal(
    fuelAbove(['A', 'B', 'C', 'D', 'E', 'F'], say),
    'vatNotDeclared.above A, B, C, D, E beforeItsBill.more 1'
  );
  for (const [page, notes, above] of [
    ['ApprovalDetail', '[approval.vatNotDeclared]', '!approval.decision'],
    ['BatchDetail', 'batch.vatsNotDeclared', '!batch.decision'],
    ['DocumentPage', '[vatNotDeclared]', null],
  ] as const) {
    const source = fs
      .readFileSync(path.join(SRC, `pages/${page}.vue`), 'utf-8')
      .replace(/\s+/g, ' ');
    const [, tag = ''] = /<FuelNotice([^>]*)>/.exec(source) ?? [];
    t.ok(tag.includes(notes), page);
    const its = (source.match(/<NoticeAbove .*?\/>/g) ?? []).filter((x) =>
      x.includes('target="vat-not-declared-heading"')
    );
    t.equal(its.length, above ? 1 : 0, `${page}: the reminder`);
    if (above) t.ok(its[0].includes(above), its[0]);
  }
  t.end();
});
