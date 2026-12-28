/**
 * Issue 407: the approval page of an exempt sale whose lines leave out their
 * item's usual sales tax: which lines and what to check, with and without a
 * certificate; after the decision the facts only. In en, vi and pl.
 * Synthetic values only (rule 9).
 */
import path from 'path';
import test from 'tape';
import { translate } from '../src/lib/i18n';
import type { Lang } from '../src/lib/i18n';
import { cancelNotApprovable } from '../src/lib/rejectedBefore';
import { session } from '../src/lib/session';
import { mountPage, renderSfc, settle } from './sfc';

const line = (n: number) => ({ line: n, item: 'Bolts', tax: 'FL 6%' });
const NOTE = { customer: 'Buyer', certificate: 'EX-1', lines: [line(1)] };

test('the notice, in three languages', async (t) => {
  const was = session.lang;
  for (const lang of ['en', 'vi', 'pl'] as Lang[]) {
    session.lang = lang;
    const say = (key: string) => translate(lang, `taxLeftOut.${key}`);
    const html = async (notes: unknown[], decided = false) => {
      const file = path.resolve(
        __dirname,
        '../src/components/TaxLeftOutNotice.vue'
      );
      const out = (await renderSfc(file, { notes, decided }))
        .replace(/<!--[\s\S]*?-->/g, '')
        .replace(/<[^>]+>/g, ' ')
        .replace(/\s+/g, ' ');
      t.notOk(/[{}]|taxLeftOut\./.test(out), `${lang}: nothing left open`);
      return out;
    };
    const one = await html([NOTE]);
    for (const x of ['Buyer', 'EX-1', 'Bolts', 'FL 6%', say('check')])
      t.ok(one.includes(x), `${lang}: ${x}`);
    t.notOk(one.includes(say('checkBare')), 'it has a certificate');
    const bare = await html([{ ...NOTE, certificate: null }]);
    t.ok(bare.includes(say('checkBare')), `${lang}: ask for one`);
    t.notOk(bare.includes(say('check')), 'nothing about a certificate it has');
    const many = await html([
      { ...NOTE, lines: [1, 2, 3, 4, 5, 6, 7].map(line) },
    ]);
    t.equal(many.split('Bolts').length - 1, 5, 'five are named');
    t.ok(many.includes(translate(lang, 'taxLeftOut.more', { n: '2' })), 'more');
    t.ok(
      many.includes(translate(lang, 'taxLeftOut.all', { n: '7' })),
      'and a button for all'
    );
    const since = await html([
      { ...NOTE, lines: [line(1), { ...line(2), since: true }] },
    ]);
    const { item, tax } = line(2);
    t.ok(
      since.includes(
        translate(lang, 'taxLeftOut.lineSince', { line: '2', item, tax })
      ),
      'one that came since the request'
    );
    t.ok(one.includes(say('owed')), `${lang}: what is owed if it doesn’t`);
    const done = await html([NOTE], true);
    t.ok(done.includes('FL 6%') && !done.includes(say('check')), 'the facts');
    t.notOk(done.includes(say('owed')), 'nothing left to do');
    const two = await html([
      { ...NOTE, name: 'SINV-1021' },
      { ...NOTE, certificate: null, name: 'SINV-1024' },
    ]);
    t.ok(two.includes('SINV-1021') && two.includes('SINV-1024'), 'a batch');
    t.ok(two.includes(translate(lang, 'exemptionMoved.batch')), 'as a whole');
    const at = ['SINV-1021', say('check'), 'SINV-1024', say('checkBare')];
    const order = at.map((x) => two.indexOf(x));
    t.deepEqual(
      order,
      [...order].sort((x, y) => x - y),
      'each check under its own sale'
    );
  }
  t.equal(
    cancelNotApprovable({ reason: 'TAX_LEFT_OUT_NEEDS_PERSON' }, (key) =>
      translate('en', key)
    ),
    translate('en', 'taxLeftOut.personOnly'),
    'what a Delegate is told'
  );
  session.lang = was;
});

test('lines that do have sales tax, in three languages', async (t) => {
  const was = session.lang;
  for (const lang of ['en', 'vi', 'pl'] as Lang[]) {
    session.lang = lang;
    const say = (key: string) => translate(lang, `exemptTaxed.${key}`);
    const html = async (notes: unknown[]) => {
      const file = path.resolve(
        __dirname,
        '../src/components/TaxLeftOutNotice.vue'
      );
      return (await renderSfc(file, { notes, taxed: true }))
        .replace(/<!--[\s\S]*?-->/g, '')
        .replace(/<[^>]+>/g, ' ')
        .replace(/\s+/g, ' ');
    };
    const one = await html([NOTE]);
    for (const x of ['Buyer', 'EX-1', 'Bolts', 'FL 6%', say('check')])
      t.ok(one.includes(x), `${lang}: ${x}`);
    t.ok(one.includes(say('title')), 'its own title');
    t.notOk(
      one.includes(translate(lang, 'taxLeftOut.owed')),
      'nobody owes tax that is charged'
    );
    const bare = await html([{ ...NOTE, certificate: null }]);
    t.ok(bare.includes(say('checkBare')) && !bare.includes(say('check')));
    const two = await html([
      { ...NOTE, name: 'SINV-1021' },
      { ...NOTE, lines: [line(1), line(2)], name: 'SINV-1024' },
    ]);
    t.ok(two.includes('SINV-1021') && two.includes('SINV-1024'), 'a batch');
    t.notOk(/[{}]|exemptTaxed\./.test(one + bare + two), 'nothing left open');
  }
  session.lang = was;
});

test('a Delegate isn’t offered Approve, and is told why', async (t) => {
  const was = session.lang;
  session.lang = 'en';
  const page = await mountPage(
    path.resolve(__dirname, '../src/components/DecidePanel.vue'),
    {
      props: {
        ...{ id: 'APR-0007', status: 'pending', blockers: [] },
        taxLeftOut: true,
        confirm: { kind: 'single', schemaName: 'SalesInvoice', name: 'X-1' },
        quickReasons: ['decide.quick.checked'],
      },
      mocks: {
        'lib/useApi': { api: {}, token: () => '', handleError: String },
      },
    }
  );
  t.equal(page.byTest('approve').length, 1, 'a person may');
  session.decider.kind = 'delegate';
  await settle(4);
  t.equal(page.byTest('approve').length, 0);
  t.equal(page.byTest('reject').length, 1, 'rejecting is always offered');
  t.equal(
    page.text('approve-person-only'),
    translate('en', 'taxLeftOut.personOnly')
  );
  page.unmount();
  session.decider.kind = 'human';
  session.lang = was;
  t.end();
});
