/**
 * Task ga9 (issue 169): wholeParts' `keep` (WholeText's `keep`), the words
 * a caller keeps whole as they are, before the rule runs on the rest. The
 * sg lane's `unbroken` (word joiners at every hyphen) is retired for it:
 * a hyphenated list name ("separate-source") is a span now, so a copy
 * carries no joiner.
 */
import fs from 'fs';
import path from 'path';
import test from 'tape';
import { defineComponent, h } from 'vue';
import { createSSRApp } from 'vue';
import { renderToString } from 'vue/server-renderer';
import { WHOLE, wholeParts } from '../src/lib/format';
import { hyphenWords } from '../src/lib/sgCitLists';
import * as sg from '../src/lib/sgCitLists';
import * as sgId from '../src/lib/sgIdentifiers';
import { LANGUAGES } from '../src/locales';
import { loadSfc } from './sfc';

type Part = { text: string; whole: boolean };
/**
 * The rule alone, as wholeParts was before ga9 (master 04a69b8a), written
 * again here from its exported pattern: what every caller without `keep`
 * must still get, part for part.
 */
function before(text: string): Part[] {
  const parts: Part[] = [];
  let at = 0;
  for (const m of text.matchAll(WHOLE)) {
    const i = m.index ?? 0;
    if (i > at) parts.push({ text: text.slice(at, i), whole: false });
    parts.push({ text: m[0], whole: true });
    at = i + m[0].length;
  }
  if (at < text.length) parts.push({ text: text.slice(at), whole: false });
  return parts;
}
/** Every message in en, vi and pl, and the values the pages pass in. */
const CORPUS = [
  ...LANGUAGES.flatMap((l) =>
    Object.values(l.messages as Record<string, string>)
  ),
  'Closed to 2026-12-15 by the owner',
  'From 2026-04 – 2027-03',
  'SINV-1003, JV-SAMPLE-2001 and HTX-PB-0001 wait',
  'Decree 252/2026/NĐ-CP, Art. 32(2)(b), lines [21]–[24]',
  'Sổ chi tiết doanh thu (S2a-HKD), VN-S2a-HKD, B01a-DNN',
  'at 2026-12-15 19:43 (Ho Chi Minh)',
  '“Rent” is also in the separate-source list.',
  '',
  ' ',
  '  two  spaces\tand a tab\n',
];
const WHOLE_TEXT = path.resolve(__dirname, '../src/components/WholeText.vue');
/** WholeText's template as it was before ga9 (no `keep`). */
const BEFORE_TEMPLATE = defineComponent({
  props: { text: { type: String, default: '' } },
  setup(props) {
    return () =>
      h(
        'span',
        before(props.text ?? '').map((p) =>
          p.whole ? h('span', { class: 'whitespace-nowrap' }, p.text) : p.text
        )
      );
  },
});
const html = (c: unknown, props: Record<string, unknown>) =>
  renderToString(createSSRApp(c as never, props));

test('task ga9: wholeParts keeps the words asked for whole, and the rule still runs around them', (t) => {
  t.deepEqual(
    wholeParts('“Rent” is also in the separate-source list, saved 2026-12-03', [
      'separate-source',
    ]),
    [
      { text: '“Rent” is also in the ', whole: false },
      { text: 'separate-source', whole: true },
      { text: ' list, saved ', whole: false },
      { text: '2026-12-03', whole: true },
    ],
    'the word kept, and the ISO date by the rule'
  );
  t.deepEqual(
    wholeParts('non-taxable or non-taxable', ['non-taxable']).filter(
      (p) => p.whole
    ),
    [
      { text: 'non-taxable', whole: true },
      { text: 'non-taxable', whole: true },
    ],
    'each time it occurs'
  );
  t.deepEqual(
    wholeParts('the non-deductible list', ['non-deductible', 'deductible']),
    [
      { text: 'the ', whole: false },
      { text: 'non-deductible', whole: true },
      { text: ' list', whole: false },
    ],
    'the longer word first, where two overlap'
  );
  t.deepEqual(
    wholeParts('SINV-1003 and non-taxable', []),
    wholeParts('SINV-1003 and non-taxable'),
    'no words: as before'
  );
  t.deepEqual(
    wholeParts('a-b c', ['']),
    [{ text: 'a-b c', whole: false }],
    'an empty word is no word'
  );
  t.deepEqual(wholeParts('', ['x']), [], 'nothing for nothing');
  t.end();
});

test('task ga9: hyphenWords takes only the hyphenated words of a list’s name', (t) => {
  t.deepEqual(hyphenWords('the separate-source list'), ['separate-source']);
  t.deepEqual(hyphenWords('the non-deductible list'), ['non-deductible']);
  t.deepEqual(
    hyphenWords('danh sách thu nhập không chịu thuế'),
    [],
    'Vietnamese: none'
  );
  t.deepEqual(hyphenWords('lista dochodów nie-opodatkowanych'), [
    'nie-opodatkowanych',
  ]);
  t.deepEqual(
    hyphenWords('2026-12-03 and - alone'),
    [],
    'not a date, not a dash'
  );
  t.notOk('unbroken' in sg, 'unbroken (word joiners) is retired');
  t.end();
});

test('task ga9 (lead control 2): without keep, wholeParts is the rule alone, part for part, for every message and value', (t) => {
  const differ = CORPUS.filter(
    (s) =>
      JSON.stringify(wholeParts(s)) !== JSON.stringify(before(s)) ||
      JSON.stringify(wholeParts(s, [])) !== JSON.stringify(before(s)) ||
      JSON.stringify(wholeParts(s, [''])) !== JSON.stringify(before(s))
  );
  t.deepEqual(differ, [], `none of ${CORPUS.length} differs`);
  t.ok(CORPUS.length > 3000, 'the three languages’ messages are in it');
  t.end();
});

test('task ga9 (lead control 2): WholeText without keep renders byte for byte as before', async (t) => {
  const now = loadSfc(WHOLE_TEXT);
  const differ: string[] = [];
  for (const text of CORPUS.slice(0, 400).concat(CORPUS.slice(-12))) {
    const a = await html(now, { text });
    const b = await html(BEFORE_TEMPLATE, { text });
    // Vue's SSR marks fragments with comments; the old template's v-for
    // fragment is matched by stripping those marks on both sides only.
    const plain = (x: string) => x.replace(/<!--\[-->|<!--\]-->/g, '');
    if (plain(a) !== plain(b)) differ.push(text);
    if ((await html(now, { text, keep: [] })) !== a)
      differ.push(`keep=[]: ${text}`);
  }
  t.deepEqual(differ, [], 'the same HTML');
  t.end();
});

test('task ga9 (lead control 2): with keep, the parts join back to the text exactly; matching is exact, leftmost then longest, never overlapping, and the order given doesn’t matter', (t) => {
  const keeps = [
    ['separate-source'],
    ['non-taxable', 'non-deductible'],
    ['S2a-HKD', 'VN-S2a-HKD'],
    ['list', 'is'],
    [' ', 'a'],
  ];
  const joined: string[] = [];
  const order: string[] = [];
  for (const s of CORPUS)
    for (const k of keeps) {
      const parts = wholeParts(s, k);
      if (parts.map((p) => p.text).join('') !== s) joined.push(`${k}: ${s}`);
      const back = wholeParts(s, [...k].reverse());
      if (JSON.stringify(parts) !== JSON.stringify(back))
        order.push(`${k}: ${s}`);
    }
  t.deepEqual(
    joined,
    [],
    'nothing added, dropped or moved: a copy is the text'
  );
  t.deepEqual(order, [], 'the same parts whatever the order of keep');
  t.deepEqual(
    wholeParts('Non-taxable, non-taxable', ['non-taxable']).filter(
      (p) => p.whole
    ),
    [{ text: 'non-taxable', whole: true }],
    'exact: another case is another word'
  );
  t.deepEqual(
    wholeParts('see VN-S2a-HKD', ['S2a-HKD', 'VN-S2a-HKD']),
    [
      { text: 'see ', whole: false },
      { text: 'VN-S2a-HKD', whole: true },
    ],
    'leftmost: the longer word starting first'
  );
  t.deepEqual(
    wholeParts('abcd', ['bcd', 'ab']),
    [
      { text: 'ab', whole: true },
      { text: 'cd', whole: false },
    ],
    'leftmost first: the later word overlapping it is not kept'
  );
  t.deepEqual(
    wholeParts('xaby', ['ab', 'aby']),
    [
      { text: 'x', whole: false },
      { text: 'aby', whole: true },
    ],
    'at one place, the longest'
  );
  t.end();
});

test('issue 169 (task cl1): no page swaps a hyphen for a look-alike: a number copied from it is the number', (t) => {
  const src = path.resolve(__dirname, '../src');
  // The character itself, or written as an escape or an HTML entity. The
  // locales are left out: there it is in a form's printed name ("1099-NEC"),
  // never in a value of the owner's.
  const SWAP = /\u2011|\\u\{?2011\}?|&#8209;|&#x2011;/i;
  const walk = (dir: string): string[] =>
    fs
      .readdirSync(path.join(src, dir), { withFileTypes: true })
      .flatMap((e) =>
        e.isDirectory() ? walk(`${dir}${e.name}/`) : [`${dir}${e.name}`]
      );
  const files = walk('').filter(
    (f) => /\.(vue|ts)$/.test(f) && !f.startsWith('locales/')
  );
  t.ok(files.length > 400, `it reads the pages (${files.length} files)`);
  t.deepEqual(
    files.filter((f) => SWAP.test(fs.readFileSync(path.join(src, f), 'utf8'))),
    [],
    'keep a number whole with WholeText (its `keep`), which copies as it was typed'
  );
  t.deepEqual(
    ["'\\u2011'", "'\u2011'", '&#8209;', "'-'", "'\u2013'"].map((x) =>
      SWAP.test(x)
    ),
    [true, true, true, false, false],
    'each way of writing it is caught; a hyphen and a dash are not'
  );
  t.deepEqual(
    sgId.wholeNumbers('M2-1234567-K', null, '', undefined, '9'.repeat(25)),
    ['M2-1234567-K'],
    'a number of a normal length is kept on one line, a longer text may break'
  );
  t.end();
});
