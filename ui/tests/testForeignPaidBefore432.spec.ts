/**
 * Issue 432: what the owner reads of a foreign invoice with a payment that
 * Frappe Books recorded, above the decision and at Month end. Rendered on the
 * server; names and amounts are the gallery's, made up.
 */
import fs from 'fs';
import path from 'path';
import test from 'tape';
import { createSSRApp, h } from 'vue';
import type { DefineComponent } from 'vue';
import { renderToString } from '@vue/server-renderer';
import {
  LEFT_OUT_OF_RATES,
  PAYS_TOO_MUCH,
} from '../gallery/sample/foreignPaidBefore';
import { leftOutLine, tooMuchLine } from '../src/lib/foreignPaidBefore';
import { translate } from '../src/lib/i18n';
import { LANGS } from '../src/locales';
import { loadSfc } from './sfc';

const src = (file: string) => path.resolve(__dirname, '../src', file);
const load = (name: string) =>
  loadSfc(src(`components/${name}.vue`)) as DefineComponent;

async function shown(component: DefineComponent, props: object) {
  const links: string[] = [];
  const app = createSSRApp({ render: () => h(component, props) });
  app.component('RouterLink', {
    props: ['to'],
    setup(p: Record<string, unknown>, { slots }) {
      links.push((p.to as { params: { name: string } }).params.name);
      return () => h('a', slots.default?.());
    },
  });
  const html = (await renderToString(app)).replace(/<!--.*?-->/g, '');
  const text = html.replace(/<[^>]+>/g, ' ').replace(/[\u2060\s]+/g, ' ');
  // As on the screen: a tag inside a line is no space.
  return { links, text, inLine: html.replace(/<[^>]+>/g, '') };
}

test('432: a payment above what is left, and rates that leave out', async (t) => {
  const Notice = load('ForeignPaidBeforeNotice');
  const show = (foreignPaidBefore: object) =>
    shown(Notice, { entries: [{ foreignPaidBefore }] });
  const more = await show(PAYS_TOO_MUCH);
  t.ok(more.text.includes('This may be more than is still owed'), more.text);
  t.ok(/About 204\.71.USD is still open/.test(more.text), 'what is left');
  t.deepEqual(more.links, ['SINV-1002', 'PAY-1001'], 'both can be opened');
  t.notOk(more.text.includes('leave invoices out'), 'only what there is');

  const rates = await show(LEFT_OUT_OF_RATES);
  t.ok(rates.text.includes('of loss too much is in the books'), rates.text);
  t.ok(rates.text.includes('is paid.'), 'the one that is paid');
  t.ok(rates.text.includes('paid later. It belongs in the year'), 'and when');
  t.ok(rates.text.includes('Show this to your accountant'), 'what to do');
});

test('432: Month end says why rates leave one out', async (t) => {
  const row = (leftOut?: object) => ({
    schemaName: 'SalesInvoice',
    name: 'SINV-1002',
    party: 'Sample Customer',
    currency: 'USD',
    owed: '204.71',
    ...(leftOut ? { leftOut } : {}),
  });
  const show = (...rows: object[]) =>
    shown(load('YearEndRates'), {
      yearEnd: {
        fiscalYearStart: '2026-01-01',
        fiscalYearEnd: '2026-12-31',
        closingEntries: [],
        closingDrafts: [],
        foreignInvoicesNotRevalued: rows,
      },
      currency: 'VND',
      lockedTo: null,
    });
  const why = 'Rates leave it out. Show your accountant.';
  const [left] = LEFT_OUT_OF_RATES.leftOut;
  t.ok((await show(row(left))).text.includes(why), 'left out');
  t.notOk((await show(row())).text.includes(why), 'another: as before');

  // Two routes before the list: the accountant, and the agent for the rest.
  const accountant = 'Invoices to show your accountant: 1.';
  const rest = 'For everything else in the list: No revaluation dated';
  const agent = 'ask your agent to revalue them.';
  const only = (await show(row(left))).text;
  t.ok(only.includes(accountant), only);
  t.notOk(only.includes('No revaluation dated'), 'none for the agent');
  const { text: both, inLine } = await show(row(), row(left));
  t.ok(/in the list: \S/.test(inLine), 'a space between the two');
  t.ok(both.includes(accountant) && both.includes(rest), both);
  t.ok(both.indexOf(accountant) < both.indexOf(rest), 'before the list');
  const none = (await show(row())).text;
  t.ok(none.includes(agent) && none.includes('No revaluation'), none);
  t.notOk(/show your accountant|everything else/.test(none), 'as before');
});

test('432: every sentence in every language, with its figures', (t) => {
  for (const lang of LANGS) {
    const say = (key: string, params?: Record<string, string>) => {
      const words = translate(lang, key, params);
      t.ok(words !== key && !words.includes('{'), `${lang} ${words}`);
      return words;
    };
    const lines = [
      tooMuchLine(PAYS_TOO_MUCH.tooMuch[0], say),
      ...[
        ...LEFT_OUT_OF_RATES.leftOut,
        ...LEFT_OUT_OF_RATES.leftOut.map((one) => ({
          ...one,
          ...(one.countedBefore
            ? {
                countedBefore: { ...one.countedBefore, paid: 'mixed' as const },
              }
            : {}),
        })),
      ].flatMap((one) =>
        ['', '-'].map((sign) =>
          leftOutLine(
            {
              ...one,
              ...(one.gain ? { gain: `${sign}7` } : {}),
              ...(one.countedBefore
                ? {
                    countedBefore: {
                      ...one.countedBefore,
                      dates: ['2026-11-30'],
                      tooMuchGain: `${sign}8`,
                    },
                  }
                : {}),
            },
            'VND',
            say
          )
        )
      ),
    ];
    for (const { text } of lines) t.notOk(/-[78]/.test(text), 'no minus');
    for (const key of ['tooMuch.title', 'tooMuch.next', 'leftOut.title'])
      say(`foreignPaidBefore.${key}`);
    say('foreignPaidBefore.leftOut.next');
    say('foreignPaidBefore.close');
    say('close.rates.accountant', { count: '3' });
    say('close.rates.forTheRest');
  }
  t.end();
});

test('432: each page shows it, only while it is undecided', (t) => {
  for (const [name, guard] of [
    ['ApprovalDetail', '!approval.decision && !reader'],
    ['BatchDetail', '!batch.decision && !reader && !superseded'],
    ['DocumentPage', "state === 'draft'"],
  ]) {
    const text = fs.readFileSync(src(`pages/${name}.vue`), 'utf8');
    const at = text.indexOf('<ForeignPaidBeforeNotice');
    t.ok(at > 0 && text.slice(at - 900, at + 200).includes(guard), `${name}`);
  }
  t.end();
});
