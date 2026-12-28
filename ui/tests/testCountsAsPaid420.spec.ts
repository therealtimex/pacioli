/**
 * Issue 420: what a person reads above the decision about an invoice that the
 * nearest whole amount pays in full. Rendered on the server; names and amounts
 * are the gallery's, made up.
 */
import { renderToString } from '@vue/server-renderer';
import fs from 'fs';
import path from 'path';
import test from 'tape';
import type { DefineComponent } from 'vue';
import { createSSRApp, h } from 'vue';
import {
  COUNT_MANY,
  COUNTS_AS_PAID,
  COUNTS_WITH_TAX,
} from '../gallery/sample/countsAsPaid';
import { loadSfc } from './sfc';

const src = (file: string) => path.resolve(__dirname, '../src', file);
const CountsAsPaidNotice = loadSfc(
  src('components/CountsAsPaidNotice.vue')
) as DefineComponent;

async function html(documents: object[]) {
  const app = createSSRApp({
    render: () => h(CountsAsPaidNotice, { documents }),
  });
  app.component('RouterLink', {
    props: ['to'],
    setup:
      (_: unknown, { slots }) =>
      () =>
        h('a', slots.default?.()),
  });
  return await renderToString(app);
}

const shown = async (documents: object[]) =>
  (await html(documents))
    .replace(/<!--.*?-->/g, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/[\u2060\s]+/g, ' ')
    .trim();

test('420: the invoice, the exact rest and the account', async (t) => {
  t.equal(
    await shown([{ countsAsPaid: COUNTS_AS_PAID }]),
    'SINV-1016 counts as paid in full. The rest of 0.00275 is a rounding difference and goes to Rounded Off. Once it is posted, this company file opens only in Pacioli 0.4.77 or later.'
  );
  t.ok(
    /The extra 0\.00275 is a rounding/.test(
      await shown([{ countsAsPaid: { ...COUNTS_AS_PAID, more: true } }])
    ),
    'and where more is paid'
  );
  t.equal(await shown([]), '', 'nothing without one');
});

test('420: an entry without money says which tax it moves', async (t) => {
  const text = await shown([{ countsAsPaid: COUNTS_WITH_TAX }]);
  t.ok(
    /moved too much tax, so this also moves tax back, on .*: 8\.68 from IGST to CGST 8\.68 from IGST to SGST/.test(
      text
    ),
    `one reason, and each movement: ${text}`
  );
  t.ok(/The last payment was in an earlier month\./.test(text));
  t.notOk(/opens only in/.test(text), 'an older Pacioli can read an entry');
  const [one] = COUNTS_WITH_TAX.tax;
  const waited = await shown([
    { countsAsPaid: { ...COUNTS_WITH_TAX, tax: [{ ...one, back: false }] } },
  ]);
  t.ok(
    /moves tax that was still waiting, on .*: 8\.68 from IGST to CGST/.test(
      waited
    ),
    waited
  );
});

test('420: only what moves tax asks for attention', async (t) => {
  const levels = async (documents: object[]) =>
    [...(await html(documents)).matchAll(/data-level="(\w+)"/g)].map(
      ([, level]) => level
    );
  t.deepEqual(await levels([{ countsAsPaid: COUNTS_AS_PAID }]), ['note']);
  t.deepEqual(await levels([{ countsAsPaid: COUNTS_WITH_TAX }]), ['attention']);
  t.deepEqual(await levels(COUNT_MANY), ['attention', 'note']);
});

test('420: a batch names each payment and entry', async (t) => {
  const text = await shown(COUNT_MANY);
  t.ok(
    /PAY-1200 ?: SINV-1016 ?, SINV-1030 count as paid in full/.test(text),
    text
  );
  t.ok(/JV-1201 ?: SINV-1017 counts as paid in full/.test(text), text);
  t.equal(text.match(/8\.68 from IGST to/g)?.length, 2, 'and its tax');
  t.ok(text.startsWith('JV-1201'), 'what moves tax too comes first');
  t.equal(text.match(/opens only in Pacioli 0\.4\.77/g)?.length, 1, 'once');
});

test('420: each page shows it, and only while it is undecided', (t) => {
  for (const [name, guard] of [
    ['ApprovalDetail', '!approval.decision && !reader'],
    ['BatchDetail', '!batch.decision && !reader && !superseded'],
    ['DocumentPage', "state === 'draft'"],
  ]) {
    const text = fs.readFileSync(src(`pages/${name}.vue`), 'utf8');
    const at = text.indexOf('<CountsAsPaidNotice');
    t.ok(at > 0 && text.slice(at - 500, at + 200).includes(guard), name);
  }
  t.end();
});
