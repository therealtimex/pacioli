import path from 'path';
import test from 'tape';
import * as build from '../src/lib/build';
import type { AgentKeyView } from '../src/lib/agentAccess';
import { ApiError } from '../src/lib/api';
import * as focusHeading from '../src/lib/focusHeading';
import type { Lang } from '../src/lib/i18n';
import { LANGUAGES } from '../src/locales';
import { mountPage, settle, textOf } from './sfc';
import { globalsNow, takeBack } from './takeBack';
import type { GlobalsBefore } from './takeBack';

/**
 * Issue 363 (Product/UX): "Agents always need their key" on Connect your
 * agent, the API mocked, synthetic data only:
 * 1. What is in force, in each state, in en, vi and pl; one button each,
 *    two after an older file was put back.
 * 2. Turning it on or off asks for a reason first, says what then holds, and
 *    sends the choice; a refusal stays in the dialog.
 * 3. No agent key: it can't be turned on, and the page says why.
 * 4. Right after setup the page says what to do with the key.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const TOKEN = 'synthetic-owner-key';
const AT = '2026-12-24T08:05:00.000Z';
const OFF: AgentKeyView = {
  agentKeyRequired: false,
  because: [],
  keptOn: false,
  stored: 'off',
  exists: true,
};
const ON: AgentKeyView = {
  ...OFF,
  agentKeyRequired: true,
  because: ['agent_key_always'],
  stored: 'on',
};
const KEPT: AgentKeyView = { ...ON, keptOn: true, stored: 'off' };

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
    if (!g.window)
      g.window = {
        addEventListener() {},
        removeEventListener() {},
        matchMedia: () => ({ matches: false }),
      };
    const memory = new Map<string, string>();
    const store = {
      getItem: (k: string) => memory.get(k) ?? null,
      setItem: (k: string, v: string) => void memory.set(k, String(v)),
      removeItem: (k: string) => void memory.delete(k),
    };
    for (const k of ['localStorage', 'sessionStorage'])
      if (!g.window[k]) g.window[k] = store;
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    shared =
      require('../src/lib/session') as typeof import('../src/lib/session');
    before.lang = shared.session.lang;
  }
  return shared;
}
const words = (lang: Lang) =>
  LANGUAGES.find((l) => l.code === lang)!.messages as Record<string, string>;
async function connect(
  key: AgentKeyView | undefined,
  o: {
    lang?: Lang;
    seen?: string | null;
    without?: { at: string; answered: boolean };
    query?: string;
    answers?: (AgentKeyView | Error)[];
  } = {}
) {
  const s = ses();
  s.signIn(TOKEN, 'Sample Owner', 'approver', null, 'owner');
  Object.assign(s.session, {
    lang: o.lang ?? 'en',
    company: { id: 'main', name: 'Sample Co', timeZone: 'UTC' },
  });
  const sent: Any[] = [];
  const focus: string[] = [];
  const scope = {
    id: 'main',
    open: false,
    count: 0,
    firstAt: null,
    last: null,
    byReason: [],
    recent: [],
    keyInUseAt: o.seen ?? null,
    ...(o.without ? { withoutKey: o.without } : {}),
    dismissedAt: null,
    ...(key ? { key } : {}),
  };
  const page = await mountPage(
    path.resolve(__dirname, '../src/pages/AgentKey.vue'),
    {
      route: `/agent-key${o.query ?? ''}`,
      mocks: {
        'lib/build': { ...build, checkBuild: async () => false },
        'lib/focusHeading': {
          ...focusHeading,
          focusAfter: async (sel: string) => {
            focus.push(sel);
            return true;
          },
        },
        'lib/useApi': {
          api: {
            agentAccess: async () => ({ owner: true, company: scope }),
            setAgentKeyAlways: async (_t: string, always: boolean, b: Any) => {
              sent.push({ always, ...b });
              const a = o.answers!.shift()!;
              if (a instanceof Error) throw a;
              return { company: 'main', changed: true, actionId: 'x', key: a };
            },
          },
          token: () => TOKEN,
          handleError: (e: Any) => `refused: ${e.message}`,
        },
      },
    }
  );
  await settle(8);
  return { page, sent, focus };
}
const said = (page: Any, id: string) => {
  const n = page.one(id);
  return n ? textOf(n).replace(/\s+/g, ' ').trim() : null;
};
async function click(page: Any, id: string) {
  for (const f of [page.one(id)!.props.onClick].flat())
    if (typeof f === 'function') await f({ preventDefault() {} });
  await settle(6);
}
async function type(page: Any, id: string, value: string) {
  for (const f of [page.one(id)!.props.onInput].flat())
    if (typeof f === 'function') f({ target: { value } });
  await settle(2);
}
const has = (page: Any, ids: string[]) => ids.filter((x) => page.one(x));
const PARTS = [
  'agent-key-rule-review',
  'agent-key-rule-state',
  'agent-key-rule-because',
  'agent-key-rule-no-key',
  'agent-key-rule-keep',
  'agent-key-rule-on',
  'agent-key-rule-off',
];

test('issue 363: what is in force, in each state and language', async (t) => {
  const cases: [string, AgentKeyView, string, string[]][] = [
    ['on', ON, 'on', ['agent-key-rule-state', 'agent-key-rule-off']],
    ['off', OFF, 'off', ['agent-key-rule-state', 'agent-key-rule-on']],
    [
      'never set',
      { ...OFF, stored: null },
      'off',
      ['agent-key-rule-state', 'agent-key-rule-on'],
    ],
    [
      'off, needed for two other reasons',
      {
        ...OFF,
        agentKeyRequired: true,
        because: ['several_companies', 'person_sign_ins'],
      },
      'offNeeded',
      ['agent-key-rule-state', 'agent-key-rule-because', 'agent-key-rule-on'],
    ],
    [
      'no key',
      { ...OFF, exists: false },
      'off',
      ['agent-key-rule-state', 'agent-key-rule-no-key', 'agent-key-rule-on'],
    ],
    [
      'kept on',
      KEPT,
      'review',
      ['agent-key-rule-review', 'agent-key-rule-keep', 'agent-key-rule-off'],
    ],
    [
      'unreadable',
      { ...ON, stored: 'unreadable' },
      'unreadable',
      ['agent-key-rule-review', 'agent-key-rule-keep', 'agent-key-rule-off'],
    ],
  ];
  for (const lang of ['en', 'vi', 'pl'] as Lang[])
    for (const [name, key, word, parts] of cases) {
      const { page } = await connect(key, { lang });
      const m = words(lang);
      t.deepEqual(has(page, PARTS), parts, `${lang}, ${name}: what it shows`);
      t.equal(
        said(page, parts[0]),
        m[`agentKey.always.${word}`],
        `${lang}, ${name}: ${m[`agentKey.always.${word}`]}`
      );
      if (name.startsWith('off, needed'))
        t.ok(
          ['several_companies', 'person_sign_ins'].every((b) =>
            said(page, 'agent-key-rule-because')!.includes(
              m[`agentKey.always.because.${b}`]
            )
          ),
          `${lang}: both reasons`
        );
      if (name === 'no key')
        t.equal(
          page.one('agent-key-rule-on')!.props.disabled,
          true,
          `${lang}: Turn on is off`
        );
      page.unmount();
    }
  const { page } = await connect(undefined);
  t.notOk(page.one('agent-key-rule'), 'an older server: the part isn’t there');
  t.ok(page.one('agent-key-card'), 'the rest of the page is');
  page.unmount();
});

test('issue 363: a change asks for a reason and says what then holds', async (t) => {
  const m = words('en');
  const { page, sent, focus } = await connect(OFF, {
    answers: [new ApiError(422, 'no_agent_key', 'Synthetic words'), ON, OFF],
  });
  await click(page, 'agent-key-rule-on');
  const what = said(page, 'agent-key-rule-what')!;
  t.ok(what.includes(m['agentKey.always.onWhat']), 'agents without it stop');
  t.ok(what.includes(m['agentKey.always.onNotSeen']), 'no agent seen yet');
  await click(page, 'agent-key-rule-send');
  t.equal(sent.length, 0, 'no reason: nothing sent');
  t.equal(focus.at(-1), '#agent-key-rule-reason', 'the focus is on the reason');
  await type(page, 'agent-key-rule-reason', 'A synthetic reason');
  await click(page, 'agent-key-rule-send');
  t.equal(
    said(page, 'agent-key-rule-error'),
    'refused: Synthetic words',
    'refused: said in the dialog'
  );
  t.equal(
    said(page, 'agent-key-rule-state'),
    m['agentKey.always.off'],
    'and nothing changed'
  );
  await click(page, 'agent-key-rule-send');
  t.deepEqual(
    sent.at(-1),
    {
      always: true,
      approverId: 'Sample Owner',
      approverKind: 'human',
      reason: 'A synthetic reason',
    },
    'sent: on, by whom and why'
  );
  t.equal(said(page, 'agent-key-rule-state'), m['agentKey.always.on'], 'on');
  t.equal(said(page, 'agent-key-rule-saved'), m['settingsRow.saved'], 'saved');
  t.equal(focus.at(-1), '#agent-key-rule-title', 'the focus is on its title');
  await click(page, 'agent-key-rule-off');
  t.equal(
    said(page, 'agent-key-rule-what'),
    m['agentKey.always.offWhat'].replace('{name}', 'Sample Co'),
    'off: what agents can then do'
  );
  await type(page, 'agent-key-rule-reason', 'Another');
  await click(page, 'agent-key-rule-send');
  t.equal(sent.at(-1).always, false, 'sent: off');
  page.unmount();

  // Kept on after an older file: both answers are the owner's decision.
  const kept = await connect(KEPT, { seen: AT, answers: [ON] });
  await click(kept.page, 'agent-key-rule-keep');
  t.ok(
    said(kept.page, 'agent-key-rule-what')!.includes('Other agents may not'),
    'one use doesn’t say every agent has the key'
  );
  await type(kept.page, 'agent-key-rule-reason', 'Keep it');
  await click(kept.page, 'agent-key-rule-send');
  t.equal(kept.sent[0].always, true, 'keep: sent as on');
  t.notOk(kept.page.one('agent-key-rule-review'), 'nothing left to review');
  kept.page.unmount();

  // Off while something else needs the key.
  const till = await connect({
    ...ON,
    because: ['cashier_sign_ins', 'agent_key_always'],
  });
  await click(till.page, 'agent-key-rule-off');
  const still = said(till.page, 'agent-key-rule-what')!;
  t.ok(still.includes(m['agentKey.always.offStill']), 'still needed');
  t.ok(
    still.includes(m['agentKey.always.because.cashier_sign_ins']),
    'and why'
  );
  till.page.unmount();
});

test('issue 363: right after setup, what to do with the key', async (t) => {
  for (const lang of ['en', 'vi', 'pl'] as Lang[]) {
    const { page } = await connect(ON, { lang, query: '?new=1' });
    const text = said(page, 'agent-key-new')!;
    t.ok(text.includes(words(lang)['agentKey.new.title']), `${lang}: said`);
    t.ok(text.includes('pacioli-agent-main'), `${lang}: the item’s name`);
    t.ok(page.one('agent-key-new-home'), `${lang}: a way on to Home`);
    page.unmount();
  }
  const later = await connect(ON);
  t.notOk(later.page.one('agent-key-new'), 'not on a later visit');
  later.page.unmount();
  const off = await connect(OFF, { query: '?new=1' });
  t.notOk(off.page.one('agent-key-new'), 'nor when no key is needed');
  off.page.unmount();
});

test('issue 372: when a call last came without the key', async (t) => {
  for (const lang of ['en', 'vi', 'pl'] as Lang[]) {
    const m = words(lang);
    for (const answered of [true, false]) {
      const { page } = await connect(answered ? OFF : ON, {
        lang,
        seen: AT,
        without: { at: AT, answered },
      });
      const key = `agentKey.without.${answered ? 'answered' : 'refused'}`;
      const [head, tail] = m[key].split('{at}');
      const text = said(page, 'agent-key-without')!;
      t.ok(text.startsWith(head) && text.endsWith(tail), `${lang}: ${text}`);
      t.ok(text.includes('08:05'), `${lang}: when`);
      await click(page, answered ? 'agent-key-rule-on' : 'agent-key-rule-off');
      t.equal(
        !!page.one('agent-key-rule-without'),
        answered,
        `${lang}: ${answered ? 'turning on says it' : 'turning off doesn’t'}`
      );
      page.unmount();
    }
  }
  // Refused already, for a cashier: turning it on stops nothing more.
  const till = await connect(OFF, { without: { at: AT, answered: false } });
  await click(till.page, 'agent-key-rule-on');
  t.notOk(till.page.one('agent-key-rule-without'), 'refused: not said there');
  till.page.unmount();
  const none = await connect(OFF);
  t.notOk(none.page.one('agent-key-without'), 'none seen, or an older server');
  none.page.unmount();
});

test('cleanup', (t) => {
  takeBack(t, before, shared);
});
