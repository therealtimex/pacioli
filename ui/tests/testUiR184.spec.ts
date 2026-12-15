import path from 'path';
import test from 'tape';
import * as build from '../src/lib/build';
import * as focusHeading from '../src/lib/focusHeading';
import { translate } from '../src/lib/i18n';
import type { Lang } from '../src/lib/i18n';
import { allNodes, mountPage, mountSfc, settle, textOf } from './sfc';
import { globalsNow, takeBack } from './takeBack';
import type { GlobalsBefore } from './takeBack';

/**
 * ui r184 (#104 P6, on core2 r178; Product/UX words-104 P2, words-r184 A),
 * on synthetic data only, with the API mocked: on a homeowners'
 * association's pack ("us-hoa") the line's project is the reserve's
 * "Component".
 * 1. The words: the pack's `hoa.*` keys where it has them, else the key;
 *    the nonprofit's `np.*` as before; another company the key.
 * 2. The picker: with alwaysProject, "Component" with its help line
 *    (when it's needed); with none yet, only "None" and a line saying
 *    the agent adds them (Product/UX words-r184 Q1/Q2); without it,
 *    nothing.
 * 3. The pages: an association's journal entry and purchase invoice show
 *    "Component" with none yet; its sales invoice doesn't; another
 *    company's pages as before.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const pages = path.resolve(__dirname, '../src/pages');
const components = path.resolve(__dirname, '../src/components');
const TOKEN = 'synthetic-owner-key';
const LANGS: Lang[] = ['en', 'vi', 'pl'];
const flat = (n: Any) => (n ? textOf(n).replace(/\s+/g, ' ').trim() : '');

let shared: typeof import('../src/lib/session') | null = null;
/** What was on globalThis before ses(), taken back at the end. */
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
function asOwner(lang: Lang, reportingPack: string | null) {
  const s = ses();
  s.signIn(TOKEN, 'Sample Owner', 'approver', null, 'owner');
  Object.assign(s.session, {
    lang,
    company: {
      id: 'sample',
      name: 'Sample Corp (sample)',
      currency: 'USD',
      timeZone: 'America/New_York',
      timeZoneSource: 'set',
    },
    companyView: {
      companyName: 'Sample Corp (sample)',
      currency: 'USD',
      country: 'United States',
      fiscalYearStart: '2026-01-01',
      fiscalYearEnd: '2026-12-31',
      organizationType: reportingPack === 'us-hoa' ? 'hoa' : 'nonprofit',
      reportingPack,
      accounts: [],
      taxTemplates: [],
    },
  });
  return s.session;
}

test('ui r184 1: the association’s words: hoa.* where the pack has them, else the key; the nonprofit’s as before', (t) => {
  const s = ses();
  for (const lang of LANGS) {
    const T = (k: string, p?: Any) => translate(lang, k, p);
    asOwner(lang, 'us-hoa');
    t.deepEqual(
      [
        s.t('draft.col.project'),
        s.t('draft.dims.projectNone'),
        s.t('dims.project', { name: 'Roof (synthetic)' }),
        s.t('report.project'),
        s.t('ledger.filter.project', { name: 'Roof (synthetic)' }),
        s.t('draft.col.costCenter'),
      ],
      [
        T('hoa.draft.col.project'),
        T('hoa.draft.dims.projectNone'),
        T('hoa.dims.project', { name: 'Roof (synthetic)' }),
        T('hoa.report.project'),
        T('hoa.ledger.filter.project', { name: 'Roof (synthetic)' }),
        T('draft.col.costCenter'),
      ],
      `${lang}: an association reads its own words, and the key where it has none`
    );
    t.notEqual(
      T('hoa.draft.col.project'),
      T('draft.col.project'),
      `${lang}: “Component”, not “Project”`
    );
    asOwner(lang, null);
    t.equal(
      s.t('draft.col.project'),
      T('draft.col.project'),
      `${lang}: another company: the key`
    );
    asOwner(lang, 'us-nonprofit');
    t.equal(
      s.t('draft.col.project'),
      T('draft.col.project'),
      `${lang}: a nonprofit: the key (no np. word)`
    );
    t.equal(
      s.packKey('pl.title'),
      'np.pl.title',
      `${lang}: the nonprofit’s own words still`
    );
  }
  t.end();
});

test('ui r184 2: the picker: with alwaysProject, “Component” with its help; with none yet, only “None” and who adds them; without it, nothing; the help and the error in aria-describedby', async (t) => {
  for (const lang of LANGS) {
    asOwner(lang, 'us-hoa');
    const T = (k: string) => translate(lang, k);
    const cases: [string, boolean, string[], boolean, Any][] = [
      [
        'none yet',
        true,
        [],
        false,
        {
          options: [T('hoa.draft.dims.projectNone')],
          help: [
            T('draft.dims.componentHelp'),
            T('draft.dims.componentsNoneYet'),
          ],
          describedBy: 'je-0-pj-help-0 je-0-pj-help-1',
        },
      ],
      [
        'two, refused',
        true,
        ['Roof (synthetic)', 'Paving (synthetic)'],
        true,
        {
          options: [
            T('hoa.draft.dims.projectNone'),
            'Roof (synthetic)',
            'Paving (synthetic)',
          ],
          help: [T('draft.dims.componentHelp')],
          describedBy: 'je-0-pj-help-0 je-0-pj-error',
        },
      ],
      ['not the association’s line', false, [], false, null],
    ];
    for (const [what, always, projects, refused, want] of cases) {
      const m = mountSfc(path.join(components, 'LineDimensionPicker.vue'), {
        prefix: 'lines[0]',
        idBase: 'je-0',
        options: { costCenters: [], projects },
        issue: (f: string) =>
          refused && f === 'lines[0].project' ? 'refused (synthetic)' : '',
        alwaysProject: always,
      });
      try {
        await settle(2);
        const pick = m.byTest('line-pick-project');
        const helps = allNodes(m.root).filter(
          (n: Any) => n.props['data-test'] === 'line-pick-project-help'
        );
        t.deepEqual(
          pick
            ? {
                options: allNodes(pick)
                  .filter((n: Any) => n.tag === 'option')
                  .map((n: Any) => flat(n)),
                help: helps.map((n: Any) => flat(n)),
                describedBy: pick.props['aria-describedby'],
              }
            : null,
          want,
          `${lang}, ${what}`
        );
        if (pick)
          t.ok(
            flat(m.root).startsWith(T('hoa.draft.col.project')),
            `${lang}, ${what}: under “${T('hoa.draft.col.project')}”`
          );
        t.deepEqual(
          helps.map((n: Any) => n.props.id),
          want
            ? want.help.map((_: string, i: number) => `je-0-pj-help-${i}`)
            : [],
          `${lang}, ${what}: the help lines’ ids`
        );
      } finally {
        m.unmount();
      }
    }
  }
  t.end();
});

test('ui r184 3: the pages: an association’s journal entry and purchase invoice show “Component” with none yet, its sales invoice doesn’t; another company as before', async (t) => {
  const mocks = {
    'lib/focusHeading': { ...focusHeading },
    'lib/build': { ...build, checkBuild: async () => false },
    'lib/useApi': {
      api: { view: async () => ({}) },
      token: () => TOKEN,
      handleError: (e: unknown) => String(e),
    },
  };
  const cases: [string, string, Any, string | null, boolean][] = [
    ['journal entry', 'NewJournalEntry.vue', {}, 'us-hoa', true],
    [
      'purchase invoice',
      'NewInvoice.vue',
      { side: 'purchase' },
      'us-hoa',
      true,
    ],
    ['sales invoice', 'NewInvoice.vue', { side: 'sales' }, 'us-hoa', false],
    ['another company’s journal entry', 'NewJournalEntry.vue', {}, null, false],
    [
      'another company’s purchase invoice',
      'NewInvoice.vue',
      { side: 'purchase' },
      null,
      false,
    ],
  ];
  for (const [what, file, props, pack, shown] of cases) {
    asOwner('en', pack);
    const page = await mountPage(path.join(pages, file), {
      route: '/new',
      props,
      mocks,
    });
    try {
      await settle(6);
      t.equal(
        page.byTest('line-pick-project').length > 0,
        shown,
        `${what}: ${shown ? 'Component shown' : 'no picker'}`
      );
    } finally {
      page.unmount();
    }
  }
  t.end();
});

// task w1212 (the bookkeeper's v0.4.16/17 checks): the invoice and journal
// entry forms' date is our DateField, in the page's language; the browser's
// own date control (its "Month / Day / Year / Show date picker" in the
// browser's language) is never reached.
test('task w1212: the new invoice and journal entry date is the page’s own date field', async (t) => {
  const drafts: unknown[] = [];
  const mocks = {
    'lib/focusHeading': { ...focusHeading },
    'lib/build': { ...build, checkBuild: async () => false },
    'lib/useApi': {
      api: {
        view: async () => ({}),
        createDraft: async (...a: unknown[]) => {
          drafts.push(a);
          return {};
        },
      },
      token: () => TOKEN,
      handleError: (e: unknown) => String(e),
    },
  };
  const cases: [string, string, Record<string, unknown>, string][] = [
    ['journal entry', 'NewJournalEntry.vue', {}, 'je-date'],
    ['sales invoice', 'NewInvoice.vue', { side: 'sales' }, 'inv-date'],
  ];
  for (const lang of ['vi', 'en'] as Lang[])
    for (const [what, file, props, id] of cases) {
      asOwner(lang, null);
      const page = await mountPage(path.join(pages, file), {
        route: '/new',
        props,
        mocks,
      });
      try {
        await settle(6);
        const field = page.one(id);
        const span = allNodes(page.root).find(
          (n) => n.tag === 'span' && n.children.includes(field!)
        );
        const inputs = span
          ? span.children.filter((n) => n.tag === 'input')
          : [];
        const pick = span?.children.find(
          (n) => n.props['data-test'] === 'date-pick'
        );
        t.deepEqual(
          [
            field?.props.type,
            field?.props.placeholder,
            pick?.props['aria-label'],
            inputs.map((n) => [n.props.type, n.props['aria-hidden']]),
          ],
          [
            'text',
            translate(lang, 'date.placeholder'),
            translate(lang, 'date.pick'),
            [
              ['text', undefined],
              ['date', 'true'],
            ],
          ],
          `${lang} ${what}: a text field and our picker button in ${lang}; the browser's control hidden`
        );
        // Verifier v1 S3, Product/UX w1212 S2-1: a half-typed, emptied or
        // impossible date is refused at Save (never the last whole date
        // sent), in the field's own words, once; the text typed stays.
        const form = allNodes(page.root).find((n) => n.tag === 'form');
        for (const typed of ['2026-11-3', '', '2026-02-30']) {
          drafts.length = 0;
          (page.one(id)?.props.onInput as (e: unknown) => void)({
            target: { value: typed },
          });
          await settle();
          // Save's click leaves the field first.
          (page.one(id)?.props.onBlur as () => void)();
          await settle();
          await (form?.props.onSubmit as (e: unknown) => Promise<void>)({
            preventDefault() {},
          });
          await settle();
          const text = textOf(page.root);
          // Task w1215 (sw2 FU 1): a day that doesn't exist says so.
          const format =
            typed === '2026-02-30'
              ? translate(lang, 'date.noSuchDay', { date: typed })
              : translate(lang, 'date.format', {
                  pattern: translate(lang, 'date.placeholder'),
                });
          t.deepEqual(
            [
              drafts.length,
              text.split(format).length - 1,
              text.includes(translate(lang, 'draft.issue.date')),
              page.one(id)?.props.value,
              page.one(id)?.props['aria-invalid'],
            ],
            typed ? [0, 1, false, typed, 'true'] : [0, 0, true, typed, 'true'],
            `${lang} ${what}, "${typed}": refused at Save with one message (the format, no such day, or "Give the date." when empty), the text kept`
          );
        }
      } finally {
        page.unmount();
      }
    }
  t.end();
});

// The last test: signed out, the globals as before this spec.
test('cleanup: signed out; the language and the globals as before this spec', (t) => {
  takeBack(t, before, shared);
});
