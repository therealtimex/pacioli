import path from 'path';
import test from 'tape';
import { ApiError } from '../src/lib/api';
import * as build from '../src/lib/build';
import * as focusHeading from '../src/lib/focusHeading';
import type { Lang } from '../src/lib/i18n';
import { LANGUAGES } from '../src/locales';
import {
  latestFrom,
  namesOf,
  partnersRefusal,
  partnersWrite,
  rowIssues,
  rowsFrom,
  serverSentence,
  shareHundredths,
  shareText,
  totals,
} from '../src/lib/partners';
import { FORM_1065_CHECKS, FORM_1065_HARBOR } from '../gallery/sample/form1065';
import {
  PREPARER_ITEMS,
  form1065FileName,
  isPartnership,
} from '../src/lib/form1065';
import { allNodes, mountPage, settle, textOf } from './sfc';
import type { TestNode } from './sfc';
import { globalsNow, takeBack } from './takeBack';
import type { GlobalsBefore } from './takeBack';

/**
 * ui r162 (issue 100 P5; words: team/ui-dev/words-r162.md with Product/UX's
 * notes), on synthetic data only, with the API mocked: the partnership's
 * partners card in Settings (task set5: the Partners page under Lists).
 * 1. The shares read as the server reads them (hundredths, two decimals, a
 *    comma too); the rows, the totals, the write, the refusal in words.
 * 2. The card only with the settings' `partners`: the partners today in
 *    the owner's words (type, shares, since), who left, the changes in the
 *    server's English, Withdraw only on the latest, the notes; not the
 *    owner: no forms (a guard).
 * 3. Product/UX S3-1: the first visit records "the partners", a change
 *    afterwards; the From help names the latest change.
 * 4. Record: asked at the fields first, nothing sent (From, after the
 *    latest change, names, twice, shares, 100% of profit and of losses,
 *    the reason); then the request (losses left out when the same) and the
 *    notice, with who left.
 * 5. Refusals: a name that isn't a party in the owner's words, by its row;
 *    the server's other sentences in English without their code.
 * 6. Withdraw the latest change, with a reason; the notice.
 * 7. Every new word in en, vi and pl with the same placeholders.
 * The Form 1065 page (tools r170's view, gallery/sample/form1065.ts):
 * 8. It reads the view for the year; the sheet in the form's order, each
 *    tie in words and never signed; no checks section when none.
 * 9. Product/UX: "Checks on these figures" first, each named in words;
 *    the owner's way to Settings, or that the agent drafts the correction.
 * 10. The refusals: another type with its return linked, not a US
 *    company, no partners recorded (the server's English, the owner's way
 *    to Settings), a year not in the table.
 * 11. Reports for a US partnership only; a viewer opens it; Form 1120's
 *    refusals link it.
 * 12. The Form 1065 words in en, vi and pl.
 * 13. r162b (Product/UX r162): every item the view can send has a title,
 *    pinned against the view's source; the same item twice; an M-2 item
 *    with no entry has no "()".
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const pages = path.resolve(__dirname, '../src/pages');
const TOKEN = 'synthetic-owner-key';
const LANGS: Lang[] = ['en', 'vi', 'pl'];
const D = (lang: Lang, iso: string) =>
  lang === 'pl' ? iso.split('-').reverse().join('.') : iso;
const CODES =
  /[A-Z]{3,}_[A-Z_]{3,}|VALIDATION_ERROR|BUSINESS_RULE|NOT_FOUND|partnerShares|withdrawPartnerShares/;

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
function signIn(lang: Lang, o: { owner?: boolean } = {}) {
  const s = ses();
  if (o.owner === false)
    s.signIn(TOKEN, 'Sample Approver', 'approver', null, 'approver');
  else s.signIn(TOKEN, 'Sample Owner', 'approver', null, 'owner');
  Object.assign(s.session, {
    lang,
    company: {
      id: 'sample',
      name: 'Sample Partners LLC (sample)',
      currency: 'USD',
      timeZone: 'America/Los_Angeles',
      timeZoneSource: 'set',
    },
    companyView: {
      companyName: 'Sample Partners LLC (sample)',
      currency: 'USD',
      country: 'United States',
      fiscalYearStart: '2026-01-01',
      fiscalYearEnd: '2026-12-31',
      organizationType: 'partnership',
    },
  });
  return s.session;
}
const words = (lang: Lang) =>
  LANGUAGES.find((l) => l.code === lang)!.messages as Record<string, string>;
const flat = (n: TestNode | null | undefined) =>
  n ? textOf(n).replace(/\s+/g, ' ').trim() : '';
const fillIn = (
  m: Record<string, string>,
  k: string,
  p: Record<string, string>
) => m[k].replace(/\{(\w+)\}/g, (x, n: string) => (n in p ? p[n] : x));
const handleError = (e: unknown) =>
  e instanceof ApiError ? `${e.code}: ${e.message}` : String(e);
function fill(n: TestNode | null | undefined, value: string) {
  const h = n?.props.onInput;
  for (const f of Array.isArray(h) ? h : [h])
    if (typeof f === 'function') f({ target: { value } });
}
async function choose(n: TestNode | null | undefined, value: string) {
  for (const f of [n?.props.onChange].flat())
    if (typeof f === 'function')
      (f as (e: unknown) => void)({ target: { value } });
  await settle(2);
}
const cells = (n: TestNode) =>
  (n.children ?? [])
    .filter((x: TestNode) => x.tag === 'td')
    .map(flat)
    .join(' | ');
async function submit(page: Any) {
  for (const h of [page.one('partners-record')!.props.onSubmit].flat())
    if (typeof h === 'function')
      await h({ preventDefault() {}, stopPropagation() {} });
  await settle(8);
}
async function openRecord(page: Any) {
  await page.click('partners-open-record');
  await settle(2);
}
const row = (page: Any, test: string, i: number) =>
  page.byTest(test)[i] as TestNode | undefined;

type Line = {
  party: string;
  partnerType: 'general' | 'limited' | 'llc-member';
  profit: number;
  loss: number;
};
type Change = { change: string; effectiveFrom: string; lines: Line[] };
const pctOf = (h: number) => `${shareText(h)}%`;
const before1 = (iso: string) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
};
/** A 60 general / 40 limited from 2025-01-01 (as the recipe's base). */
const START: Change[] = [
  {
    change: 'APA-0001',
    effectiveFrom: '2025-01-01',
    lines: [
      {
        party: 'Partner A (sample)',
        partnerType: 'general',
        profit: 6000,
        loss: 6000,
      },
      {
        party: 'Partner B (sample)',
        partnerType: 'limited',
        profit: 4000,
        loss: 4000,
      },
    ],
  },
];
const PARTIES = [
  'Partner A (sample)',
  'Partner B (sample)',
  'Partner C (sample)',
];
const NOTES = {
  accounts: 'synthetic: one Partners’ Capital account.',
  guaranteedPayments: 'synthetic: guaranteed payments.',
  split: 'synthetic: split by days.',
};

/**
 * GET settings `partners` and the two writes, as core r115 answers, with
 * state; `refuse` throws one refusal on the next write; `parties` are the
 * company's parties (a name outside them is NOT_FOUND).
 */
/** ui r180: the company's parties for the suggestions, and what was asked. */
const COMPANY_PARTIES = ['Alex Sample', 'Customer Sample Co', 'Morgan Sample'];
const partyAsks: string[] = [];
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function server(
  sent: Any[],
  o: {
    changes?: Change[];
    refuse?: { status: number; code: string; message: string; details: Any };
    /** core r123: each change with its `partners` and `left`. */
    lines?: boolean;
  } = {}
) {
  const changes = (o.changes ?? START).map((c) => ({ ...c }));
  let n = 10;
  const today = '2026-12-11';
  const partners = () => {
    const now = [...changes].reverse().find((c) => c.effectiveFrom <= today);
    const left: { party: string; lastDay: string }[] = [];
    for (let i = 1; i < changes.length; i++)
      for (const l of changes[i - 1].lines)
        if (!changes[i].lines.some((x) => x.party === l.party))
          left.push({
            party: l.party,
            lastDay: before1(changes[i].effectiveFrom),
          });
    return {
      asOf: today,
      partners: (now?.lines ?? []).map((l) => ({
        party: l.party,
        partnerType: l.partnerType,
        profitPercent: pctOf(l.profit),
        lossPercent: pctOf(l.loss),
        since: changes.find((c) => c.lines.some((x) => x.party === l.party))!
          .effectiveFrom,
      })),
      left,
      changes: [...changes].reverse().map((c, i) => {
        const at = changes.indexOf(c);
        return {
          change: c.change,
          effectiveFrom: c.effectiveFrom,
          words: `synthetic server words from ${c.effectiveFrom}.`,
          withdrawable: i === 0,
          ...(o.lines
            ? {
                partners: c.lines.map((l) => ({
                  party: l.party,
                  partnerType: l.partnerType,
                  profitPercent: pctOf(l.profit),
                  lossPercent: pctOf(l.loss),
                })),
                left: (at > 0 ? changes[at - 1].lines : [])
                  .filter((l) => !c.lines.some((x) => x.party === l.party))
                  .map((l) => ({
                    party: l.party,
                    lastDay: before1(c.effectiveFrom),
                  })),
              }
            : {}),
        };
      }),
      notes: NOTES,
    };
  };
  const settings = () => ({
    requireSecondApprover: false,
    purchaseOrderApprovalAbove: null,
    timeZone: 'America/Los_Angeles',
    timeZoneSource: 'set',
    organizationType: 'partnership',
    organizationTypes: [],
    partners: partners(),
  });
  const api = {
    approvalSettings: async () => ({ settings: settings() }),
    // ui r180: the company's parties, as ?parties= gives them.
    partyNames: async (_tk: string, text: string) => {
      partyAsks.push(text);
      const want = text.trim().toLowerCase();
      return {
        settings: settings(),
        parties: {
          names: COMPANY_PARTIES.filter((n) => n.toLowerCase().includes(want)),
          truncated: false,
        },
      };
    },
    approverActions: async () => ({ actions: [] }),
    setApprovalSettings: async (_tk: string, body: Any) => {
      sent.push(body);
      if (o.refuse) {
        const r = o.refuse;
        o.refuse = undefined;
        throw new ApiError(r.status, r.code, r.message, r.details);
      }
      const id = `APA-00${n++}`;
      const out: Any = { changed: true, actionId: id, settings: {} };
      if (body.partnerShares) {
        const b = body.partnerShares;
        b.partners.forEach((p: Any, i: number) => {
          if (!PARTIES.includes(p.party))
            throw new ApiError(404, 'NOT_FOUND', 'synthetic not found', {
              field: `partnerShares.partners[${i}].party`,
            });
        });
        const prev = changes[changes.length - 1];
        const lines: Line[] = b.partners.map((p: Any) => ({
          party: p.party,
          partnerType: p.partnerType,
          profit: shareHundredths(p.profitPercent)!,
          loss: shareHundredths(p.lossPercent ?? p.profitPercent)!,
        }));
        changes.push({ change: id, effectiveFrom: b.date, lines });
        out.partnerSharesRequest = {
          date: b.date,
          changed: true,
          actionId: id,
          left: (prev?.lines ?? [])
            .filter((l) => !lines.some((x) => x.party === l.party))
            .map((l) => ({ party: l.party, lastDay: before1(b.date) })),
        };
      }
      if (body.withdrawPartnerShares) {
        const i = changes.findIndex(
          (c) => c.change === body.withdrawPartnerShares.change
        );
        changes.splice(i, 1);
        out.withdrawPartnerSharesRequest = {
          change: body.withdrawPartnerShares.change,
          changed: true,
          actionId: id,
        };
      }
      return out;
    },
  };
  return {
    changes,
    mocks: {
      'lib/focusHeading': { ...focusHeading },
      'lib/build': { ...build, checkBuild: async () => false },
      'lib/useApi': { api, token: () => TOKEN, handleError },
    },
  };
}
/**
 * task set5 (issue 147): the register is on the Partners page under Lists
 * now (Settings keeps a summary row with Open): the same reads and writes.
 */
async function settingsPage(mocks: Any) {
  const page = await mountPage(path.join(pages, 'Partners.vue'), {
    route: '/partners',
    mocks,
  });
  await settle(6);
  return page;
}

test('ui r162 1: the shares as the server reads them; rows, totals, the write, the refusal in words', (t) => {
  t.deepEqual(
    ['60', '33.33', '33,34', '0', '100', '100.00', '12.5', '7.05'].map(
      shareHundredths
    ),
    [6000, 3333, 3334, 0, 10000, 10000, 1250, 705],
    'hundredths, read by their digits; a comma is the decimal point (vi, pl)'
  );
  t.deepEqual(
    ['', '100.01', '101', '33.333', '-5', '1e2', '60%', 'abc'].map(
      shareHundredths
    ),
    [null, null, null, null, null, null, null, null],
    'not a percentage from 0 to 100 with at most two decimals: refused here'
  );
  t.deepEqual(
    [6000, 3333, 1250, 705, 0].map(shareText),
    ['60', '33.33', '12.5', '7.05', '0'],
    'the server’s form'
  );
  const rows = rowsFrom({
    asOf: '2026-12-11',
    partners: [
      {
        party: 'A',
        partnerType: 'general',
        profitPercent: '60%',
        lossPercent: '60%',
        since: '2025-01-01',
      },
      {
        party: 'B',
        partnerType: 'limited',
        profitPercent: '40%',
        lossPercent: '30%',
        since: '2025-01-01',
      },
    ],
    left: [{ party: 'Z', lastDay: '2024-12-31' }],
    changes: [
      {
        change: 'APA-2',
        effectiveFrom: '2025-01-01',
        words: '',
        withdrawable: true,
      },
      {
        change: 'APA-1',
        effectiveFrom: '2024-01-01',
        words: '',
        withdrawable: false,
      },
    ],
    notes: NOTES,
  });
  t.deepEqual(
    rows.map((r) => [r.party, r.partnerType, r.profit, r.losses]),
    [
      ['A', 'general', '60', ''],
      ['B', 'limited', '40', '30'],
    ],
    'prefilled from today’s partners; losses empty when the same as profit'
  );
  t.deepEqual(
    rowsFrom(null).map((r) => [r.party, r.profit, r.losses]),
    [['', '', '']],
    'none yet: one empty row'
  );
  t.deepEqual(
    totals(rows),
    { profit: 10000, losses: 9000 },
    'totals: profit 100%, losses 90% (an empty loss counts as profit)'
  );
  t.equal(
    totals([{ ...rows[0], profit: 'x' }]),
    null,
    'no total while a share doesn’t read'
  );
  t.deepEqual(
    partnersWrite([{ ...rows[0], profit: '33,33' }, rows[1]]),
    [
      { party: 'A', partnerType: 'general', profitPercent: '33.33' },
      {
        party: 'B',
        partnerType: 'limited',
        profitPercent: '40',
        lossPercent: '30',
      },
    ],
    'the write: the server’s decimal point; lossPercent only when it differs'
  );
  t.deepEqual(
    rowIssues([
      { ...rows[0], party: ' ' },
      { ...rows[1], party: 'B', losses: '30.001' },
      { ...rows[1], party: ' B ', profit: '' },
    ]),
    [
      { party: 'missing', profit: false, losses: false },
      { party: null, profit: false, losses: true },
      { party: 'twice', profit: true, losses: false },
    ],
    'a missing name, a name twice (trimmed), a bad share'
  );
  t.equal(latestFrom(null), null, 'no change: no latest day');
  t.deepEqual(namesOf(null), [], 'no names');
  const tr = (k: string, p?: Record<string, string>) =>
    `${k} ${JSON.stringify(p ?? {})}`;
  t.equal(
    partnersRefusal(
      new ApiError(404, 'NOT_FOUND', 'x', {
        field: 'partnerShares.partners[1].party',
      }),
      tr,
      rows
    ),
    tr('partners.refused.noParty', { party: 'B' }),
    'NOT_FOUND on a row’s party: worded, with that row’s name'
  );
  t.deepEqual(
    [
      partnersRefusal(
        new ApiError(404, 'NOT_FOUND', 'x', { field: 'change' }),
        tr,
        rows
      ),
      partnersRefusal(
        new ApiError(422, 'BUSINESS_RULE_VIOLATION', 'x', {
          field: 'partnerShares.partners[1].party',
        }),
        tr,
        rows
      ),
      partnersRefusal(new Error('x'), tr, rows),
    ],
    [null, null, null],
    'anything else: not this one'
  );
  t.deepEqual(
    [
      serverSentence(new ApiError(422, 'BUSINESS_RULE_VIOLATION', 'Closed.')),
      serverSentence(new ApiError(400, 'VALIDATION_ERROR', 'Bad.')),
      serverSentence(new ApiError(401, 'UNAUTHORIZED', 'No.')),
      serverSentence(new ApiError(0, 'NETWORK', 'Down.')),
    ],
    ['Closed.', 'Bad.', null, null],
    'the server’s own sentence for what it explains; a sign-in or no server: handleError’s'
  );
  t.end();
});

test('ui r162 2: the card only with `partners`; today, who left, the changes in English, Withdraw only on the latest, the notes; not the owner: no forms', async (t) => {
  const two: Change[] = [
    ...START,
    {
      change: 'APA-0002',
      effectiveFrom: '2026-04-01',
      lines: [
        {
          party: 'Partner A (sample)',
          partnerType: 'general',
          profit: 6667,
          loss: 5000,
        },
        {
          party: 'Partner C (sample)',
          partnerType: 'llc-member',
          profit: 3333,
          loss: 5000,
        },
      ],
    },
  ];
  for (const lang of LANGS) {
    const m = words(lang);
    signIn(lang);
    const page = await settingsPage(server([], { changes: two }).mocks);
    try {
      t.ok(page.one('partners'), `${lang}: the card`);
      t.ok(
        page.text('partners-page').includes(m['partners.title']),
        `${lang}: titled ${m['partners.title']}`
      );
      const pct = (n: string) =>
        fillIn(m, 'sCorp.shareholders.pct', {
          percent: lang === 'en' ? n : n.replace('.', ','),
        });
      t.deepEqual(
        page.byTest('partners-row').map(cells),
        [
          `Partner A (sample) | ${m['partners.type.general']} | ${pct(
            '66.67'
          )} | ${pct('50')} | ${D(lang, '2025-01-01')}`,
          `Partner C (sample) | ${m['partners.type.llcMember']} | ${pct(
            '33.33'
          )} | ${pct('50')} | ${D(lang, '2026-04-01')}`,
        ],
        `${lang}: today’s partners: type in words, shares in the language’s numbers, since`
      );
      t.deepEqual(
        page.byTest('partners-left').map(flat),
        [
          fillIn(m, 'partners.today.left', {
            party: 'Partner B (sample)',
            date: D(lang, '2026-03-31'),
          }),
        ],
        `${lang}: who left, with their last day`
      );
      const ch = page.byTest('partners-change');
      t.deepEqual(
        ch.map((c: TestNode) => c.props['data-change']),
        ['APA-0002', 'APA-0001'],
        `${lang}: the changes, latest first`
      );
      t.ok(
        ch.every((c: TestNode) =>
          (c.children ?? [])
            .flatMap((x: TestNode) => x.children ?? [])
            .some(
              (x: TestNode) =>
                x.props.lang === 'en' && flat(x).startsWith('synthetic server')
            )
        ),
        `${lang}: each change in the server’s words, marked English`
      );
      t.equal(
        page.byTest('partners-withdraw').length,
        1,
        `${lang}: Withdraw on the latest only`
      );
      const notes = page.one('partners-notes')!;
      // Task u126 (Product/UX u126 B-S3-4) kept the split bullet off the
      // card beside the allocation section; set5: that section is in
      // Settings, so the register's page says it.
      // Task sw1 (issue 151, set5 FU 8): the notes are the page's own words
      // in the owner's language, no longer the server's English (which it
      // still sends, for agents: the synthetic NOTES here are never shown).
      t.deepEqual(
        ['accounts', 'guaranteedPayments', 'split'].map((k) =>
          flat(allNodes(notes).find((x) => x.props['data-note'] === k)!)
        ),
        [
          m['partners.notes.accounts'],
          m['partners.notes.guaranteedPayments'],
          m['partners.notes.split'],
        ],
        `${lang}: the notes in the page’s language`
      );
      t.ok(
        !flat(notes).includes('synthetic') &&
          !allNodes(notes).some((x: TestNode) => x.props.lang === 'en'),
        `${lang}: not the server’s notes, and not marked English`
      );
      t.ok(page.one('partners-open-record'), `${lang}: the owner records`);
    } finally {
      page.unmount();
    }
  }
  signIn('en', { owner: false });
  let page = await settingsPage(server([]).mocks);
  try {
    t.ok(
      page.one('partners') &&
        !page.one('partners-open-record') &&
        !page.one('partners-withdraw'),
      'not the owner (a guard): the card, no forms'
    );
  } finally {
    page.unmount();
  }
  signIn('en');
  const none = server([]);
  (none.mocks['lib/useApi'].api as Any).approvalSettings = async () => ({
    settings: {
      requireSecondApprover: false,
      purchaseOrderApprovalAbove: null,
      organizationType: 'llc',
      organizationTypes: [],
    },
  });
  page = await settingsPage(none.mocks);
  try {
    t.ok(
      !page.one('partners') && page.one('partners-not-partnership'),
      'no `partners`: no card, the page says why (set5)'
    );
  } finally {
    page.unmount();
  }
  t.end();
});

test('ui r162 3 (Product/UX S3-1): the first visit records “the partners”; then a change; the From help names the latest change', async (t) => {
  for (const lang of LANGS) {
    const m = words(lang);
    signIn(lang);
    let page = await settingsPage(server([], { changes: [] }).mocks);
    try {
      t.equal(
        flat(page.one('partners-none')),
        m['partners.today.none'],
        `${lang}: none recorded`
      );
      t.equal(
        flat(page.one('partners-open-record')),
        m['partners.record.openFirst'],
        `${lang}: “${m['partners.record.openFirst']}”`
      );
      t.notOk(page.one('partners-changes'), `${lang}: no changes section`);
      await openRecord(page);
      t.ok(
        flat(page.one('partners-record')).startsWith(
          m['partners.record.titleFirst']
        ),
        `${lang}: the form is “${m['partners.record.titleFirst']}”`
      );
      t.equal(
        flat(page.one('partners-date-help')),
        m['partners.record.fromHelpFirst'],
        `${lang}: From: usually the partnership’s first day in these books`
      );
      t.equal(
        page.byTest('partners-form-row').length,
        1,
        `${lang}: one empty row`
      );
      t.equal(
        (page.one('partners-date')!.props.modelValue as string) ?? '',
        '',
        `${lang}: no day guessed for the first record`
      );
      await submit(page);
      t.ok(
        flat(page.one('partners-record')).includes(
          m['partners.record.fromMissing']
        ),
        `${lang}: no From: “${m['partners.record.fromMissing']}”`
      );
    } finally {
      page.unmount();
    }
    page = await settingsPage(server([]).mocks);
    try {
      t.equal(
        flat(page.one('partners-open-record')),
        m['partners.record.open'],
        `${lang}: with partners, “${m['partners.record.open']}”`
      );
      await openRecord(page);
      t.ok(
        flat(page.one('partners-record')).startsWith(
          m['partners.record.title']
        ),
        `${lang}: “${m['partners.record.title']}”`
      );
      t.equal(
        flat(page.one('partners-date-help')),
        fillIn(m, 'partners.record.fromHelp', {
          date: D(lang, '2025-01-01'),
        }),
        `${lang}: the From help names the latest change’s day`
      );
      t.deepEqual(
        page
          .byTest('partners-losses')
          .map((n: TestNode) => n.props.placeholder),
        [m['partners.record.sameAsProfit'], m['partners.record.sameAsProfit']],
        `${lang}: losses empty, “${m['partners.record.sameAsProfit']}” (Product/UX S4-3)`
      );
    } finally {
      page.unmount();
    }
  }
  t.end();
});

test('ui r162 4: record: asked at the fields first, nothing sent; then the request and the notice, with who left', async (t) => {
  for (const lang of LANGS) {
    const m = words(lang);
    signIn(lang);
    const sent: Any[] = [];
    const page = await settingsPage(server(sent).mocks);
    const form = () => flat(page.one('partners-record'));
    try {
      await openRecord(page);
      await submit(page);
      t.ok(
        form().includes(m['decide.needReason']) && sent.length === 0,
        `${lang}: no reason: said, nothing sent`
      );
      fill(page.one('partners-date'), '2025-01-01');
      fill(page.one('partners-reason'), 'Synthetic agreement');
      await submit(page);
      t.ok(
        form().includes(
          fillIn(m, 'partners.record.afterLatest', {
            date: D(lang, '2025-01-01'),
          })
        ),
        `${lang}: on the latest change’s day: “From must come after …” (Product/UX Q2)`
      );
      fill(page.one('partners-date'), '2026-07-01');
      fill(row(page, 'partners-party', 1), 'Partner A (sample)');
      fill(row(page, 'partners-profit', 0), '50.001');
      await settle(2);
      await submit(page);
      t.ok(
        form().includes(
          fillIn(m, 'partners.record.twice', { party: 'Partner A (sample)' })
        ) && form().includes(m['partners.record.shareBad']),
        `${lang}: a name twice, a share with three decimals`
      );
      fill(row(page, 'partners-party', 1), 'Partner C (sample)');
      fill(row(page, 'partners-profit', 0), '50');
      await settle(2);
      await submit(page);
      t.ok(
        form().includes(
          fillIn(m, 'partners.record.notWhole', {
            which: m['partners.record.ofProfit'],
            total: fillIn(m, 'sCorp.shareholders.pct', { percent: '90' }),
          })
        ),
        `${lang}: profit 50 + 40: “… add up to 90%, not 100%”`
      );
      fill(row(page, 'partners-profit', 1), '50');
      fill(row(page, 'partners-losses', 1), '30');
      await settle(2);
      await submit(page);
      t.ok(
        form().includes(
          fillIn(m, 'partners.record.notWhole', {
            which: m['partners.record.ofLosses'],
            total: fillIn(m, 'sCorp.shareholders.pct', { percent: '80' }),
          })
        ),
        `${lang}: losses 50 + 30: “… of losses add up to 80%”`
      );
      t.equal(sent.length, 0, `${lang}: nothing sent while asked`);
      fill(row(page, 'partners-losses', 1), '');
      await page.click('partners-add');
      await settle(2);
      fill(row(page, 'partners-party', 2), 'Partner B (sample)');
      fill(row(page, 'partners-profit', 2), '0');
      await choose(row(page, 'partners-type', 2), 'llc-member');
      await page.clickWhere(
        'aria-label',
        fillIn(m, 'partners.record.removeOne', { party: 'Partner B (sample)' })
      );
      await settle(2);
      t.equal(
        page.byTest('partners-form-row').length,
        2,
        `${lang}: a row added, then removed`
      );
      await choose(row(page, 'partners-type', 1), 'llc-member');
      fill(row(page, 'partners-profit', 0), '50,5');
      fill(row(page, 'partners-profit', 1), '49.5');
      await settle(2);
      t.equal(
        flat(page.one('partners-totals')),
        fillIn(m, 'partners.record.totals', {
          profit: fillIn(m, 'sCorp.shareholders.pct', { percent: '100' }),
          losses: fillIn(m, 'sCorp.shareholders.pct', { percent: '100' }),
        }),
        `${lang}: the totals, live`
      );
      await submit(page);
      t.deepEqual(
        sent.map((b) => ({ ...b, reason: undefined })),
        [
          {
            partnerShares: {
              date: '2026-07-01',
              partners: [
                {
                  party: 'Partner A (sample)',
                  partnerType: 'general',
                  profitPercent: '50.5',
                },
                {
                  party: 'Partner C (sample)',
                  partnerType: 'llc-member',
                  profitPercent: '49.5',
                },
              ],
            },
            approverId: 'Sample Owner',
            approverKind: 'human',
            reason: undefined,
          },
        ],
        `${lang}: one change, every partner from 07-01 (a comma read as a point; losses the same: left out)`
      );
      t.equal(
        page.text('partners-notice'),
        `${fillIn(m, 'partners.saved.recorded', {
          date: D(lang, '2026-07-01'),
          id: 'APA-0010',
        })} ${fillIn(m, 'partners.saved.left', {
          party: 'Partner B (sample)',
          date: D(lang, '2026-06-30'),
        })}`,
        `${lang}: “Shares from … saved. Recorded as APA-0010.” and who left (Product/UX S4-1)`
      );
      t.notOk(page.one('partners-record'), `${lang}: the form closed`);
      t.ok(
        page.before('partners-record-part', 'partners-notice') ||
          page
            .byTest('partners-record-part')
            .some((p: TestNode) =>
              flat(p).includes(page.text('partners-notice'))
            ),
        `${lang}: the notice beside the form that saved (Product/UX S4-4)`
      );
      t.equal(
        page.byTest('partners-change').length,
        2,
        `${lang}: reloaded: two changes`
      );
      t.notOk(CODES.test(page.text('partners')), `${lang}: no codes`);
    } finally {
      page.unmount();
    }
  }
  t.end();
});

test('ui r162 5 (Product/UX Q2): a name that isn’t a party in the owner’s words; the server’s other sentences in English, without their code', async (t) => {
  for (const lang of LANGS) {
    const m = words(lang);
    signIn(lang);
    const sent: Any[] = [];
    let page = await settingsPage(server(sent).mocks);
    try {
      await openRecord(page);
      fill(page.one('partners-date'), '2026-07-01');
      fill(row(page, 'partners-party', 1), 'New Partner (sample)');
      fill(page.one('partners-reason'), 'Synthetic');
      await settle(2);
      await submit(page);
      const err = page.one('partners-record-error');
      t.equal(
        flat(err),
        fillIn(m, 'partners.refused.noParty', {
          party: 'New Partner (sample)',
        }),
        `${lang}: “… isn’t a party in this company. Ask your agent …”, the second row’s name`
      );
      t.notEqual(err?.props.lang, 'en', `${lang}: in the owner’s language`);
      t.notOk(CODES.test(flat(err)), `${lang}: no code`);
    } finally {
      page.unmount();
    }
    const closed =
      'The year to 2025-12-31 is closed, and its close split the result by the partners’ shares then. Nothing was changed. (synthetic)';
    page = await settingsPage(
      server(sent, {
        refuse: {
          status: 422,
          code: 'BUSINESS_RULE_VIOLATION',
          message: closed,
          details: { reason: 'PARTNERS_YEAR_CLOSED' },
        },
      }).mocks
    );
    try {
      await openRecord(page);
      fill(page.one('partners-date'), '2026-07-01');
      fill(page.one('partners-reason'), 'Synthetic');
      await settle(2);
      await submit(page);
      const err = page.one('partners-record-error');
      t.deepEqual(
        [flat(err), err?.props.lang],
        [closed, 'en'],
        `${lang}: the closed year: the server’s sentence alone, marked English`
      );
    } finally {
      page.unmount();
    }
    page = await settingsPage(
      server(sent, {
        refuse: {
          status: 422,
          code: 'BUSINESS_RULE_VIOLATION',
          message: closed,
          details: { reason: 'PARTNERS_YEAR_CLOSED' },
        },
      }).mocks
    );
    try {
      await page.click('partners-withdraw');
      await settle(2);
      fill(page.one('partners-withdraw-reason'), 'Synthetic');
      await settle(2);
      await page.click('partners-withdraw-send');
      await settle(8);
      const err = page.one('partners-withdraw-error');
      t.deepEqual(
        [flat(err), err?.props.lang],
        [closed, 'en'],
        `${lang}: a withdrawal into the closed year: the same`
      );
    } finally {
      page.unmount();
    }
  }
  t.end();
});

test('ui r162 6: withdraw the latest change, with a reason; the notice', async (t) => {
  for (const lang of LANGS) {
    const m = words(lang);
    signIn(lang);
    const sent: Any[] = [];
    const page = await settingsPage(server(sent).mocks);
    try {
      await page.click('partners-withdraw');
      await settle(2);
      t.equal(
        flat(page.one('partners-withdraw-form')!.children![0]),
        m['partners.changes.withdrawWhat'],
        `${lang}: what withdrawing does`
      );
      await page.click('partners-withdraw-send');
      await settle(4);
      t.ok(
        flat(page.one('partners-withdraw-form')).includes(
          m['decide.needReason']
        ) && sent.length === 0,
        `${lang}: no reason: asked, nothing sent`
      );
      fill(page.one('partners-withdraw-reason'), 'Synthetic: wrong day');
      await settle(2);
      await page.click('partners-withdraw-send');
      await settle(8);
      t.deepEqual(
        sent.map((b) => b.withdrawPartnerShares),
        [{ change: 'APA-0001' }],
        `${lang}: the latest change, by its id`
      );
      t.equal(
        page.text('partners-notice'),
        fillIn(m, 'partners.saved.withdrawn', {
          date: D(lang, '2025-01-01'),
          id: 'APA-0010',
        }),
        `${lang}: “Withdrawn: the change from … Recorded as …”`
      );
      t.ok(
        page.before('partners-changes', 'partners-notice') ||
          !page.one('partners-changes'),
        `${lang}: the notice where the changes are`
      );
    } finally {
      page.unmount();
    }
  }
  t.end();
});

test('ui r162 7: every new word in en, vi and pl, with the same placeholders; no plural-category names', (t) => {
  const en = words('en');
  const keys = Object.keys(en).filter((k) => k.startsWith('partners.'));
  // ui r165: 8 more (core r123's change lines and the capital rule); task
  // u126: 27 more (the allocation method, partners.alloc.*); task set5:
  // the page's intro, its empty state and its Settings link, with
  // partners.what retired (the card's intro, now the page's), and the
  // named approver's owner-only line (verifier set5 S3-1); task sw1 (issue
  // 151): the three notes, the server's English till then; task sw2 (set5
  // follow-up 11): the named approver's empty state.
  t.equal(keys.length, 93, '93 words');
  const holes = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join(',');
  for (const lang of ['vi', 'pl'] as Lang[]) {
    const m = words(lang);
    t.deepEqual(
      keys.filter((k) => !m[k] || holes(m[k]) !== holes(en[k])),
      [],
      `${lang}: each, with the same placeholders`
    );
    t.deepEqual(
      keys.filter((k) => m[k] === en[k] && !/\{|LLC/.test(en[k])),
      [],
      `${lang}: translated`
    );
  }
  t.deepEqual(
    keys.filter((k) => /\.(zero|one|two|few|many|other)$/.test(k)),
    [],
    'no key named as a plural category'
  );
  t.end();
});

/* ---- ui r162, the Form 1065 page (tools r170's view) ---- */

const PAGE_1065 = path.join(pages, 'Form1065.vue');
const allOf = (n: TestNode | null | undefined, id: string) =>
  n ? allNodes(n).filter((x) => x.props['data-test'] === id) : [];
let reads1065: Record<string, unknown>[] = [];
function mocks1065(answer: (q: Record<string, unknown>) => unknown) {
  return {
    'lib/build': { ...build, checkBuild: async () => false },
    'lib/useApi': {
      api: {
        view: async (_t: string, name: string, q: Any = {}) => {
          reads1065.push({ name, ...q });
          const out = answer(q);
          if (out instanceof Error) throw out;
          return out;
        },
      },
      token: () => TOKEN,
      handleError,
    },
  };
}
const harbor = () => ({ form1065: FORM_1065_HARBOR });
async function page1065(
  answer: (q: Record<string, unknown>) => unknown,
  lang: Lang = 'en',
  o: { owner?: boolean } = {},
  year = '2025'
) {
  signIn(lang, o);
  reads1065 = [];
  return mountPage(PAGE_1065, {
    route: `/form-1065?taxYear=${year}`,
    mocks: mocks1065(answer),
  });
}

test('ui r162 8: the Form 1065 page reads the view for the year; the sheet in its parts, each tie in words, never signed; no checks section when none', async (t) => {
  const en = words('en');
  const fmt = await import('../src/lib/format');
  const page = await page1065(harbor);
  try {
    t.deepEqual(
      reads1065,
      [{ name: 'form-1065-summary', taxYear: '2025' }],
      'reads the 1065 view for the address’s year'
    );
    t.ok(
      page.before('form-1065-preview', 'form-1065-sheet') &&
        page.one('csv') &&
        page.one('form-1065-print'),
      'the preview on top; CSV and Print'
    );
    t.equal(page.one('form-1065-checks'), null, 'no checks: no section');
    t.equal(
      flat(page.one('form-1065-form')),
      fillIn(en, 'f1065.formYear', { year: '2025' }),
      'the form and year'
    );
    const order = [
      'form-1065-page1',
      'form-1065-schedule-k',
      'form-1065-analysis',
      'form-1065-tie',
      'form-1065-schedules',
      'form-1065-schedule-l',
      'form-1065-schedule-m1',
      'form-1065-schedule-m2',
      'form-1065-k1',
      'form-1065-preparer',
      'form-1065-source',
    ];
    t.ok(
      order.every((id, i) => i === 0 || page.before(order[i - 1], id)),
      'its parts in the form’s order'
    );
    const tie = page.one('form-1065-tie')!;
    t.deepEqual(
      [
        allNodes(tie)
          .filter((n) => n.props['data-kind'])
          .map((n) => flat(n).split(' guaranteed')[0]),
        flat(page.one('form-1065-ties')),
      ],
      [
        [
          fillIn(en, 'f1065.diff.guaranteedPayments', {
            amount: '20,000.00',
          }),
        ],
        en['f1120.ties'],
      ],
      'the books’ net income to line 1: guaranteed payments in words; it ties'
    );
    t.deepEqual(
      [
        flat(page.one('form-1065-m1-tie')),
        flat(page.one('form-1065-m2-tie')),
        flat(page.one('form-1065-l-tie')),
      ],
      [en['f1065.m1Ties'], en['f1065.m2Ties'], en['f1120.lTies']],
      'M-1, M-2 and L tie, in words'
    );
    const q4 = FORM_1065_HARBOR.schedules.question4!;
    const money = (v: string) => fmt.amt(v, 'USD');
    t.deepEqual(
      allNodes(page.one('form-1065-q4')!)
        .filter((n) => n.props['data-condition'])
        .map(flat),
      [
        fillIn(en, 'f1065.q4.a', {
          amount: money(q4.totalReceipts),
          limit: money('250000.00'),
        }),
        fillIn(en, 'f1065.q4.b', {
          amount: money(q4.totalAssets),
          limit: money('1000000.00'),
        }),
      ],
      'question 4: each condition in words, with the server’s limits'
    );
    const k1 = allNodes(page.one('form-1065-k1')!).filter(
      (n) => n.props['data-partner']
    );
    t.deepEqual(
      k1.map((n) => n.props['data-partner']),
      ['Partner A (sample)', 'Partner B (sample)'],
      'a K-1 block per partner'
    );
    const a = k1[0];
    t.deepEqual(
      [
        allNodes(allNodes(a).find((n) => n.props['data-row'] === 'profit')!)
          .filter((n) => n.tag === 'th' || n.tag === 'td')
          .map(flat)
          .join(' '),
        flat(allOf(a, 'box-14a')[0]).startsWith(
          fillIn(en, 'f1065.k1.selfEmployment', { amount: '50,420.00' })
        ),
        allOf(a, 'not-recorded').length,
        allNodes(a)
          .filter((n) => n.tag === 'dt')
          .map((n) => n.props['data-row']),
      ],
      [
        `${en['partners.today.profit']} 60% 60%`,
        true,
        0,
        [
          'beginning',
          'contributed',
          'currentYear',
          'other',
          'withdrawals',
          'ending',
          'perBooks',
        ],
      ],
      'item J’s profit share, box 14 code A in words, item L’s rows in order'
    );
    t.ok(
      allNodes(page.one('form-1065-schedule-l')!).some(
        (n) => n.props['data-line'] === '18' && allOf(n, 'listed').length
      ),
      'a Schedule L line the books can’t say: listed for the preparer'
    );
    const text = flat(page.root);
    t.notOk(
      /(^|[^\w])[−-]\d[\d,]*\.\d{2}\b/.test(text),
      'never a signed amount'
    );
    t.deepEqual(
      allNodes(page.one('form-1065-preparer')!)
        .filter((n) => n.props['data-item'])
        .map((n) =>
          flat(n).startsWith(en[`f1065.preparer.${n.props['data-item']}`])
        ),
      Array(7).fill(true),
      'the preparer’s items by name'
    );
  } finally {
    page.unmount();
  }
  t.end();
});

test('ui r162 8b: a difference the server gives signed is said unsigned, by its account', async (t) => {
  const en = words('en');
  const page = await page1065(() => ({
    form1065: {
      ...FORM_1065_HARBOR,
      tie: {
        ...FORM_1065_HARBOR.tie,
        differences: [
          {
            kind: 'outside',
            account: 'Penalties (sample)',
            amount: '-1500.00',
            why: 'synthetic',
          },
        ],
      },
    },
  }));
  try {
    const d = allNodes(page.one('form-1065-tie')!).find(
      (n) => n.props['data-kind'] === 'outside'
    );
    t.equal(
      flat(d).replace(/ synthetic$/, ''),
      fillIn(en, 'f1065.diff.outside', {
        account: 'Penalties (sample)',
        amount: '1,500.00',
      }),
      'the account and the amount, never signed'
    );
  } finally {
    page.unmount();
  }
  t.end();
});

test('task p123 (issue 123): a K-1 box the server leaves to the preparer shows the badge, not an amount', async (t) => {
  for (const lang of ['en', 'vi'] as const) {
    const m = words(lang);
    const [first, ...rest] = FORM_1065_HARBOR.k1;
    const page = await page1065(
      () => ({
        form1065: {
          ...FORM_1065_HARBOR,
          k1: [
            {
              ...first,
              boxes: first.boxes.map((b) =>
                b.box === '1' ? { ...b, amount: null } : b
              ),
            },
            ...rest,
          ],
        },
      }),
      lang
    );
    try {
      const box = allNodes(page.one('form-1065-k1')!).find(
        (n) => n.props['data-box'] === '1'
      );
      t.ok(
        flat(box).endsWith(m['scheduleC.listed']),
        `${lang}: box 1 says ${m['scheduleC.listed']}`
      );
      t.notOk(/\d,\d{3}\.\d{2}|0\.00/.test(flat(box)), `${lang}: no amount`);
    } finally {
      page.unmount();
    }
  }
  t.end();
});

test('ui r162 9 (Product/UX words-r162): “Checks on these figures” first; the owner’s way to Settings or the agent’s correction; another sign-in sees neither', async (t) => {
  const en = words('en');
  for (const owner of [true, false]) {
    const page = await page1065(() => ({ form1065: FORM_1065_CHECKS }), 'en', {
      owner,
    });
    try {
      const box = page.one('form-1065-checks')!;
      t.ok(
        page.before('form-1065-checks', 'form-1065-page1'),
        'the checks before page 1'
      );
      const items = allNodes(box).filter((n) => n.props['data-check']);
      t.deepEqual(
        items.map((n) => [
          n.props['data-check'],
          flat(n.children?.[0] as TestNode),
          allOf(n, 'form-1065-check-fix').length,
          allOf(n, 'form-1065-check-agent').length,
        ]),
        [
          [
            'not-a-partner',
            fillIn(en, 'f1065.check.notAPartner', {
              partner: 'Partner C (sample)',
            }),
            owner ? 1 : 0,
            0,
          ],
          [
            'capital-not-named',
            en['f1065.check.capitalNotNamed'],
            0,
            owner ? 1 : 0,
          ],
          ['box1-total', en['f1065.check.box1Total'], 0, 0],
        ],
        owner
          ? 'the owner: record a partner in Settings; the agent drafts the book corrections (not box 1’s total)'
          : 'not the owner: the checks, no ways'
      );
      t.ok(
        allOf(box, 'note').every((n) => n.props.lang === 'en'),
        'each note the server’s English'
      );
      if (owner) {
        const fix = allOf(box, 'form-1065-check-fix')[0];
        t.deepEqual(
          [fix.props.href, flat(allOf(box, 'form-1065-check-agent')[0])],
          ['/partners?focus=record', en['f1065.check.agentDrafts']],
          'to the Partners page (set5); the agent’s sentence'
        );
      }
      const c = allNodes(page.one('form-1065-k1')!).find(
        (n) => n.props['data-partner'] === 'Partner C (sample)'
      )!;
      t.equal(
        flat(allOf(c, 'not-recorded')[0]),
        en['f1065.k1.notRecorded'],
        'the unrecorded partner’s K-1 marked'
      );
    } finally {
      page.unmount();
    }
  }
  t.end();
});

test('ui r162 10: the refusals: another type in words with its return linked; no partners recorded in the server’s English with the owner’s way to Settings; the years', async (t) => {
  const en = words('en');
  const fmt = await import('../src/lib/format');
  const typeErr = (details: Record<string, unknown>) =>
    new ApiError(
      422,
      'BUSINESS_RULE_VIOLATION',
      'Form 1065 is for a US partnership …',
      {
        reason: 'FORM_1065_NOT_A_PARTNERSHIP',
        countryCode: 'us',
        ...details,
      }
    );
  let page = await page1065(() =>
    typeErr({
      organizationType: 'c-corp',
      day: '2025-01-01',
      form: 'Form 1120',
    })
  );
  try {
    const box = page.one('form-1065-refused')!;
    t.deepEqual(
      [
        flat(box),
        page.one('form-1065-own-return')?.props.href,
        page.one('form-1065-sheet'),
      ],
      [
        `${fillIn(en, 'f1065.refused.typeOn', {
          date: fmt.day('2025-01-01'),
          type: en['orgType.c-corp'],
        })} ${en['f1120.refused.itsReturn']} Form 1120. ${
          en['f1120.refused.ifWrong']
        }`,
        '/form-1120',
        null,
      ],
      'a C corporation: its type in the owner’s words, Form 1120 linked; no sheet'
    );
  } finally {
    page.unmount();
  }
  page = await page1065(() =>
    typeErr({ countryCode: 'vn', organizationType: 'partnership' })
  );
  try {
    t.equal(
      flat(page.one('form-1065-refused')),
      en['f1065.refused.notUs'],
      'not a US company'
    );
  } finally {
    page.unmount();
  }
  const missing = new ApiError(
    422,
    'BUSINESS_RULE_VIOLATION',
    'No partners are recorded for the year to 2025-12-31. The owner records each partner and their share on the Partners page, under Lists.',
    { reason: 'CLOSING_PARTNERS_MISSING', field: 'toDate' }
  );
  for (const owner of [true, false]) {
    page = await page1065(() => missing, 'vi', { owner });
    try {
      const words1 = page.one('form-1065-refused-words')!;
      const link = page.one('form-1065-record-partners');
      t.deepEqual(
        [
          flat(words1),
          words1.props.lang,
          CODES.test(flat(page.root)),
          link ? [link.props.href, flat(link)] : null,
        ],
        [
          missing.message,
          'en',
          false,
          owner
            ? [
                '/partners?focus=record',
                words('vi')['f1065.refused.recordPartnersPage'],
              ]
            : null,
        ],
        owner
          ? 'no partners: the server’s sentence in English, no code; the owner’s way to the Partners page (set5)'
          : 'not the owner: the sentence, no way'
      );
    } finally {
      page.unmount();
    }
  }
  page = await page1065(
    () =>
      new ApiError(400, 'VALIDATION_ERROR', 'taxYear: not in the table', {
        field: 'taxYear',
        years: ['2025'],
      }),
    'en',
    {},
    '2026'
  );
  try {
    t.deepEqual(
      [flat(page.one('form-1065-refused')), page.one('form-1065-sheet')],
      [
        fillIn(en, 'f1065.refused.later', { year: '2026', years: '2025' }),
        null,
      ],
      'a year the IRS hasn’t published: in words, the years named'
    );
  } finally {
    page.unmount();
  }
  t.end();
});

test('ui r162 11: Reports → Form 1065 for a US partnership only; a viewer opens it; Form 1120’s refusals link it', async (t) => {
  const navFor = async (country: string, type: string) => {
    const s = signIn('en');
    Object.assign(s.companyView!, { country, organizationType: type });
    const n = await mountPage(
      path.resolve(__dirname, '../src/components/SectionPage.vue'),
      {
        // G3 S6: Reports' links are on its own page.
        route: '/reports',
        props: { section: 'nav.reports' },
        mocks: mocks1065(() => ({})),
      }
    );
    const link = allNodes(n.root).find(
      (x) => x.tag === 'a' && x.props.href === '/form-1065'
    );
    n.unmount();
    // G3 S6: the link's name; its line on what the page shows follows it.
    const nameOf = (a: TestNode) =>
      allNodes(a).find((x) =>
        String(x.props.class ?? '').includes('section-link-name')
      );
    return link ? flat(nameOf(link)) : null;
  };
  t.deepEqual(
    [
      await navFor('United States', 'partnership'),
      await navFor('United States', 'c-corp'),
      await navFor('Vietnam', 'partnership'),
    ],
    [words('en')['nav.form1065'], null, null],
    'Form 1065 in Reports for a US partnership only'
  );
  const cred = await import('../src/lib/credentials');
  const nav = await import('../src/lib/nav');
  const f1120 = await import('../src/lib/form1120');
  t.deepEqual(
    [
      cred.viewerMayOpen('form-1065'),
      nav.ROUTE_TITLES['form-1065'],
      f1120.returnFor('partnership'),
      isPartnership({
        country: 'United States',
        organizationType: 'partnership',
      }),
      isPartnership({ country: 'Vietnam', organizationType: 'partnership' }),
      form1065FileName(FORM_1065_HARBOR),
    ],
    [
      true,
      'f1065.title',
      { form: 'Form 1065', to: '/form-1065' },
      true,
      false,
      'form-1065-2025-preview.csv',
    ],
    'a viewer opens it; its tab title; Form 1120’s link; the CSV’s name'
  );
  t.end();
});

test('ui r162 12: the Form 1065 words in en, vi and pl, with the same placeholders', (t) => {
  const en = words('en');
  const keys = [
    ...Object.keys(en).filter((k) => k.startsWith('f1065.')),
    'nav.form1065',
  ];
  // Task u126: 3 more (the year's split, f1065.alloc.*).
  t.equal(keys.length, 91, '91 words (77, r162b’s 11, task u126’s 3)');
  const holes = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join(',');
  for (const lang of ['vi', 'pl'] as Lang[]) {
    const m = words(lang);
    t.deepEqual(
      keys.filter((k) => !m[k] || holes(m[k]) !== holes(en[k])),
      [],
      `${lang}: each, with the same placeholders`
    );
    t.deepEqual(
      keys.filter((k) => m[k] === en[k] && !/^Schedule M-3|\{/.test(en[k])),
      [],
      `${lang}: translated`
    );
  }
  t.end();
});

test('ui r162b 13 (Product/UX r162 S2-1, S3-1, S4): every item the view can send has its title; no line twice; an M-2 item with no entry has no “()”', async (t) => {
  const fs = await import('fs');
  const view = fs.readFileSync(
    path.resolve(__dirname, '../../agent-tools/tools/usForm1065.ts'),
    'utf8'
  );
  const sent = [...view.matchAll(/\bitem: '([a-z0-9-]+)'/g)].map((m) => m[1]);
  t.deepEqual(
    [...sent].sort(),
    [...PREPARER_ITEMS].sort(),
    'the items the view can send (usForm1065.ts), all listed'
  );
  for (const lang of LANGS) {
    const m = words(lang);
    t.deepEqual(
      PREPARER_ITEMS.filter((i) => !m[`f1065.preparer.${i}`]),
      [],
      `${lang}: each has a title`
    );
  }
  const en = words('en');
  const base = FORM_1065_HARBOR.forThePreparer[0];
  const items = [
    ...PREPARER_ITEMS.map((item, n) => ({
      ...base,
      item,
      line: `${n + 1}a`,
      amount: '700.00',
    })),
    { ...base, item: 'property-distribution', line: 'K 19b', amount: '50.00' },
    { ...base, item: 'a-later-item', line: '9z', amount: '1.00' },
  ];
  const m2 = FORM_1065_HARBOR.scheduleM2.items[0];
  const page = await page1065(() => ({
    form1065: {
      ...FORM_1065_HARBOR,
      forThePreparer: items,
      scheduleM2: {
        ...FORM_1065_HARBOR.scheduleM2,
        items: [
          {
            ...m2,
            line: '7',
            date: '2025-12-31',
            amount: '20000.00',
            party: null,
            referenceName: '',
          },
          {
            ...m2,
            line: '6b',
            date: '2025-12-31',
            amount: '700.00',
            party: 'Partner A (sample)',
            referenceName: '',
          },
        ],
      },
    },
  }));
  try {
    const shown = allNodes(page.one('form-1065-preparer')!).filter(
      (n) => n.props['data-item']
    );
    t.deepEqual(
      shown.map((n) => flat(n.children?.[0] as TestNode)),
      items.map((i) => en[`f1065.preparer.${i.item}`] ?? i.item),
      'each title in words, the property distribution twice (keyed by place, not item); one the page doesn’t know shows its id'
    );
    t.notOk(
      shown.some((n, i) => flat(n).startsWith(`${items[i].line} ·`)),
      'no line shown as its own title'
    );
    const m2Lines = allNodes(page.one('form-1065-m2-items')!)
      .filter((n) => n.tag === 'li')
      .map((n) => flat(n.children?.[0] as TestNode));
    t.deepEqual(
      m2Lines,
      [
        fillIn(en, 'f1065.m2ItemNoReference', {
          date: '2025-12-31',
          line: '7',
          amount: '20,000.00',
        }),
        fillIn(en, 'f1065.m2ItemPartyNoReference', {
          date: '2025-12-31',
          line: '6b',
          amount: '700.00',
          party: 'Partner A (sample)',
        }),
      ],
      'an M-2 item with no entry: no “()”'
    );
  } finally {
    page.unmount();
  }
  t.end();
});

test('ui r164 (Product/UX r162b S3, r120 S3): “Partner since”; a day before the latest change says the way back', async (t) => {
  t.deepEqual(
    [
      words('en')['partners.today.since'],
      words('en')['partners.record.afterLatest'],
    ],
    [
      'Partner since',
      'From must come after {date}, the latest change. For an earlier day, withdraw the changes from that day on, latest first, then record them again from it.',
    ],
    'Product/UX’s words'
  );
  t.end();
});

test('ui r164 (verifier-2 r134 S4-1): item J’s capital notes each say their column, in the session’s words; the note itself stays English', async (t) => {
  for (const lang of ['en', 'vi', 'pl'] as Lang[]) {
    const page = await page1065(harbor, lang);
    try {
      const ul = page.byTest('item-j-notes')[0];
      const shown = allNodes(ul).filter(
        (n) => n.tag === 'li' && n.props['data-side']
      );
      const k1 = FORM_1065_HARBOR.k1[0].itemJ.capital;
      t.deepEqual(
        shown.map((n) => [
          n.props['data-side'],
          flat(n).replace(/\s+/g, ' ').trim(),
          allNodes(n).find((c) => c.tag === 'span')?.props.lang,
        ]),
        (['beginning', 'end'] as const).map((side) => [
          side,
          `${words(lang)[`f1120.col.${side}`]} · ${k1[side].note ?? ''}`.trim(),
          'en',
        ]),
        `${lang}: “Beginning of year · …” and “End of year · …” (Product/UX words-r164 S4-4), the note in English`
      );
      t.equal(
        ul.props.lang,
        undefined,
        `${lang}: the list itself isn’t marked English`
      );
    } finally {
      page.unmount();
    }
  }
  t.end();
});

test('ui r165 (core r123, Product/UX words-r123): each change in lines under its date, the shares in the session’s numbers, who it ended; the capital rule once, only when someone left; an older server: its words', async (t) => {
  const two: Change[] = [
    ...START,
    {
      change: 'APA-0002',
      effectiveFrom: '2026-04-01',
      lines: [
        {
          party: 'Partner A (sample)',
          partnerType: 'general',
          profit: 6000,
          loss: 4000,
        },
        {
          party: 'Partner C (sample)',
          partnerType: 'llc-member',
          profit: 4000,
          loss: 6000,
        },
      ],
    },
  ];
  for (const lang of LANGS) {
    const m = words(lang);
    const pct = (n: string) =>
      fillIn(m, 'sCorp.shareholders.pct', {
        percent: lang === 'en' ? n : n.replace('.', ','),
      });
    signIn(lang);
    const page = await settingsPage(
      server([], { changes: two, lines: true }).mocks
    );
    try {
      const lines = page.byTest('partners-change-lines').map((n: TestNode) =>
        allNodes(n)
          .filter((x) => x.tag === 'p')
          .map((x) => flat(x).replace(/\s+/g, ' ').trim())
      );
      t.deepEqual(
        lines,
        [
          [
            fillIn(m, 'partners.change.from', { date: D(lang, '2026-04-01') }),
            fillIn(m, 'partners.change.shares', {
              party: 'Partner A (sample)',
              type: m['partners.typeIn.general'],
              profit: pct('60'),
              loss: pct('40'),
            }),
            fillIn(m, 'partners.change.shares', {
              party: 'Partner C (sample)',
              type: m['partners.typeIn.llcMember'],
              profit: pct('40'),
              loss: pct('60'),
            }),
            fillIn(m, 'partners.change.left', {
              party: 'Partner B (sample)',
              date: D(lang, '2026-03-31'),
              from: D(lang, '2026-04-01'),
            }),
          ],
          [
            fillIn(m, 'partners.change.from', { date: D(lang, '2025-01-01') }),
            fillIn(m, 'partners.change.share', {
              party: 'Partner A (sample)',
              type: m['partners.typeIn.general'],
              percent: pct('60'),
            }),
            fillIn(m, 'partners.change.share', {
              party: 'Partner B (sample)',
              type: m['partners.typeIn.limited'],
              percent: pct('40'),
            }),
          ],
        ],
        `${lang}: lines under each date; equal shares said once; who left and from when`
      );
      t.notOk(
        flat(page.one('partners-changes')).includes('synthetic server words'),
        `${lang}: not the server’s English`
      );
      t.equal(
        page.byTest('partners-changes-capital').map(flat).join('|').trim(),
        m['partners.changes.capital'],
        `${lang}: the capital rule once, under the list`
      );
      t.equal(
        page.byTest('partners-withdraw').length,
        1,
        `${lang}: Withdraw still on the latest change`
      );
    } finally {
      page.unmount();
    }
  }
  signIn('en');
  const none = await settingsPage(server([], { lines: true }).mocks);
  t.equal(
    none.byTest('partners-changes-capital').length,
    0,
    'no one left: no capital line'
  );
  none.unmount();
  const older = await settingsPage(server([], { changes: two }).mocks);
  t.deepEqual(
    [
      older.byTest('partners-change-lines').length,
      older.byTest('partners-changes-capital').length,
      flat(older.one('partners-changes')).includes(
        'synthetic server words from 2026-04-01.'
      ),
    ],
    [0, 0, true],
    'an older server (no partners on its changes): its words, no capital line'
  );
  older.unmount();
  t.deepEqual(
    words('en')['partners.changes.capital'],
    'A partner who leaves keeps their capital on Partners’ Capital until it’s paid out; a payout names them.',
    'Product/UX’s words'
  );
  t.end();
});

test('ui r180 2 (Product/UX r156 S3-3): a partner field suggests the company’s parties as the owner types, after a pause', async (t) => {
  const { PARTY_SUGGEST_WAIT_MS } = await import('../src/lib/partySuggest');
  signIn('en');
  partyAsks.length = 0;
  const { mocks } = server([]);
  const page = await settingsPage(mocks);
  try {
    await openRecord(page);
    fill(row(page, 'partners-party', 0), 'sample co');
    await sleep(PARTY_SUGGEST_WAIT_MS + 60);
    await settle(4);
    const options = allNodes(page.root)
      .filter((n) => n.tag === 'datalist' && n.props.id === 'partners-names')
      .flatMap((d) => allNodes(d).filter((n) => n.tag === 'option'))
      .map((n) => n.props.value);
    t.deepEqual(partyAsks, ['sample co'], 'one read, for the text typed');
    t.ok(options.includes('Customer Sample Co'), 'the matching party offered');
    t.notOk(
      options.includes('Alex Sample'),
      'a party that doesn’t match isn’t'
    );
  } finally {
    page.unmount();
  }
  t.end();
});

test('cleanup: signed out; the language and the globals as before this spec', (t) => {
  takeBack(t, before, shared);
});
