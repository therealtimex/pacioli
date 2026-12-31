/**
 * Issue 379: what Month end says about debit notes whose goods haven't gone
 * back, and goods that went back with no debit note. Rendered on the server;
 * the figures are the gallery's, made up.
 */
import path from 'path';
import test from 'tape';
import { createSSRApp, h } from 'vue';
import type { DefineComponent } from 'vue';
import { renderToString } from '@vue/server-renderer';
import {
  BACKS_WITHOUT_NOTE,
  MATCHED_AT_OTHER_PRICE,
  WAITING_NOTES,
} from '../gallery/sample/waitingNotes';
import { setLang } from '../src/lib/session';
import { loadSfc } from './sfc';

async function said(file: string, props: Record<string, unknown>) {
  const links: string[] = [];
  const notice = loadSfc(
    path.resolve(__dirname, `../src/components/${file}.vue`)
  ) as DefineComponent;
  const app = createSSRApp({
    render: () => h(notice, { currency: 'VND', ...props }),
  });
  app.component('RouterLink', {
    props: ['to'],
    setup(props: Record<string, unknown>, { slots }) {
      links.push((props.to as { params: { name: string } }).params.name);
      return () => h('a', slots.default?.());
    },
  });
  const html = await renderToString(app);
  const text = html
    .replace(/<!--.*?-->/g, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\u2060/g, '')
    .replace(/\s+/g, ' ');
  return { text, links };
}

test('379: an amount that can’t be worked out is said, never as zero', async (t) => {
  const documents = WAITING_NOTES.documents.map((n) => ({
    ...n,
    others: n.others.map(({ since, ...o }) => ({
      ...o,
      ...(since ? { since: { ...since, most: undefined } } : {}),
    })),
  }));
  const { text } = await said('WaitingNotesNotice', {
    list: { ...WAITING_NOTES, documents },
  });
  t.match(
    text,
    /whether the difference matters\. Pacioli can’t work out how much it is, in the stock and the cost of goods sold\. Otherwise,/
  );
  t.notOk(/ at most, in the stock/.test(text), 'and no amount');
  t.end();
});

test('379: a debit note that waits, with what may have happened', async (t) => {
  const { text, links } = await said('WaitingNotesNotice', {
    list: WAITING_NOTES,
  });
  t.deepEqual(links, [
    'PINV-1006',
    'PREC-1007',
    'PINV-1006',
    'PREC-1007',
    'PREC-1007',
    'PREC-1007',
    'SHPM-1021',
    'SHPM-1022',
    'SHPM-1024',
    'PINV-1011',
    'PINV-1013',
    'PREC-1015',
    'PINV-1014',
    'PREC-1013',
    'PINV-1017',
    'PINV-1018',
  ]);
  t.ok(/PINV-1006 .*3 of Gạch men 60x60, \D*300,000/.test(text), 'the amount');
  t.ok(/3 of Gạch men 60x60 went back at \D*80,000/.test(text), 'other price');
  t.ok(
    /If they are the same goods, .*SHPM-1024 and 2 more ?\)\. .*60,000/.test(
      text
    ),
    'sold since: the question first, then what is at stake'
  );
  t.ok(
    /Are they the same goods\? PINV-1006 was approved by Nguyễn Thị Mẫu, .*after PREC-1007 had been entered\. If it was checked then that these are other goods, leave PREC-1007 as it is\. .* still need an answer\. If they are the same goods, /.test(
      text
    ),
    'after the question: who approved it, and what stays open'
  );
  t.equal(text.split('was approved by').length, 2, 'only for that one');
  t.ok(/Show repair steps/.test(text), 'the steps are behind a control');
  t.notOk(/last one entered first/.test(text), 'closed at first');
  t.ok(/Sơn trắng 5L: only 1 left in stock/.test(text), 'fewer in stock');
  t.ok(/after this period, has these goods/.test(text), 'a later return');
  t.ok(
    /PREC-1013 ?\), and no bill was for them\. .*nothing is missing/.test(text),
    'same price'
  );
  t.ok(
    /still go back\?.*gone back\?.*only lower the price\?/.test(text),
    'the three questions, once'
  );
  t.notOk(/year is closed/.test(text), 'nothing about the year');
  const year = await said('WaitingNotesNotice', {
    list: WAITING_NOTES,
    isYearEnd: true,
  });
  t.ok(/before the year is closed/.test(year.text), 'at the year’s end');
  t.end();
});

test('473: a debit note for goods that may never have come', async (t) => {
  const one = async (names: string[]) => {
    const documents = WAITING_NOTES.documents.filter((x) =>
      names.includes(x.name)
    );
    return (
      await said('WaitingNotesNotice', {
        list: { ...WAITING_NOTES, documents },
      })
    ).text;
  };
  const none = await one(['PINV-1017']);
  t.match(none, /1 of Bột trét tường 40 kg, with no amount on 3389/, 'none');
  t.match(none, /Up to 1 of Bột trét tường 40 kg may never have come/, 'units');
  t.match(
    none,
    /Did none of a note’s goods ever come, were they never entered into your stock, and is no amount named beside it\?.*Check the bill and the debit note separately\..*only some of them never come,.*still go back\?/,
    'asked first'
  );
  t.notOk(/ 0/.test(none.replace(/40 kg/g, '')), 'never as zero');
  const some = await one(['PINV-1018']);
  t.match(some, /5 of Đinh thép hộp 1 kg, \D*135,000/, 'what is there');
  t.match(some, /Up to 2 of Đinh thép hộp 1 kg may never have come/, 'and two');
  const all = await one(['PINV-1011', 'PINV-1013']);
  t.notOk(/never/.test(all), 'not asked where all came');
  t.end();
});

test('379: goods that went back with no debit note', async (t) => {
  const { text, links } = await said('BacksWithoutNoteNotice', {
    list: BACKS_WITHOUT_NOTE,
  });
  t.deepEqual(links, [
    ...['PREC-1008', 'PREC-1010', 'PREC-1012', 'PINV-1016'],
    ...['PREC-1018', 'PINV-1019', 'PINV-1019', 'PREC-1021'],
  ]);
  t.equal(text.split('this holds only if').length, 2, 'asked about: only one');
  t.equal(text.split('is an average').length, 2, 'an average: only one');
  t.ok(/you still owe about \D*209,000/.test(text), 'and its amount says so');
  t.equal(text.split('owe about').length, 2, 'the others don’t');
  t.ok(/you still owe \D*220,000/.test(text), 'the bill isn’t paid');
  t.ok(
    /\D*110,000\D* with VAT\. Only \D*49,500\D* of the bill/.test(text),
    'the bill is paid in part'
  );
  t.ok(/The supplier owes you \D*330,000/.test(text), 'the bill is paid');
  t.ok(/don’t enter it again/.test(text), 'a later note');
  t.end();
});

test('379: the same in the other languages', async (t) => {
  for (const lang of ['vi', 'pl'] as const) {
    setLang(lang);
    for (const [file, list] of [
      ['WaitingNotesNotice', WAITING_NOTES],
      ['BacksWithoutNoteNotice', BACKS_WITHOUT_NOTE],
    ] as const) {
      const { text } = await said(file, { list, isYearEnd: true });
      t.notOk(/\{\w+\}|close\./.test(text), `${lang}: ${file} is whole`);
    }
  }
  setLang('en');
  t.end();
});

test('452: a debit note for goods at another price: are they the same?', async (t) => {
  const list = MATCHED_AT_OTHER_PRICE;
  const { text, links } = await said('MatchedGoodsNotice', { list });
  t.deepEqual(
    [...new Set(links)].sort(),
    ['PINV-1021', 'PINV-1024', 'PINV-1031', 'PINV-1033'],
    'the debit notes are links'
  );
  t.match(text, /Two debit notes are in: PINV-1031 .* and PINV-1033/, 'both');
  t.match(text, /Up to 164.000.* can stand on the wrong one/, 'if sold since');
  t.equal(text.match(/right together/g)?.length, 1, 'for that one alone');
  const { amount: _, ...unsure } = list.documents[0];
  const { text: none } = await said('MatchedGoodsNotice', {
    list: { count: 1, documents: [unsure] },
  });
  t.match(none, /isn’t right until/, 'no amount where it can’t be told');
  t.notOk(/\{|undefined| 0 /.test(none), 'and none is shown');
  t.match(text, /too high/, 'the first adds to the stock');
  t.match(text, /too low/, 'the second takes off it');
  t.notOk(/-30/.test(text), 'without a minus');
  t.equal(
    text.match(/asks this only once more/g)?.length,
    1,
    'it comes again for the first alone'
  );
  for (const lang of ['vi', 'pl', 'en'] as const) {
    setLang(lang);
    const { text: its } = await said('MatchedGoodsNotice', { list });
    t.notOk(
      /[{}]|undefined|close\.matched/.test(its),
      `every word filled, ${lang}`
    );
  }
  t.end();
});
