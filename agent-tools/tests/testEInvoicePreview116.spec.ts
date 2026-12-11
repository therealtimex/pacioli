/**
 * Pacioli core r116 (#114; words-r116.md with Product/UX's notes
 * PRODUCTUX-words-r116.md, ui-dev's five needs in words-r116.md):
 *
 * - The e-invoice preview read: GET /api/approvals/settings with a proposed
 *   template and/or series (einvoiceTemplate, einvoiceSeries) answers
 *   `settings.einvoicePreview` for that pair, as a save would store and
 *   judge it, with nothing saved and nothing recorded; issues as codes,
 *   never a 4xx.
 * - A series is upper-cased when stored, and one stored in lower case
 *   before reads (and issues) upper-cased (Product/UX, a pre-existing S2:
 *   'ctaa' would print against a registered CTAA).
 * - r113c's November pin (core-verify r77 S4-1): symbolNext only in
 *   December.
 *
 * Synthetic names only (rule 9).
 */
import test from 'tape';
import type { Fyo } from 'fyo';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { resolveSetupWizardOptions, NewCompanyOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import * as symbolModule from 'models/einvoice/symbol';
import { handleApprovalsRequest } from '../approverHttp';
import * as statusTools from '../tools/einvoice';
import { setEInvoiceSettingsTool } from '../tools/einvoiceSettings';
import * as settingsModule from '../einvoiceSettings';
import { setupVnTestFyo } from './vnFixture';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
// Read through the modules, so each pin fails alone before the code exists.
const sym = symbolModule as Any;
const st = settingsModule as Any;

const APPROVER_TOKEN = 'test-approver-token-einvpreview-0123456789';
const auth = { authorization: `Bearer ${APPROVER_TOKEN}` };
const owner = {
  approverId: 'Owner (synthetic)',
  approverKind: 'human',
  reason: 'the provider’s registered series (synthetic)',
};
const fyo = getTestFyo();
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026 });

const JUNE = new Date('2026-06-15T05:00:00Z');
const NOV = new Date('2026-11-15T05:00:00Z');
const DEC = new Date('2026-12-15T05:00:00Z');

async function setSettings(values: Record<string, unknown>) {
  const s = await fyo.doc.getDoc('AccountingSettings', 'AccountingSettings', {
    skipDocumentCache: true,
  });
  await s.setAndSync(values as never);
}
const raw = (values: Record<string, unknown>) =>
  fyo.db.update('AccountingSettings', values as never);
const stored = async (fieldname: string) =>
  (
    (await fyo.db.getSingleValues({
      fieldname,
      parent: 'AccountingSettings',
    })) as { value: unknown }[]
  )[0]?.value ?? null;
const settingsOf = (f: Fyo, method: 'GET' | 'POST', query = {}, body = {}) =>
  handleApprovalsRequest(
    { method, action: 'settings', query, body, headers: auth },
    { getFyo: () => f }
  ) as Promise<{ status: number; payload: Any }>;
const preview = (input: Record<string, unknown>, now = JUNE) =>
  st.einvoicePreview(fyo, input, now) as Promise<Any>;
const records = async () =>
  (await fyo.db.getAllRaw('ApproverAction', { fields: ['name'] })).length;
const off = async () => {
  await fyo.db.delete('AccountingSettings', 'einvoiceFrom');
  await fyo.db.delete('AccountingSettings', 'einvoiceProvider');
};

test('a series is upper-cased when saved; one stored in lower case reads and issues upper-cased (Product/UX r116, a pre-existing S2)', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  const saved = await settingsOf(
    fyo,
    'POST',
    {},
    {
      einvoice: { template: '1', series: ' ctaa ' },
      ...owner,
    }
  );
  t.equal(saved.status, 200, 'the owner saves " ctaa "');
  t.equal(await stored('einvoiceSeries'), 'CTAA', 'stored CTAA');
  t.equal(
    saved.payload.einvoiceRequest?.seriesStoredAs ?? null,
    'CTAA',
    'the reply says it was stored as CTAA'
  );

  await raw({ einvoiceTemplate: '1', einvoiceSeries: 'ctaa' });
  t.deepEqual(
    [
      sym.einvoiceSymbolFor('1', 'ctaa', '2026-03-01').symbol,
      sym.einvoiceSymbolOf('1', 'c26taa').symbol,
      sym.einvoiceSeriesOf('1', 'ctaa').series,
      ((await st.einvoiceSettings(fyo, JUNE)) as Any).symbol,
    ],
    ['1C26TAA', '1C26TAA', 'CTAA', '1C26TAA'],
    'a raw-stored "ctaa" issues as 1C26TAA (each symbol builder reads it upper-cased)'
  );
  await raw({ einvoiceSeries: 'CTAA' });

  const p = await preview({ series: 'c26taa' });
  t.deepEqual(
    [p.series, p.seriesStoredAs, p.symbol, p.symbolIssues],
    ['CTAA', 'CTAA', '1C26TAA', []],
    'the preview of "c26taa": stored as CTAA, prints 1C26TAA'
  );
  t.end();
});

test('the preview: a proposed pair answered as a save would store and judge it, nothing saved, nothing recorded (words-r116; Product/UX cases 1–5; ui-dev needs 1–5)', async (t) => {
  await raw({ einvoiceTemplate: '1', einvoiceSeries: 'CTAA' });
  const before = await records();

  // Case 1: C26TAA over a saved CTAA is the same pair.
  const same = await preview({ series: 'C26TAA' });
  t.deepEqual(
    [same.series, same.seriesStoredAs, same.sameAsSaved, same.symbol],
    ['CTAA', 'CTAA', true, '1C26TAA'],
    'case 1: C26TAA over a saved CTAA: sameAsSaved'
  );
  t.equal(
    same.words,
    'Would be stored as CTAA, without the year: each invoice adds its own year (1C26TAA for one dated in 2026). That is the template and series already saved (1 and CTAA): saving changes nothing.',
    'case 1: part 2 ("Would be stored as", S3-1), then part 3; no would-print sentence'
  );

  // A good pair that differs; the next-year form only in December (S4).
  const june = await preview({ template: '2', series: 'CTBB' });
  t.deepEqual(
    [
      june.template,
      june.series,
      june.sameAsSaved,
      june.symbol,
      june.symbolYear,
      june.symbolNext,
      june.seriesStoredAs,
    ],
    ['2', 'CTBB', false, '2C26TBB', 2026, null, null],
    'a good pair: its symbol'
  );
  t.equal(
    june.words,
    'Invoices dated in 2026 would print 2C26TBB. Nothing is saved yet.',
    'part 1, "Nothing is saved yet" (Q1)'
  );
  const dec = await preview({ template: '2', series: 'CTBB' }, DEC);
  t.equal(
    dec.words,
    'Invoices dated in 2026 would print 2C26TBB; from 1 January, 2C27TBB. Nothing is saved yet.',
    'in December, the card’s next-year form (S4)'
  );
  // Case 4: November gives no symbolNext; December does.
  t.deepEqual(
    [(await preview({ template: '2' }, NOV)).symbolNext, dec.symbolNext],
    [null, '2C27TBB'],
    'case 4: November null, December 2C27TBB'
  );

  // Case 3: only the template proposed: the saved series is used.
  const tpl = await preview({ template: '2' });
  t.deepEqual(
    [tpl.template, tpl.series, tpl.symbol],
    ['2', 'CTAA', '2C26TAA'],
    'case 3: template only: the saved series'
  );

  // ui-dev 2: anything a save refuses is 200 with the save's codes.
  const faults: [Record<string, unknown>, string[]][] = [
    [{ template: '0' }, ['EINVOICE_TEMPLATE_INVALID']],
    [{ template: 'abc' }, ['EINVOICE_TEMPLATE_INVALID']],
    [{ series: 'CTAAAAA' }, ['EINVOICE_SERIES_LENGTH']],
    [{ series: '2CTAA' }, ['EINVOICE_TEMPLATE_DIGIT']],
  ];
  for (const [input, codes] of faults) {
    const r = await preview(input);
    t.deepEqual(
      [r.symbolIssues, r.symbol, r.symbolNext],
      [codes, null, null],
      `${JSON.stringify(input)}: ${codes.join(', ')}; no symbol (Q2)`
    );
  }
  t.equal(
    (await preview({ series: 'ctaaaaa' })).series,
    'CTAAAAA',
    'a faulty series is shown in capitals too, as a save would hold it'
  );
  const bad = await preview({ template: '0' });
  t.ok(
    String(bad.words).startsWith(
      'Saving this pair would be refused: The template (mẫu số) isn’t one digit from 1 to 9 (Circular 91/2026).'
    ),
    `part 4: the save's issue text (${bad.words})`
  );

  // Case 2 / ui-dev 1 and 5: off, the series cleared (empty, not missing).
  const cleared = await preview({ series: '' });
  t.deepEqual(
    [cleared.series, cleared.symbol, cleared.symbolIssues, cleared.words],
    [
      null,
      null,
      [],
      'No series: invoices print no symbol until one is set. Nothing is saved yet.',
    ],
    'case 2: off, the series cleared: no symbol, no codes'
  );
  const noTemplate = await preview({ template: '' });
  t.deepEqual(
    [noTemplate.symbol, noTemplate.symbolIssues, noTemplate.words],
    [
      null,
      [],
      'No template: invoices print no symbol until one is set. Nothing is saved yet.',
    ],
    'off, the template cleared: no symbol, no codes'
  );

  // ui-dev 1 while on: empty means cleared, so MISSING.
  await setSettings({ einvoiceProvider: 'fake', einvoiceFrom: '2026-05-01' });
  try {
    t.deepEqual(
      (await preview({ series: '' })).symbolIssues,
      ['EINVOICE_SERIES_MISSING'],
      'on, the series cleared: EINVOICE_SERIES_MISSING'
    );
    t.deepEqual(
      (await preview({ template: '' })).symbolIssues,
      ['EINVOICE_TEMPLATE_MISSING'],
      'on, the template cleared: EINVOICE_TEMPLATE_MISSING'
    );
  } finally {
    await off();
  }

  // ui-dev 4: read-only.
  t.deepEqual(
    [
      await stored('einvoiceTemplate'),
      await stored('einvoiceSeries'),
      await records(),
    ],
    ['1', 'CTAA', before],
    'nothing saved, nothing recorded'
  );
  t.end();
});

test('the preview on the owner’s settings read: only with the query; 200 for any pair; null outside Vietnam (case 5)', async (t) => {
  const plain = await settingsOf(fyo, 'GET');
  t.equal(plain.status, 200, 'GET 200');
  t.notOk(
    'einvoicePreview' in plain.payload.settings,
    'no query: no einvoicePreview'
  );
  const asked = await settingsOf(fyo, 'GET', {
    einvoiceTemplate: '2',
    einvoiceSeries: 'c27tbb',
  });
  t.equal(asked.status, 200, 'with a pair: 200');
  const direct = await st.einvoicePreview(fyo, {
    template: '2',
    series: 'c27tbb',
  });
  t.deepEqual(
    asked.payload.settings.einvoicePreview,
    direct,
    'the read answers einvoicePreview for the pair, as the function does'
  );
  t.equal(asked.payload.settings.einvoicePreview.series, 'CTBB', 'CTBB');
  const longer = await settingsOf(fyo, 'GET', { einvoiceSeries: 'CTAAAAAAAA' });
  t.deepEqual(
    [longer.status, longer.payload.settings.einvoicePreview.symbolIssues],
    [200, ['EINVOICE_SERIES_LENGTH']],
    'a series longer than a save takes: 200 with its code, never a 4xx'
  );
  t.equal(await stored('einvoiceSeries'), 'CTAA', 'the read saved nothing');

  const us = getTestFyo();
  const options = await resolveSetupWizardOptions(us, {
    companyName: 'Preview Sample US (synthetic)',
    bankName: 'Synthetic Bank',
    country: 'United States',
    organizationType: 'c-corp',
    fiscalYearStart: '2026-01-01',
    fiscalYearEnd: '2026-12-31',
  } as NewCompanyOptions);
  await setupInstance(':memory:', options, us);
  t.equal(
    await st.einvoicePreview(us, { series: 'CTAA' }),
    null,
    'case 5: outside Vietnam, null'
  );
  const usRead = await settingsOf(us, 'GET', { einvoiceSeries: 'CTAA' });
  t.deepEqual(
    [usRead.status, usRead.payload.settings.einvoicePreview],
    [200, null],
    'and on the read'
  );
  await us.close();
  t.end();
});

test('r113c’s November pin (core-verify r77 S4-1): symbolNext only in the company’s December', async (t) => {
  await raw({ einvoiceTemplate: '1', einvoiceSeries: 'CTAA' });
  const at = async (d: Date) =>
    ((await st.einvoiceSettings(fyo, d)) as Any).symbolNext;
  t.deepEqual(
    [await at(NOV), await at(new Date('2026-11-29T05:00:00Z')), await at(DEC)],
    [null, null, '1C27TAA'],
    'mid- and late November: none; December: 1C27TAA'
  );
  t.end();
});

test('core r116b (the lead, Product/UX r81 S4-4): the e-invoice words cite Circular 91/2026 without an article until its signed text is read', async (t) => {
  const tools = statusTools as Any;
  const texts: [string, string][] = [
    ...Object.entries(sym.SYMBOL_ISSUE_TEXT as Record<string, string>).map(
      ([k, v]) => [`issue ${k}`, v] as [string, string]
    ),
    ['two faults', sym.symbolIssueText(['template', 'seriesLength'])],
    ['two missing', sym.symbolIssueText(['templateMissing', 'seriesLength'])],
    ['the check', sym.SYMBOL_CHECK_TEXT],
    ['get_einvoice_status', tools.getEInvoiceStatusTool.description],
    ['preview_einvoice', tools.previewEInvoiceTool.description],
    ['set_einvoice_settings', setEInvoiceSettingsTool.description],
  ];
  await setSettings({ einvoiceProvider: 'fake', einvoiceFrom: '2026-05-01' });
  for (const values of [
    { einvoiceTemplate: '0', einvoiceSeries: 'CTAA' },
    { einvoiceTemplate: '1', einvoiceSeries: 'CTAAAAA' },
    { einvoiceTemplate: null, einvoiceSeries: null },
  ]) {
    const refused = await setSettings(values).then(
      () => '',
      (e: Error) => e.message
    );
    texts.push([`the save of ${JSON.stringify(values)}`, refused]);
  }
  await off();
  for (const [what, text] of texts) {
    // The check sentence and the preview tool cite nothing: no article
    // is the rule; the rest cite the circular.
    const cites = !['the check', 'preview_einvoice'].includes(what);
    t.ok(
      (!cites || /Circular 91\/2026/.test(text)) &&
        !/Circular 91\/2026,? Art/.test(text),
      `${what}: ${cites ? 'cites Circular 91/2026, ' : ''}no article`
    );
  }
  t.end();
});

closeTestFyo(fyo, __filename);
