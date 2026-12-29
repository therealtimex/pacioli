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
  ONLY_A_ROUNDING,
  PAYS_TOO_MUCH,
  RATES_WITH_OLD_PAYMENTS,
} from '../gallery/sample/foreignPaidBefore';
import {
  A_LITTLE_TOO_MUCH,
  PAID_TWICE,
} from '../gallery/sample/foreignPaidTwice';
import {
  byHandLines,
  firstLine,
  leftOutLine,
  roundingLine,
  tooMuchLine,
} from '../src/lib/foreignPaidBefore';
import { translate } from '../src/lib/i18n';
import { session } from '../src/lib/session';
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

test('432: a payment above what is left, a rounding, and rates', async (t) => {
  const Notice = load('ForeignPaidBeforeNotice');
  session.company = { currency: 'VND' } as typeof session.company;
  const show = (foreignPaidBefore: object) =>
    shown(Notice, { entries: [{ foreignPaidBefore }] });
  const more = await show(PAYS_TOO_MUCH);
  t.ok(more.text.includes('This may be more than is still owed'), more.text);
  t.ok(/About 204\.71.USD is still open/.test(more.text), 'what is left');
  t.deepEqual(more.links, ['SINV-1002', 'PAY-1001'], 'both can be opened');
  t.notOk(more.text.includes('leave invoices out'), 'only what there is');

  const rounding = (await show(ONLY_A_ROUNDING)).text;
  t.ok(/112.VND of loss on the exchange line/.test(rounding), rounding);
  t.ok(/less than 0\.01.USD, not a change/.test(rounding), 'why');

  const { text, links } = await show(RATES_WITH_OLD_PAYMENTS);
  t.ok(text.includes('For the first time in the rates'), text);
  t.ok(
    /96,345.VND of loss is right\. This books 6,311.VND of exchange gain/.test(
      text
    )
  );
  t.ok(text.includes('SINV-1004 is paid.'), 'the one that is paid');
  t.ok(text.includes('What PAY-1004 paid belongs in the year'), 'and when');
  t.ok(text.includes('booked in 2025 and are put right in 2026'), 'two years');
  t.ok(
    /SINV-1007 ?: 256\.64.USD is open\. Cancelled since: PAY-1011/.test(text)
  );
  t.ok(text.includes('JV-1010 of') && links.includes('JV-1010'), 'by hand');
  t.ok(text.includes('is dated after these rates'), 'left out, and why');
  t.ok(text.includes('Show this to your accountant'), 'what to do');
  // Product/UX: what to do comes first, the workings are folded.
  const order = [
    'leave invoices out',
    'approve: SINV-1002, PINV-1003, SINV-1004, SINV-1006, SINV-1007.',
    'Cancelled since: PAY-1011. If that money',
    'booked in 2025',
    'JV-1010 of',
    'Show details',
    'about 204.71',
  ].map((words) => text.replace(/ (?=[,.:])/g, '').indexOf(words));
  t.notOk(order.includes(-1), String(order));
  t.deepEqual(
    order,
    [...order].sort((a, b) => a - b),
    'in this order'
  );
  const [one] = RATES_WITH_OLD_PAYMENTS.first ?? [];
  const alone = await show({ tooMuch: [], leftOut: [], first: [one] });
  t.notOk(alone.text.includes('Show details'), 'one: nothing is folded');
  t.ok(/about 204\.71/.test(alone.text), alone.text);
  t.ok(
    /check this invoice before you approve\. SINV-1002/.test(alone.text),
    'the accountant for one too'
  );
  const seven = Array.from({ length: 7 }, (_, n) => ({
    ...one,
    name: `SINV-2${n}`,
  }));
  const many = await show({ tooMuch: [], leftOut: [], first: seven });
  t.ok(many.text.includes('and 2 more'), many.text);
  const { first } = RATES_WITH_OLD_PAYMENTS;
  const none = await show({
    tooMuch: [],
    leftOut: [],
    first,
    byHand: { entries: [], note: '' },
  });
  t.ok(none.text.includes('Pacioli found no such entry'), 'none by hand');
  t.notOk(none.text.includes('leave invoices out'), 'only what there is');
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
  const [left] = RATES_WITH_OLD_PAYMENTS.leftOut;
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

  // One for the first time goes to the agent, with what to look at before.
  const { first, byHand } = RATES_WITH_OLD_PAYMENTS;
  const now = await shown(load('YearEndRates'), {
    yearEnd: {
      fiscalYearEnd: '2026-12-31',
      closingEntries: [],
      closingDrafts: [],
      foreignInvoicesNotRevalued: [{ ...first![0], first: first![0] }],
      foreignRatesByHand: byHand,
    },
    currency: 'VND',
    lockedTo: null,
  });
  t.ok(now.text.includes(agent) && !now.text.includes(accountant), now.text);
  t.ok(now.links.includes('JV-1010'), 'the entry by hand');
});

test('432: Month end names what may have been paid twice', async (t) => {
  const { text, links } = await shown(load('ForeignPaidTwiceNotice'), {
    list: PAID_TWICE,
  });
  t.ok(text.includes('may have been paid twice: 3'), text);
  t.ok(/JV-1012 paid 256\.64.USD again/.test(text), 'all of it before');
  t.ok(/That is about 51\.93.USD too much/.test(text), 'a part before');
  t.ok(links.includes('PAY-1006') && links.includes('JV-1013'), 'to open');
  t.ok(text.includes('Check your bank statement'), 'what to do');
  t.ok(/192\.48.USD, without the 64\.16.USD that was sent back/.test(text));
  t.ok(text.includes('was about 32,080 VND for 1 USD'), 'or the rate');

  const own = async (list: object) =>
    (await shown(load('ForeignPaidTwiceNotice'), { list, onInvoice: true }))
      .text;
  const little = await own(A_LITTLE_TOO_MUCH);
  t.ok(little.includes('27,716 VND for 1 USD, and not 25,000'), little);
  t.notOk(little.includes('paid twice'), 'a little: only a note');
  t.notOk(little.includes('Check your bank'));
  const much = await own({ count: 1, invoices: [PAID_TWICE.invoices[1]] });
  t.ok(much.includes('This invoice may have been paid twice'), much);
});

test('432: every sentence in every language, with its figures', (t) => {
  for (const lang of LANGS) {
    const say = (key: string, params?: Record<string, string>) => {
      const words = translate(lang, key, params);
      t.ok(words !== key && !words.includes('{'), `${lang} ${words}`);
      return words;
    };
    const { first, leftOut, byHand } = RATES_WITH_OLD_PAYMENTS;
    const [entry] = byHand!.entries;
    const lines = [
      tooMuchLine(PAYS_TOO_MUCH.tooMuch[0], say),
      leftOutLine(leftOut[0], 'VND', say),
      ...['7', '-7'].flatMap((amount) => [
        roundingLine({ ...ONLY_A_ROUNDING.rounding![0], amount }, 'VND', say),
        ...(['before', 'after', 'mixed'] as const).flatMap((paid) =>
          first!.map((one) =>
            firstLine(
              {
                ...one,
                gain: amount,
                ...(one.earlier
                  ? {
                      right: amount.replace('7', '8'),
                      earlier: { ...one.earlier, gain: amount, paid },
                    }
                  : {}),
              },
              'VND',
              say
            )
          )
        ),
      ]),
      ...byHandLines({ entries: [], note: '' }, say),
      ...byHandLines(
        {
          entries: [
            entry,
            { ...entry, when: 'sameDay' },
            {
              ...entry,
              when: 'sameDay',
              takenBackBy: { name: 'JV-1011', date: '2026-12-01' },
            },
            { ...entry, alsoOn: ['1122 - Bank'] },
            {
              ...entry,
              when: 'sameDay',
              alsoOn: ['1122 - Bank'],
              takenBackBy: { name: 'JV-1011', date: '2026-12-01' },
            },
          ],
          note: '',
        },
        say
      ),
    ];
    for (const { text } of lines) t.notOk(/-[78]/.test(text), 'no minus');
    for (const key of [
      ...['tooMuch.title', 'tooMuch.next', 'leftOut.title'],
      ...['rounding.title', 'first.title'],
    ])
      say(`foreignPaidBefore.${key}`);
    say('foreignPaidBefore.leftOut.next');
    say('foreignPaidBefore.close');
    say('close.rates.accountant', { count: '3' });
    say('close.rates.forTheRest');
    say('close.paidTwice.title', { count: '2' });
    say('close.paidTwice.next');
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
