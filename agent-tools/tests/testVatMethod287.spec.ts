/**
 * Issue 287, part 2b (task wo1): the VAT method of a company whose type or
 * tax group doesn't decide it. Until the owner saves one, everything posts as
 * it always did; on the direct method the VAT goes into the cost, by the
 * bill's own day, and what is said of it says so.
 *
 * Synthetic: names and figures are made up (shared rule 9).
 */
import test from 'tape';
import { ORGANIZATION_TYPE_CHANGE } from 'models/organizationType';
import { cannotDeductVatOn } from 'models/baseModels/Invoice/vatInCost';
import { VAT_METHOD, vatMethodMissing, vatMethodOn } from 'models/vatMethod';
import { listAgentToolsManifest } from '../registry';
import { setVatMethod, vatMethodSettings } from '../vatMethod';
import { noDeductionOn } from '../vatNotDeducted';
import {
  Any,
  closeAll,
  Company,
  group,
  JE,
  LINE,
  make,
  PI,
  status,
} from './vatCompany287';

const method = (value: string, effectiveFrom = '2026-01-01') => ({
  vatMethod: { method: value, effectiveFrom },
});
const who = {
  approverId: 'Chủ',
  approverKind: 'human' as const,
  reason: 'test',
};
const refused = (p: Promise<unknown>) =>
  p.then(
    () => null,
    (e: Any) => e
  );
const billed = async (c: Company, more: Any = {}) => {
  const draft = await c.bill(more);
  await c.post(PI, draft.name);
  return draft;
};
/** Every ledger row, by account and side, without names and times. */
const ledger = async (c: Company) =>
  (
    (await c.fyo.db.getAllRaw('AccountingLedgerEntry', {
      fields: ['date', 'account', 'party', 'debit', 'credit', 'referenceType'],
    })) as Any[]
  )
    .map((r) => JSON.stringify(r))
    .sort();

test('#287 2b: nothing saved, or deduction: every posting as before', async (t) => {
  const companies = [
    await make('tt133'),
    await make('tt133', method('deduction')),
    await make(null),
  ];
  const rows: string[][] = [];
  for (const c of companies) {
    const draft = await billed(c);
    t.notOk(draft.vatInCost, 'no word of the cost');
    t.deepEqual(await c.balances('1331', '6422', '331'), {
      1331: 100000,
      6422: 1000000,
      331: -1100000,
    });
    t.equal((await c.doc(PI, draft.name)).vatPostedTo ?? null, null);
    rows.push(await ledger(c));
  }
  t.deepEqual(rows[1], rows[0]);
  t.deepEqual(rows[2], rows[0]);
});

test('#287 2b: on the direct method the VAT is in the cost, and it is said', async (t) => {
  const c = await make('tt133', method('direct'));
  const draft = await billed(c);
  t.deepEqual(await c.balances('133', '6422', '331'), {
    133: 0,
    6422: 1100000,
    331: -1100000,
  });
  t.deepEqual(
    [draft.vatInCost?.who, draft.vatInCost?.group, draft.vatInCost?.incomeTax],
    ['direct', null, true]
  );
  t.ok(
    draft.vatInCost.message.startsWith(
      "This company is on the direct VAT method, so it can't deduct the VAT on purchases."
    ),
    draft.vatInCost.message
  );
  const entry = await c.write('create_draft_journal_entry', {
    date: '2026-08-10',
    lines: [
      { account: c.acc('6422'), debit: '1000000' },
      { account: c.acc('1331'), debit: '100000' },
      { account: c.acc('1111'), credit: '1100000' },
    ],
  });
  t.equal(entry.vatNotDeducted?.who, 'direct', 'an entry on 133 is warned of');
  t.equal((await c.note(JE, entry.name))?.incomeTax, true);
});

test('#287 2b: a change of method goes by the bill’s own day, and rewrites nothing', async (t) => {
  const c = await make('tt133', method('deduction'));
  await billed(c);
  const before = await ledger(c);
  await c.set(method('direct', '2026-08-01'));
  t.deepEqual(await ledger(c), before, 'nothing posted changes');
  await billed(c, {
    date: '2026-08-06',
    invoiceDate: '2026-07-31',
    invoiceSeries: 'C26AAA',
    invoiceNumber: '1',
  });
  t.deepEqual(await c.balances('1331', '6422'), { 1331: 200000, 6422: 2e6 });
  await billed(c, { date: '2026-08-06' });
  t.deepEqual(await c.balances('1331', '6422'), { 1331: 200000, 6422: 3.1e6 });
});

test('#287 2b: a wrong save is put right by another from the same day', async (t) => {
  const c = await make('tt133', method('direct'));
  await c.set(method('deduction'));
  const on = await vatMethodOn(c.fyo, '2026-08-05');
  t.equal(on.inForce?.method, 'deduction');
  t.deepEqual(
    on.history.map((h) => [h.method, h.effectiveFrom]),
    [
      ['direct', '2026-01-01'],
      ['deduction', '2026-01-01'],
    ],
    'both stay in the history'
  );
  const again = await setVatMethod(c.fyo, {
    method: 'deduction',
    effectiveFrom: '2026-01-01',
    ...who,
  });
  t.deepEqual([again.changed, again.actionId], [false, null]);
});

test('#287 2b: which days and which methods can be saved', async (t) => {
  const c = await make('tt133');
  const save = (value: string, effectiveFrom: string) =>
    refused(setVatMethod(c.fyo, { method: value, effectiveFrom, ...who }));
  for (const [value, day, words] of [
    ['direct', '2025-12-01', 'can be saved from 2026-01-01'],
    ['direct', '2026-08-15', 'the first day of a month'],
    ['percent', '2026-08-01', 'is not a VAT method'],
  ]) {
    const e = await save(value, day);
    t.ok(String(e?.message).includes(words), String(e?.message));
  }
  t.equal(
    (await c.fyo.db.getAllRaw(VAT_METHOD, { fields: ['name'] })).length,
    0,
    'nothing was saved'
  );
  t.equal(await save('direct', '2026-08-01'), null);
});

test('#287 2b: a tax group or a type decides for the others', async (t) => {
  for (const [type, settings, cannot] of [
    ['micro', group(2), true],
    ['micro', group(3), false],
    ['household', status('taxableIncome'), true],
    ['landlord', undefined, true],
  ] as [string, Any, boolean][]) {
    const c = await make(type, settings);
    const e = await refused(
      setVatMethod(c.fyo, {
        method: 'direct',
        effectiveFrom: '2026-08-01',
        ...who,
      })
    );
    t.equal(e?.details.reason, 'VAT_METHOD_NOT_HERE', type);
    t.deepEqual(await vatMethodSettings(c.fyo, '2026-08-05'), {});
    // One rule: what is posted and what is said can't disagree.
    t.equal(await cannotDeductVatOn(c.fyo, '2026-08-05'), cannot);
    t.equal(!!(await noDeductionOn(c.fyo, '2026-08-05')), cannot);
  }
});

test('#287 2b: a company that becomes another kind is asked again', async (t) => {
  const c = await make('tt133', method('direct'));
  const change = (fromType: string, toType: string, effectiveFrom: string) =>
    c.fyo.doc
      .getNewDoc(ORGANIZATION_TYPE_CHANGE, {
        fromType,
        toType,
        effectiveFrom,
        approverId: 'Chủ',
        reason: 'test',
      })
      .sync();
  await change('tt133', 'household', '2027-01-01');
  await change('household', 'tt133', '2028-01-01');
  const at = async (day: string) => {
    const on = await vatMethodOn(c.fyo, day);
    return [on.asks, on.stretchFrom, on.inForce?.method ?? null];
  };
  t.deepEqual(await at('2026-06-01'), [true, null, 'direct']);
  t.deepEqual(await at('2027-06-01'), [false, null, null]);
  t.deepEqual(await at('2028-06-01'), [true, '2028-01-01', null]);
  t.equal(await cannotDeductVatOn(c.fyo, '2027-06-01'), true);
  t.equal(await cannotDeductVatOn(c.fyo, '2028-06-01'), false, 'not known');
  t.notOk(await vatMethodMissing(c.fyo, '2027-01-01', '2027-12-31'));
  t.ok(
    await vatMethodMissing(c.fyo, '2027-10-01', '2028-03-31'),
    'not known from a day inside the period'
  );
  // While the change is waiting, it is asked for the day it takes effect.
  const waiting = await vatMethodSettings(c.fyo, '2027-06-01');
  t.deepEqual(
    [
      waiting.vatMethod?.asOf,
      waiting.vatMethod?.earliestFrom,
      waiting.vatMethod?.method,
    ],
    ['2028-01-01', '2028-01-01', null]
  );
  t.ok(waiting.vatMethod?.missing);
  // Saved from the very day it is asked again.
  await c.set(method('direct', '2028-01-01'));
  t.deepEqual(await at('2028-01-01'), [true, '2028-01-01', 'direct']);
  t.deepEqual(await at('2028-06-01'), [true, '2028-01-01', 'direct']);
});

test('#287 2b: the VAT return goes by the saved method', async (t) => {
  const c = await make('tt133');
  await billed(c);
  const read = (period: string) => c.read('get_vat_return', { period });
  const at = (r: Any, id: string) =>
    Number(r.indicators.find((i: Any) => i.id === id).value);
  const open = await read('2026-08');
  t.ok(open.vatMethodNotSaved?.message.includes('Ask the owner'));
  t.equal(at(open, '24'), 100000);

  await c.set(method('deduction'));
  const saved = await read('2026-08');
  t.notOk('vatMethodNotSaved' in saved, 'the line is gone');
  t.deepEqual(saved.indicators, open.indicators, 'no figure changes');

  await c.set(method('direct', '2026-09-01'));
  await billed(c, { date: '2026-09-05' });
  const quarter = await read('2026-Q3');
  t.deepEqual(quarter.directMethodDays, [
    { fromDate: '2026-09-01', toDate: '2026-09-30' },
  ]);
  t.deepEqual(
    [at(quarter, '23'), at(quarter, '24'), Number(quarter.vatInCost.vat)],
    [2000000, 100000, 100000]
  );
  t.ok(quarter.ledger.ties);
  t.notOk('vatMethodNotSaved' in quarter, 'every day has a method');
  await c.set(method('direct', '2026-08-01'));
  t.deepEqual(
    (await read('2026-Q3')).directMethodDays,
    [{ fromDate: '2026-08-01', toDate: '2026-09-30' }],
    'days that follow each other are one stretch'
  );
  await c.set(method('deduction', '2026-08-01'));
  t.notOk('directMethodDays' in (await read('2026-08')));
  for (const period of ['2026-09', '2026-Q4']) {
    const e = await refused(read(period));
    t.deepEqual(
      [e?.details.reason, e?.details.vatMethod],
      ['VAT_RETURN_NOT_BY_DEDUCTION', 'direct'],
      period
    );
    t.ok(e?.message.includes('04/GTGT'), e?.message);
  }
});

test('#287 2b: a method that starts on the last day of a period', async (t) => {
  // Only the books' own first day needn't be the first of a month.
  const day = '2026-08-31';
  const c = await make('tt133', method('direct', day), true, {
    fiscalYearStart: day,
    fiscalYearEnd: '2027-08-30',
  });
  const read = (period: string) => c.read('get_vat_return', { period });
  t.deepEqual(
    (await read('2026-08')).directMethodDays,
    [{ fromDate: day, toDate: day }],
    'that one day is named'
  );
  t.equal(
    (await refused(read('2026-09')))?.details.reason,
    'VAT_RETURN_NOT_BY_DEDUCTION',
    'and it is for every day after it'
  );
});

test('#287 2b: a method saved from a later day: the line names the days before', async (t) => {
  const c = await make('tt133');
  await c.set(method('direct', '2026-08-01'));
  const said = async (period: string) =>
    (await c.read('get_vat_return', { period })).vatMethodNotSaved;
  const quarter = await said('2026-Q3');
  t.equal(quarter?.before, '2026-08-01');
  t.ok(quarter?.message.includes('days before 2026-08-01'), quarter?.message);
  const july = await said('2026-07');
  t.ok(july && !('before' in july), 'none in the period');
  const year = await c.read('get_cit_quarters', { year: 2026 });
  t.equal(year.vatMethodNotSaved?.before, '2026-08-01');
  await c.set(method('deduction', '2026-01-01'));
  t.equal(await said('2026-Q3'), undefined, 'gone once they are saved');
});

test('#287 2b: one line on four reports until the method is saved', async (t) => {
  const c = await make('tt133');
  await billed(c);
  const list = { fromDate: '2026-08-01', toDate: '2026-08-31' };
  const reports: [string, Any][] = [
    ['get_vat_return', { period: '2026-08' }],
    ['get_vat_invoice_list', { kind: 'purchase', ...list }],
    ['get_cit_return', { year: 2026 }],
    ['get_cit_quarters', { year: 2026 }],
  ];
  const before = new Map<string, Any>();
  for (const [name, args] of reports) {
    const r = await c.read(name, args);
    t.ok(r.vatMethodNotSaved?.message.includes('Settings'), name);
    delete r.vatMethodNotSaved;
    before.set(name, r);
  }
  t.notOk(
    'vatMethodNotSaved' in
      (await c.read('get_vat_invoice_list', { kind: 'sales', ...list })),
    'not on the sales list'
  );
  await c.set(method('deduction'));
  for (const [name, args] of reports)
    t.deepEqual(
      await c.read(name, args),
      before.get(name),
      `${name}: the line is gone, all else the same`
    );
  t.notOk(
    await vatMethodMissing(c.fyo, '2025-07-01', '2026-06-30'),
    'days before the books don’t count'
  );
  t.notOk(await vatMethodMissing(c.fyo, '2025-01-01', '2025-12-31'));
});

test('#287 2b: an agent reads it and asks; no tool saves it', async (t) => {
  const c = await make('tt133');
  const open = await vatMethodSettings(c.fyo, '2026-08-05');
  t.equal(open.vatMethod?.method, null);
  t.ok(open.vatMethod?.missing?.includes('Ask the owner'));
  t.equal(open.vatMethod?.earliestFrom, '2026-01-01');
  await c.set(method('direct'));
  const saved = await vatMethodSettings(c.fyo, '2026-08-05');
  t.deepEqual(
    [saved.vatMethod?.method, 'missing' in saved.vatMethod!],
    ['direct', false]
  );
  t.notOk(
    /vat_?method/i.test(
      JSON.stringify(listAgentToolsManifest(), (key, value: unknown) =>
        key === 'description' ? undefined : value
      )
    ),
    'no tool, and no input of one'
  );
});

test.onFinish(closeAll);
