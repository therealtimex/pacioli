/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 427: the return after an old month with VAT below 33311, on the page,
 * with the server's own answers on a synthetic company: what is empty, which
 * return it asks for, and what is there once that is recorded.
 */
import path from 'path';
import test from 'tape';
import { company } from '../../agent-tools/tests/below33311Company427';
import { Any, closeAll } from '../../agent-tools/tests/vatCompany287';
import { at, belowAt } from '../../agent-tools/tests/vatReturnMoment';
import type { Lang } from '../src/lib/i18n';
import type { VatReturn } from '../src/lib/vatReturn';
import { fileNotices } from '../src/lib/vatReturnNotices';
import { allNodes, mountPage, textOf } from './sfc';
import type { TestNode } from './sfc';
import { globalsNow, takeBack } from './takeBack';

const SHEET = path.resolve(__dirname, '../src/components/VatReturnSheet.vue');

test('issue 427: the page asks for one return', async (t) => {
  const c = await company();
  await at('2026-11-25T03:00:00.000Z', async () => {
    await c.bill('2026-10-05', 8);
    await c.sale('2026-10-06', 5, 'Chính');
    await c.sale('2026-10-07', 1, 'Dưới');
    await c.bill('2026-11-05', 9);
  });
  await c.update();
  await belowAt(c.fyo, '2026-11-26T03:00:00.000Z');

  const before = globalsNow();
  const g = globalThis as Any;
  if (typeof navigator === 'undefined')
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: { language: 'en' },
    });
  if (!('window' in g))
    g.window = {
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      matchMedia: () => ({ matches: false }),
    };
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const s =
    require('../src/lib/session') as typeof import('../src/lib/session');
  before.lang = s.session.lang;
  s.signIn('synthetic-owner-key', 'Sample Owner', 'approver', null, 'owner');

  const open = async (period: string, lang: Lang = 'en') => {
    s.session.lang = lang;
    const ret = (await c.read('get_vat_return', { period })) as VatReturn;
    const { root } = (await mountPage(SHEET, { props: { ret } })) as Any;
    const all = allNodes(root) as TestNode[];
    const by = (name: string) =>
      all.filter((n) => n.props?.['data-test'] === name);
    const said = by('vat-return-not-filled')
      .map((n) => textOf(n))
      .join(' ');
    return {
      ret,
      said,
      link: by('vat-return-not-filled-open').map((n) =>
        [textOf(n), JSON.stringify(n.props?.to ?? n.props?.href)].join(' ')
      ),
      source: by('source')
        .map((n) => textOf(n))
        .join(' '),
      note: by('vat-return-below-33311').map((n) => textOf(n).trim()),
    };
  };

  const nov = await open('2026-11');
  t.match(nov.said, /\[22\].*since the update, Pacioli counts VAT on sales/s);
  t.match(nov.said, /Record the return for .*October.* as you filed it/s);
  t.equal(nov.link.length, 1, 'one link');
  t.match(nov.link[0], /October.*2026-10/s);
  t.deepEqual(nov.note, [], 'nothing of it in November itself');
  const file = fileNotices(
    nov.ret,
    (k, p) => `${k} ${p?.period ?? ''}`,
    String
  );
  t.match(file[0], /\[22\].*vatReturn\.notFilled\.22belowOld 2026-10/);

  const oct = await open('2026-10');
  t.equal(oct.link.length, 0, 'October itself asks for none');
  t.match(
    oct.note[0],
    /100[,.]000.*VAT chi nhánh.*counted already.*record the ret/s
  );
  for (const [lang, words] of [
    ['vi', /ghi nhận tờ khai/],
    ['pl', /[Zz]apisz/],
  ] as const) {
    t.match((await open('2026-11', lang)).said, words, lang);
    t.match((await open('2026-10', lang)).note[0], words, lang);
  }

  // December asks for October too: with that one it can be worked out.
  const dec = await open('2026-12');
  t.match(dec.link[0], /October.*2026-10/s);
  t.match(dec.said, /Record each return when you file it/);
  t.doesNotMatch(dec.said, /then they are worked out/, 'no promise');

  await c.filed('2026-10', { '40': 0, '43': 0.3 });
  const later = await open('2026-12');
  t.match(
    later.link[0],
    /November.*2026-11/s,
    'filed without: [37] is to come'
  );
  t.match(later.said, /then they are worked out/);
  const known = await open('2026-11');
  t.equal(known.link.length, 0, 'recorded: nothing is asked');
  t.equal(
    known.ret.indicators.find((i) => i.id === '22')?.value,
    '300000.00',
    'its [43]'
  );
  t.doesNotMatch((await open('2026-10')).note[0], /record the return/);

  // Settled in November's [37]: January goes by Pacioli's own December.
  await c.filed('2026-11', { '40': 0, '43': 1.1, '37': 0.1 });
  for (const [lang, words] of [
    ['en', /As Pacioli makes the return for December 2026\. If you filed it/],
    ['vi', /Theo tờ khai kỳ .*12.*do Pacioli lập/],
    ['pl', /jak ją liczy Pacioli/],
  ] as const) {
    const jan = await open('2027-01', lang);
    t.equal(jan.link.length, 0, 'nothing is asked');
    t.match(jan.source, words, lang);
    t.match(
      fileNotices(jan.ret, (k, p) => `${k} ${p?.period ?? ''}`, String)[0],
      /\[22\]: vatReturn\.source\.returns 2026-12/,
      'on the file as well'
    );
  }
  takeBack(t, before, s);
});

test('close', closeAll);
