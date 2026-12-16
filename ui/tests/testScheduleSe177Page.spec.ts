/**
 * issue 177 (task us3): self-employment tax so far on the Schedule C page
 * (ScheduleSeSection, on `GET /api/view/schedule-se-preview`), the server
 * mocked, on previews made with the tool itself on synthetic books
 * (ui/gallery/sample/scheduleSe.ts; shared rule 9).
 * - the figures by the form's lines, in us6's grid (Product/UX us3 S3-1);
 * - under $400 and no profit: words and no tax figure, the dates kept;
 * - an account on no line: "Not final" first, a way to the sheet's list,
 *   and never "there is no tax" (verifier v1);
 * - the dates: Passed, Next and Later as the server says them (the
 *   company's today), whatever the browser's clock says;
 * - its own loading and failure, with Try again; the sheet stays;
 * - the link under the year goes to the heading (S2-1); no section and no
 *   link where Schedule C is refused; nothing in the print;
 * - the words, in en, vi and pl.
 */
import fs from 'fs';
import path from 'path';
import test from 'tape';
import { ApiError } from '../src/lib/api';
import * as build from '../src/lib/build';
import type { Lang } from '../src/lib/i18n';
import type { ScheduleSe } from '../src/lib/scheduleSe';
import { LANGUAGES } from '../src/locales';
import { SCHEDULE_C_CONSULTANT } from '../gallery/sample/scheduleC';
import {
  SCHEDULE_SE_CAPPED,
  SCHEDULE_SE_LOSS_UNPLACED,
  SCHEDULE_SE_NONE,
  SCHEDULE_SE_PAST,
  SCHEDULE_SE_TAX,
  SCHEDULE_SE_UNDER,
  SCHEDULE_SE_UNDER_UNPLACED,
} from '../gallery/sample/scheduleSe';
import { allNodes, forgetCompiled, mountPage, settle, textOf } from './sfc';
import type { TestNode } from './sfc';
import { globalsNow, takeBack } from './takeBack';
import type { GlobalsBefore } from './takeBack';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const src = path.resolve(__dirname, '../src');
const PAGE = path.join(src, 'pages/ScheduleC.vue');
const SECTION = path.join(src, 'components/ScheduleSeSection.vue');
const OWNER_TOKEN = 'synthetic-owner-key';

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
function asOwner(lang: Lang = 'en') {
  const s = ses();
  s.signIn(OWNER_TOKEN, 'Sample Owner', 'approver', null, 'owner');
  Object.assign(s.session, {
    lang,
    company: { id: 'sample-us', name: 'Sample US (sample)', currency: 'USD' },
    companyView: {
      companyName: 'Sample US',
      currency: 'USD',
      country: 'United States',
      organizationType: 'sole-proprietor',
    },
  });
}
const words = (lang: Lang) =>
  LANGUAGES.find((l) => l.code === lang)!.messages as Record<string, string>;
const flat = (n: TestNode | null | undefined) =>
  n ? textOf(n).replace(/\s+/g, ' ').trim() : '';

let reads: { name: string; query: Record<string, unknown> }[] = [];
/** What the section's read answers next: a preview, or a failure. */
let answers: (ScheduleSe | Error)[] = [];
let refuseC = false;
function mocks() {
  return {
    'lib/build': { ...build, checkBuild: async () => false },
    'lib/useApi': {
      api: {
        view: async (_t: string, name: string, query: Any = {}) => {
          reads.push({ name, query });
          if (name === 'schedule-c-summary') {
            if (refuseC)
              throw new ApiError(422, 'VALIDATION_ERROR', 'year', {
                field: 'year',
              });
            return { scheduleC: SCHEDULE_C_CONSULTANT };
          }
          const out = answers.length > 1 ? answers.shift()! : answers[0];
          if (out instanceof Error) throw out;
          return { scheduleSe: out };
        },
      },
      token: () => OWNER_TOKEN,
      handleError: (e: unknown) =>
        e instanceof ApiError ? `${e.code}: ${e.message}` : String(e),
    },
  };
}
async function section(se: ScheduleSe | Error, lang: Lang = 'en') {
  asOwner(lang);
  reads = [];
  answers = [se];
  return mountPage(SECTION, {
    props: { year: '2026' },
    mocks: mocks(),
    route: '/schedule-c?year=2026',
  });
}
async function whole(se: ScheduleSe | Error) {
  asOwner();
  reads = [];
  answers = [se];
  return mountPage(PAGE, {
    route: '/schedule-c?year=2026',
    mocks: mocks(),
  });
}
/** The payment rows: the payment, the date, the state and whether a badge. */
const dates = (root: TestNode) =>
  allNodes(root)
    .filter((n) => n.tag === 'tr' && n.props['data-state'])
    .map((r) => [
      ...r.children.filter((c) => c.tag === 'th' || c.tag === 'td').map(flat),
      allNodes(r).some((n) => n.props.class === 'ui-badge'),
    ]);
/** A document that finds the elements asked for, and notes what they do. */
async function withDocument(run: (did: string[]) => Promise<void>) {
  const g = globalThis as Any;
  const was = g.document.getElementById;
  const did: string[] = [];
  g.document.getElementById = (id: string) => ({
    scrollIntoView: () => did.push(`scroll ${id}`),
    focus: () => did.push(`focus ${id}`),
  });
  try {
    await run(did);
  } finally {
    g.document.getElementById = was;
  }
}

test('issue 177 1: the figures, by the form’s lines', async (t) => {
  const page = await section(SCHEDULE_SE_TAX);
  t.deepEqual(reads, [
    { name: 'schedule-se-preview', query: { year: '2026' } },
  ]);
  t.equal(
    page.text('schedule-se-title'),
    'Self-employment tax so far (Schedule SE)'
  );
  const dl = page.one('schedule-se-figures')!;
  t.deepEqual(
    allNodes(dl)
      .filter((n) => n.tag === 'dt' || n.tag === 'dd')
      .map(flat),
    [
      'Net profit so far (Schedule C line 31)',
      '91,000.00',
      'Net earnings (92.35% of it)',
      '84,038.50',
      'Social security (12.4%, up to 184,500.00)',
      '10,420.77',
      'Medicare (2.9%)',
      '2,437.12',
      'Self-employment tax on this profit',
      '12,857.89',
      'Half of it, deductible on your return',
      '6,428.95',
    ]
  );
  t.notOk(
    page.one('schedule-se-outcome') || page.one('schedule-se-not-final'),
    'a tax figure, all accounts placed: no other sentence'
  );
  t.ok(
    /^Preview: .*Not a filing\. From this business’s profit, 2026-01-01 to 2026-07-20\.$/.test(
      page.text('schedule-se-period')
    ),
    page.text('schedule-se-period')
  );
  page.unmount();

  const capped = await section(SCHEDULE_SE_CAPPED);
  t.deepEqual(
    [capped.text('schedule-se-socialSecurity'), capped.text('schedule-se-tax')],
    ['22,878.00', '29,573.38'],
    'over the limit'
  );
  capped.unmount();
  t.ok(
    /dl\.schedule-se-figures \{\s*display: grid;\s*grid-template-columns: minmax\(0, max-content\) max-content;/.test(
      fs.readFileSync(SECTION, 'utf8')
    ),
    'S3-1: us6’s grid: a label that wraps keeps its amount on the right'
  );
});

test('issue 177 2: under $400, or no profit: words, no tax figure, the dates kept', async (t) => {
  const under = await section(SCHEDULE_SE_UNDER);
  t.equal(
    under.text('schedule-se-outcome'),
    'Net earnings are 277.05, under 400.00: no self-employment tax from this business so far.'
  );
  t.ok(under.one('schedule-se-net'), 'line 31 and the net earnings');
  t.notOk(
    under.one('schedule-se-tax') || under.one('schedule-se-medicare'),
    'and no tax figure'
  );
  t.equal(dates(under.root).length, 4);
  under.unmount();

  const none = await section(SCHEDULE_SE_NONE);
  t.equal(
    none.text('schedule-se-outcome'),
    'No profit so far, so there is no self-employment tax from this business.'
  );
  t.notOk(none.one('schedule-se-figures'), 'no figures');
  t.equal(dates(none.root).length, 4, 'Q4: the dates stay');
  none.unmount();
});

test('issue 177 3: an account on no line: not final, and never "no tax"', async (t) => {
  for (const [se, outcome] of [
    [
      SCHEDULE_SE_UNDER_UNPLACED,
      'Without those accounts, net earnings are 277.05, under 400.00.',
    ],
    [
      SCHEDULE_SE_LOSS_UNPLACED,
      'Without those accounts, this business shows no profit.',
    ],
    [
      {
        ...SCHEDULE_SE_TAX,
        complete: false,
        unplaced: { accounts: 2, amount: '700.00' },
      },
      '',
    ],
  ] as [ScheduleSe, string][]) {
    const page = await section(se);
    t.equal(page.text('schedule-se-outcome'), outcome, se.outcome);
    t.equal(
      page.text('schedule-se-not-final'),
      `Not final: accounts on no Schedule C line yet: ${
        se.unplaced!.accounts
      }. Placing them can change this, and whether there is any tax. Go to the list`
    );
    t.notOk(
      /no self-employment tax/.test(flat(page.root)),
      `${se.outcome}: nothing says there is no tax`
    );
    page.unmount();
  }
  const page = await section(SCHEDULE_SE_LOSS_UNPLACED);
  await withDocument(async (did) => {
    await page.click('schedule-se-to-list');
    t.deepEqual(
      did,
      ['scroll schedule-c-unmapped-title', 'focus schedule-c-unmapped-title'],
      'it goes to the heading of the sheet’s list'
    );
  });
  page.unmount();
  t.ok(
    /id="schedule-c-unmapped-title"\s+class="[^"]*"\s+tabindex="-1"/.test(
      fs.readFileSync(path.join(src, 'components/ScheduleCSheet.vue'), 'utf8')
    ),
    'which is there and takes focus'
  );
});

test('issue 177 4: the dates by the server’s today, not the browser’s', async (t) => {
  const g = globalThis as Any;
  const RealDate = Date;
  // The browser's clock: two days before each answer's own today.
  const clock = (day: string) => {
    const now = RealDate.parse(`${day}T12:00:00Z`) - 2 * 86400000;
    g.Date = class extends RealDate {
      constructor(...a: Any[]) {
        // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
        super(...((a.length ? a : [now]) as [number]));
      }
      static now = () => now;
    };
  };
  try {
    clock(SCHEDULE_SE_TAX.estimatedTax.today);
    const page = await section(SCHEDULE_SE_TAX);
    t.deepEqual(dates(page.root), [
      ['1st', '2026-04-15', 'Passed', false],
      ['2nd', '2026-06-15', 'Passed', false],
      ['3rd', '2026-09-15', 'Next', true],
      ['4th', '2027-01-15', 'Later', false],
    ]);
    const heads = allNodes(page.one('schedule-se-dates')!);
    t.deepEqual(
      [
        heads.filter((n) => n.tag === 'th' && n.props.scope === 'col').length,
        heads.filter((n) => n.tag === 'th' && n.props.scope === 'row').length,
        page.one('schedule-se-dates')!.props['aria-labelledby'],
        flat(allNodes(page.root).find((n) => n.tag === 'h3')),
      ],
      [3, 4, 'schedule-se-dates', 'Form 1040-ES payment dates for 2026'],
      'S4: the payment is the row’s heading; the h3 names the table'
    );
    page.unmount();

    // January 1 for the company, still December 31 for the browser.
    clock('2027-01-02');
    const past = await section({
      ...SCHEDULE_SE_PAST,
      estimatedTax: { ...SCHEDULE_SE_PAST.estimatedTax, today: '2027-01-01' },
    });
    t.equal(
      past.text('schedule-se-title'),
      'Self-employment tax for 2026 (Schedule SE)',
      'the year has ended for the company: no "so far"'
    );
    t.notOk(/so far/.test(flat(past.root)), 'nowhere in it');
    t.deepEqual(
      dates(past.root).map((d) => d[2]),
      ['Passed', 'Passed', 'Passed', 'Next'],
      'the January payment is next'
    );
    past.unmount();
  } finally {
    g.Date = RealDate;
  }
});

test('issue 177 5: what it leaves out: closed, the first two named and the rest counted', async (t) => {
  const page = await section(SCHEDULE_SE_TAX);
  const details = page.one('schedule-se-leaves-out')!;
  t.notOk(details.props.open, 'closed');
  t.equal(
    flat(allNodes(details).find((n) => n.tag === 'summary')),
    'What this leaves out: wages from a job, other businesses and 6 more'
  );
  const items = allNodes(details).filter((n) => n.tag === 'li');
  t.deepEqual(
    items.map((n) => n.props['data-item']),
    SCHEDULE_SE_TAX.leavesOut.map((x) => x.item),
    'every item the tool gives'
  );
  t.ok(
    items.every((n) => !flat(n).includes('scheduleC.se')),
    'each in words'
  );
  t.ok(/\$400 test is on the total/.test(flat(items[1])));
  t.ok(
    flat(details).endsWith(
      'From the 2026 Schedule SE and its instructions, the Social Security Administration’s notice for 2026 and Form 1040-ES (2026), checked 2026-12-15.'
    ),
    'its sources, for the answer’s own year'
  );
  page.unmount();
});

test('issue 177 6: its own loading and failure; the sheet stays; Try again', async (t) => {
  const page = await whole(new ApiError(500, 'INTERNAL', 'synthetic failure'));
  t.ok(page.one('schedule-c-sheet'), 'the sheet is there');
  t.ok(
    flat(page.one('schedule-se')).includes('synthetic failure') &&
      !flat(page.one('schedule-se')).includes('INTERNAL'),
    'the section says it failed, without the code'
  );
  t.ok(page.one('schedule-se-title'), 'with its heading');
  t.ok(page.one('schedule-c-to-se'), 'S2-1: and the link to it');
  answers = [SCHEDULE_SE_TAX];
  const again = allNodes(page.one('schedule-se')!).find(
    (n) => n.tag === 'button' && flat(n) === words('en')['app.retry']
  );
  t.ok(again, 'Try again');
  await (again!.props.onClick as (e: unknown) => unknown)({});
  await settle(6);
  t.equal(page.text('schedule-se-tax'), '12,857.89', 'it reads again');
  t.deepEqual(
    reads.map((r) => r.name),
    ['schedule-c-summary', 'schedule-se-preview', 'schedule-se-preview'],
    'only its own read'
  );
  page.unmount();
});

test('issue 177 7: the link under the year; nothing where Schedule C is refused; not in the print', async (t) => {
  const { seKey, yearEnded, SCHEDULE_SE_HEADING } = await import(
    '../src/lib/scheduleSe'
  );
  const { today } = await import('../src/lib/format');
  const page = await whole(SCHEDULE_SE_TAX);
  t.equal(
    page.text('schedule-c-to-se'),
    words('en')[seKey('link', yearEnded('2026', today()))].replace(
      '{year}',
      '2026'
    )
  );
  t.ok(
    page.before('schedule-c-year', 'schedule-c-to-se') &&
      page.before('schedule-c-to-se', 'schedule-c-preview'),
    'under the year, before the rest'
  );
  t.ok(
    page.before('schedule-c-sheet', 'schedule-se'),
    'the section is under the sheet'
  );
  await withDocument(async (did) => {
    await page.click('schedule-c-to-se');
    t.deepEqual(did, [
      `scroll ${SCHEDULE_SE_HEADING}`,
      `focus ${SCHEDULE_SE_HEADING}`,
    ]);
  });
  const title = page.one('schedule-se-title')!;
  t.deepEqual(
    [title.props.id, title.props.tabindex],
    [SCHEDULE_SE_HEADING, '-1'],
    'the heading takes focus'
  );
  t.notOk(
    allNodes(page.one('schedule-c-sheet')!).some((n) =>
      ['schedule-se', 'schedule-c-to-se'].includes(String(n.props['data-test']))
    ),
    'outside the sheet, so outside its print'
  );
  page.unmount();

  refuseC = true;
  const refused = await whole(SCHEDULE_SE_TAX);
  t.ok(refused.one('schedule-c-refused'), 'Schedule C refused');
  t.notOk(
    refused.one('schedule-se') || refused.one('schedule-c-to-se'),
    'no section and no link'
  );
  t.notOk(
    reads.some((r) => r.name === 'schedule-se-preview'),
    'and no read of it'
  );
  refuseC = false;
  refused.unmount();
});

test('issue 177 8: in vi and pl: every word, the number format, the same placeholders', async (t) => {
  const en = words('en');
  const keys = Object.keys(en).filter((k) => k.startsWith('scheduleC.se.'));
  const params = (s: string) =>
    [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
  t.ok(keys.length > 40, `${keys.length} words`);
  for (const lang of ['vi', 'pl'] as const) {
    const w = words(lang);
    t.deepEqual(
      keys.filter((k) => !w[k] || params(w[k]).join() !== params(en[k]).join()),
      [],
      lang
    );
    const page = await section(SCHEDULE_SE_TAX, lang);
    const text = flat(page.root);
    t.ok(text.includes('92,35%'), `${lang}: 92,35%`);
    t.notOk(/scheduleC\.se|\{\w+\}/.test(text), `${lang}: no key, no gap`);
    page.unmount();
  }
  const { SCHEDULE_SE_LEAVES_OUT } = await import(
    'regional/forms/usScheduleSE'
  );
  t.deepEqual(
    SCHEDULE_SE_LEAVES_OUT.map((x) => x.item).filter(
      (i) => !en[`scheduleC.se.out.${i}`] || !en[`scheduleC.se.outName.${i}`]
    ),
    [],
    'words for every item the tool can give'
  );
});

test('issue 177: teardown', (t) => {
  t.ok(forgetCompiled() > 0, 'compiled SFCs forgotten');
  t.end();
});

test('cleanup: signed out; the language and the globals as before this spec', (t) => {
  takeBack(t, before, shared);
});
