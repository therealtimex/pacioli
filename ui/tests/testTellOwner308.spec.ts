/**
 * Issue 308: the row on Control findings where the owner chooses which new
 * findings their agent tells them of. The server mocked, synthetic data only
 * (rule 9).
 */
import path from 'path';
import test from 'tape';
import { ApiError } from '../src/lib/api';
import * as build from '../src/lib/build';
import type { Lang } from '../src/lib/i18n';
import type { TellOwner } from '../src/lib/tellOwner';
import { LANGUAGES } from '../src/locales';
import { allNodes, forgetCompiled, mountPage, settle, textOf } from './sfc';
import { globalsNow, takeBack } from './takeBack';
import type { GlobalsBefore } from './takeBack';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const ROW = path.resolve(__dirname, '../src/components/TellOwnerRow.vue');
const TOKEN = 'synthetic-owner-key-308';

let shared: typeof import('../src/lib/session') | null = null;
let before: GlobalsBefore | null = null;
function ses() {
  if (!shared) {
    before = globalsNow();
    const g = globalThis as Any;
    if (typeof navigator === 'undefined')
      Object.defineProperty(globalThis, 'navigator', {
        configurable: true,
        value: { language: 'en', clipboard: { writeText: async () => {} } },
      });
    if (!('window' in g))
      g.window = {
        addEventListener() {},
        removeEventListener() {},
        matchMedia: () => ({ matches: false }),
      };
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    shared =
      require('../src/lib/session') as typeof import('../src/lib/session');
    before.lang = shared.session.lang;
  }
  return shared;
}

const OFF: TellOwner = {
  what: 'off',
  language: null,
  unreadable: false,
  last: null,
  lookedDay: null,
  setAside: 0,
};
const ON: TellOwner = {
  ...OFF,
  what: 'paidTwice',
  language: 'vi',
  lookedDay: '2026-12-30',
};
const LAST = {
  report: 'controlFinding-2026-12-29',
  day: '2026-12-29',
  things: 3,
  confirmed: true,
};
let posts: Any[] = [];
let reads = 0;
let stored: TellOwner = OFF;
let answer: () => unknown = () => ({});
async function row(
  now: TellOwner,
  who: 'owner' | 'named' = 'owner',
  lang: Lang = 'en'
) {
  const s = ses();
  s.signIn(
    TOKEN,
    'Sample Owner',
    'approver',
    null,
    who === 'owner' ? 'owner' : 'APC-0001'
  );
  Object.assign(s.session, { lang });
  stored = now;
  posts = [];
  reads = 0;
  const page = await mountPage(ROW, {
    mocks: {
      'lib/build': { ...build, checkBuild: async () => false },
      'lib/useApi': {
        api: {
          approvalSettings: async () => {
            reads += 1;
            return { settings: { tellOwner: stored } };
          },
          setApprovalSettings: async (_token: string, body: Any) => {
            posts.push(body.tellOwner);
            const out = answer();
            if (out instanceof Error) throw out;
            stored = { ...stored, language: null, ...body.tellOwner } as Any;
            return { tellOwnerRequest: out };
          },
        },
        token: () => TOKEN,
        handleError: (e: unknown) =>
          e instanceof ApiError ? e.message : String(e),
      },
    },
  });
  await settle(6);
  return page;
}
const flat = (n: Any) => textOf(n).replace(/\s+/g, ' ').trim();
const byId = (p: Any, id: string) =>
  allNodes(p.root).find((n: Any) => n.props.id === id) as Any;
async function open(p: Any) {
  await byId(p, 'tell-owner-change').props.onClick({});
  await settle(6);
}
async function pick(p: Any, c: string) {
  const radio = p.one(`tell-owner-${c}`);
  radio.props['onUpdate:modelValue'](c);
  await settle(6);
}
async function save(p: Any) {
  const form = allNodes(p.root).find((n: Any) => n.tag === 'form') as Any;
  const button = byId(p, 'tell-owner-save');
  if (form?.props.onSubmit) await form.props.onSubmit({ preventDefault() {} });
  else await button.props.onClick({});
  await settle(10);
}

test('308 row: off; the owner chooses, and reads what was set aside', async (t) => {
  answer = () => ({ changed: true, actionId: 'APA-1', setAside: 4 });
  const p = await row(OFF, 'owner', 'vi');
  t.ok(flat(p.root).includes('Tắt'));
  t.notOk(p.one('tell-owner-last'), 'nothing about messages while it is off');
  await open(p);
  t.notOk(p.one('tell-owner-language'), 'off needs no language');
  await pick(p, 'all');
  t.ok(p.one('tell-owner-language'));
  t.ok(flat(p.root).includes('trừ khi agent đã báo'), 'what is set aside');
  t.ok(flat(p.root).includes('định kỳ chưa được lập sẽ có trong'), 'and not');
  await save(p);
  t.deepEqual(posts, [{ what: 'all', language: 'vi' }], 'the page’s language');
  t.equal(reads, 2, 'read again');
  t.ok(flat(p.root).includes('sẽ không được gửi như phát hiện mới: 4'));
  t.ok(flat(p.root).includes('Đang chờ agent'), 'Save alone sends nothing');
  t.ok(p.text('tell-owner-set-up').includes('findings'));
  p.unmount();
});

test('308 row: on, with its last message; off sends no language', async (t) => {
  const none = await row(ON);
  t.ok(flat(none.root).includes('entered or paid twice, in Vietnamese'));
  t.ok(none.text('tell-owner-last').includes('nothing was new'));
  t.notOk(none.one('tell-owner-set-up'), 'an agent has looked');
  t.ok(flat(none.root).includes('Chosen: '), 'not that it is on');
  const looked = () => none.text('tell-owner-looked').replace(/\s+/g, ' ');
  t.ok(looked().includes('can’t see whether it does so each working'));
  t.notOk(looked().includes('“findings”'));
  await (none.one('tell-owner-copy') as Any).props.onClick({});
  await settle(6);
  t.ok(looked().includes('“findings”'), 'the request stays at hand');
  t.notOk(none.one('tell-owner-aside'));
  none.unmount();
  const p = await row({ ...ON, last: LAST });
  t.ok(p.text('tell-owner-last').includes('findings: 3'));
  answer = () => ({ changed: true, actionId: 'APA-2', setAside: 0 });
  await open(p);
  await pick(p, 'off');
  await save(p);
  t.deepEqual(posts, [{ what: 'off' }]);
  p.unmount();
  const unsure = await row({ ...ON, last: { ...LAST, confirmed: false } });
  t.ok(unsure.text('tell-owner-last').includes('didn’t confirm'));
  for (const confirmed of [true, false]) {
    const only = await row({ ...ON, last: { ...LAST, confirmed, things: 0 } });
    const said = only.text('tell-owner-last');
    t.ok(said.includes('Last message') && !said.includes('findings'), said);
    t.equal(said.includes('didn’t confirm'), !confirmed);
  }
  unsure.unmount();
});

test('308 row: a choice that can’t be read; a refusal; who sees it', async (t) => {
  const p = await row({ ...OFF, unreadable: true });
  t.ok(p.text('tell-owner-unreadable').includes('can’t be read'));
  t.ok(flat(p.root).includes('Off, because'));
  answer = () => new ApiError(409, 'CONFLICT', 'made up');
  await (p.one('tell-owner-again') as Any).props.onClick({});
  await settle(6);
  await pick(p, 'paidTwice');
  await save(p);
  t.ok(flat(p.root).includes('made up'), 'said, and the row stays open');
  t.ok(p.one('tell-owner-language'));
  p.unmount();
  const named = await row(ON, 'named');
  t.notOk(named.one('tell-owner'), 'a named approver doesn’t see it');
  t.equal(reads, 0);
  named.unmount();
});

test('308 row: waiting, with the number; what each choice sets aside', async (t) => {
  const wait = { ...ON, lookedDay: null, setAside: 12, last: LAST };
  const p = await row(wait);
  t.ok(flat(p.root).includes('Waiting for your agent’s first look'));
  t.ok(p.text('tell-owner-aside').includes('12'));
  t.notOk(p.one('tell-owner-looked'), 'an earlier look isn’t named');
  let copied = '';
  const nav = globalThis.navigator as Any;
  const had = nav.clipboard;
  Object.defineProperty(nav, 'clipboard', {
    configurable: true,
    value: { writeText: async (text: string) => void (copied = text) },
  });
  await (p.one('tell-owner-copy') as Any).props.onClick({});
  await settle(6);
  t.ok(copied.includes('“findings”'));
  t.ok(p.text('tell-owner-set-up').includes('Copied.'));
  Object.defineProperty(nav, 'clipboard', { configurable: true, value: had });
  await open(p);
  const says = (words: string) => flat(p.root).includes(words);
  t.notOk(says('open now'), 'the same choice sets nothing aside');
  t.notOk(says('come in the first message'), 'only bills and payments');
  await pick(p, 'all');
  t.ok(says('Price rises, manual entries and unusual accounts'));
  t.ok(says('weren’t entered come in the first message'));
  p.unmount();
  const all = await row({ ...ON, what: 'all' });
  await open(all);
  await pick(all, 'paidTwice');
  t.notOk(flat(all.root).includes('open now'), 'narrower: nothing');
  all.unmount();
});

test('308 row: in each language, with no key and no gap', async (t) => {
  for (const { code } of LANGUAGES) {
    const p = await row(
      { ...ON, unreadable: true, last: LAST, lookedDay: null, setAside: 2 },
      'owner',
      code
    );
    await open(p);
    const text = flat(p.root);
    t.notOk(/tellOwner\.|\{\w+\}/.test(text), code);
    p.unmount();
  }
  t.end();
});

test('teardown', (t) => {
  t.ok(forgetCompiled() > 0, 'compiled SFCs forgotten');
  t.end();
});

test('cleanup: signed out; the language and the globals as before this spec', (t) => {
  takeBack(t, before, shared);
});
