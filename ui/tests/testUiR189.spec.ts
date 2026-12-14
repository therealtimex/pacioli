/**
 * ui r189 (r186's one follow-up; core r140; Product/UX words-r186f and its
 * addendum, PRODUCTUX-r186), on synthetic data only, with the API mocked:
 * 1. The withdraw's words from the figures: what it will withdraw, who owns
 *    the unit after, the posted invoices still billing (a credit note in
 *    full takes one out), and what was done; never the server's English.
 * 2. Units: "Withdraw the latest change" (the owner only): the preview
 *    from the unit's ledger, the reason required, the body sent, the done
 *    words, a unit with nothing to withdraw, a refusal; the old
 *    "can't be withdrawn yet" line gone.
 * 3. A unit's owners on its ledger, a withdrawn one kept and marked; a
 *    unit not in the books under the page's plain title.
 * 4. Product/UX r186's S3-2 and S4s: the Association card wraps; the nav's
 *    "Units and owners"; a viewer's U9; the area as typed, in sq ft; U9 as
 *    K6 says it.
 */
import fs from 'fs';
import path from 'path';
import test from 'tape';
import * as build from '../src/lib/build';
import * as focusHeading from '../src/lib/focusHeading';
import { ApiError } from '../src/lib/api';
import { translate } from '../src/lib/i18n';
import type { Lang } from '../src/lib/i18n';
import {
  areaShown,
  ownerHistory,
  unitRefusal,
  withdrawDoneWords,
  withdrawPreview,
  withdrawPreviewWords,
} from '../src/lib/association';
import type {
  PropertyUnitsAnswer,
  UnitLedgerAnswer,
} from '../src/lib/association';
import { allNodes, mountPage, settle, textOf } from './sfc';
import type { TestNode } from './sfc';
import { globalsNow, takeBack } from './takeBack';
import type { GlobalsBefore } from './takeBack';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const pages = path.resolve(__dirname, '../src/pages');
const components = path.resolve(__dirname, '../src/components');
const TOKEN = 'synthetic-owner-key';
const LANGS: Lang[] = ['en', 'vi', 'pl'];
const flat = (n: Any) => (n ? textOf(n).replace(/\s+/g, ' ').trim() : '');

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
function asOwner(lang: Lang, role: 'owner' | 'viewer' = 'owner') {
  const s = ses();
  s.signIn(
    TOKEN,
    role === 'owner' ? 'Sample Owner' : 'Sample Viewer',
    'approver',
    null,
    role
  );
  Object.assign(s.session, {
    lang,
    company: {
      id: 'sample',
      name: 'Sample HOA (sample)',
      currency: 'USD',
      timeZone: 'America/New_York',
      timeZoneSource: 'set',
    },
    companyView: {
      companyName: 'Sample HOA (sample)',
      currency: 'USD',
      country: 'United States',
      fiscalYearStart: '2026-01-01',
      fiscalYearEnd: '2026-12-31',
      organizationType: 'hoa',
      reportingPack: 'us-hoa',
      accounts: [],
      taxTemplates: [],
    },
  });
  return s.session;
}
const T = (lang: Lang) => (k: string, p?: Any) => translate(lang, k, p);

function choose(n: TestNode | null | undefined, value: string) {
  if (!n) throw new Error('no select');
  for (const f of [n.props.onChange].flat())
    if (typeof f === 'function') f({ target: { value } });
}
function fill(n: TestNode | null | undefined, value: string) {
  if (!n) throw new Error('no field');
  const h = n.props.onInput;
  for (const f of Array.isArray(h) ? h : [h])
    if (typeof f === 'function') f({ target: { value } });
}
async function submit(page: Any, id: string) {
  for (const h of [page.one(id)!.props.onSubmit].flat())
    if (typeof h === 'function')
      await h({ preventDefault() {}, stopPropagation() {} });
  await settle(8);
}
const mocksWith = (
  view: (name: string, params: Any) => Any,
  extra: Any = {}
) => ({
  'lib/focusHeading': { ...focusHeading, focusAfter: async () => {} },
  'lib/build': { ...build, checkBuild: async () => false },
  'lib/useApi': {
    api: {
      view: async (_tk: string, name: string, params: Any) =>
        view(name, params ?? {}),
      ...extra,
    },
    token: () => TOKEN,
    handleError: (e: unknown) =>
      e instanceof ApiError ? `${e.code}: ${e.message}` : String(e),
  },
});

/* ---------------- Synthetic answers ---------------- */

const UNIT_101 = {
  name: 'Unit 101',
  share: '60.0000',
  area: '850.00',
  residential: true,
  disabled: false,
  unitOwners: [
    { party: 'Sample Owner A', fromDate: '2026-01-01' },
    { party: 'Sample Owner B', fromDate: '2026-07-01' },
  ],
  unitOwner: 'Sample Owner B',
  withdrawnUnitOwners: [{ party: 'Sample Owner X', fromDate: '2026-05-01' }],
};
const UNIT_102 = {
  name: 'Unit 102',
  share: '40.0000',
  area: '1200.50',
  residential: true,
  disabled: false,
  unitOwners: [{ party: 'Sample Owner C', fromDate: '2026-02-01' }],
  unitOwner: 'Sample Owner C',
  withdrawnUnitOwners: [],
};
const UNIT_103 = {
  name: 'Unit 103',
  share: null,
  area: null,
  residential: false,
  disabled: false,
  unitOwners: [],
  unitOwner: null,
  withdrawnUnitOwners: [],
};
const UNITS = (
  kind: PropertyUnitsAnswer['associationKind'] = 'condominium',
  units: Any[] = [UNIT_101, UNIT_102, UNIT_103]
): PropertyUnitsAnswer =>
  ({
    date: '2026-12-11',
    associationKind: kind,
    associationKindLabel: null,
    units,
    sharesTotal: '100.0000',
  } as Any);
const ln = (
  invoice: string,
  date: string,
  unitOwner: string,
  billed: string,
  returnAgainst: string | null = null
) => ({
  invoice,
  date,
  unitOwner,
  unitOwnerFrom: null,
  unitOwnerUntil: null,
  returnAgainst,
  billed,
  paid: '0.00',
  outstanding: billed,
});
/** Unit 101's ledger: B billed from 2026-07-01, one credited in full. */
const LINES_101 = [
  ln('SINV-1001', '2026-03-01', 'Sample Owner A', '300.00'),
  ln('SINV-1002', '2026-07-01', 'Sample Owner B', '300.00'),
  ln('SINV-1003', '2026-08-01', 'Sample Owner B', '300.00'),
  ln('SINV-1004', '2026-08-15', 'Sample Owner B', '-300.00', 'SINV-1003'),
  ln('SINV-1005', '2026-09-01', 'Sample Owner B', '300.00'),
  ln('SINV-1006', '2026-09-15', 'Sample Owner B', '-100.00', 'SINV-1005'),
];
const LEDGER = (unit: string, lines: Any[]): UnitLedgerAnswer =>
  ({
    unit,
    lines,
    outstanding: '0.00',
    tie: [],
  } as Any);

/* ---------------- 1. The words ---------------- */

test('ui r189 1: the withdraw’s words from the figures; the owners in date order; the area as typed', (t) => {
  const p = withdrawPreview(UNIT_101 as Any, LINES_101 as Any);
  t.deepEqual(
    p,
    {
      unit: 'Unit 101',
      party: 'Sample Owner B',
      date: '2026-07-01',
      previous: 'Sample Owner A',
      billed: ['SINV-1002', 'SINV-1005'],
    },
    'the latest change, who owns it after, the invoices still billing B (SINV-1003 credited in full, SINV-1005 in part; A’s not counted)'
  );
  t.deepEqual(
    withdrawPreview(
      { ...UNIT_101, unitOwners: [...UNIT_101.unitOwners].reverse() } as Any,
      []
    ),
    { ...p, billed: [] },
    'the latest by its From date, whatever the order sent'
  );
  t.equal(
    withdrawPreview(UNIT_102 as Any, [])?.previous,
    null,
    'one change: no owner after'
  );
  t.equal(withdrawPreview(UNIT_103 as Any), null, 'no change: nothing');
  t.deepEqual(
    withdrawPreview(
      UNIT_101 as Any,
      [ln('SINV-1007', '2026-06-30', 'Sample Owner B', '300.00')] as Any
    )?.billed,
    [],
    'an invoice before the change’s date isn’t the change’s'
  );
  t.deepEqual(
    withdrawPreview(
      UNIT_101 as Any,
      [ln('SINV-1008', '2026-07-15', 'Sample Owner A', '300.00')] as Any
    )?.billed,
    [],
    'an invoice after the change’s date to the owner before isn’t the change’s'
  );
  t.deepEqual(
    withdrawPreview(
      UNIT_101 as Any,
      [
        ln('SINV-1009', '2026-10-01', 'Sample Owner B', '300.00'),
        ln('SINV-1010', '2026-10-05', 'Sample Owner B', '-100.00', 'SINV-1009'),
        ln('SINV-1011', '2026-10-09', 'Sample Owner B', '-200.00', 'SINV-1009'),
      ] as Any
    )?.billed,
    [],
    'two credit notes that take an invoice out in full between them'
  );
  t.equal(
    withdrawPreview(
      {
        ...UNIT_101,
        unitOwners: [
          { party: 'Sample Owner A', fromDate: '2026-01-01' },
          { party: 'Sample Owner D', fromDate: '2026-04-01' },
          { party: 'Sample Owner B', fromDate: '2026-07-01' },
        ],
      } as Any,
      []
    )?.previous,
    'Sample Owner D',
    'three owners: the owner after is the one just before the change'
  );
  for (const lang of LANGS) {
    const tt = T(lang);
    const v = { unit: 'Unit 101', date: '2026-07-01', party: 'Sample Owner B' };
    t.equal(
      withdrawPreviewWords(p!, tt),
      `${tt('propUnits.withdraw.willPrevious', {
        ...v,
        previous: 'Sample Owner A',
      })} ${tt('propUnits.withdraw.willBilled', {
        ...v,
        list: 'SINV-1002, SINV-1005',
      })}`,
      `${lang}: before: the owner after, and the invoices that stay`
    );
    t.equal(
      withdrawPreviewWords({ ...p!, billed: ['SINV-1002'] }, tt),
      `${tt('propUnits.withdraw.willPrevious', {
        ...v,
        previous: 'Sample Owner A',
      })} ${tt('propUnits.withdraw.willBilledOne', {
        ...v,
        list: 'SINV-1002',
      })}`,
      `${lang}: before: one invoice that stays, in the singular (S4-1)`
    );
    t.notEqual(
      tt('propUnits.withdraw.willBilledOne', { ...v, list: 'SINV-1002' }),
      tt('propUnits.withdraw.willBilled', { ...v, list: 'SINV-1002' }),
      `${lang}: the singular is its own words`
    );
    t.equal(
      withdrawPreviewWords({ ...p!, previous: null, billed: [] }, tt),
      tt('propUnits.withdraw.willNone', v),
      `${lang}: before: no owner after, nothing billed`
    );
    const done = (unitOwner: string | null, billed: string[]) =>
      withdrawDoneWords(
        {
          unit: { ...UNIT_101, unitOwner } as Any,
          withdrawn: { party: 'Sample Owner B', fromDate: '2026-07-01' },
          billedInvoices: billed,
        },
        'Unit 101',
        tt
      );
    const prev = { ...v, previous: 'Sample Owner A' };
    t.equal(
      done('Sample Owner A', []),
      tt('propUnits.withdraw.donePrevious', prev),
      `${lang}: done, the owner before`
    );
    t.equal(
      done(null, []),
      tt('propUnits.withdraw.doneNone', { ...v, previous: '' }),
      `${lang}: done, no owner now`
    );
    t.equal(
      done('Sample Owner A', ['SINV-1002']),
      `${tt('propUnits.withdraw.donePrevious', prev)} ${tt(
        'propUnits.withdraw.billedSinglePrevious',
        { ...prev, n: 1, list: 'SINV-1002' }
      )}`,
      `${lang}: one invoice: a credit note, and bill the owner before`
    );
    t.equal(
      done(null, ['SINV-1002', 'SINV-1005']),
      `${tt('propUnits.withdraw.doneNone', {
        ...v,
        previous: '',
      })} ${tt('propUnits.withdraw.billedSeveral', {
        ...v,
        previous: '',
        n: 2,
        list: 'SINV-1002, SINV-1005',
      })}`,
      `${lang}: several, no owner before: credit notes, and stop`
    );
    t.notOk(
      done(null, ['SINV-1002', 'SINV-1005']).includes('{previous}'),
      `${lang}: no empty name`
    );
    t.equal(
      unitRefusal(
        new ApiError(422, 'BUSINESS_RULE_VIOLATION', 'server English', {
          field: 'unit',
          reason: 'UNIT_OWNER_NONE',
        }),
        'withdraw',
        { unit: 'Unit 101' },
        tt,
        []
      )?.words,
      tt('propUnits.withdraw.refusedNone', { unit: 'Unit 101' }),
      `${lang}: UNIT_OWNER_NONE in the reader’s words`
    );
  }
  // Product/UX's words, pinned in vi and pl as written (not read back).
  t.ok(
    T('vi')('propUnits.withdraw.billedSinglePrevious', {
      previous: 'P',
    }).endsWith('lập hóa đơn cho P thay thế.'),
    'vi: bill the owner before instead'
  );
  t.ok(
    T('pl')('propUnits.withdraw.billedSinglePrevious', {
      previous: 'P',
    }).endsWith('o wystawienie faktury dla P.'),
    'pl: bill the owner before instead'
  );
  t.deepEqual(
    ownerHistory(UNIT_101 as Any),
    [
      { party: 'Sample Owner A', fromDate: '2026-01-01', withdrawn: false },
      { party: 'Sample Owner X', fromDate: '2026-05-01', withdrawn: true },
      { party: 'Sample Owner B', fromDate: '2026-07-01', withdrawn: false },
    ],
    'the owners in date order, the withdrawn one among them'
  );
  t.deepEqual(
    ownerHistory({
      ...UNIT_101,
      withdrawnUnitOwners: [
        { party: 'Sample Owner Y', fromDate: '2026-07-01' },
      ],
    } as Any).map((o) => [o.party, o.withdrawn]),
    [
      ['Sample Owner A', false],
      ['Sample Owner Y', true],
      ['Sample Owner B', false],
    ],
    'the same date: the withdrawn one first, the owner now after it'
  );
  t.deepEqual(
    ['850.00', '850.50', '1200', '0.00', null, ''].map((a) =>
      areaShown(a as Any)
    ),
    ['850', '850.5', '1200', '0', '—', '—'],
    'the area as typed (Product/UX r186 S4-3)'
  );
  t.end();
});

/* ---------------- 2. Units: the withdraw ---------------- */

test('ui r189 2a: Units: the withdraw: the preview from the ledger, reason required, the body sent, the done words', async (t) => {
  for (const lang of LANGS) {
    const tt = T(lang);
    asOwner(lang);
    const sent: Any[] = [];
    const asked: Any[] = [];
    let after = false;
    const page = await mountPage(path.join(pages, 'Units.vue'), {
      route: '/units',
      mocks: mocksWith(
        (name, params) => {
          asked.push([name, params]);
          if (name === 'unit-ledger')
            return { unitLedger: LEDGER(params.unit, LINES_101) };
          return {
            propertyUnits: UNITS('condominium', [
              after
                ? {
                    ...UNIT_101,
                    unitOwners: UNIT_101.unitOwners.slice(0, 1),
                    unitOwner: 'Sample Owner A',
                  }
                : UNIT_101,
              UNIT_102,
              UNIT_103,
            ]),
          };
        },
        {
          propertyUnit: async (_tk: string, body: Any) => {
            sent.push(body);
            after = true;
            return {
              success: true,
              changed: true,
              auditRecord: 'AR-1',
              unit: {
                ...UNIT_101,
                unitOwners: UNIT_101.unitOwners.slice(0, 1),
                unitOwner: 'Sample Owner A',
              },
              withdrawn: { party: 'Sample Owner B', fromDate: '2026-07-01' },
              billedInvoices: ['SINV-1002', 'SINV-1005'],
              words: 'server English (never shown)',
            };
          },
        }
      ),
    });
    try {
      await settle(8);
      t.equal(
        flat(
          allNodes(page.one('unit-withdraw-form')!).find(
            (n: Any) => n.tag === 'h2'
          )
        ),
        tt('propUnits.withdraw.title'),
        `${lang}: “Withdraw the latest change”`
      );
      t.ok(
        flat(page.one('unit-withdraw-form')).includes(
          tt('propUnits.withdraw.help')
        ),
        `${lang}: its help`
      );
      t.equal(
        page.byTest('unit-owner-no-withdraw').length,
        0,
        `${lang}: the “can’t be withdrawn yet” line is gone`
      );
      // Reason missing: said at the field, nothing sent.
      choose(page.one('unit-withdraw-unit'), 'Unit 101');
      await settle(8);
      t.deepEqual(
        asked.filter((a) => a[0] === 'unit-ledger'),
        [['unit-ledger', { unit: 'Unit 101' }]],
        `${lang}: the unit’s ledger read for the preview`
      );
      const v = {
        unit: 'Unit 101',
        date: '2026-07-01',
        party: 'Sample Owner B',
      };
      t.equal(
        page.text('unit-withdraw-preview'),
        `${tt('propUnits.withdraw.willPrevious', {
          ...v,
          previous: 'Sample Owner A',
        })} ${tt('propUnits.withdraw.willBilled', {
          ...v,
          list: 'SINV-1002, SINV-1005',
        })}`,
        `${lang}: before: what it withdraws, and the invoices that stay`
      );
      await submit(page, 'unit-withdraw-submit');
      t.equal(sent.length, 0, `${lang}: no reason: not sent`);
      t.equal(
        flat(
          allNodes(page.one('unit-withdraw-form')!).find(
            (n: Any) =>
              n.props['data-test'] === 'field-error' &&
              n.props['data-field'] === 'reason'
          )
        ),
        tt('decide.needReason'),
        `${lang}: the reason, at its field`
      );
      fill(page.one('unit-withdraw-reason'), 'Synthetic: recorded by mistake');
      await submit(page, 'unit-withdraw-submit');
      t.equal(sent.length, 1, `${lang}: sent once`);
      t.deepEqual(
        [sent[0].action, sent[0].unit, sent[0].reason, sent[0].approverKind],
        ['withdraw', 'Unit 101', 'Synthetic: recorded by mistake', 'human'],
        `${lang}: the withdraw, the unit, the reason, a person`
      );
      const done = page.text('unit-withdraw-done');
      t.equal(
        done,
        `${tt('propUnits.withdraw.donePrevious', {
          ...v,
          previous: 'Sample Owner A',
        })} ${tt('propUnits.withdraw.billedSeveralPrevious', {
          ...v,
          previous: 'Sample Owner A',
          n: 2,
          list: 'SINV-1002, SINV-1005',
        })}`,
        `${lang}: done, in the reader’s words`
      );
      t.notOk(done.includes('server English'), `${lang}: never the server’s`);
      t.equal(
        page.one('unit-withdraw-unit')!.props.value,
        '',
        `${lang}: the form cleared`
      );
      t.ok(
        asked.filter((a) => a[0] === 'property-units').length >= 2,
        `${lang}: the units read again`
      );
    } finally {
      page.unmount();
    }
  }
  t.end();
});

test('ui r189 2b: Units: nothing to withdraw said before, not sent; a refusal from a page left open; viewers have no withdraw', async (t) => {
  for (const lang of LANGS) {
    const tt = T(lang);
    asOwner(lang);
    const sent: Any[] = [];
    const page = await mountPage(path.join(pages, 'Units.vue'), {
      route: '/units',
      mocks: mocksWith(
        (name, params) =>
          name === 'unit-ledger'
            ? { unitLedger: LEDGER(params.unit, []) }
            : { propertyUnits: UNITS() },
        {
          propertyUnit: async (_tk: string, body: Any) => {
            sent.push(body);
            throw new ApiError(
              422,
              'BUSINESS_RULE_VIOLATION',
              'server English',
              { field: 'unit', reason: 'UNIT_OWNER_NONE' }
            );
          },
        }
      ),
    });
    try {
      await settle(8);
      choose(page.one('unit-withdraw-unit'), 'Unit 103');
      await settle(6);
      t.equal(
        page.text('unit-withdraw-preview'),
        tt('propUnits.withdraw.none', { unit: 'Unit 103' }),
        `${lang}: no owner change: said`
      );
      t.equal(
        page.one('unit-withdraw-save')!.props.disabled,
        true,
        `${lang}: Withdraw off`
      );
      fill(page.one('unit-withdraw-reason'), 'Synthetic');
      await submit(page, 'unit-withdraw-submit');
      t.equal(sent.length, 0, `${lang}: not sent`);
      choose(page.one('unit-withdraw-unit'), 'Unit 102');
      await settle(6);
      t.equal(
        page.text('unit-withdraw-preview'),
        tt('propUnits.withdraw.willNone', {
          unit: 'Unit 102',
          date: '2026-02-01',
          party: 'Sample Owner C',
        }),
        `${lang}: one change: no owner after, said`
      );
      t.equal(
        page.one('unit-withdraw-save')!.props.disabled,
        false,
        `${lang}: Withdraw on`
      );
      await submit(page, 'unit-withdraw-submit');
      t.equal(sent.length, 1, `${lang}: sent`);
      t.equal(
        page.text('unit-withdraw-refused'),
        tt('propUnits.withdraw.refusedNone', { unit: 'Unit 102' }),
        `${lang}: the refusal in the reader’s words`
      );
    } finally {
      page.unmount();
    }
  }
  asOwner('en', 'viewer');
  const page = await mountPage(path.join(pages, 'Units.vue'), {
    route: '/units',
    mocks: mocksWith(() => ({ propertyUnits: UNITS() })),
  });
  try {
    await settle(8);
    t.equal(page.byTest('unit-row').length, 3, 'a viewer reads the units');
    t.equal(page.byTest('unit-withdraw-form').length, 0, 'but no withdraw');
  } finally {
    page.unmount();
  }
  t.end();
});

/* ---------------- 3. The ledger ---------------- */

test('ui r189 3: a unit’s owners on its ledger, a withdrawn one marked; a unit not in the books under the plain title', async (t) => {
  for (const lang of LANGS) {
    const tt = T(lang);
    asOwner(lang);
    const asked: Any[] = [];
    const page = await mountPage(path.join(pages, 'UnitLedger.vue'), {
      route: '/units/Unit%20101',
      mocks: mocksWith((name, params) => {
        asked.push([name, params]);
        return name === 'unit-ledger'
          ? { unitLedger: LEDGER('Unit 101', LINES_101) }
          : { propertyUnits: UNITS() };
      }),
    });
    try {
      await settle(8);
      t.deepEqual(
        asked.find((a) => a[0] === 'property-units')?.[1],
        { includeDisabled: 'true' },
        `${lang}: the units read, those not in use too`
      );
      t.ok(
        flat(page.one('unit-ledger-owners')).startsWith(
          tt('unitLedger.owners')
        ),
        `${lang}: headed “Owners”`
      );
      const rows = page.byTest('unit-ledger-owner-row');
      t.deepEqual(
        rows.map((r: Any) => [flat(r), r.props['data-withdrawn'] ?? null]),
        [
          [
            tt('propUnits.ownerFrom', {
              name: 'Sample Owner A',
              date: '2026-01-01',
            }),
            null,
          ],
          [
            tt('unitLedger.ownerWithdrawn', {
              name: 'Sample Owner X',
              date: '2026-05-01',
            }),
            'true',
          ],
          [
            tt('propUnits.ownerFrom', {
              name: 'Sample Owner B',
              date: '2026-07-01',
            }),
            null,
          ],
        ],
        `${lang}: in date order, the withdrawn one marked`
      );
      t.ok(
        String(rows[1].props.class ?? '').includes('text-text-muted'),
        `${lang}: and muted`
      );
      t.equal(
        page.one('unit-ledger-owners-none'),
        null,
        `${lang}: an owner in force: no “No owner recorded.”`
      );
    } finally {
      page.unmount();
    }

    const p2 = await mountPage(path.join(pages, 'UnitLedger.vue'), {
      route: '/units/Unit%20103',
      mocks: mocksWith((name, params) =>
        name === 'unit-ledger'
          ? { unitLedger: LEDGER(params.unit, []) }
          : { propertyUnits: UNITS() }
      ),
    });
    try {
      await settle(8);
      t.equal(
        p2.text('unit-ledger-owners-none'),
        tt('unitLedger.ownersNone'),
        `${lang}: no owner recorded`
      );
    } finally {
      p2.unmount();
    }

    // Product/UX PRODUCTUX-1 S4-3: the only owner withdrawn.
    const UNIT_105 = {
      ...UNIT_103,
      name: 'Unit 105',
      withdrawnUnitOwners: [
        { party: 'Sample Owner Y', fromDate: '2026-01-01' },
      ],
    };
    const p2b = await mountPage(path.join(pages, 'UnitLedger.vue'), {
      route: '/units/Unit%20105',
      mocks: mocksWith((name, params) =>
        name === 'unit-ledger'
          ? { unitLedger: LEDGER(params.unit, []) }
          : { propertyUnits: UNITS('condominium', [UNIT_105]) }
      ),
    });
    try {
      await settle(8);
      t.deepEqual(
        [
          p2b.byTest('unit-ledger-owner-row').map((r: Any) => flat(r)),
          p2b.text('unit-ledger-owners-none'),
        ],
        [
          [
            tt('unitLedger.ownerWithdrawn', {
              name: 'Sample Owner Y',
              date: '2026-01-01',
            }),
          ],
          tt('unitLedger.ownersNone'),
        ],
        `${lang}: the only owner withdrawn: listed, then “No owner recorded.” (S4-3)`
      );
    } finally {
      p2b.unmount();
    }

    const p3 = await mountPage(path.join(pages, 'UnitLedger.vue'), {
      route: '/units/Unit%20999',
      mocks: mocksWith((name) => {
        if (name === 'unit-ledger')
          throw new ApiError(404, 'NOT_FOUND', 'no unit', { field: 'unit' });
        return { propertyUnits: UNITS() };
      }),
    });
    try {
      await settle(8);
      t.equal(
        flat(allNodes(p3.root).find((n: Any) => n.tag === 'h1')),
        tt('unitLedger.titlePlain'),
        `${lang}: a unit not in the books: the plain title (S4-5)`
      );
      t.equal(
        p3.text('unit-ledger-missing'),
        tt('propUnits.refused.noUnit', { unit: 'Unit 999' }),
        `${lang}: and why`
      );
      t.equal(p3.byTest('unit-ledger-owners').length, 0, `${lang}: no owners`);
    } finally {
      p3.unmount();
    }
  }
  t.end();
});

/* ---------------- 4. Product/UX r186's S3-2 and S4s ---------------- */

test('ui r189 4: the Association card wraps (S3-2); “Units and owners” (S4-1); a viewer’s U9 (S4-2); the area in sq ft as typed (S4-3); U9 as K6 (S4-4)', async (t) => {
  // task set3 P3: the kind is a change row with radios (AssociationRows).
  const card = fs.readFileSync(
    path.join(components, 'AssociationRows.vue'),
    'utf8'
  );
  t.ok(
    /<fieldset[^>]*class="min-w-0[^"]*"/.test(card),
    'S3-2: the fieldset may shrink'
  );
  t.ok(
    /class="radio break-words"[\s\S]*?data-test="association-kind-choice"[\s\S]*?class="min-w-0 flex-1"/.test(
      card
    ),
    'S3-2: each kind’s words wrap in the row, no wider'
  );
  t.deepEqual(
    LANGS.map((l) => [T(l)('nav.units'), T(l)('propUnits.title')]),
    [
      ['Units and owners', 'Units'],
      ['Căn và chủ căn', T('vi')('propUnits.title')],
      ['Lokale i właściciele', T('pl')('propUnits.title')],
    ],
    'S4-1: the nav says “Units and owners”; the page keeps its title'
  );
  t.ok(
    T('en')('propUnits.noKind').includes(
      'a condominium counts the area of its units used as homes'
    ) &&
      T('vi')('propUnits.noKind').includes(
        'hiệp hội chung cư tính diện tích các căn dùng để ở'
      ),
    'S4-4: U9 says what K6 says'
  );
  for (const lang of LANGS) {
    const tt = T(lang);
    for (const role of ['owner', 'viewer'] as const) {
      asOwner(lang, role);
      const page = await mountPage(path.join(pages, 'Units.vue'), {
        route: '/units',
        mocks: mocksWith(() => ({ propertyUnits: UNITS(null) })),
      });
      try {
        await settle(8);
        const u9 = page.text('units-no-kind');
        t.ok(
          u9.startsWith(
            tt(role === 'owner' ? 'propUnits.noKind' : 'propUnits.noKindViewer')
          ),
          `${lang}, ${role}: U9 ${
            role === 'owner' ? 'tells them to choose' : 'says the owner chooses'
          }`
        );
        t.equal(
          page.byTest('units-settings-link').length,
          role === 'owner' ? 1 : 0,
          `${lang}, ${role}: Open Settings ${
            role === 'owner' ? 'offered' : 'not offered'
          }`
        );
        if (role === 'owner') {
          const heads = allNodes(page.one('units-table')!)
            .filter((n: Any) => n.tag === 'th' && n.props.scope === 'col')
            .map((n: Any) => flat(n));
          t.ok(
            heads.includes(tt('propUnits.col.area')) &&
              tt('propUnits.col.area').includes('sq ft'),
            `${lang}: the area column in sq ft`
          );
          const areas = page
            .byTest('unit-row')
            .map((r: Any) =>
              flat(
                allNodes(r).find(
                  (n: Any) =>
                    n.tag === 'td' &&
                    n.props['data-label'] === tt('propUnits.col.area')
                )
              )
            );
          t.deepEqual(areas, ['850', '1200.5', '—'], `${lang}: as typed`);
        }
      } finally {
        page.unmount();
      }
    }
  }
  t.end();
});

test('cleanup: signed out; the language and the globals as before this spec', (t) => {
  takeBack(t, before, shared);
});
