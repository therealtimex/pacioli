/**
 * Issue 345: on the cancel of a journal entry that can't be entered again on
 * its date, the owner reads directly above the decision why, and what to do.
 */
import fs from 'fs';
import path from 'path';
import test from 'tape';
import { dateGoesAbove } from '../src/lib/dateGoes';
import { translate } from '../src/lib/i18n';

const page = fs.readFileSync(
  path.resolve(__dirname, '../src/pages/ApprovalDetail.vue'),
  'utf8'
);
const D = {
  entry: 'JV-1003',
  date: '2026-07-05',
  accounts: [
    { account: 'USD', latest: '2026-07-12' },
    { account: 'EUR', latest: '2026-07-15' },
  ],
  replacement: null,
  note: 'for the agent',
};

test('issue 345: directly above the decision, for who decides', (t) => {
  const at = page.indexOf('dateGoesAbove(approval.dateGoes, t)');
  t.ok(at > 0 && at < page.indexOf('<DecidePanel'));
  const box = page.slice(page.lastIndexOf('<NoticeAbove', at), at);
  t.ok(box.includes('!approval.decision && !reader && approval.dateGoes'), box);
  t.end();
});

test('issue 345: every account, and the words in three languages', (t) => {
  for (const [lang, keep, twice, usd, eur] of [
    [
      'en',
      '“Keep this document”',
      'corrected twice',
      '2026-07-12',
      '2026-07-15',
    ],
    ['vi', '“Giữ chứng từ này”', 'sửa hai lần', '2026-07-12', '2026-07-15'],
    ['pl', '„Zachowaj ten dokument”', 'dwa razy', '12.07.2026', '15.07.2026'],
  ] as const) {
    const tt = (key: string, params?: Record<string, string | number>) =>
      translate(lang, key, params);
    const text = dateGoesAbove(D, tt);
    for (const [account, latest] of [
      ['USD', usd],
      ['EUR', eur],
    ]) {
      const said = tt('dateGoes.upTo', { account, date: latest });
      t.ok(text.includes(said), `${lang}: ${said}`);
    }
    t.ok(text.includes(keep), 'names the button as it is');
    t.ok(text.includes(twice), 'and why not to approve the cancel too');
    t.notOk(/[{}]/.test(text) || text.includes('for the agent'), 'filled in');
    const other = dateGoesAbove({ ...D, replacement: 'JV-1009' }, tt);
    t.equal(other.split('JV-1009').length, 3, `${lang}: ${other}`);
    t.notOk(other.includes(keep), 'no advice to keep it after a new entry');
    t.ok(other.startsWith(text.split(tt('dateGoes.filed'))[0]), 'the rest');
    t.ok(text.includes(tt('dateGoes.filed')), 'the accountant first');
    t.ok(other.includes(tt('dateGoes.filed')), 'in both');
    t.ok(tt('dateGoes.title') !== 'dateGoes.title', 'has a title');
  }
  t.end();
});
