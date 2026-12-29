/**
 * Issue 453: a payment dated before exchange rates of a later financial year,
 * on its approval's page: the steps, with many entries folded, or first of all
 * to cancel nothing; and what a late payment takes back of the rates.
 */
import path from 'path';
import test from 'tape';
import { session } from '../src/lib/session';
import { renderSfc } from './sfc';

const LANGS = ['en', 'vi', 'pl'] as const;
const html = async (file: string, props: Record<string, unknown>) =>
  (await renderSfc(path.resolve(__dirname, '../src/components', file), props))
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/&#39;/g, "'");
const words = (h: string) =>
  h
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
const page = (why: string, count: number) =>
  html('CantPostNow.vue', {
    record: { status: 'approved' },
    items: [
      {
        schemaName: 'JournalEntry',
        name: 'JV-1002',
        message: 'SERVER WORDS',
        code: 'FOREIGN_PAYMENT_BEFORE_RATES',
        facts: {
          why,
          invoice: 'SINV-1001',
          date: '2026-12-20',
          rates: Array.from({ length: count }, (_, i) => ({
            name: `JV-${1060 + count - i}`,
            date: `2027-${String(count - i).padStart(2, '0')}-28`,
          })),
        },
      },
    ],
  });

test('the steps, or to cancel nothing, in each language', async (t) => {
  const was = session.lang;
  const seen = new Set<string>();
  for (const lang of LANGS) {
    session.lang = lang;
    for (const why of ['laterYearRates', 'laterYearClosed', 'laterYearPaid']) {
      const h = await page(why, 12);
      const said = words(h);
      seen.add(said);
      t.notOk(/[{}]|cantPost\.|undefined|SERVER WORDS/.test(said), said);
      t.ok(
        said.includes('SINV-1001') && said.includes('12'),
        'which, how many'
      );
      t.ok(
        said.indexOf('JV-1072') < said.indexOf('JV-1061'),
        'the newest first'
      );
      t.notOk(/<details[^>]*\sopen/.test(h), 'twelve are folded');
      const stop = h.indexOf('later-year-stop');
      t.equal(
        stop > 0,
        why !== 'laterYearRates',
        'cancel nothing: said or not'
      );
      t.equal(
        h.includes('cant-post-what'),
        stop < 0,
        'the agent is asked to put it right only where it can'
      );
      if (stop > 0)
        t.ok(stop < h.indexOf('<details'), 'and before the list of entries');
    }
    t.ok(
      /<details[^>]*\sopen/.test(await page('laterYearRates', 2)),
      'two: open'
    );
  }
  session.lang = was;
  t.equal(seen.size, 9, 'each its own words');
  t.end();
});

test('what goes back of the rates, apart from the payment’s own', async (t) => {
  const was = session.lang;
  for (const lang of LANGS) {
    session.lang = lang;
    const said = words(
      await html('ForeignLinesNote.vue', {
        currency: 'VND',
        state: 'will',
        lines: {
          lines: [],
          exchange: { kind: 'gain', amount: '40000.00' },
          takenBack: [
            { kind: 'gain', amount: '160000.00', account: '515 Lãi' },
            { kind: 'loss', amount: '80000.00', account: '635 Lỗ' },
          ],
        },
      })
    );
    t.notOk(/[{}]|foreignLines\.|undefined/.test(said), said);
    for (const x of ['515 Lãi', '635 Lỗ', '160', '80'])
      t.ok(said.includes(x), `${lang}: ${x}`);
  }
  session.lang = was;
  t.end();
});
