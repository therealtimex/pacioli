/**
 * Issue 308: recurring documents' periods that nobody billed or booked, on
 * their page: every reason in en, vi and pl with nothing left open, each said
 * once; who may answer. Synthetic values only (rule 9).
 */
import path from 'path';
import test from 'tape';
import type {
  RecurringCause,
  RecurringOpenPeriod,
  RecurringOpenTemplate,
} from '../../agent-tools/viewTypes';
import {
  ANSWERED,
  BILL,
  ENDED,
  MOVED,
  SALE,
  WAGES,
} from '../gallery/recurringOpenSample';
import { translate } from '../src/lib/i18n';
import type { Lang } from '../src/lib/i18n';
import {
  byWhy,
  maybeWords,
  mayBeFiled,
  templateLine,
} from '../src/lib/recurringOpen';
import { session } from '../src/lib/session';
import { mountPage, settle, textOf } from './sfc';

const LANGS: Lang[] = ['en', 'vi', 'pl'];
const CAUSES: RecurringCause['is'][] = [
  ...(['closed', 'again', 'account', 'party'] as const),
  ...(['vatCut', 'taxSide', 'exempt', 'other'] as const),
];
const WHYS: RecurringOpenPeriod['why'][] = [
  ...(['notRun', 'discarded', 'notAsked', 'declined', 'notPosted'] as const),
];
const day = (d: string) => `<${d}>`;
const num = (n: number) => String(n);

test('every reason and line has its words, in three languages', (t) => {
  for (const lang of LANGS) {
    const say = (key: string, v?: Record<string, string>) =>
      translate(lang, key, v);
    const isWhole = (s: string) =>
      s.length > 10 && !/[{}]|recurringOpen\./.test(s);
    for (const o of [SALE, BILL, WAGES]) {
      const about = '2026-10-31';
      const open: RecurringOpenPeriod[] = [
        ...CAUSES.map((is) => ({
          ...{ period: '2026-10-01', party: o.party },
          why: 'skipped' as const,
          ...{ cause: { is, about }, document: null, maybe: [] },
        })),
        ...WHYS.map((why) => ({
          ...{ period: '2026-10-01', party: o.party, why, cause: null },
          ...{ document: null, maybe: [] },
        })),
      ];
      const groups = byWhy({ ...o, open }, say, day);
      t.equal(groups.length, open.length, `${lang}: each its own words`);
      const broken = groups.filter((g) => !isWhole(g.words));
      t.deepEqual(broken, [], `${lang} ${o.documentType}`);
      for (const x of [o, { ...o, open: open.slice(0, 1) }])
        t.ok(isWhole(templateLine(x, say, day, num)), `${lang}: its line`);
    }
    t.ok(isWhole(templateLine(ENDED, say, day, num)), `${lang}: ended`);
  }
  t.end();
});

test('another customer since: whose the period is comes first', (t) => {
  for (const lang of LANGS) {
    const say = (k: string, v?: Record<string, string>) =>
      translate(lang, k, v);
    const groups = byWhy(MOVED, say, day);
    t.deepEqual(
      groups.map((g) => g.periods.length),
      [2, 1],
      lang
    );
    if (groups.length < 2) continue;
    const [was, now] = groups;
    t.ok(was.words.endsWith(` ${now.words}`), `${lang}: ${was.words}`);
    for (const x of [
      ...['Example Buyer', 'Second Buyer'],
      say('recurringOpen.elsewhere'),
    ])
      t.ok(was.words.includes(x), `${lang}: ${x}`);
    t.notOk(/[{}]/.test(was.words), lang);
    const line = templateLine(MOVED, say, day, num);
    const or = { en: 'or', vi: 'hoặc', pl: 'lub' }[lang as 'en'];
    t.ok(line.includes(`Example Buyer ${or} Second Buyer`), line);
    const three = { ...MOVED, parties: ['A', 'B', 'C'] };
    t.ok(templateLine(three, say, day, num).includes(`A, B ${or} C`), lang);
    const [p, , own] = MOVED.open;
    const [m] = p.maybe;
    t.ok(maybeWords(MOVED, p, m, say, day).includes('Second Buyer'), 'to whom');
    t.notOk(maybeWords(MOVED, own, m, say, day).includes('Buyer'), 'its own');
    // The closed books hold for both, so what to do isn’t split in two.
    const cause = { is: 'closed' as const, about: '2026-10-31' };
    const shut = { ...p, why: 'skipped' as const, cause };
    const [closed] = byWhy({ ...MOVED, open: [shut] }, say, day);
    const names = { was: 'Example Buyer', now: 'Second Buyer' };
    t.ok(
      closed.words.startsWith(say('recurringOpen.wasClosed', names)),
      closed.words
    );
    const bill = { ...MOVED, documentType: 'PurchaseInvoice' as const };
    t.notEqual(byWhy(bill, say, day)[0].words, was.words, 'a bill');
    const [oldest] = MOVED.open;
    const drafted = { ...oldest, why: 'notAsked' as const, document: 'X-1' };
    const [its] = byWhy({ ...MOVED, open: [drafted] }, say, day);
    t.equal(its.words, say('recurringOpen.notAsked'), 'it has its draft');
  }
  t.end();
});

test('a reason is said once; a filed return only for an earlier month', (t) => {
  const say = (k: string, v?: Record<string, string>) => translate('en', k, v);
  t.deepEqual(
    byWhy(SALE, say, day).map((g) => g.periods.length),
    [1, 2]
  );
  t.ok(mayBeFiled(SALE, '2026-12-27'));
  t.notOk(mayBeFiled(BILL, '2026-12-27'), 'this month');
  t.notOk(mayBeFiled(WAGES, '2026-12-27'), 'an entry has no return');
  t.end();
});

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const CARD = path.resolve(__dirname, '../src/components/RecurringOpenCard.vue');
async function card(value: RecurringOpenTemplate, canAnswer = true) {
  const sent: Any[] = [];
  const page = await mountPage(CARD, {
    props: { value, id: 'x', canAnswer },
    mocks: {
      'lib/useApi': {
        api: {
          recurringPeriodAnswer: async (_t: string, b: Any) => {
            sent.push(b);
            return { template: b.template, answers: [] };
          },
        },
        token: () => '',
        handleError: String,
      },
    },
  });
  const has = (name: string) => !!page.one(`recurring-open-${name}`);
  const click = (name: string) => page.click(`recurring-open-${name}`);
  const type = async (name: string, value: string) => {
    const { onInput } = page.one(`recurring-open-${name}`)!.props;
    for (const f of [onInput].flat() as Any[]) f?.({ target: { value } });
    await settle(2);
  };
  /** As the browser does it for the form's button. */
  const save = async () => {
    const form = findForm(page.root);
    await form.props.onSubmit({ preventDefault() {}, stopPropagation() {} });
    await settle(4);
  };
  return { page, sent, has, click, type, save };
}
const findForm = (n: Any): Any =>
  n.props?.onSubmit
    ? n
    : (n.children ?? []).map(findForm).find(Boolean) ?? null;

test('the card: who answers, and what is there to answer', async (t) => {
  const was = session.lang;
  for (const lang of LANGS) {
    session.lang = lang;
    for (const o of [SALE, BILL, WAGES, ENDED, ANSWERED]) {
      const { page } = await card(o);
      const text = textOf(page.root);
      t.ok(text.length > 20, `${lang} ${o.template}: drawn`);
      t.notOk(/[{}]|recurringOpen\./.test(text), `${lang} ${o.template}`);
      page.unmount();
    }
  }
  session.lang = 'en';
  const shows = async (
    o: RecurringOpenTemplate,
    names: string[],
    canAnswer = true
  ) => {
    const { page, has } = await card(o, canAnswer);
    const there = names.filter(has);
    page.unmount();
    return there;
  };
  const sale = ['elsewhere', 'notNeeded', 'choose', 'maybe', 'filed'];
  t.deepEqual(await shows(SALE, [...sale, 'owed']), sale, 'a sale');
  t.deepEqual(await shows(WAGES, ['owed', 'choose']), ['owed'], 'wages');
  t.deepEqual(await shows(ENDED, ['right', 'if-not', 'elsewhere']), [
    'right',
    'if-not',
  ]);
  t.deepEqual(await shows(ANSWERED, ['back', 'elsewhere']), ['back']);
  const acts = ['elsewhere', 'notNeeded', 'choose', 'right', 'back'];
  for (const o of [SALE, ENDED, ANSWERED])
    t.deepEqual(await shows(o, acts, false), [], 'a viewer reads');
  session.lang = was;
});

test('what an answer sends', async (t) => {
  const was = [session.lang, session.name];
  session.lang = 'en';
  session.name = 'Sample Owner';
  const who = { approverId: 'Sample Owner', approverKind: 'human' };
  const { page, sent, has, click, type, save } = await card(SALE);
  const isOff = (name: string) =>
    !!page.one(`recurring-open-${name}`)!.props.disabled;
  const boxes = () => page.byTest('recurring-open-choose');
  t.deepEqual(
    boxes().map((b) => !!b.props.checked),
    [false, false, false],
    'none is chosen for them'
  );
  t.ok(isOff('elsewhere') && isOff('notNeeded'), 'so there is nothing to say');
  const pick = async (i: number, checked: boolean) => {
    for (const f of [boxes()[i].props.onChange].flat() as Any[])
      f({ target: { checked } });
    await settle(2);
  };
  await pick(1, true);
  t.notOk(isOff('elsewhere'));
  await click('elsewhere');
  await save();
  t.deepEqual(sent.pop()?.periods, [SALE.open[1].period], 'only that one');
  await click('all');
  t.notOk(has('all'), 'all are chosen');
  await click('notNeeded');
  await type('reason', 'closed');
  await save();
  t.deepEqual(sent, [], 'too short a reason isn’t sent');
  t.ok(has('reason'), 'and can be put right');
  await type('reason', '  The shop was closed ');
  await save();
  t.deepEqual(sent.pop(), {
    ...{ template: 'Office cleaning', answer: 'dismissed', how: 'notNeeded' },
    periods: SALE.open.map((p) => p.period),
    ...{ note: 'The shop was closed', ...who },
  });
  await click('all');
  await click('elsewhere');
  t.notOk(has('document'), 'one document isn’t three periods');
  page.unmount();
  const one = await card({ ...SALE, open: SALE.open.slice(0, 1) });
  await one.click('elsewhere');
  t.equal(one.sent.length, 0);
  await one.save();
  t.deepEqual(one.sent.pop(), {
    ...{ template: 'Office cleaning', answer: 'dismissed', how: 'elsewhere' },
    ...{ periods: ['2026-10-01'], document: 'SINV-1012', ...who },
  });
  one.page.unmount();
  const back = await card(ANSWERED);
  await back.click('back');
  t.deepEqual(back.sent.pop(), {
    ...{ template: 'Garden care', answer: 'undone', periods: ['2026-10-01'] },
    ...who,
  });
  back.page.unmount();
  const ended = await card(ENDED);
  await ended.click('right');
  t.deepEqual(ended.sent.pop(), {
    ...{ template: 'Website care', answer: 'dismissed', stopped: 'AUD-1' },
    ...who,
  });
  ended.page.unmount();
  [session.lang, session.name] = was as [Lang, string];
});
