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
import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';
import type { Fyo } from 'fyo';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { resolveSetupWizardOptions, NewCompanyOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import * as symbolModule from 'models/einvoice/symbol';
import { handleApprovalsRequest } from '../approverHttp';
import { invokeAgentTool } from '../invoke';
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
      'Saving this pair would be refused. The template (mẫu số) isn’t one digit from 1 to 9 (Circular 91/2026 Art. 4).'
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
        !/Circular 91\/2026,? Art\.(?! 4\b)/.test(text),
      `${what}: ${
        cites ? 'cites Circular 91/2026, ' : ''
      }no article but the read Art. 4`
    );
  }
  t.end();
});

test('core r116c (Circular 91/2026 Art. 4 and Appendix I item 2; Product/UX’s ruling): the series’ letters refused at save in words; books holding one read the same sentence; read in capitals', async (t) => {
  const SAVE_CLOSE =
    '(Circular 91/2026 Art. 4 and Appendix I.) Copy the series from your provider. Nothing was saved.';
  const SHAPE = 'Circular 91/2026 Art. 4 and Appendix I';
  const first = (x: string) =>
    `The series (ký hiệu) starts with C or K: C for invoices with the tax authority’s code, K without. “${x}” starts with ${x[0]}.`;
  const kind = (x: string, k: string) =>
    `The letter after the year is the invoice’s kind, one of T, D, L, M, N, B, G, H, X, F. “${x}” has ${k}.`;
  const letters = (x: string, l: string) =>
    `The last two characters are letters the seller chooses (YY when none is needed). “${x}” ends in ${l}.`;
  /** The read's form: the shape cited at the end of the last sentence. */
  const cited = (words: string) => `${words.replace(/\.$/, '')} (${SHAPE}).`;
  const refusal = (values: Record<string, unknown>) =>
    setSettings(values).then(
      () => null,
      (e: Any) => e
    );

  await raw({ einvoiceTemplate: '1', einvoiceSeries: 'CTAA' });
  await setSettings({ einvoiceProvider: 'fake', einvoiceFrom: '2026-05-01' });
  const cases: [string, string, string[]][] = [
    ['X26TAA', `${first('X26TAA')} ${SAVE_CLOSE}`, ['EINVOICE_SERIES_FIRST']],
    [
      'C26QAA',
      `${kind('C26QAA', 'Q')} ${SAVE_CLOSE}`,
      ['EINVOICE_SERIES_KIND'],
    ],
    [
      'C26T1A',
      `${letters('C26T1A', '1A')} ${SAVE_CLOSE}`,
      ['EINVOICE_SERIES_LETTERS'],
    ],
    [
      ' x26q1a ',
      `${first('X26Q1A')} ${kind('X26Q1A', 'Q')} ${letters(
        'X26Q1A',
        '1A'
      )} ${SAVE_CLOSE}`,
      [
        'EINVOICE_SERIES_FIRST',
        'EINVOICE_SERIES_KIND',
        'EINVOICE_SERIES_LETTERS',
      ],
    ],
    ['1XTAA', `${first('XTAA')} ${SAVE_CLOSE}`, ['EINVOICE_SERIES_FIRST']],
  ];
  for (const [typed, words, codes] of cases) {
    const e = await refusal({ einvoiceSeries: typed });
    t.deepEqual(
      [e?.message, e?.issues],
      [words, codes],
      `“${typed}”: refused, one sentence a fault, the close once`
    );
    t.equal(
      await stored('einvoiceSeries'),
      'CTAA',
      `“${typed}”: nothing saved`
    );
  }
  t.ok(
    String((await refusal({ einvoiceSeries: 'CTAAAAA' }))?.message).includes(
      `such as CTAA (${SHAPE}).`
    ) && sym.SYMBOL_ISSUE_TEXT.seriesLength.includes(`(${SHAPE})`),
    'the series’ length cites Art. 4 and Appendix I too, at save and on read'
  );

  // Accepted: read in capitals; YY; F; a template digit that doesn't match
  // the kind letter (Appendix I ties them only by example).
  for (const [values, series, symbol] of [
    [{ einvoiceSeries: 'k26xab' }, 'KXAB', '1K26XAB'],
    [{ einvoiceSeries: '1K26TYY' }, 'KTYY', '1K26TYY'],
    [{ einvoiceSeries: 'C26FAB' }, 'CFAB', '1C26FAB'],
    [{ einvoiceTemplate: '7', einvoiceSeries: 'CTAA' }, 'CTAA', '7C26TAA'],
  ] as [Record<string, unknown>, string, string][]) {
    t.equal(await refusal(values), null, `${JSON.stringify(values)}: saved`);
    t.deepEqual(
      [
        await stored('einvoiceSeries'),
        ((await st.einvoiceSettings(fyo, JUNE)) as Any).symbol,
      ],
      [series, symbol],
      `${JSON.stringify(
        values
      )}: stored ${series}, prints ${symbol} in June 2026`
    );
  }
  await setSettings({ einvoiceTemplate: '1', einvoiceSeries: 'CTAA' });

  // Books holding one (saved before this check): the read's code, no
  // symbol; the E-invoices page's sentence; the preview's.
  await raw({ einvoiceSeries: 'XTAA' });
  const read = (await settingsOf(fyo, 'GET')).payload.settings.einvoice;
  t.deepEqual(
    [read.symbol, read.symbolIssues],
    [null, ['EINVOICE_SERIES_FIRST']],
    'held XTAA: the read has no symbol, and the code'
  );
  const page = (await invokeAgentTool(fyo, 'get_einvoice_status', {}))
    .result as Any;
  t.equal(
    page.einvoicing.symbolIssueText,
    `${cited(first('XTAA'))} ${sym.SYMBOL_CHECK_TEXT}`,
    'held XTAA: the E-invoices page’s sentence'
  );
  const p = await preview({ series: 'X26TAA' });
  t.deepEqual(
    [p.symbol, p.symbolIssues, p.words],
    [
      null,
      ['EINVOICE_SERIES_FIRST'],
      `Saving this pair would be refused. ${cited(first('X26TAA'))} ${
        sym.SYMBOL_CHECK_TEXT
      } Nothing is saved yet.`,
    ],
    'the preview of X26TAA: no symbol, the code, the same sentence'
  );
  // The two-fault sentence (a template fault, then the length) only for
  // the length: a letter fault, or none set while on (core-verify r81
  // S3-1), is worded fault by fault.
  t.equal(
    sym.symbolIssueText(['template', 'seriesFirst'], 'X26TAA'),
    `${sym.SYMBOL_ISSUE_TEXT.template} ${cited(first('X26TAA'))} ${
      sym.SYMBOL_CHECK_TEXT
    }`,
    'template 0 and X26TAA: each fault in its own words'
  );
  t.equal(
    sym.symbolIssueText(['templateMissing', 'seriesMissing']),
    `${sym.SYMBOL_ISSUE_TEXT.templateMissing} ${sym.SYMBOL_ISSUE_TEXT.seriesMissing} ${sym.SYMBOL_CHECK_TEXT}`,
    'r81 S3-1: neither set while on: “no template” and “no series”, never “isn’t four characters”'
  );
  await raw({ einvoiceSeries: 'CTAA' });
  await off();
  t.end();
});

/**
 * The scan's matcher (core r116c; core-verify r82 S4-1; r116d, r83 S4-1):
 * a comment wrapped across lines is read as one line. After each mention of
 * the circular (Circular 91, TT91, Thông tư (số) 91/2026, 91/2026/TT-BTC),
 * up to a closing bracket, a semicolon or another instrument, every article
 * (Art., Article, Điều) or appendix (Appendix, Phụ lục) it cites must be a
 * read one: Art. 4 (any clause; tools-dev's reading-c91-symbol.md), Art. 10
 * (tools r134), Appendix I. Anything else is returned until a reading names
 * it. core r127 (the rest of core-verify r83 S4-1): "Arts.", a list of
 * numbers ("Art. 4, 5", "Arts. 4 and 6"), and an article written before
 * the circular ("Art. 5 of Circular 91/2026", "Điều 5 Thông tư 91/2026").
 */
function unreadCitations(text: string): string[] {
  const s = text.replace(/\s*\n\s*(?:\/\/|\*)?\s*/g, ' ');
  // core r127b (core-verify r99 S3-1, S4-1): any case ("art." as the pl
  // locale writes it, "điều", "phụ lục"); a list or range of numbers
  // ("Art. 4, 5", "Arts. 4 & 6", "Articles 4 to 6", "Art. 4–6": each
  // number in it must be read); a bracket opened inside the citation
  // ("Art. 4(2), Art. 7") doesn't end it.
  const c91 =
    /(?:\b(?:Circular|Thông tư|TT)\s*(?:số\s*)?91(?:\/2026)?(?:\/TT-BTC)?|91\/2026(?:\/TT-BTC)?)/gi;
  const other =
    /\b(?:Circular|Decree|Law|Nghị định|Luật|NĐ)\b|Thông tư|\bTT\s*\d/;
  // core r129 (core-verify r100 S4-3): a list's later numbers are an
  // article's (up to three digits), so "Art. 4, 2026 invoices" reads 4.
  const list = String.raw`(\d+)((?:\s*(?:,|&|and|và|to|–|-)\s*\d{1,3}(?!\d))*)`;
  const art = String.raw`(?:\bArt(?:icle)?s?\.?|Điều)\s*`;
  const ref = new RegExp(
    `${art}${list}|(?:\\bAppendix|Phụ lục)\\s+([IVXLC]+\\b|\\d+)`,
    'gi'
  );
  const numbers = (first: string, rest: string) => {
    const out = [Number(first)];
    for (const [, sep, n] of rest.matchAll(
      /\s*(,|&|and|và|to|–|-)\s*(\d+)/gi
    )) {
      const prev = out[out.length - 1];
      // A range: every article in it.
      if (/^(?:to|–|-)$/i.test(sep))
        for (let k = prev + 1; k < Number(n); k++) out.push(k);
      out.push(Number(n));
    }
    return out;
  };
  const unread = (r: RegExpMatchArray) =>
    r[1] !== undefined
      ? numbers(r[1], r[2]).some((n) => n !== 4 && n !== 10)
      : r[3].toUpperCase() !== 'I';
  const found: string[] = [];
  // The article first: "Art. 5 of (the) Circular 91/2026", "Điều 5 (của)
  // Thông tư 91/2026", "art. 5 okólnika (nr) 91/2026" (core r129, the
  // Polish genitive; core r130: with or without its diacritic); only directly before, so another instrument's
  // article ("Decree 254/2026 Art. 12, Circular 91/2026") isn't read as one.
  const before = new RegExp(
    `${art}${list}\\s+(?:of\\s+(?:the\\s+)?|của\\s+)?(?=(?:Circular|Thông tư|TT|ok[óo]lnik\\w*)\\s*(?:số\\s*|nr\\s*)?91\\b|91\\/2026)`,
    'gi'
  );
  for (const r of s.matchAll(before)) if (unread(r)) found.push(r[0].trim());
  // The window after a mention ends at a semicolon or at a closing bracket
  // it didn't open.
  const cut = (w: string) => {
    let depth = 0;
    for (let i = 0; i < w.length; i++) {
      if (w[i] === '(') depth++;
      else if (w[i] === ')' && depth-- === 0) return w.slice(0, i);
      else if (w[i] === ';') return w.slice(0, i);
    }
    return w;
  };
  for (const m of s.matchAll(c91)) {
    let w = cut(s.slice(m.index! + m[0].length, m.index! + m[0].length + 120));
    const next = w.search(other);
    if (next >= 0) w = w.slice(0, next);
    for (const r of w.matchAll(ref))
      if (unread(r)) found.push(`${m[0]} … ${r[0]}`);
  }
  return found;
}

test('core r116d (core-verify r83 S4-1): the scan’s matcher flags an unread article of Circular 91/2026 in any spelling, and passes the read ones (Art. 4 with any clause, Appendix I, Art. 10) and other instruments’ articles', async (t) => {
  const flagged = [
    'Circular 91/2026 Art.5',
    'Circular 91/2026 Article 5',
    'Thông tư 91/2026 Điều 5',
    'Thông tư số 91/2026/TT-BTC Điều 9',
    'TT91 Art. 5',
    '(TT 91, Art. 7)',
    '91/2026/TT-BTC Art. 5',
    'Circular 91/2026 Appendix II',
    'Circular 91/2026 Phụ lục III',
    'Circular 91/2026, Art. 12',
    'Circular 91 Art. 6',
    'Circular 91/2026\n * Art. 5: the',
    'Circular 91/2026 Art. 4 and Art. 11',
    // core r127 (core-verify r83 S4-1, the rest of its list): a plural, a
    // list, and the article before the circular.
    'Circular 91/2026 Arts. 5',
    'Circular 91/2026 Arts. 4 and 6',
    'Circular 91/2026 Art. 4, 5',
    'Art. 5 of Circular 91/2026',
    'Article 7 of the Circular 91/2026',
    'Điều 5 Thông tư 91/2026',
    'Điều 9 của Thông tư số 91/2026/TT-BTC',
    // core r127b (core-verify r99 S3-1, S4-1): any case, as the pl and vi
    // locales write it; ranges; "&"; a bracket closed inside the citation.
    'okólnik 91/2026 art. 5',
    'Thông tư 91/2026 điều 5',
    'circular 91/2026 article 5',
    'Circular 91/2026 phụ lục II',
    'Circular 91/2026 Art. 4(2), Art. 7',
    'Circular 91/2026 Articles 4 to 6',
    'Circular 91/2026 Art. 4–6',
    'Circular 91/2026 Art. 4-10',
    'Circular 91/2026 Art. 4 & 5',
    // core r129 (core-verify r100 S4-1): Polish writes the article first,
    // the circular in the genitive.
    'art. 5 okólnika 91/2026',
    'art. 5 okólnika nr 91/2026',
    'Art. 5 okólnika 91/2026',
    // core r130 (core-verify r102 S4s): a later list number of three
    // digits is an article; Polish typed without its diacritic.
    'Circular 91/2026 Art. 4, 105',
    'art. 5 okolnika 91/2026',
    'art. 5 okolnika nr 91/2026',
  ];
  const passed = [
    'Circular 91/2026',
    'Circular 91/2026 Art. 4',
    'Circular 91/2026 Art. 4(2)',
    'Circular 91/2026 Art. 4 cl. 4 and Appendix I item 2',
    '(Circular 91/2026 Art. 4 and Appendix I.) Copy the series',
    'Circular 91/2026 Art. 10: a credit note',
    'Thông tư 91/2026/TT-BTC Điều 10',
    'TT91 Art. 4',
    'Circular 91/2026 Phụ lục I',
    'Circular 58/2026 Art. 4(3)',
    'Decree 254/2026 Art. 12',
    'Circular 91/2026 and Decree 254/2026 Art. 12',
    'Circular 91/2026). Decree 70/2025 Art. 3',
    // core r127: the same shapes on the read clauses, and an article that
    // belongs to the instrument before.
    'Circular 91/2026 Arts. 4 and 10',
    'Art. 4 of Circular 91/2026',
    'Điều 4 Thông tư 91/2026',
    'Decree 254/2026 Art. 12 and Circular 91/2026 Art. 4',
    'Decree 254/2026 Art. 12, Circular 91/2026',
    // core r127b: the same on the read clauses.
    'okólnik 91/2026 art. 4',
    'Thông tư 91/2026 phụ lục i',
    'Thông tư 91/2026 điều 10',
    'Circular 91/2026 Art. 4(2), Art. 10',
    'Circular 91/2026 Arts. 4 & 10',
    '(Circular 91/2026 Art. 4) and Decree 254/2026 Art. 12',
    // core r129 (core-verify r100 S4-1..3): the read clause article-first
    // in Polish; a semicolon ends the citation; a year isn't an article.
    'art. 4 okólnika nr 91/2026',
    'art. 4 okolnika nr 91/2026',
    'Circular 91/2026 Art. 4; see Art. 5 of the guide',
    'Circular 91/2026 Art. 4, 2026 invoices',
    'Circular 91/2026 Art. 4 and 2026 rules',
  ];
  for (const x of flagged)
    t.equal(
      unreadCitations(x).length > 0,
      true,
      `flagged: ${JSON.stringify(x)}`
    );
  for (const x of passed)
    t.equal(unreadCitations(x).length, 0, `passed: ${JSON.stringify(x)}`);
  t.end();
});

test('core r116c (core-verify r82 S4-1): no core or agent source cites an article of Circular 91/2026 but Art. 4 and Appendix I (read in tools-dev’s reading-c91-symbol.md) and Art. 10 (read in tools r134), in any spelling', async (t) => {
  const root = join(__dirname, '..', '..');
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const e of readdirSync(join(root, dir), { withFileTypes: true })) {
      const rel = join(dir, e.name);
      if (e.isDirectory()) {
        if (!['tests', 'node_modules'].includes(e.name)) walk(rel);
      } else if (/\.(ts|vue)$/.test(e.name) && !/\.spec\.ts$/.test(e.name))
        files.push(rel);
    }
  };
  for (const dir of [
    'agent-tools',
    'models',
    'server',
    'regional',
    'fyo',
    'schemas',
    'reports',
    'setup',
    'utils',
    'backend',
    // core r127: the app's own words too (its locales and pages).
    'ui/src',
  ])
    walk(dir);
  const found = files.filter(
    (f) => unreadCitations(readFileSync(join(root, f), 'utf8')).length
  );
  t.ok(files.length > 300, `${files.length} sources read`);
  t.ok(
    files.some((f) => f.startsWith(join('ui', 'src', 'locales'))),
    'the app’s locales among them (core r127)'
  );
  t.deepEqual(found, [], 'none cites an unread article');
  // core r127b (core-verify r99 S3-1): the pl locale's lower-case "art."
  // is read: one of its citations made "art. 5" is flagged.
  const pl = readFileSync(join(root, 'ui', 'src', 'locales', 'pl.ts'), 'utf8');
  t.ok(pl.includes('91/2026 art. 4'), 'pl cites “91/2026 art. 4”');
  t.ok(
    unreadCitations(pl.replace('91/2026 art. 4', '91/2026 art. 5')).length > 0,
    'with one made “art. 5”, the scan flags it'
  );
  t.end();
});

test('core r116c (Product/UX on words-r116c): the template’s texts cite Circular 91/2026 Art. 4 (cl. 1 read); the preview says “Saving this pair would be refused.”', async (t) => {
  for (const i of ['templateMissing', 'template', 'templateDigit'])
    t.ok(
      String(sym.SYMBOL_ISSUE_TEXT[i]).includes('(Circular 91/2026 Art. 4'),
      `${i}: Art. 4`
    );
  await raw({ einvoiceTemplate: '1', einvoiceSeries: 'CTAA' });
  await setSettings({ einvoiceProvider: 'fake', einvoiceFrom: '2026-05-01' });
  for (const values of [
    { einvoiceTemplate: '0' },
    { einvoiceTemplate: null },
  ]) {
    const refused = await setSettings(values).then(
      () => '',
      (e: Error) => e.message
    );
    t.ok(
      refused.includes('from 1 to 9 (Circular 91/2026 Art. 4)'),
      `the save of ${JSON.stringify(values)}: Art. 4 (${refused})`
    );
  }
  t.ok(
    String((await preview({ template: '0' })).words).startsWith(
      'Saving this pair would be refused. '
    ),
    'the preview: a full stop, as ui r160’s line'
  );
  await off();
  t.end();
});

test('core r116d (the card’s words, ui r160b; Product/UX’s S4 after r116c): a yearless series’ kind letter is “its second letter”; the no-symbol texts cite Art. 4 as the card does', async (t) => {
  const SHAPE = 'Circular 91/2026 Art. 4 and Appendix I';
  t.equal(
    sym.symbolIssueText(['seriesKind'], 'CQAA'),
    `The letter after the year is the invoice’s kind, one of T, D, L, M, N, B, G, H, X, F. “CQAA” has Q, its second letter (${SHAPE}). ${sym.SYMBOL_CHECK_TEXT}`,
    'a yearless series: “its second letter”'
  );
  t.ok(
    sym
      .symbolIssueText(['seriesKind'], 'C26QAA')
      .includes(`“C26QAA” has Q (${SHAPE}).`),
    'with the year: unchanged'
  );
  t.equal(
    sym.SYMBOL_ISSUE_TEXT.seriesMissing,
    'No series (ký hiệu) is set (Circular 91/2026 Art. 4).',
    'seriesMissing: Art. 4'
  );
  await raw({ einvoiceTemplate: '1', einvoiceSeries: 'CTAA' });
  await setSettings({ einvoiceProvider: 'fake', einvoiceFrom: '2026-05-01' });
  const refused = await setSettings({ einvoiceSeries: 'cqaa' }).then(
    () => '',
    (e: Error) => e.message
  );
  t.ok(
    refused.startsWith(
      'The letter after the year is the invoice’s kind, one of T, D, L, M, N, B, G, H, X, F. “CQAA” has Q, its second letter. (Circular 91/2026 Art. 4 and Appendix I.)'
    ),
    `the save of cqaa: its second letter (${refused})`
  );
  await off();
  t.end();
});

closeTestFyo(fyo, __filename);
