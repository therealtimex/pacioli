/**
 * Issue 258: the approval page shows the date printed on the invoice, as
 * signed, on a bill and on a sale, and no row without one. The note why a
 * request is out of date names it. In en, vi and pl. Synthetic values only
 * (rule 9).
 */
import path from 'path';
import test from 'tape';
import { translate } from '../src/lib/i18n';
import type { Lang } from '../src/lib/i18n';
import { day } from '../src/lib/format';
import { session } from '../src/lib/session';
import { documentView } from '../src/lib/view';
import type { Snapshot } from '../src/lib/view';
import { renderSfc } from './sfc';

const rows = (schemaName: string, extra: Record<string, unknown>) =>
  documentView(
    {
      schemaName,
      name: 'INV-1001',
      date: '2026-07-03',
      party: 'Công ty Mẫu',
      currency: 'VND',
      items: [],
      ...extra,
    } as unknown as Snapshot,
    'VND'
  ).fields.filter(([k]) => /^field\.invoiceDate$/.test(k));

test('the approval page: the date as signed; none without one', (t) => {
  for (const s of ['PurchaseInvoice', 'SalesInvoice']) {
    t.deepEqual(
      rows(s, { invoiceDate: '2026-12-28' }),
      [['field.invoiceDate', '2026-12-28']],
      `${s}: shown`
    );
    t.deepEqual(rows(s, {}), [], `${s}: none`);
  }
  t.end();
});

const said = async (props: Record<string, unknown>) =>
  (
    await renderSfc(
      path.resolve(__dirname, '../src/components/StaleCauseNote.vue'),
      props
    )
  )
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<[^>]+>/g, ' ');

test('the note names the date, in en, vi and pl', async (t) => {
  const was = session.lang;
  const signed = '2026-12-28';
  const now = '2027-01-04';
  for (const lang of ['en', 'vi', 'pl'] as Lang[]) {
    session.lang = lang;
    t.notEqual(
      translate(lang, 'field.invoiceDate'),
      'field.invoiceDate',
      `${lang}: the row's name`
    );
    for (const [cause, dates] of [
      ['ASKED_BEFORE_DATE', { signed: null, now }],
      ['DATE_NOT_COVERED', { signed: null, now }],
      ['DATE_CHANGED', { signed, now }],
      ['DATE_REMOVED', { signed, now: null }],
      ['ASKED_BEFORE_NUMBERS', { signed: null, now }],
      ['NUMBERS_NOT_COVERED', { signed: null, now }],
    ] as [string, { signed: string | null; now: string | null }][])
      for (const props of [
        { cause, dates },
        {
          items: [{ schemaName: 'PurchaseInvoice', name: 'P-1', cause, dates }],
        },
      ]) {
        const text = await said(props);
        t.deepEqual(
          [dates.signed, dates.now].map((d) => !d || text.includes(day(d))),
          [true, true],
          `${lang} ${cause}: ${text.trim()}`
        );
        t.notOk(/[{}]/.test(text), `${lang} ${cause}: nothing left open`);
      }
  }
  session.lang = was;
});
