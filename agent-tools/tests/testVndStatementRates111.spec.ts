/**
 * #111 C1 (task vn11, lead LEAD-OK-C-D and C1 (a)): a fiscal year's rates
 * for its statements in VND, saved by the owner (POST /api/approvals/settings
 * `vndStatementRates`: one approver action per save, a change a new row, the
 * old one kept), read by the agent (get_vnd_statement_rates) and used by
 * get_statutory_form with translation {saved: true}. An agent never saves
 * them. Product/UX PRODUCTUX-18: S2-2 (a movement needs a rate saved for its
 * own day), S3-1 (the year before's rates fill this year's comparatives),
 * S3-5 (equity at the start saved against other books is missing again).
 * Synthetic companies only.
 */
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { companyToday } from 'models/companyTimeZone';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { handleApprovalsRequest } from '../approverHttp';
import { decideBatch } from '../batches';
import { runInCompany } from '../companyContext';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { handleViewRequest } from '../viewHttp';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const APPROVER_TOKEN = 'test-approver-token-statement-rates-111-012345';
const AGENT_TOKEN = 'test-agent-token-statement-rates-111-0123456789';
const OWNER = 'Owner (synthetic)';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
const company = {
  id: 'main',
  fyo: () => fyo,
  approverToken: () => APPROVER_TOKEN,
  agentToken: () => AGENT_TOKEN,
};

let seq = 0;
const read = async (tool: string, input: Record<string, unknown>) =>
  (await invokeAgentTool(fyo, tool, input)).result as Any;
const write = (tool: string, input: Record<string, unknown>) =>
  read(tool, {
    idempotencyKey: `statement-rates-${tool}-${++seq}`,
    agentId: 'rates-agent',
    reason: 'synthetic',
    ...input,
  });
const refusal = async (tool: string, input: Record<string, unknown>) => {
  try {
    await read(tool, input);
  } catch (e) {
    return e as Any;
  }
  throw new Error(`${tool} was not refused`);
};
const save = async (
  vndStatementRates: Record<string, unknown>,
  token = APPROVER_TOKEN
) => {
  const r = (await runInCompany(company, () =>
    handleApprovalsRequest(
      {
        method: 'POST',
        action: 'settings',
        query: {},
        body: {
          vndStatementRates,
          approverId: OWNER,
          approverKind: 'human',
          reason: 'rates from the bank',
        },
        headers: { authorization: `Bearer ${token}` },
      },
      { getFyo: () => fyo }
    )
  ).catch((error: unknown) => ({ status: 0, payload: { error } }))) as {
    status: number;
    payload: Any;
  };
  return r;
};
async function post(names: string[]) {
  const req = await write('request_batch_approval', {
    documents: names.map((name) => ({ schemaName: 'JournalEntry', name })),
  });
  await decideBatch(
    fyo,
    req.batch.id,
    {
      decision: 'approve',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'ok',
    },
    APPROVER_TOKEN
  );
  const out = await write('submit_batch', { batchId: req.batch.id });
  if (out.posted !== names.length)
    throw new Error(JSON.stringify(out.stoppedAt));
}
const je = async (date: string, ref: string, lines: Any[]) =>
  (
    await write('create_draft_journal_entry', {
      date,
      referenceNumber: ref,
      userRemark: `synthetic ${ref}`,
      lines,
    })
  ).name as string;
const needs = (r: Any) =>
  r.missing.map((m: Any) => [m.input, m.date ?? m.account ?? null]).sort();
const line = (out: Any, code: string) =>
  out.lines.find((l: Any) => l.code === code);
const Y26 = '2026-01-01';
const Y26_SPAN = { fromDate: '2026-01-01', toDate: '2026-12-31' };

test('setup: a TT99 company in Vietnam keeping its books in USD', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  await setupInstance(
    ':memory:',
    await resolveSetupWizardOptions(fyo, {
      companyName: 'Công ty TNHH Mẫu tỷ giá năm',
      bankName: 'Ngân hàng Mẫu',
      country: 'Vietnam',
      currency: 'USD',
      organizationType: 'tt99',
      fiscalYearStart: '2026-01-01',
      fiscalYearEnd: '2026-12-31',
    } as Any),
    fyo
  );
  await post([
    await je('2026-01-05', 'VON-1', [
      { account: '1111', debit: '10000' },
      { account: '41111', credit: '10000' },
    ]),
    await je('2026-03-01', 'BH-1', [
      { account: '1111', debit: '5000' },
      { account: '5113', credit: '5000' },
    ]),
  ]);
  t.pass('ready');
});

test('nothing saved: the year’s needs for the three forms, all missing', async (t) => {
  const r = await read('get_vnd_statement_rates', { fiscalYear: Y26 });
  t.deepEqual(r.fiscalYear, { fromDate: '2026-01-01', toDate: '2026-12-31' });
  // C2 (S2-1): the years that have ended since the books' first entry
  // (2026-01-05): none until 2026 ends, and the day it does.
  if ((await companyToday(fyo)) <= '2026-12-31') {
    t.deepEqual([r.years, r.firstEnds], [[], '2026-12-31'], 'none ended yet');
  } else {
    t.deepEqual(r.years.at(-1), Y26_SPAN, 'the first is 2026');
    t.equal(r.firstEnds, null);
  }
  t.deepEqual(needs(r), [
    ['averageRate', null],
    ['closingRate', null],
    ['spotRates', '2026-01-05'],
  ]);
  t.equal(
    r.missing.find((m: Any) => m.input === 'spotRates').usd,
    '10000.00',
    "C2: the day's movement in the books, for the page's read-back"
  );
  t.notOk(
    'usd' in r.missing.find((m: Any) => m.input === 'averageRate'),
    'a year rate has no one figure'
  );
  t.deepEqual(
    r.missing.find((m: Any) => m.input === 'averageRate').forms,
    ['VN-B01-DN', 'VN-B02-DN', 'VN-B03-DN'],
    'one need, for each form that reads it'
  );
  t.equal(r.complete, false);
  t.deepEqual(r.needs.length, r.missing.length);
  const e = await refusal('get_statutory_form', {
    form: 'VN-B01-DN',
    asOf: '2026-12-31',
    translation: { saved: true },
  });
  t.equal(e.details.reason, 'TRANSLATION_RATES_MISSING');
  t.equal(e.details.saved, true);
  t.ok(/Ask the owner to save them/.test(e.message), e.message);
  // Verifier v39 S3-1: the books start in 2026, so nothing is worked out
  // and no year is named.
  t.equal(r.chainStops, null, 'no year named before the books');
  const next = await read('get_vnd_statement_rates', {
    fiscalYear: '2027-01-01',
  });
  const equity = next.missing.find(
    (m: Any) => m.input === 'equityAtStart' && m.account === '41111'
  );
  t.ok(equity, 'next year asks for equity while the prior year has no rates');
  t.deepEqual(equity.chainStops, Y26_SPAN, 'the unsaved prior year stops the chain');
  t.deepEqual(next.chainStops, Y26_SPAN, 'the read names that year');
  t.notOk(
    next.saved.used.some((u: Any) => u.input === 'equityAtStart'),
    'equity was not worked out or saved'
  );
  t.end();
});

test('refused: saved at a day that is not the year’s end, or beside a rate', async (t) => {
  const e = await refusal('get_statutory_form', {
    form: 'VN-B01-DN',
    asOf: '2026-06-30',
    translation: { saved: true },
  });
  t.equal(e.details.reason, 'TRANSLATION_NOT_YEAR_END');
  t.deepEqual(e.details.fiscalYear, {
    fromDate: '2026-01-01',
    toDate: '2026-12-31',
  });
  const both = await refusal('get_statutory_form', {
    form: 'VN-B01-DN',
    asOf: '2026-12-31',
    translation: { saved: true, closingRate: '26000' },
  });
  t.ok(/saved: true alone/.test(both.message), both.message);
  t.end();
});

test('an agent never saves them: no tool, and the settings take the owner’s token only', async (t) => {
  const e = await refusal('set_vnd_statement_rates', { fiscalYear: Y26 });
  t.ok(/Unknown tool/.test(String(e.message)), String(e.message));
  const r = await save({ fiscalYear: Y26, closingRate: '26000' }, AGENT_TOKEN);
  t.notEqual(r.status, 200, 'the agent’s token is refused');
  const after = await read('get_vnd_statement_rates', { fiscalYear: Y26 });
  t.equal(after.saved.used.length, 0, 'nothing saved');
  t.end();
});

test('verifier v35 S4: the latest row by its number, past row 9', async (t) => {
  // Row names are numbers saved as text: "10" sorts before "9" as text.
  for (let i = 1; i <= 12; i++)
    await save({ fiscalYear: '2028-03-01', closingRate: String(27000 + i) });
  const r = await read('get_vnd_statement_rates', { fiscalYear: '2028-01-01' });
  t.deepEqual(
    r.saved.used.find((u: Any) => u.input === 'closingRate')?.value,
    '27012',
    'the last saved is in force'
  );
  t.deepEqual(
    r.saved.earlier.map((e: Any) => e.value),
    Array.from({ length: 11 }, (_, i) => String(27001 + i)),
    'the earlier ones in the order they were saved'
  );
  t.end();
});

test('the owner saves part: one approver action; the rest is still missing', async (t) => {
  const r = await save({
    fiscalYear: '2026-07-15',
    closingRate: '26000',
    averageRate: '25500',
  });
  t.equal(r.status, 200, JSON.stringify(r.payload).slice(0, 300));
  const got = r.payload.vndStatementRatesRequest;
  t.equal(got.changed, true);
  t.ok(got.actionId, 'one approver action');
  t.ok(/Nothing was posted/.test(got.words), got.words);
  const after = await read('get_vnd_statement_rates', { fiscalYear: Y26 });
  t.deepEqual(needs(after), [['spotRates', '2026-01-05']]);
  const again = await save({
    fiscalYear: Y26,
    closingRate: '26000',
    averageRate: '25500',
  });
  t.deepEqual(
    [
      again.payload.vndStatementRatesRequest.changed,
      again.payload.vndStatementRatesRequest.actionId,
    ],
    [false, null],
    'the same rates again record nothing'
  );
  t.end();
});

test('refused by name, nothing saved: a rate with a comma, a day outside the year, an account outside equity', async (t) => {
  for (const [body, field] of [
    [{ closingRate: '26,000' }, 'vndStatementRates.closingRate'],
    [
      { spotRates: [{ date: '2027-02-01', rate: '26000' }] },
      'vndStatementRates.spotRates[0].date',
    ],
    [
      { equityAtStart: [{ account: '1111', amount: '1' }] },
      'vndStatementRates.equityAtStart[0].account',
    ],
  ] as const) {
    const r = await save({ fiscalYear: Y26, ...body });
    const err = r.payload.error ?? r.payload;
    t.notEqual(r.status, 200);
    t.ok(
      JSON.stringify(err).includes(field) &&
        JSON.stringify(err).includes('Nothing was saved'),
      JSON.stringify(err).slice(0, 300)
    );
  }
  t.end();
});

test('complete: the statements in VND at the saved rates, the same figures as given; the rates line says when they were saved', async (t) => {
  await save({
    fiscalYear: Y26,
    spotRates: [{ date: '2026-01-05', rate: '25000' }],
  });
  const r = await read('get_vnd_statement_rates', { fiscalYear: Y26 });
  t.equal(r.complete, true);
  const saved = await read('get_statutory_form', {
    form: 'VN-B01-DN',
    asOf: '2026-12-31',
    translation: { saved: true },
  });
  const given = await read('get_statutory_form', {
    form: 'VN-B01-DN',
    asOf: '2026-12-31',
    translation: {
      closingRate: '26000',
      averageRate: '25500',
      spotRates: [{ date: '2026-01-05', rate: '25000' }],
    },
  });
  for (const code of ['111', '411', '417', '421'])
    t.deepEqual(
      line(saved, code)?.amounts,
      line(given, code)?.amounts,
      `${code} as with the rates given`
    );
  t.ok(
    /Rates saved by the owner on \d{4}-\d{2}-\d{2}\.$/.test(
      saved.translation.rates
    ),
    saved.translation.rates
  );
  t.equal(saved.translation.saved.savedOn, r.saved.savedOn);
  for (const form of ['VN-B02-DN', 'VN-B03-DN']) {
    const out = await read('get_statutory_form', {
      form,
      fromDate: '2026-01-01',
      toDate: '2026-12-31',
      translation: { saved: true },
    });
    t.equal(out.currency, 'VND', `${form} in VND`);
  }
  t.end();
});

test('C2 (S3-7): at saved rates, the CSV and PDF say it in Vietnamese too, with the day they were saved', async (t) => {
  const csv = await read('get_statutory_form', {
    form: 'VN-B01-DN',
    asOf: '2026-12-31',
    format: 'csv',
    translation: { saved: true },
  });
  const rows = csv.csv.split(/\r?\n/);
  t.ok(rows[2].includes('Trình bày bằng VND'), rows[2]);
  t.ok(
    /Tỷ giá do chủ doanh nghiệp lưu ngày \d{4}-\d\d-\d\d\./.test(rows[3]),
    rows[3]
  );
  t.ok(/Rates saved by the owner on \d{4}-\d\d-\d\d/.test(rows[5]), rows[5]);
  const pdf = await read('print_statutory_form', {
    form: 'VN-B03-DN',
    fromDate: '2026-01-01',
    toDate: '2026-12-31',
    translation: { saved: true },
  });
  t.ok(
    /^Tỷ giá \(VND\/USD\): lưu chuyển tiền .*, tỷ giá bình quân năm; .*tiền cuối năm .*, tại ngày 2026-12-31\. Tỷ giá do chủ doanh nghiệp lưu ngày/.test(
      pdf.model.notes[1]
    ),
    pdf.model.notes[1]
  );
  t.end();
});

test('S2-2: a later movement needs a rate saved for its own day, not an earlier day’s', async (t) => {
  await post([
    await je('2026-08-10', 'VON-2', [
      { account: '1111', debit: '2000' },
      { account: '41111', credit: '2000' },
    ]),
  ]);
  const r = await read('get_vnd_statement_rates', { fiscalYear: Y26 });
  t.deepEqual(needs(r), [['spotRates', '2026-08-10']]);
  const e = await refusal('get_statutory_form', {
    form: 'VN-B01-DN',
    asOf: '2026-12-31',
    translation: { saved: true },
  });
  t.ok(
    /the rate on 2026-08-10 for the movement on 41111/.test(e.message),
    e.message
  );
  t.deepEqual(
    e.details.missing.map((m: Any) => m.date),
    ['2026-08-10']
  );
  // Rates given with the read keep the rule they had: the latest on or before.
  const given = await read('get_statutory_form', {
    form: 'VN-B01-DN',
    asOf: '2026-12-31',
    translation: {
      closingRate: '26000',
      averageRate: '25500',
      spotRates: [{ date: '2026-01-05', rate: '25000' }],
    },
  });
  t.equal(given.currency, 'VND');
  await save({
    fiscalYear: Y26,
    spotRates: [{ date: '2026-08-10', rate: '25800' }],
  });
  t.equal(
    (await read('get_vnd_statement_rates', { fiscalYear: Y26 })).complete,
    true
  );
  t.end();
});

test('a change is a new row; the old one stays, and the rates line says when it was saved', async (t) => {
  const r = await save({ fiscalYear: Y26, closingRate: '26200' });
  t.ok(
    /the closing rate 26,200 \(it was 26,000\)/.test(
      r.payload.vndStatementRatesRequest.words
    ),
    r.payload.vndStatementRatesRequest.words
  );
  const got = await read('get_vnd_statement_rates', { fiscalYear: Y26 });
  t.deepEqual(
    got.saved.earlier.map((e: Any) => [e.input, e.value]),
    [['closingRate', '26000']],
    'the old value kept'
  );
  t.ok(got.saved.replacedOn, 'when the replaced rates were saved');
  const out = await read('get_statutory_form', {
    form: 'VN-B01-DN',
    asOf: '2026-12-31',
    translation: { saved: true },
  });
  t.ok(
    /replacing rates saved on \d{4}-\d{2}-\d{2}\./.test(out.translation.rates),
    out.translation.rates
  );
  t.ok(/assets and liabilities 26,200/.test(out.translation.rates));
  t.end();
});

test('S3-1, S3-5: the next year takes the year before’s rates for its comparatives; equity at the start goes stale when the books change', async (t) => {
  const r = await read('get_vnd_statement_rates', { fiscalYear: '2027-01-01' });
  const used = Object.fromEntries(
    r.saved.used.map((u: Any) => [u.input, [u.value, !!u.fromYearBefore]])
  );
  t.deepEqual(
    used.openingRate,
    ['26200', true],
    'this year’s opening = last year’s closing'
  );
  t.deepEqual(used.comparativeAverageRate, ['25500', true]);
  // C3 (LEAD-OK-C3): 2026's rates complete, so 41111's VND at the start of
  // 2027 is 2026's B01-DN equity at its end: not asked, never stored.
  t.notOk(
    r.missing.some((m: Any) => m.input === 'equityAtStart'),
    JSON.stringify(needs(r))
  );
  const worked = r.saved.used.find(
    (u: Any) => u.input === 'equityAtStart' && u.key === '41111'
  );
  t.deepEqual(worked?.fromStatement, Y26_SPAN, 'from 2026’s statement');
  t.equal(worked?.savedOn, null, 'not saved');
  const b01 = await read('get_statutory_form', {
    form: 'VN-B01-DN',
    asOf: '2026-12-31',
    translation: { saved: true },
  });
  t.equal(
    `${worked?.value}.00`,
    b01.lines.find((l: Any) => l.code === '411a')?.amounts.current,
    '2026’s B01-DN 411a at its end'
  );
  t.equal(
    (
      await fyo.db.getAllRaw('VndStatementRate', {
        fields: ['name'],
        filters: { input: 'equityAtStart', fiscalYear: '2027-01-01' } as Any,
      })
    ).length,
    0,
    'nothing stored'
  );
  t.notOk(
    r.missing.some((m: Any) => m.input === 'openingRate'),
    'not asked again'
  );
  await save({
    fiscalYear: '2027-01-01',
    equityAtStart: [{ account: '41111', amount: '301600000' }],
  });
  const now = await read('get_vnd_statement_rates', {
    fiscalYear: '2027-01-01',
  });
  t.notOk(
    now.missing.some((m: Any) => m.input === 'equityAtStart'),
    'saved against the books at the start'
  );
  // C3 Q2: the owner's figure wins; one that differs from 2026's end has
  // the worked-out one beside it, and nothing is refused.
  const same = now.saved.used.find((u: Any) => u.input === 'equityAtStart');
  t.deepEqual(
    [same?.value, same?.workedOut, same?.fromStatement],
    ['301600000', undefined, undefined],
    'saved, equal to it: nothing beside'
  );
  await save({
    fiscalYear: '2027-01-01',
    equityAtStart: [{ account: '41111', amount: '300000000' }],
  });
  const differs = (
    await read('get_vnd_statement_rates', { fiscalYear: '2027-01-01' })
  ).saved.used.find((u: Any) => u.input === 'equityAtStart');
  t.deepEqual(
    [differs?.value, differs?.workedOut],
    ['300000000', '301600000'],
    'the saved figure used, 2026’s end beside it'
  );
  await save({
    fiscalYear: '2027-01-01',
    equityAtStart: [{ account: '41111', amount: '301600000' }],
  });
  // A late 2026 contribution changes 41111 at the start of 2027.
  await post([
    await je('2026-12-30', 'VON-3', [
      { account: '1111', debit: '500' },
      { account: '41111', credit: '500' },
    ]),
  ]);
  const stale = await read('get_vnd_statement_rates', {
    fiscalYear: '2027-01-01',
  });
  const m = stale.missing.find((x: Any) => x.input === 'equityAtStart');
  t.equal(m?.account, '41111');
  t.ok(
    /saved when the books said 12,000 USD there; they now say 12,500 USD/.test(
      m?.words
    ),
    m?.words
  );
  t.end();
});

test('verifier v35 S4: an equity entry on the year’s first day is a movement of that year, not its start', async (t) => {
  await post([
    await je('2027-01-01', 'VON-4', [
      { account: '1111', debit: '700' },
      { account: '41111', credit: '700' },
    ]),
  ]);
  const r = await read('get_vnd_statement_rates', { fiscalYear: '2027-01-01' });
  t.ok(
    r.missing.some(
      (m: Any) => m.input === 'spotRates' && m.date === '2027-01-01'
    ),
    JSON.stringify(needs(r))
  );
  const m = r.missing.find((x: Any) => x.input === 'equityAtStart');
  t.ok(
    /they now say 12,500 USD/.test(m?.words ?? ''),
    'its start leaves the first day out'
  );
  t.equal(m?.usd, '12500.00', "C2: the books' figure at the start");
  // Verifier v36 S4: the save cuts the books at the same day: what it
  // records for the start leaves the first day's entry out, so the read
  // asks nothing more of 41111.
  const saved = await save({
    fiscalYear: '2027-01-01',
    equityAtStart: [{ account: '41111', amount: '325000000' }],
  });
  t.equal(saved.status, 200);
  const after = await read('get_vnd_statement_rates', {
    fiscalYear: '2027-01-01',
  });
  t.notOk(
    after.missing.some((x: Any) => x.input === 'equityAtStart'),
    JSON.stringify(needs(after))
  );
  t.end();
});

test('verifier v35 S4: a form refused for another reason: not complete, and the form says why', async (t) => {
  await save({
    fiscalYear: Y26,
    spotRates: [{ date: '2026-12-30', rate: '26150' }],
  });
  const whole = await read('get_vnd_statement_rates', { fiscalYear: Y26 });
  t.deepEqual(needs(whole), [], 'the year has every rate');
  t.equal(whole.complete, true);
  const settings = fyo.singles.AccountingSettings as Any;
  const was = settings.organizationType;
  await settings.setAndSync('organizationType', 'tt133');
  try {
    const r = await read('get_vnd_statement_rates', {
      fiscalYear: Y26,
    });
    const b01 = r.forms.find((f: Any) => f.form === 'VN-B01-DN');
    t.equal(
      b01?.refused?.reason,
      'FORM_NOT_FOR_ORGANIZATION_TYPE',
      JSON.stringify(b01)
    );
    t.deepEqual(needs(r), [], 'nothing missing');
    t.equal(r.complete, false, 'not complete while a form is refused');
  } finally {
    await settings.setAndSync('organizationType', was);
  }
  t.equal(
    (fyo.singles.AccountingSettings as Any).organizationType,
    'tt99',
    'the type put back'
  );
  t.end();
});

test('verifier v35 S3-2: a rate cleared (null) is missing again; so is equity at the start', async (t) => {
  const r = await save({ fiscalYear: Y26, closingRate: null });
  t.ok(
    /the closing rate cleared \(it was 26,200\)/.test(
      r.payload.vndStatementRatesRequest.words
    ),
    r.payload.vndStatementRatesRequest.words
  );
  const after = await read('get_vnd_statement_rates', { fiscalYear: Y26 });
  t.deepEqual(needs(after), [['closingRate', null]]);
  t.equal(after.complete, false);
  t.notOk(
    after.saved.used.some((u: Any) => u.input === 'closingRate'),
    'not in use'
  );
  t.ok(
    after.saved.earlier.some(
      (e: Any) => e.input === 'closingRate' && e.value === '26200'
    ),
    'the cleared value kept in the history'
  );
  await save({
    fiscalYear: '2027-01-01',
    equityAtStart: [{ account: '41111', amount: null }],
  });
  const y27 = await read('get_vnd_statement_rates', {
    fiscalYear: '2027-01-01',
  });
  const m = y27.missing.find((x: Any) => x.input === 'equityAtStart');
  // C3 (LEAD-OK-C3): not worked out, and the year that stops it named.
  t.equal(
    m?.words,
    "41111's VND at 2027-01-01 (not worked out from a statement: the rates for 2026-01-01 – 2026-12-31 aren't complete)",
    'asked as never saved; 2026 named'
  );
  t.deepEqual(m?.chainStops, Y26_SPAN);
  t.deepEqual(y27.chainStops, Y26_SPAN);
  t.end();
});

test('verifier v35 S4: refused by name, nothing saved: not whole đồng, a day given twice, books kept in VND', async (t) => {
  const rowsBefore = (
    await fyo.db.getAllRaw('VndStatementRate', { fields: ['name'] })
  ).length;
  const cases: [Record<string, unknown>, string, RegExp][] = [
    [
      { equityAtStart: [{ account: '41111', amount: '314000000.5' }] },
      'vndStatementRates.equityAtStart[0].amount',
      /isn't an amount in whole đồng/,
    ],
    [
      {
        spotRates: [
          { date: '2026-03-01', rate: '25500' },
          { date: '2026-03-01', rate: '25600' },
        ],
      },
      'vndStatementRates.spotRates[1]',
      /2026-03-01 is given twice/,
    ],
  ];
  for (const [body, field, words] of cases) {
    const r = await save({ fiscalYear: Y26, ...body });
    const err = JSON.stringify(r.payload.error ?? r.payload);
    t.notEqual(r.status, 200);
    t.ok(
      err.includes(field) &&
        words.test(err) &&
        err.includes('Nothing was saved'),
      err.slice(0, 300)
    );
  }
  const settings = fyo.singles.SystemSettings as Any;
  settings.currency = 'VND';
  try {
    const r = await save({ fiscalYear: Y26, closingRate: '26000' });
    const err = JSON.stringify(r.payload.error ?? r.payload);
    t.notEqual(r.status, 200);
    t.ok(
      /keeps its books in VND, so its statements are in VND already\. Nothing was saved/.test(
        err
      ),
      err.slice(0, 300)
    );
  } finally {
    settings.currency = 'USD';
  }
  t.equal(
    (await fyo.db.getAllRaw('VndStatementRate', { fields: ['name'] })).length,
    rowsBefore,
    'no row written'
  );
  t.end();
});

test('C2: the forms page reads the same through GET /api/view/vnd-statement-rates; the agent key is refused there', async (t) => {
  const view = async (token: string, query: Record<string, string>) =>
    (await runInCompany(company, () =>
      handleViewRequest(
        {
          route: 'vnd-statement-rates',
          method: 'GET',
          query,
          headers: { authorization: `Bearer ${token}` },
        } as Any,
        { getFyo: () => fyo }
      )
    )) as { status: number; payload: Any };
  const page = await view(APPROVER_TOKEN, { fiscalYear: '2026-06-30' });
  t.equal(page.status, 200);
  t.deepEqual(
    page.payload.vndStatementRates,
    await read('get_vnd_statement_rates', { fiscalYear: Y26 }),
    'as the tool returns it'
  );
  const bad = await view(APPROVER_TOKEN, { fiscalYear: '30/06/2026' });
  t.equal(bad.status, 400, 'a date the page did not write: 400');
  const agent = await view(AGENT_TOKEN, { fiscalYear: Y26 });
  t.equal(agent.status, 403, 'the agent reads the tool, not the page');
  t.end();
});

test('C2 (S2-1): the ended years go back to the one holding the books’ first entry, newest first', async (t) => {
  await post([
    await je('2023-05-02', 'CU-2023', [
      { account: '1111', debit: '10' },
      { account: '5111', credit: '10' },
    ]),
  ]);
  const r = await read('get_vnd_statement_rates', { fiscalYear: Y26 });
  const starts = r.years.map((y: Any) => y.fromDate);
  t.deepEqual(
    starts.slice(-3),
    ['2025-01-01', '2024-01-01', '2023-01-01'],
    'down to 2023'
  );
  t.ok(
    starts.every((x: string, i: number) => i === 0 || x < starts[i - 1]),
    'newest first'
  );
  t.equal(r.firstEnds, null, 'a year has ended');
  const today = await companyToday(fyo);
  t.ok(
    r.years.every((y: Any) => y.toDate < today),
    'every one ended before today'
  );
  t.end();
});

test('teardown: the approver token', (t) => {
  delete process.env.PACIOLI_APPROVER_TOKEN;
  t.end();
});

closeTestFyo(fyo, __filename);
