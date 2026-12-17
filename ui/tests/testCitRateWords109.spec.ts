/**
 * Issue 109 (task vn11): the CIT return's words for the rate the year before
 * points to, in each language: every reason says its own figures, what the
 * tax here is at, and nothing is left unfilled.
 */
import test from 'tape';
import type { CitReturnIssue } from '../src/lib/citReturn';
import { rateIssueWords } from '../src/lib/citReturn';
import { LANGUAGES } from '../src/locales';

const LOCALES = Object.fromEntries(
  LANGUAGES.map((l) => [l.code, l.messages as Record<string, string>])
);
const money = (v: string) => `<${v}>`;
const issue = (o: Record<string, unknown>): CitReturnIssue => ({
  code: 'CIT_RATE_CHECK',
  message: 'the server’s text',
  priorYear: 2025,
  priorYearTotal: '4000000000',
  months: 12,
  pointsTo: 17,
  stated: null,
  ...o,
});

/** Art. 11(4)(a): the month founded, merged or split is a whole month. */
const WHOLE_MONTH: Record<string, string> = {
  en: 'counts as a whole month (Art. 11(4)(a))',
  vi: 'được tính đủ tháng (Điều 11 khoản 4 điểm a)',
  pl: 'liczy się jako pełny (art. 11 ust. 4 lit. a)',
};

test('each reason in the reader’s language, with its figures', (t) => {
  for (const [lang, m] of Object.entries(LOCALES)) {
    const tr = (k: string, p: Record<string, string | number> = {}) => {
      t.ok(m[k], `${lang}: ${k}`);
      return (m[k] ?? '').replace(/\{(\w+)\}/g, (_, n: string) =>
        String(p[n] ?? `{${n}}`)
      );
    };
    const say = (o: Record<string, unknown>) =>
      rateIssueWords(issue(o), 2026, tr, money);
    const cases: [string, Record<string, unknown>, string[]][] = [
      ['lower', { why: 'lower' }, ['2025', '<4000000000>', '17%', '20%']],
      [
        'differs',
        { why: 'differs', stated: 15 },
        ['2025', '<4000000000>', '17%', '15%'],
      ],
      [
        'differs, some months',
        { why: 'differs', stated: 15, months: 7 },
        ['2025', '<4000000000>', '17%', '15%', '7'],
      ],
      [
        'nothing booked',
        { why: 'nothingBooked', months: 0, pointsTo: null },
        ['2025', '2026', '15%', '17%', '20%'],
      ],
      [
        'some months',
        { why: 'someMonths', months: 7, pointsTo: null },
        ['2025', '<4000000000>', '7', '12', WHOLE_MONTH[lang]],
      ],
      ['left out', { why: 'leftOut', pointsTo: null }, ['2025', 'VND']],
    ];
    const seen = new Set<string>();
    for (const [name, o, parts] of cases) {
      const w = say(o);
      seen.add(w);
      for (const p of parts) t.ok(w.includes(p), `${lang}, ${name}: ${p}`);
      t.notOk(/[{}]|NaN|null|undefined/.test(w), `${lang}, ${name}: filled`);
    }
    t.equal(seen.size, cases.length, `${lang}: each reason has its own words`);
    t.ok(
      say({ why: 'nothingBooked', stated: 15, months: 0 }).endsWith(
        m['citReturn.issue.rate.atGiven'].replace('{given}', '15')
      ),
      `${lang}: with a rate given, the tax is said to be at that rate`
    );
    t.equal(say({ why: 'other' }), 'the server’s text', `${lang}: unknown`);
  }
  t.end();
});
