/**
 * #172 (task us2): Schedule C's header facts, stated by the owner.
 *
 * - nothing stated: line F, 471(c) and line J are "not set", nothing
 *   assumed; line I from the marked suppliers, its words pinned;
 * - the owner saves through POST /api/approvals/settings
 *   `scheduleCChoices`: one approver action a POST, one row per changed
 *   key, the same id; nothing changed records nothing; null clears;
 * - carried (lead's OK, point 2): F and 471(c) carry to later years until
 *   restated, J doesn't; a later save never changes an earlier year;
 * - the summary: argument > saved > none, its note says which; line J
 *   asked only when line I is yes; the CSV's header rows;
 * - refusals save nothing; the owner only (a named approver, a viewer and
 *   the agent key are refused, nothing written).
 *
 * Synthetic companies only.
 */
import test from 'tape';
import type { Fyo } from 'fyo';
import { NewCompanyOptions, resolveSetupWizardOptions } from 'server/core';
import { makeCredential } from 'server/credentials';
import setupInstance from 'setup/setupInstance';
import { getTestFyo } from 'tests/helpers';
import { ModelNameEnum } from 'models/types';
import { parseCalendarDate } from 'utils/dates';
import { handleApprovalsRequest } from '../approverHttp';
import { runInCompany } from '../companyContext';
import { invokeAgentTool } from '../invoke';
import {
  savedScheduleCChoices,
  SCHEDULE_C_CHOICE,
  setScheduleCChoices,
} from '../scheduleCChoices';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const APPROVER_TOKEN = 'test-approver-token-schedule-c-172-0123456789';
const AGENT_TOKEN = 'test-agent-token-schedule-c-172-0123456789ab';
const owner = {
  approverId: 'Owner (synthetic)',
  approverKind: 'human',
  reason: 'the Schedule C page (synthetic)',
};
const opened: Fyo[] = [];

test('setup: the tokens', (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  t.end();
});

async function company(name: string, organizationType: string) {
  const fyo = getTestFyo();
  const options = await resolveSetupWizardOptions(fyo, {
    companyName: `${name} (synthetic)`,
    bankName: 'Synthetic Bank',
    country: 'United States',
    organizationType,
    fiscalYearStart: '2026-01-01',
    fiscalYearEnd: '2026-12-31',
  } as NewCompanyOptions);
  await setupInstance(':memory:', options, fyo);
  opened.push(fyo);
  return fyo;
}

const call = (
  fyo: Fyo,
  method: 'GET' | 'POST',
  body: Record<string, unknown> | null,
  token = APPROVER_TOKEN
) =>
  handleApprovalsRequest(
    {
      method,
      action: 'settings',
      query: {},
      body: body ?? undefined,
      headers: { authorization: `Bearer ${token}` },
    },
    { getFyo: () => fyo }
  ).then(
    (r) => r as { status: number; payload: Any },
    (e) => ({ status: 0, payload: { error: e } })
  );
const save = (
  fyo: Fyo,
  scheduleCChoices: Record<string, unknown>,
  token?: string
) => call(fyo, 'POST', { scheduleCChoices, ...owner }, token);
/** A refusal: its code, reason and message, thrown or answered. */
const errOf = (r: { status: number; payload: Any }) => {
  const p = r.payload;
  const e =
    p.error instanceof Error
      ? (p.error as Any)
      : p.success === false
      ? { code: p.code, message: p.error, details: p.details }
      : null;
  return e ? [e.code, e.details?.reason ?? null, String(e.message)] : null;
};
const rows = async (fyo: Fyo) =>
  (await fyo.db.getAllRaw(SCHEDULE_C_CHOICE, {
    fields: ['name', 'taxYear', 'choice', 'value', 'other', 'actionId'],
    orderBy: 'name',
    order: 'asc',
  })) as Any[];
const actions = async (fyo: Fyo) =>
  (await fyo.db.getAllRaw('ApproverAction', {
    fields: ['name', 'detail'],
    filters: { action: 'set_schedule_c_choices' },
    orderBy: 'name',
    order: 'asc',
  })) as Any[];
const summary = async (f: Fyo, extra: Record<string, unknown> = {}) =>
  (
    await invokeAgentTool(f, 'get_schedule_c_summary', {
      year: '2026',
      ...extra,
    })
  ).result as Any;
/** Lines F, 471(c), I and J: [answer, from] each. */
const header = (r: Any) => [
  [r.header.lineF.method, r.header.lineF.other, r.header.lineF.from],
  [r.header.inventory471c.choice, r.header.inventory471c.from],
  [r.header.lineI.answer, r.header.lineI.markedPayees],
  [r.header.lineJ.answer, r.header.lineJ.asked, r.header.lineJ.from],
];

let SP: Fyo;

test('nothing stated: F, 471(c) and J are not set; line I is no, from the marked suppliers', async (t) => {
  SP = await company('Sole Proprietor 172', 'sole-proprietor');
  const r = await summary(SP);
  t.deepEqual(header(r), [
    [null, null, 'none'],
    [null, 'none'],
    ['no', 0],
    [null, false, 'none'],
  ]);
  t.equal(
    r.header.lineF.note,
    'Line F (the accounting method) is not set. The owner states it (cash, accrual or other) on the Schedule C page; Pacioli assumes none.'
  );
  t.equal(
    r.header.inventory471c.note,
    "The inventory treatment (section 471(c): keep an inventory, treat it as materials and supplies, or follow the books' own treatment) is not set. The owner states it; Pacioli doesn't infer it from the books."
  );
  // Lead's OK, point 3: an owner who hasn't marked a supplier isn't told
  // the business made no such payments.
  t.equal(
    r.header.lineI.note,
    "No, from the marked suppliers: no supplier is marked as needing a 1099 (set_party_1099), so the books show no such payments for 2026. That doesn't mean none were made: if the business paid contractors, mark them, then read again."
  );
  t.equal(r.header.lineJ.note, 'Line J is asked only when line I is yes.');
  t.equal(
    r.header.labels.F,
    'Accounting method: (1) Cash (2) Accrual (3) Other (specify)'
  );
  t.equal(
    r.header.labels.J,
    'If “Yes,” did you or will you file required Form(s) 1099?'
  );
  t.match(r.header.inventory471c.source, /Part III/);
  t.equal((await rows(SP)).length, 0, 'the table is there, empty');
  t.end();
});

test('the owner saves: one approver action, one row per key, the summary reads them', async (t) => {
  const r = await save(SP, {
    year: '2026',
    accountingMethod: 'cash',
    inventory471c: 'supplies',
    filed1099: 'yes',
  });
  t.equal(r.status, 200);
  t.equal(r.payload.changed, true);
  const req = r.payload.scheduleCChoicesRequest;
  t.equal(
    req.words,
    `Saved for 2026: line F is the cash method; for inventory the business keeps no inventory and treats it as nonincidental materials and supplies, deducted in the year first used or consumed; line J (Forms 1099 filed, or to be filed) is yes. Recorded as ${req.actionId}.`
  );
  t.equal(r.payload.actionId, req.actionId);
  t.deepEqual(r.payload.actionIds, [req.actionId]);
  const saved = await rows(SP);
  t.deepEqual(
    saved.map((x: Any) => [x.taxYear, x.choice, x.value, x.actionId]),
    [
      ['2026', 'accountingMethod', 'cash', req.actionId],
      ['2026', 'inventory471c', 'supplies', req.actionId],
      ['2026', 'filed1099', 'yes', req.actionId],
    ]
  );
  const acts = await actions(SP);
  t.equal(acts.length, 1, 'one approver action');
  t.deepEqual(JSON.parse(acts[0].detail), {
    taxYear: '2026',
    changes: {
      accountingMethod: { before: null, after: { value: 'cash' } },
      inventory471c: { before: null, after: { value: 'supplies' } },
      filed1099: { before: null, after: { value: 'yes' } },
    },
  });

  const s = await summary(SP);
  t.deepEqual(header(s), [
    ['cash', null, 'saved'],
    ['supplies', 'saved'],
    ['no', 0],
    ['yes', false, 'saved'],
  ]);
  t.equal(s.header.lineF.statedFor, '2026');
  t.equal(s.header.lineF.actionId, req.actionId);
  t.match(
    s.header.lineF.note,
    /^Line F: the cash method, as the owner stated for 2026 on \d{1,2} [A-Z][a-z]{2} \d{4}\.$/
  );
  t.match(
    s.header.inventory471c.note,
    /^Inventory \(section 471\(c\)\): the business keeps no inventory and treats it as nonincidental materials and supplies, deducted in the year first used or consumed, as the owner stated for 2026 on .+\. Part III is the books' figures; how the choice changes lines 35–42 is the preparer's\.$/
  );
  t.match(
    s.header.lineJ.note,
    /^Line J: yes, as the owner stated for 2026 on .+\. Line J is asked only when line I is yes\.$/
  );
  // GET settings: the year's answers.
  const g = await call(SP, 'GET', null);
  const y = g.payload.settings.scheduleCChoices.years;
  t.deepEqual(
    y.map((x: Any) => [
      x.taxYear,
      x.accountingMethod?.value,
      x.inventory471c?.value,
      x.filed1099?.value,
    ]),
    [['2026', 'cash', 'supplies', 'yes']]
  );
  t.end();
});

test('nothing changed records nothing; one key changes alone', async (t) => {
  const before = [(await rows(SP)).length, (await actions(SP)).length];
  const same = await save(SP, { year: '2026', accountingMethod: 'cash' });
  t.equal(same.payload.changed, false);
  t.equal(
    same.payload.scheduleCChoicesRequest.words,
    "Nothing changed: Schedule C's answers for 2026 are already as given."
  );
  t.deepEqual(
    [(await rows(SP)).length, (await actions(SP)).length],
    before,
    'no row, no action'
  );
  const other = await save(SP, {
    year: '2026',
    accountingMethod: 'other',
    accountingMethodOther: 'hybrid',
  });
  t.equal(other.payload.changed, true);
  const s = await summary(SP);
  t.deepEqual(header(s)[0], ['other', 'hybrid', 'saved']);
  t.deepEqual(header(s)[1], ['supplies', 'saved'], '471(c) unchanged');
  t.deepEqual(JSON.parse((await actions(SP)).at(-1).detail).changes, {
    accountingMethod: {
      before: { value: 'cash', other: null, statedFor: '2026' },
      after: { value: 'other', other: 'hybrid' },
    },
  });
  // The words alone change: a save, recorded.
  const words = await save(SP, {
    year: '2026',
    accountingMethod: 'other',
    accountingMethodOther: 'hybrid, cash for expenses',
  });
  t.equal(words.payload.changed, true, 'new words are a change');
  t.deepEqual(header(await summary(SP))[0], [
    'other',
    'hybrid, cash for expenses',
    'saved',
  ]);
  t.end();
});

test('carried: F and 471(c) carry to later years, J does not; a later save never changes an earlier year', async (t) => {
  // Schedule C's table has 2026 only, so later years' rows are written as
  // a later table's saves would write them, and read with the summary's
  // own reader.
  const put = (taxYear: string, choice: string, value: string) =>
    SP.doc
      .getNewDoc(SCHEDULE_C_CHOICE, {
        taxYear,
        choice,
        value,
        other: '',
        approverId: owner.approverId,
        actionId: 'APA-test',
      })
      .sync();
  const read = async (y: string) => {
    const a = await savedScheduleCChoices(SP, y);
    return [
      a.accountingMethod && [
        a.accountingMethod.value,
        a.accountingMethod.statedFor,
      ],
      a.inventory471c && [a.inventory471c.value, a.inventory471c.statedFor],
      a.filed1099 && [a.filed1099.value, a.filed1099.statedFor],
    ];
  };
  t.deepEqual(await read('2025'), [null, null, null], 'never carried back');
  t.deepEqual(
    await read('2027'),
    [['other', '2026'], ['supplies', '2026'], null],
    'a year with no save: the latest earlier F and 471(c); J not set'
  );
  await put('2028', 'accountingMethod', 'accrual');
  await put('2028', 'inventory471c', 'books');
  t.deepEqual(
    await read('2026'),
    [
      ['other', '2026'],
      ['supplies', '2026'],
      ['yes', '2026'],
    ],
    "a later year's save leaves 2026 as it was"
  );
  t.deepEqual(await read('2027'), [
    ['other', '2026'],
    ['supplies', '2026'],
    null,
  ]);
  t.deepEqual(await read('2029'), [
    ['accrual', '2028'],
    ['books', '2028'],
    null,
  ]);
  // A save for 2026 made after 2028's: 2028 keeps its own.
  const r = await save(SP, { year: '2026', inventory471c: 'inventory' });
  t.equal(r.payload.changed, true);
  t.deepEqual(await read('2027'), [
    ['other', '2026'],
    ['inventory', '2026'],
    null,
  ]);
  t.deepEqual(await read('2028'), [
    ['accrual', '2028'],
    ['books', '2028'],
    null,
  ]);
  // Cleared for 2027: not set from 2027 until 2028's.
  await put('2027', 'accountingMethod', '');
  t.deepEqual((await read('2027'))[0], null, 'cleared from 2027');
  t.deepEqual((await read('2026'))[0], ['other', '2026'], '2026 as it was');
  t.deepEqual((await read('2028'))[0], ['accrual', '2028']);
  t.end();
});

test('null clears: the summary says not set again', async (t) => {
  const r = await save(SP, {
    year: '2026',
    accountingMethod: null,
    filed1099: null,
  });
  t.equal(r.payload.changed, true);
  t.equal(
    r.payload.scheduleCChoicesRequest.words,
    `Saved for 2026: line F is not set; line J is not answered. Recorded as ${r.payload.actionId}.`
  );
  const s = await summary(SP);
  t.deepEqual(header(s)[0], [null, null, 'none']);
  t.deepEqual(header(s)[3], [null, false, 'none']);
  const again = await save(SP, { year: '2026', accountingMethod: null });
  t.equal(
    again.payload.changed,
    false,
    'clearing what is not set records nothing'
  );
  t.end();
});

test('arguments win over saved answers, and the note says which', async (t) => {
  await save(SP, { year: '2026', accountingMethod: 'cash', filed1099: 'no' });
  const s = await summary(SP, {
    accountingMethod: 'accrual',
    inventory471c: 'books',
    filed1099: 'yes',
  });
  t.deepEqual(header(s), [
    ['accrual', null, 'argument'],
    ['books', 'argument'],
    ['no', 0],
    ['yes', false, 'argument'],
  ]);
  t.equal(
    s.header.lineF.note,
    "Line F uses the accountingMethod passed, the accrual method. The owner's saved answer for 2026 is the cash method."
  );
  t.equal(
    s.header.inventory471c.note,
    "Inventory uses the inventory471c passed: the business keeps no inventory and follows its books' own treatment of inventory (its financial accounting treatment). The owner's saved answer for 2026 is that it keeps an inventory and values it each year (Part III). Part III is the books' figures; how the choice changes lines 35–42 is the preparer's."
  );
  t.equal(
    s.header.lineJ.note,
    "Line J uses the filed1099 passed, yes. The owner's saved answer for 2026 is no. Line J is asked only when line I is yes."
  );
  const o = await summary(SP, {
    accountingMethod: 'other',
    accountingMethodOther: 'hybrid',
  });
  t.deepEqual(header(o)[0], ['other', 'hybrid', 'argument']);
  for (const bad of [
    { accountingMethod: 'other' },
    { accountingMethod: 'cash', accountingMethodOther: 'hybrid' },
  ]) {
    const e = await summary(SP, bad).then(
      () => null,
      (x: Any) => x.code
    );
    t.equal(e, 'VALIDATION_ERROR', JSON.stringify(bad));
  }
  t.end();
});

test('line I: from the marked suppliers, below and at the threshold; J asked when yes', async (t) => {
  const payable = (
    (await SP.db.getAllRaw('Account', {
      fields: ['name'],
      filters: { accountType: 'Payable', isGroup: false },
    })) as Any[]
  )[0].name as string;
  const cash = (
    (await SP.db.getAllRaw('Account', {
      fields: ['name'],
      filters: { accountType: 'Cash', isGroup: false },
    })) as Any[]
  )[0].name as string;
  await SP.doc
    .getNewDoc('Party', {
      name: 'Contractor A (synthetic)',
      role: 'Supplier',
      is1099Payee: true,
      form1099: 'NEC',
      box1099: '1a',
      tin: '900000001',
    })
    .sync();
  const pay = async (date: string, amount: number) => {
    const je = SP.doc.getNewDoc(ModelNameEnum.JournalEntry, {
      entryType: 'Journal Entry',
      date: parseCalendarDate(date),
      userRemark: `synthetic ${date}`,
    });
    await je.append('accounts', {
      account: payable,
      debit: SP.pesa(amount),
      credit: SP.pesa(0),
      party: 'Contractor A (synthetic)',
    } as Any);
    await je.append('accounts', {
      account: cash,
      debit: SP.pesa(0),
      credit: SP.pesa(amount),
    } as Any);
    await je.sync();
    await je.submit();
  };
  await pay('2026-03-10', 500);
  const below = await summary(SP);
  t.deepEqual(header(below)[2], ['no', 1]);
  t.equal(
    below.header.lineI.note,
    "No, from the marked suppliers: none of the 1 supplier marked as needing a 1099 was paid at or above their box's threshold in 2026 (get_1099_totals). A contractor not marked (set_party_1099) isn't counted."
  );
  t.equal(below.header.lineJ.asked, false);
  // Verifier v1 follow-up 2: a saved J (no) isn't shown while I is no.
  const csvBelow = String(
    (
      (
        await invokeAgentTool(SP, 'get_schedule_c_summary', {
          year: '2026',
          format: 'csv',
        })
      ).result as Any
    ).csv
  )
    .split('\n')
    .find((l) => l.startsWith('header,J,'));
  t.equal(
    csvBelow?.split(',').slice(0, 4).join(','),
    'header,J,not asked,saved',
    'the CSV: J not asked, though one is saved'
  );
  await pay('2026-06-10', 1500);
  const at = await summary(SP);
  t.deepEqual(header(at)[2], ['yes', 1]);
  t.equal(at.header.lineI.reportablePayees, 1);
  t.equal(
    at.header.lineI.note,
    "Yes, from the marked suppliers: 1 of the 1 supplier marked as needing a 1099 was paid at or above their box's threshold in 2026 (get_1099_totals)."
  );
  t.deepEqual(header(at)[3], ['no', true, 'saved'], 'J asked now');
  t.match(
    at.header.lineJ.note,
    /^Line J: no, as the owner stated for 2026 on .+\.$/
  );
  await save(SP, { year: '2026', filed1099: null });
  t.equal(
    (await summary(SP)).header.lineJ.note,
    'Line J (Forms 1099 filed, or to be filed) is not answered. The owner states it; Pacioli never assumes it.'
  );
  await save(SP, { year: '2026', filed1099: 'yes' });
  t.end();
});

test('the CSV: four header rows after the instructions', async (t) => {
  const r = (
    await invokeAgentTool(SP, 'get_schedule_c_summary', {
      year: '2026',
      format: 'csv',
    })
  ).result as Any;
  const lines = String(r.csv).split('\n');
  const at = lines.findIndex((l) => l.startsWith('instructions,'));
  t.deepEqual(
    lines.slice(at + 1, at + 5).map((l) => l.split(',').slice(0, 4).join(',')),
    [
      'header,F,cash,saved',
      'header,471(c),inventory,saved',
      'header,I,yes,get_1099_totals',
      'header,J,yes,saved',
    ]
  );
  t.end();
});

test('refusals save nothing', async (t) => {
  const before = [(await rows(SP)).length, (await actions(SP)).length];
  const got = [];
  for (const body of [
    { year: '2025', accountingMethod: 'cash' },
    { year: '2026', accountingMethod: 'other' },
    { year: '2026', accountingMethod: 'other', accountingMethodOther: '   ' },
    { year: '2026', accountingMethod: 'cash', accountingMethodOther: 'hybrid' },
    { year: '2026', accountingMethodOther: 'hybrid' },
    { year: '2026' },
    { year: '2026', inventory471c: 'lifo' },
  ])
    got.push(errOf(await save(SP, body)));
  t.deepEqual(got.slice(0, 6), [
    [
      'VALIDATION_ERROR',
      'SCHEDULE_C_CHOICES_BAD_YEAR',
      'scheduleCChoices.year: Pacioli has Schedule C for 2026 only; "2025" isn\'t in its table. Nothing was saved.',
    ],
    [
      'VALIDATION_ERROR',
      'SCHEDULE_C_CHOICES_OTHER_WORDS',
      'scheduleCChoices.accountingMethodOther: Say which method, in up to 60 characters, for example "hybrid". Nothing was saved.',
    ],
    [
      'VALIDATION_ERROR',
      'SCHEDULE_C_CHOICES_OTHER_WORDS',
      'scheduleCChoices.accountingMethodOther: Say which method, in up to 60 characters, for example "hybrid". Nothing was saved.',
    ],
    [
      'VALIDATION_ERROR',
      'SCHEDULE_C_CHOICES_OTHER_WORDS',
      'scheduleCChoices.accountingMethodOther: Words go with "other" only. Nothing was saved.',
    ],
    [
      'VALIDATION_ERROR',
      'SCHEDULE_C_CHOICES_OTHER_WORDS',
      'scheduleCChoices.accountingMethodOther: Words go with "other" only. Nothing was saved.',
    ],
    [
      'VALIDATION_ERROR',
      'SCHEDULE_C_CHOICES_NOTHING',
      'scheduleCChoices.year: Give accountingMethod, inventory471c or filed1099 with the year. Nothing was saved.',
    ],
  ]);
  t.equal(got[6]?.[0], 'VALIDATION_ERROR', 'a value not in the list');
  const corp = await company('C corporation 172', 'c-corp');
  t.deepEqual(
    errOf(await save(corp, { year: '2026', accountingMethod: 'cash' })),
    [
      'BUSINESS_RULE_VIOLATION',
      'SCHEDULE_C_CHOICES_NOT_A_SOLE_PROPRIETOR',
      "Schedule C's answers are saved for a US sole proprietor or single-member LLC only; this company is a C corporation. Nothing was saved.",
    ]
  );
  t.equal((await rows(corp)).length, 0);
  t.notOk(
    (await call(corp, 'GET', null)).payload.settings.scheduleCChoices,
    'a C corporation has no block'
  );
  t.deepEqual(
    [(await rows(SP)).length, (await actions(SP)).length],
    before,
    'no row, no action'
  );
  t.end();
});

test('all or nothing: a row that fails to save leaves no action and no row', async (t) => {
  // Verifier v1 follow-up 3: the action and its rows in one transaction.
  const before = [(await rows(SP)).length, (await actions(SP)).length];
  const doc = SP.doc as Any;
  const was = doc.getNewDoc;
  let made = 0;
  doc.getNewDoc = function (schemaName: string, ...rest: unknown[]) {
    const d = was.call(this, schemaName, ...rest);
    if (schemaName === SCHEDULE_C_CHOICE && ++made === 2)
      d.sync = async () => {
        throw new Error('synthetic: the second row fails');
      };
    return d;
  };
  let failed = '';
  try {
    const r = await save(SP, {
      year: '2026',
      accountingMethod: 'accrual',
      inventory471c: 'supplies',
    });
    failed = String(r.payload.error?.message ?? r.payload.error ?? '');
  } finally {
    doc.getNewDoc = was;
  }
  t.match(failed, /the second row fails/, 'the save failed');
  t.deepEqual(
    [(await rows(SP)).length, (await actions(SP)).length],
    before,
    'no action and no row'
  );
  t.equal((await summary(SP)).header.lineF.method, 'cash', 'line F as it was');
  // The module's own transaction too, called without the route's (whose
  // transaction would otherwise hide a missing one).
  made = 0;
  doc.getNewDoc = function (schemaName: string, ...rest: unknown[]) {
    const d = was.call(this, schemaName, ...rest);
    if (schemaName === SCHEDULE_C_CHOICE && ++made === 2)
      d.sync = async () => {
        throw new Error('synthetic: the second row fails');
      };
    return d;
  };
  const direct = await setScheduleCChoices(SP, {
    year: '2026',
    accountingMethod: 'accrual',
    inventory471c: 'supplies',
    approverId: owner.approverId,
    approverKind: 'human',
    reason: owner.reason,
  }).then(
    () => '',
    (e: Error) => e.message
  );
  doc.getNewDoc = was;
  t.match(direct, /the second row fails/, 'called directly: failed');
  t.deepEqual(
    [(await rows(SP)).length, (await actions(SP)).length],
    before,
    'called directly: no action and no row'
  );
  t.end();
});

test('the owner only: a named approver, a viewer and the agent key are refused', async (t) => {
  const people: Record<string, string> = {};
  const co = {
    id: 'main',
    fyo: () => SP,
    approverToken: () => APPROVER_TOKEN,
    agentToken: () => AGENT_TOKEN,
  };
  process.env.PACIOLI_AGENT_TOOL_TOKEN = AGENT_TOKEN;
  try {
    for (const [kind, fullName] of [
      ['approver', 'Bookkeeper (synthetic)'],
      ['viewer', 'Spouse (synthetic)'],
    ] as const) {
      const made = await runInCompany(co, () =>
        makeCredential(SP, { kind, fullName }, {
          approverId: owner.approverId,
          approverKind: 'human',
          reason: owner.reason,
        } as never)
      );
      people[kind] = made.token;
    }
    const before = [(await rows(SP)).length, (await actions(SP)).length];
    const got: unknown[] = [];
    for (const token of [people.approver, people.viewer, AGENT_TOKEN]) {
      const r = await runInCompany(co, () =>
        save(SP, { year: '2026', accountingMethod: 'accrual' }, token)
      );
      got.push(errOf(r)?.[0] ?? r.status);
    }
    t.deepEqual(got, ['OWNER_ONLY', 'VIEWER_NOT_ALLOWED', 'FORBIDDEN']);
    t.deepEqual(
      [(await rows(SP)).length, (await actions(SP)).length],
      before,
      'nothing written'
    );
    t.equal(
      (await summary(SP)).header.lineF.method,
      'cash',
      'line F as it was'
    );
  } finally {
    delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  }
  t.end();
});

test('teardown', async (t) => {
  for (const f of opened) await f.close();
  delete process.env.PACIOLI_APPROVER_TOKEN;
  t.end();
});
