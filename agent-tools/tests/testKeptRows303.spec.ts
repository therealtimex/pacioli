/**
 * Issue 303: the comparison by itself. Only the same plain values, in the same
 * order and number, are the kept ones. Made-up values.
 */
import test from 'tape';
import { KeptRows, RawRow } from '../keptRows';

const FIELDS = ['name', 'position', 'text'];
const rowsOf = (): RawRow[] => [
  { name: 'a', position: 1, text: 'one' },
  { name: 'b', position: 2, text: null },
];
const HEAD = ['batch', 2, 'hash'];

test('303: the same rows, and any change', (t) => {
  const kept = new KeptRows(FIELDS);
  t.notOk(kept.same(HEAD, rowsOf()), 'nothing is kept at first');
  const given = rowsOf();
  kept.keep(HEAD, given);
  t.ok(kept.same(HEAD, rowsOf()), 'the same values');
  t.ok(
    kept.same(
      HEAD,
      rowsOf().map((r) => ({ ...r, consumedAt: 'now' }))
    ),
    'a field that isn’t checked'
  );
  const [a, b] = rowsOf();
  const changes: [string, unknown[], RawRow[]][] = [
    ['another head', ['batch', 2, 'other'], [a, b]],
    ['a number for its text', ['batch', '2', 'hash'], [a, b]],
    ['a row less', HEAD, [a]],
    ['a row more', HEAD, [a, b, b]],
    ['another order', HEAD, [b, a]],
    ['a value', HEAD, [a, { ...b, name: 'c' }]],
    ['one more space', HEAD, [{ ...a, text: 'one ' }, b]],
    ['a text for its number', HEAD, [{ ...a, position: '1' }, b]],
    ['no value for null', HEAD, [a, { name: 'b', position: 2 }]],
    ['an empty text for null', HEAD, [a, { ...b, text: '' }]],
    ['bytes for their text', HEAD, [{ ...a, text: Buffer.from('one') }, b]],
    [
      'a text moved to the next field',
      HEAD,
      [{ ...a, name: '', text: 'a' }, b],
    ],
  ];
  for (const [what, head, rows] of changes)
    t.notOk(kept.same(head, rows), what);
  t.ok(kept.same(HEAD, rowsOf()), 'asking changes nothing');

  given[0].text = 'changed since';
  t.ok(kept.same(HEAD, rowsOf()), 'a copy: the rows given can change');
  t.notOk(kept.same(HEAD, given));
  t.deepEqual(Object.keys(kept), ['fields', 'most'], 'and nothing shows it');

  kept.drop();
  t.notOk(kept.same(HEAD, rowsOf()), 'dropped');
  t.end();
});

test('303: what isn’t kept', (t) => {
  for (const value of [
    Buffer.from('x'),
    new Date(0),
    true,
    {},
    [],
    undefined,
    1n,
  ]) {
    const kept = new KeptRows(FIELDS);
    kept.keep(HEAD, rowsOf());
    const rows = [{ name: 'a', position: 1, text: value }];
    kept.keep(HEAD, rows);
    t.notOk(
      kept.same(HEAD, rows),
      `${typeof value}: only text, numbers and null`
    );
    t.notOk(kept.same(HEAD, rowsOf()), 'nor what was kept before');
  }
  // 'batch' and 'hash', 'a' and 'one', 'b': 14 characters.
  for (const [most, is] of [
    [14, true],
    [13, false],
  ] as const) {
    const kept = new KeptRows(FIELDS, most);
    kept.keep(HEAD, rowsOf());
    t.equal(kept.same(HEAD, rowsOf()), is, `14 characters, at most ${most}`);
  }
  t.end();
});
