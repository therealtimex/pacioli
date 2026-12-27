/**
 * Issue 407: the approval page shows that a US sale counts as exempt from
 * sales tax, with the certificate, and no row on any other. The note why a
 * request is out of date says what it was and what it is. In en, vi and pl.
 * Synthetic values only (rule 9).
 */
import path from 'path';
import test from 'tape';
import { translate } from '../src/lib/i18n';
import type { Lang } from '../src/lib/i18n';
import { changedRows } from '../src/lib/rejectedBefore';
import { changeNote, exemptionChange } from '../src/lib/reports';
import { session } from '../src/lib/session';
import {
  documentView,
  exemptionWords,
  withAskedExemption,
} from '../src/lib/view';
import type { Exemption, Snapshot } from '../src/lib/view';
import { renderSfc } from './sfc';

const PAPER = 'Resale certificate 12-3456, Florida, valid to 31 December 2026';
const LANGS = ['en', 'vi', 'pl'] as Lang[];
const NONE = {
  en: 'no certificate recorded',
  vi: 'chưa ghi giấy chứng nhận',
  pl: 'brak zapisanego zaświadczenia',
} as Record<Lang, string>;
const YES = {
  en: 'Yes, no certificate recorded',
  vi: 'Có, chưa ghi giấy chứng nhận',
  pl: 'Tak, brak zapisanego zaświadczenia',
} as Record<Lang, string>;
const sale = (extra: Record<string, unknown>) =>
  ({
    schemaName: 'SalesInvoice',
    name: 'SINV-1001',
    date: '2026-07-03',
    party: 'Example Buyer',
    currency: 'USD',
    items: [],
    netTotal: '10',
    grandTotal: '10',
    ...extra,
  } as unknown as Snapshot);
const fieldsOf = (extra: Record<string, unknown>) =>
  documentView(sale(extra), 'USD').fields;
const html = async (file: string, props: Record<string, unknown>) =>
  (await renderSfc(path.resolve(__dirname, '../src/components', file), props))
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ');

test('the document: a row only on an exempt sale', async (t) => {
  const was = session.lang;
  for (const lang of LANGS) {
    session.lang = lang;
    const label = translate(lang, 'field.taxExempt');
    t.notEqual(label, 'field.taxExempt', `${lang}: the row's name`);
    for (const [extra, value] of [
      [{ customerTaxExempt: true, exemptionCertificate: PAPER }, PAPER],
      [{ customerTaxExempt: true }, YES[lang]],
    ] as const) {
      const text = await html('DocumentContent.vue', {
        snapshot: sale(extra),
        currency: 'USD',
      });
      t.ok(text.includes(`${label}: ${value}`), `${lang}: ${value}`);
    }
    t.notOk(
      (
        await html('DocumentContent.vue', {
          snapshot: sale({}),
          currency: 'USD',
        })
      ).includes(label),
      `${lang}: none on any other sale`
    );
  }
  session.lang = was;
});

test('a request it moved away from: its own, and the one now', (t) => {
  const signed = { certificate: 'EX-1' };
  const now = { certificate: 'EX-2' };
  const rows = (
    extra: Record<string, unknown>,
    e?: { signed: Exemption; now: Exemption }
  ) =>
    withAskedExemption(fieldsOf(extra), e)
      .filter(([k]) => /^field\.(taxExempt|netTotal)/.test(k))
      .map(([k, v]) =>
        k === 'field.netTotal' ? k : [k, JSON.parse(v) as Exemption]
      );
  const exempt = { customerTaxExempt: true, exemptionCertificate: 'EX-1' };
  t.deepEqual(
    rows(exempt),
    [['field.taxExempt', signed], 'field.netTotal'],
    'it holds: as always'
  );
  for (const [name, extra, e] of [
    ['another certificate', exempt, { signed, now }],
    ['not in the request', {}, { signed: null, now }],
    ['not exempt any more', exempt, { signed, now: null }],
  ] as [
    string,
    Record<string, unknown>,
    { signed: Exemption; now: Exemption }
  ][])
    t.deepEqual(
      rows(extra, e),
      [
        ['field.taxExemptAsked', e.signed],
        ['field.taxExemptNow', e.now],
        'field.netTotal',
      ],
      `${name}: both, each with its name`
    );
  for (const lang of LANGS)
    for (const key of ['field.taxExemptAsked', 'field.taxExemptNow'])
      t.notEqual(translate(lang, key), key, `${lang} ${key}`);
  t.end();
});

test('the customer’s history: who changed it, without the tool’s name', (t) => {
  const tool = 'set_party_sales_tax_exemption';
  for (const lang of LANGS) {
    const said = (note: string | null) =>
      changeNote({ tool, note } as never, (k, p) => translate(lang, k, p));
    const words = said(`${tool} by agent: the paper came`);
    t.ok(words.includes('agent: the paper came'), words);
    t.notOk(/set_party|[{}]/.test(words), `${lang}: a person can read it`);
    t.deepEqual([said('as it was'), said(null)], ['as it was', ''], 'others');
  }
  t.end();
});

test('the customer’s history: what the mark was and is', (t) => {
  const change = (before: object | null, after: object | null) =>
    exemptionChange({ before, after } as never);
  const no = { exempt: false, certificate: null };
  t.deepEqual(change(no, { exempt: true, certificate: PAPER }), {
    was: null,
    now: { certificate: PAPER },
  });
  t.deepEqual(change({ exempt: true, certificate: null }, no), {
    was: { certificate: null },
    now: null,
  });
  t.equal(change({ email: null }, { email: 'a@example.com' }), null, 'another');
  t.end();
});

test('the note says what it was and is, in en, vi and pl', async (t) => {
  const was = session.lang;
  const EX1 = { certificate: 'EX-1' };
  const BARE = { certificate: null };
  for (const lang of LANGS) {
    session.lang = lang;
    for (const [cause, exemption, says] of [
      ['EXEMPTION_NOT_COVERED', { signed: null, now: EX1 }, ['EX-1']],
      ['EXEMPTION_NOT_COVERED', { signed: null, now: BARE }, [NONE[lang]]],
      ['EXEMPTION_CHANGED', { signed: BARE, now: EX1 }, [NONE[lang], 'EX-1']],
      ['EXEMPTION_REMOVED', { signed: EX1, now: null }, ['EX-1']],
    ] as [string, { signed: Exemption; now: Exemption }, string[]][])
      for (const props of [
        { cause, exemption },
        {
          items: [
            { schemaName: 'SalesInvoice', name: 'S-1', cause, exemption },
          ],
        },
      ]) {
        const text = await html('StaleCauseNote.vue', props);
        t.ok(
          says.every((s) => text.includes(s)),
          `${lang} ${cause}: ${text.trim()}`
        );
        t.notOk(/[{}]|staleCause\./.test(text), `${lang}: nothing left open`);
      }
    const words = (key: string, params?: Record<string, string>) =>
      translate(lang, key, params);
    const [row] = changedRows(
      { exemption: { was: null, now: EX1 } } as never,
      words as never
    );
    t.deepEqual(
      [row.what, row.was, row.now],
      [
        translate(lang, 'rejectedBefore.label.exemption'),
        [exemptionWords(null, words)],
        ['EX-1'],
      ],
      `${lang}: since a rejection`
    );
    t.equal(
      changedRows(
        { exemption: { was: null, now: BARE } } as never,
        words as never
      )[0].now[0],
      YES[lang],
      `${lang}: exempt without a certificate, beside a no, says yes`
    );
    const asked = await html('DocumentContent.vue', {
      snapshot: sale({ customerTaxExempt: true }),
      currency: 'USD',
      askedExemption: { signed: BARE, now: null },
    });
    t.ok(
      asked.includes(
        `${translate(lang, 'field.taxExemptAsked')}: ${YES[lang]}`
      ),
      `${lang}: and in an outdated request`
    );
  }
  session.lang = was;
});

test('the customer’s own exemption: why a request stops, in en, vi and pl', async (t) => {
  const was = session.lang;
  const EX1 = { certificate: 'EX-1' };
  const of = (now: Exemption, newerRequest?: string) => ({
    customer: 'Example Buyer',
    before: EX1,
    now,
    sale: EX1,
    ...(newerRequest ? { newerRequest } : {}),
  });
  for (const lang of LANGS) {
    session.lang = lang;
    for (const [cause, customer, says] of [
      [
        'CUSTOMER_EXEMPTION_CHANGED',
        of(null),
        ['Example Buyer', 'EX-1', translate(lang, 'taxExempt.notExempt')],
      ],
      [
        'CUSTOMER_EXEMPTION_CHANGED',
        of({ certificate: 'EX-2' }),
        ['Example Buyer', 'EX-1', 'EX-2'],
      ],
      ['EXEMPTION_ASKED_AGAIN', of(null, 'APR-0002'), ['APR-0002']],
    ] as [string, Record<string, unknown>, string[]][])
      for (const props of [
        { cause, customer },
        {
          items: [{ schemaName: 'SalesInvoice', name: 'S-1', cause, customer }],
        },
      ]) {
        const text = await html('StaleCauseNote.vue', props);
        t.ok(
          says.every((s) => text.includes(s)),
          `${lang} ${cause}: ${text.trim()}`
        );
        t.notOk(
          /[{}]|staleCause\.|taxExempt\./.test(text),
          'nothing left open'
        );
      }
  }
  session.lang = was;
});

test('the notice: one sale, and a batch’s, each named', async (t) => {
  const was = session.lang;
  const words = {
    en: 'Said in English.',
    vi: 'Nói bằng tiếng Việt.',
    pl: 'Po polsku.',
  };
  const note = { kind: 'removed', needsPerson: true, words };
  for (const lang of LANGS) {
    session.lang = lang;
    const one = await html('ExemptionMovedNotice.vue', { notes: [note] });
    const todo = translate(lang, 'exemptionMoved.batch');
    t.ok(one.includes(words[lang as 'en']), `${lang}: its words`);
    t.ok(one.includes(translate(lang, 'exemptionMoved.title')), 'the title');
    t.notOk(one.includes(todo), 'nothing about a batch');
    const two = await html('ExemptionMovedNotice.vue', {
      notes: ['SINV-1021', 'SINV-1024'].map((name) => ({
        ...note,
        schemaName: 'SalesInvoice',
        name,
      })),
    });
    t.ok(two.includes(todo), `${lang}: what to do with the batch`);
    t.ok(two.includes('SINV-1021') && two.includes('SINV-1024'), two);
    for (const key of ['above', 'personOnly'])
      t.notEqual(
        translate(lang, `exemptionMoved.${key}`),
        `exemptionMoved.${key}`,
        `${lang}: ${key}`
      );
  }
  session.lang = was;
});
