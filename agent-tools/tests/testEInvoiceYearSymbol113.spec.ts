/**
 * Pacioli core r113 (#114; the lead's decision (b), words-r113b.md with
 * Product/UX's notes PRODUCTUX-words-r113b.md): the e-invoice series is
 * kept without its year, and each invoice's symbol takes the year from the
 * invoice's own date (Pacioli's reading of Circular 91/2026: the
 * series' 2nd and 3rd characters are the invoice's year).
 *
 * - einvoiceSymbolFor(template, series, date): one function builds the
 *   symbol; a series typed or stored with its year (C26TAA, 1C26TAA) or
 *   with the template in front (1CTAA) reads as CTAA.
 * - Settings store the yearless form when the series is saved, and say so
 *   (Product/UX S3); a stored series with its year is read, not rewritten,
 *   and named in a note (EINVOICE_SERIES_HAS_YEAR) until the owner saves it.
 * - Item 2: e-invoicing on needs a series (EINVOICE_SERIES_MISSING).
 * - The approval signs the block's symbol; one Settings value serves both
 *   sides of 1 January, and the provider issues each invoice under its own
 *   year's series.
 * - An approval signed before symbols reads stale once, and says why.
 *
 * Synthetic names only (rule 9).
 */
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { getAccountByCode } from 'models/baseModels/Account/accountCode';
import * as symbolModule from 'models/einvoice/symbol';
import { ModelNameEnum } from 'models/types';
import { AGENT_APPROVAL, contentHashOf } from '../approvals';
import { handleApprovalsRequest } from '../approverHttp';
import { einvoiceSettings, setEInvoiceSymbol } from '../einvoiceSettings';
import { toAgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { FakeEInvoiceProvider } from '../einvoice/fakeProvider';
import { issueOf, runWorker, sweep, WorkerDeps } from '../einvoice/issues';
import { installProvider, uninstallProvider } from '../einvoice/registry';
import { accountName, setupVnTestFyo } from './vnFixture';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
// Read through the module, so each pin fails alone before the code exists.
const sym = symbolModule as Any;

const APPROVER_TOKEN = 'test-approver-token-einvyear-0123456789';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026 });

const CREDS = {
  username: '0109999998-yr',
  password: 'fake-year-pass-ABCDEFGHIJ-8901',
};
const fake = new FakeEInvoiceProvider(CREDS);
fake.dedupe = false;
const deps: WorkerDeps = {
  enqueue: (fn) => fn(),
  provider: (id) => (id === 'fake' ? fake : null),
  credentials: () => CREDS,
  timeoutMs: 150,
};

const who = { agentId: 'einvoice-agent', reason: 'synthetic sale' };
let seq = 0;
const k = (l: string) => `einvyr-${l}-${++seq}`;
const run = async (
  tool: string,
  input: Record<string, unknown>
): Promise<Any> => (await invokeAgentTool(fyo, tool, input)).result;
const failure = async (fn: () => Promise<unknown>) => {
  try {
    await fn();
    return null;
  } catch (e) {
    return e as Any;
  }
};

async function setSettings(values: Record<string, unknown>) {
  const s = await fyo.doc.getDoc('AccountingSettings', 'AccountingSettings', {
    skipDocumentCache: true,
  });
  await s.setAndSync(values as never);
}
const storedSeries = async () =>
  (
    (await fyo.db.getSingleValues({
      fieldname: 'einvoiceSeries',
      parent: 'AccountingSettings',
    })) as { value: unknown }[]
  )[0]?.value ?? null;

const decide = async (id: string) =>
  handleApprovalsRequest(
    {
      method: 'POST',
      id,
      action: 'decide',
      body: {
        decision: 'approve',
        approverId: 'human-1',
        approverKind: 'human',
        reason: 'checked',
      },
      headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
    },
    { getFyo: () => fyo }
  ) as Promise<{ status: number; payload: Any }>;
const requestApproval = async (name: string) =>
  (
    await run('request_approval', {
      idempotencyKey: k('r'),
      ...who,
      schemaName: 'SalesInvoice',
      name,
    })
  ).approval.id as string;
const submit = (name: string) =>
  run('submit_document', {
    idempotencyKey: k('s'),
    ...who,
    schemaName: 'SalesInvoice',
    name,
  });
async function post(name: string) {
  const out = await decide(await requestApproval(name));
  if (out.status !== 200) throw new Error(JSON.stringify(out.payload));
  await submit(name);
}

const PARTY = 'Công ty TNHH Khách Năm Mẫu';
const ITEM = 'Dịch vụ tư vấn năm mẫu';
async function draft(date: string) {
  const d = await run('create_draft_sales_invoice', {
    idempotencyKey: k('si'),
    ...who,
    party: PARTY,
    date,
    items: [{ item: ITEM, quantity: 1, rate: '1500000', tax: 'VAT-10-OUT' }],
  });
  return d.name as string;
}
const blockOf = async (name: string) => {
  const [row] = (await fyo.db.getAllRaw(ModelNameEnum.SalesInvoice, {
    fields: ['einvoiceSnapshot'],
    filters: { name },
  })) as { einvoiceSnapshot?: string }[];
  return JSON.parse(row?.einvoiceSnapshot ?? 'null') as Any;
};

test('setup: a customer with a tax code, a service', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  installProvider(fake);
  await run('create_party', {
    idempotencyKey: k('p'),
    ...who,
    name: PARTY,
    role: 'Customer',
  });
  const party = await fyo.doc.getDoc('Party', PARTY);
  await party.setAndSync({
    defaultAccount: (await getAccountByCode(fyo, '131'))!.name,
    taxId: '0312345679',
  });
  await run('create_item', {
    idempotencyKey: k('i'),
    ...who,
    name: ITEM,
    for: 'Sales',
    itemType: 'Service',
    incomeAccount: accountName('5113-05'),
    expenseAccount: accountName('64227'),
    tax: null,
    rate: '1500000',
  });
  t.pass('ready');
});

test('einvoiceSymbolFor: the template, then the series with the year of the invoice’s own date', async (t) => {
  t.equal(typeof sym.einvoiceSymbolFor, 'function', 'exported');
  const For = (
    template: string | null,
    series: string | null,
    date: string | Date | null
  ) =>
    typeof sym.einvoiceSymbolFor === 'function'
      ? sym.einvoiceSymbolFor(template, series, date)
      : {};
  const good: [
    string,
    string,
    string,
    string,
    string,
    string,
    number | null
  ][] = [
    ['1', 'CTAA', '2027-01-05', '1C27TAA', 'C27TAA', 'CTAA', null],
    ['1', 'CTAA', '2026-12-30', '1C26TAA', 'C26TAA', 'CTAA', null],
    ['1', 'C26TAA', '2027-01-05', '1C27TAA', 'C27TAA', 'CTAA', 2026],
    ['1', '1C26TAA', '2027-01-05', '1C27TAA', 'C27TAA', 'CTAA', 2026],
    ['1', '1CTAA', '2027-01-05', '1C27TAA', 'C27TAA', 'CTAA', null],
    [' 9 ', ' K25TZZ ', '2026-03-01', '9K26TZZ', 'K26TZZ', 'KTZZ', 2025],
  ];
  for (const [tp, s, d, symbol, dated, yearless, named] of good) {
    const r = For(tp, s, d);
    t.deepEqual(
      [r.symbol, r.datedSeries, r.series, r.year, r.namedYear, r.issues],
      [symbol, dated, yearless, Number(d.slice(0, 4)), named, []],
      `${tp}/${s} on ${d}: ${symbol}`
    );
  }
  t.equal(
    For('1', 'CTAA', new Date(2027, 0, 5)).symbol,
    '1C27TAA',
    'a Date: its calendar day'
  );
  const bad: [string | null, string | null, string[]][] = [
    ['2', '1C26TAA', ['templateDigit']],
    ['2', '1CTAA', ['templateDigit']],
    ['1', 'CABTAA', ['seriesLength']],
    ['1', 'CTA', ['seriesLength']],
    // Four characters with a year in them: a series with its year cut short.
    ['1', 'C26T', ['seriesLength']],
    ['1', '1C26T', ['seriesLength']],
    ['1', 'C26TAAX', ['seriesLength']],
    [null, 'CTAA', ['templateMissing']],
    ['12', 'CTA', ['template', 'seriesLength']],
  ];
  for (const [tp, s, issues] of bad) {
    const r = For(tp, s, '2027-01-05');
    t.deepEqual(
      [r.symbol, r.issues],
      [null, issues],
      `${tp}/${s}: no symbol, ${issues.join(', ')}`
    );
  }
  t.deepEqual(
    [For('1', null, '2027-01-05').symbol, For('1', null, '2027-01-05').issues],
    [null, []],
    'no series: no symbol, nothing to warn of'
  );
  t.deepEqual(
    [For('1', 'CTAA', null).symbol, For('1', 'CTAA', null).issues],
    [null, []],
    'no date: no year, so no symbol, and no fault'
  );
  // The pair alone (the status tool, the shared case table): a yearless
  // series is good and has no symbol until an invoice gives the year; a
  // six-character series whose 2nd and 3rd characters aren't a year isn't
  // one of the forms.
  t.deepEqual(
    [
      symbolModule.einvoiceSymbolOf('1', 'CTAA'),
      symbolModule.einvoiceSymbolOf('1', 'CABTAA').issues,
    ],
    [{ symbol: null, issue: null, issues: [] }, ['seriesLength']],
    'einvoiceSymbolOf: CTAA good with no symbol; CABTAA the length fault'
  );
  t.ok(
    /four characters without the year/.test(
      symbolModule.SYMBOL_ISSUE_TEXT.seriesLength
    ),
    'the status tool’s length words name the yearless form'
  );
  t.end();
});

test('the words: what a save stored (Product/UX S3), and a stored series with its year (the upgrade note)', async (t) => {
  const stored = (tp: string | null, s: string | null) =>
    typeof sym.einvoiceSeriesStoredText === 'function'
      ? sym.einvoiceSeriesStoredText(tp, s)
      : undefined;
  t.equal(
    stored('1', 'C26TAA'),
    'Stored as CTAA, without the year: each invoice adds its own year (1C26TAA for one dated in 2026).',
    'typed with its year'
  );
  t.equal(
    stored('1', '1CTAA'),
    'Stored as CTAA, without the year: each invoice adds its own year (1C27TAA for one dated in 2027).',
    'typed with the template in front'
  );
  t.deepEqual(
    [stored('1', 'CTAA'), stored('1', 'CABTAA'), stored('1', null)],
    [null, null, null],
    'typed yearless, a fault, or none: nothing to say'
  );
  const note = (tp: string | null, s: string | null) =>
    typeof sym.einvoiceSeriesYearNote === 'function'
      ? sym.einvoiceSeriesYearNote(tp, s)
      : undefined;
  t.deepEqual(
    note('1', '1C26TAA'),
    {
      code: 'EINVOICE_SERIES_HAS_YEAR',
      text: 'The series is stored as 1C26TAA, with the year 2026 in it. Pacioli now takes the year from each invoice’s date, so it reads it as CTAA: an invoice dated in 2027 prints 1C27TAA. The next save of the series in Settings stores CTAA.',
    },
    'stored with its year: the note'
  );
  t.deepEqual(
    [note('1', 'CTAA'), note('1', null), note('1', 'CABTAA')],
    [null, null, null],
    'yearless, none, or a fault: no note'
  );
  t.end();
});

test('Settings store the series without its year, and refuse in the yearless words; a stored series with its year isn’t rewritten by another save', async (t) => {
  const cases: [string, string, string][] = [
    ['1', 'C27TAA', 'CTAA'],
    ['1', '1C27TAA', 'CTAA'],
    ['1', '1CTAA', 'CTAA'],
    ['1', 'CTBB', 'CTBB'],
    // No template yet (off): the digit typed in front is kept.
    ['', '1C27TAA', '1CTAA'],
  ];
  for (const [tp, s, want] of cases) {
    await setSettings({ einvoiceTemplate: tp, einvoiceSeries: s });
    t.equal(await storedSeries(), want, `${tp || '(none)'}/${s}: ${want}`);
  }
  await setSettings({ einvoiceTemplate: '1', einvoiceSeries: 'CTAA' });
  const refusals: [Record<string, unknown>, string, string][] = [
    [
      { einvoiceSeries: 'CABTAA' },
      'EINVOICE_SERIES_LENGTH',
      'The e-invoice series (ký hiệu) is four characters without the year, such as CTAA (Circular 91/2026 Art. 4 and Appendix I). One typed with its year, such as C27TAA, is accepted too and stored as CTAA.',
    ],
    [
      { einvoiceTemplate: '2', einvoiceSeries: '1CTAA' },
      'EINVOICE_TEMPLATE_DIGIT',
      'The e-invoice series starts with 1 but the template is 2. Enter the series without the template and the year (such as CTAA), or check both with your provider.',
    ],
    [
      { einvoiceTemplate: '12' },
      'EINVOICE_TEMPLATE_INVALID',
      'The e-invoice template (mẫu số) must be one digit from 1 to 9 (Circular 91/2026 Art. 4): each invoice prints the template, then the series with its year, such as 1 and CTAA: 1C27TAA in 2027.',
    ],
  ];
  for (const [values, code, words] of refusals) {
    const e = await failure(() => setSettings(values));
    t.deepEqual([e?.code, e?.message], [code, words], `${code}, in words`);
  }
  t.equal(await storedSeries(), 'CTAA', 'nothing refused was stored');
  // The agent's path (agent-tools/einvoiceSettings.ts) reads the series
  // before the save: a pair with a fault goes to the check as typed.
  const digit = await failure(() =>
    run('set_einvoice_settings', {
      idempotencyKey: k('set'),
      ...who,
      template: '2',
      series: '1C26TAA',
    })
  );
  t.deepEqual(
    [digit?.details?.reason, await storedSeries()],
    ['EINVOICE_TEMPLATE_DIGIT', 'CTAA'],
    'the agent: template 2 beside 1C26TAA refused, nothing stored'
  );

  await fyo.db.update('AccountingSettings', { einvoiceSeries: 'C26TAA' });
  await setSettings({ taxId: '0109999998' });
  t.equal(
    await storedSeries(),
    'C26TAA',
    'another setting saved: the series stored with its year stays as it was'
  );
  t.end();
});

test('the owner and the agent: the save says what was stored; a series stored with its year carries the note, and the owner’s next save of it stores CTAA', async (t) => {
  const owner = {
    kind: 'owner' as const,
    approverId: 'Owner (synthetic)',
    approverKind: 'human' as const,
    reason: 'the provider’s series',
  };
  const before = (await einvoiceSettings(fyo)) as Any;
  t.deepEqual(
    [before.series, before.seriesNote?.code],
    ['C26TAA', 'EINVOICE_SERIES_HAS_YEAR'],
    'Settings (the owner’s read): the stored series and the note'
  );
  const same = (await setEInvoiceSymbol(
    fyo,
    { series: 'C26TAA' },
    owner
  )) as Any;
  t.deepEqual(
    [same.changed, await storedSeries(), same.seriesNote ?? null],
    [true, 'CTAA', null],
    'the owner saves the same series: stored without its year, no note'
  );
  t.ok(
    same.words.includes(
      'Stored as CTAA, without the year: each invoice adds its own year (1C26TAA for one dated in 2026).'
    ),
    'the save says what was stored'
  );
  const agent = (await run('set_einvoice_settings', {
    idempotencyKey: k('set'),
    ...who,
    series: 'K27TBB',
  })) as Any;
  t.deepEqual(
    [agent.series, await storedSeries()],
    ['KTBB', 'KTBB'],
    'the agent (e-invoicing off): stored without its year'
  );
  t.ok(
    String(agent.words).includes(
      'Stored as KTBB, without the year: each invoice adds its own year (1K27TBB for one dated in 2027).'
    ),
    'and its answer says so'
  );
  const again = (await run('set_einvoice_settings', {
    idempotencyKey: k('set'),
    ...who,
    series: 'CTAA',
  })) as Any;
  t.ok(!/Stored as/.test(again.words), 'typed yearless: nothing more to say');
  t.end();
});

test('item 2: e-invoicing on needs a series (EINVOICE_SERIES_MISSING); with no template either, both; a series with no template, templateMissing', async (t) => {
  const SERIES =
    'No e-invoice series (ký hiệu) is set, and e-invoicing is on. Enter the series from your provider without its year, such as CTAA (Circular 91/2026 Art. 4): each invoice prints it with its own year, 1C27TAA for one dated in 2027.';
  const BOTH =
    'No e-invoice template (mẫu số) or series (ký hiệu) is set, and e-invoicing is on. Enter a one-digit template and the series from your provider without its year, such as 1 and CTAA (Circular 91/2026 Art. 4): each invoice prints them with its own year, 1C27TAA for one dated in 2027.';
  const TEMPLATE =
    'No e-invoice template (mẫu số) is set: while e-invoicing is on, it must be one digit from 1 to 9 (Circular 91/2026 Art. 4). Each invoice prints the template, then the series with its year, such as 1 and CTAA: 1C27TAA in 2027.';
  await setSettings({
    einvoiceProvider: 'fake',
    einvoiceFrom: '2026-05-01',
    einvoiceTemplate: '1',
    einvoiceSeries: 'CTAA',
  });
  try {
    const cleared = await failure(() => setSettings({ einvoiceSeries: null }));
    t.deepEqual(
      [cleared?.code, cleared?.issues, cleared?.message],
      ['EINVOICE_SERIES_MISSING', ['EINVOICE_SERIES_MISSING'], SERIES],
      'on: clearing the series is refused, in words'
    );
    const agentErr = toAgentToolError(cleared);
    t.deepEqual(
      [agentErr.code, (agentErr.details as Any)?.coreCode],
      ['BUSINESS_RULE_VIOLATION', 'EINVOICE_SERIES_MISSING'],
      'the agent gets it as details.coreCode'
    );
    const both = await failure(() =>
      setSettings({ einvoiceTemplate: null, einvoiceSeries: null })
    );
    t.deepEqual(
      [both?.code, both?.issues, both?.message],
      [
        'EINVOICE_TEMPLATE_MISSING',
        ['EINVOICE_TEMPLATE_MISSING', 'EINVOICE_SERIES_MISSING'],
        BOTH,
      ],
      'on: clearing both: both issues, one sentence'
    );

    // Turning on: the start day added to a provider and a pair.
    await fyo.db.delete('AccountingSettings', 'einvoiceFrom');
    await fyo.db.update('AccountingSettings', {
      einvoiceTemplate: '1',
      einvoiceSeries: '',
    });
    const on = await failure(() => setSettings({ einvoiceFrom: '2026-05-01' }));
    t.deepEqual(
      [on?.code, on?.message],
      ['EINVOICE_SERIES_MISSING', SERIES],
      'turning on with a template and no series: refused'
    );
    await fyo.db.update('AccountingSettings', {
      einvoiceTemplate: '',
      einvoiceSeries: 'CTAA',
    });
    const noTemplate = await failure(() =>
      setSettings({ einvoiceFrom: '2026-05-01' })
    );
    t.deepEqual(
      [noTemplate?.code, noTemplate?.message],
      ['EINVOICE_TEMPLATE_MISSING', TEMPLATE],
      'turning on with a series and no template: templateMissing'
    );
    // A series stored with its year (before r113) while off: turning
    // e-invoicing on checks the pair but doesn't rewrite it (mutant M6).
    await fyo.db.update('AccountingSettings', {
      einvoiceTemplate: '1',
      einvoiceSeries: 'C26TAA',
    });
    t.equal(
      await failure(() => setSettings({ einvoiceFrom: '2026-05-01' })),
      null,
      'turning on beside a series stored with its year: saved'
    );
    t.equal(
      await storedSeries(),
      'C26TAA',
      'and the series is read, not rewritten: only saving the pair stores CTAA'
    );
    await fyo.db.delete('AccountingSettings', 'einvoiceFrom');
    await fyo.db.update('AccountingSettings', {
      einvoiceTemplate: '1',
      einvoiceSeries: 'CTAA',
    });
    t.equal(
      await failure(() => setSettings({ einvoiceSeries: null })),
      null,
      'off: clearing the series saves'
    );
  } finally {
    await fyo.db.update('AccountingSettings', {
      einvoiceFrom: '2026-05-01',
      einvoiceTemplate: '1',
      einvoiceSeries: 'CTAA',
    });
  }
  t.end();
});

test('one Settings value either side of 1 January: each invoice signs its own year’s symbol, and the provider issues it under that series', async (t) => {
  const dec = await draft('2026-12-30');
  const jan = await draft('2027-01-05');
  await post(dec);
  await post(jan);
  const [a, b] = [await blockOf(dec), await blockOf(jan)];
  t.deepEqual(
    [
      [a.template, a.series, a.symbol],
      [b.template, b.series, b.symbol],
    ],
    [
      ['1', 'C26TAA', '1C26TAA'],
      ['1', 'C27TAA', '1C27TAA'],
    ],
    'the signed blocks: 2026-12-30 1C26TAA, 2027-01-05 1C27TAA'
  );
  await sweep(fyo);
  await runWorker(fyo, deps);
  t.deepEqual(
    [(await issueOf(fyo, dec))?.series, (await issueOf(fyo, jan))?.series],
    ['C26TAA', 'C27TAA'],
    'issued under C26TAA and C27TAA'
  );
  t.end();
});

/** The approval as one signed before symbols would hold it. */
async function signedBeforeSymbols(invoice: string) {
  const [row] = (await fyo.db.getAllRaw(AGENT_APPROVAL, {
    fields: ['name', 'snapshot', 'contentHash'],
    filters: { referenceName: invoice },
    orderBy: 'created',
    order: 'desc',
  })) as { name: string; snapshot: string; contentHash: string }[];
  const snapshot = JSON.parse(row.snapshot) as Any;
  const sane = contentHashOf(snapshot) === row.contentHash;
  // Before r113: the series as stored (with its year), no symbol.
  snapshot.einvoice = { ...snapshot.einvoice, series: 'C26TAA' };
  delete snapshot.einvoice.symbol;
  await fyo.db.update(AGENT_APPROVAL, {
    name: row.name,
    snapshot: JSON.stringify(snapshot),
    contentHash: contentHashOf(snapshot),
  });
  const block = await blockOf(invoice);
  delete block.symbol;
  await fyo.db.update(ModelNameEnum.SalesInvoice, {
    name: invoice,
    einvoiceSnapshot: JSON.stringify({ ...block, series: 'C26TAA' }),
  });
  return sane;
}

test('an approval signed before symbols reads stale once, and says why; approved again, it posts', async (t) => {
  const UNSIGNED = /approved before e-invoice symbols were signed/;
  const approved = await draft('2026-12-29');
  await decide(await requestApproval(approved));
  t.ok(
    await signedBeforeSymbols(approved),
    'the approval’s hash is its snapshot’s'
  );
  const e = await failure(() => submit(approved));
  t.deepEqual(
    [e?.code, e?.details?.einvoiceMoved],
    ['APPROVAL_STALE', ['einvoice.symbolUnsigned']],
    'posting: stale; only the unsigned symbol moved'
  );
  t.ok(UNSIGNED.test(e?.message ?? ''), 'the words say why');
  t.ok(!/einvoice\.series/.test(e?.message ?? ''), 'the series didn’t move');

  const pending = await draft('2027-01-06');
  const id = await requestApproval(pending);
  await signedBeforeSymbols(pending);
  const d = await decide(id);
  t.equal(d.status === 200, false, 'the decision: refused');
  t.ok(
    UNSIGNED.test(JSON.stringify(d.payload)) &&
      /einvoice\.series/.test(JSON.stringify(d.payload)),
    'its words say why, and name the 2027 series that moved too'
  );

  await post(approved);
  t.equal(
    (await blockOf(approved)).symbol,
    '1C26TAA',
    'approved again: posted, its block signs 1C26TAA'
  );
  t.end();
});

test('a posted invoice signed before symbols keeps its block’s shape, and its content’s hash', async (t) => {
  const { currentEInvoiceBlock } = await import(
    'models/einvoice/einvoiceBlock'
  );
  const { postingContent } = await import('models/posting/postingContent');
  const name = await draft('2026-12-28');
  await post(name);
  // Posted before r113: the series as stored then, no symbol.
  const block = await blockOf(name);
  delete block.symbol;
  await fyo.db.update(ModelNameEnum.SalesInvoice, {
    name,
    einvoiceSnapshot: JSON.stringify({ ...block, series: 'C26TAA' }),
  });
  const doc = await fyo.doc.getDoc(ModelNameEnum.SalesInvoice, name, {
    skipDocumentCache: true,
  });
  const now = (await currentEInvoiceBlock(fyo, doc)) as Any;
  const content = postingContent(doc) as Any;
  t.deepEqual(
    ['symbol' in now, 'symbol' in content.einvoice, now.series],
    [false, false, 'C26TAA'],
    'read as signed: no symbol key, the series as stored then'
  );
  t.end();
});

test('r113b (Product/UX S3-1, S3-2): the settings read answers the symbol for the company’s today, with its year; the words name it', async (t) => {
  const block = (await import('models/einvoice/einvoiceBlock')) as Any;
  const { companyToday } = await import('models/companyTimeZone');
  // 20:00 UTC on 2026-12-31 is already 2027-01-01 in Ho Chi Minh: the
  // company's day decides, not the machine's.
  const at = new Date('2026-12-31T20:00:00Z');
  const today =
    typeof block.einvoiceSymbolToday === 'function'
      ? await block.einvoiceSymbolToday(fyo, '1', 'CTAA', at)
      : {};
  t.deepEqual(
    [today.symbol, today.symbolYear],
    ['1C27TAA', 2027],
    'the company’s today (2027-01-01 in Ho Chi Minh): 1C27TAA'
  );
  const read = (await einvoiceSettings(fyo, at)) as Any;
  t.deepEqual(
    [read.series, read.symbol, read.symbolYear],
    ['CTAA', '1C27TAA', 2027],
    'the settings read: the yearless series, today’s symbol and its year'
  );
  const broken =
    typeof block.einvoiceSymbolToday === 'function'
      ? await block.einvoiceSymbolToday(fyo, '2', '1CTAA', at)
      : {};
  t.deepEqual(
    [broken.symbol, broken.symbolYear],
    [null, null],
    'a pair that makes none: null, and no year'
  );

  const year = Number((await companyToday(fyo)).slice(0, 4));
  const yy = (y: number) => String(y % 100).padStart(2, '0');
  const owner = {
    kind: 'owner' as const,
    approverId: 'Owner (synthetic)',
    approverKind: 'human' as const,
    reason: 'the provider’s series',
  };
  const saved = (await setEInvoiceSymbol(
    fyo,
    { series: 'CTBB' },
    owner
  )) as Any;
  t.ok(
    saved.words.includes(
      `the series CTBB, printed 1C${yy(year)}TBB for invoices dated in ${year}.`
    ),
    `saved: the symbol named (${saved.words})`
  );
  await setEInvoiceSymbol(fyo, { series: 'CTAA' }, owner);
  const on = await failure(() =>
    run('set_einvoice_settings', {
      idempotencyKey: k('set'),
      ...who,
      series: 'CTBB',
    })
  );
  t.ok(
    String(on?.message).includes(
      `invoices are issued under 1C${yy(year)}TAA (1C${yy(
        year + 1
      )}TAA from 1 January ${year + 1})`
    ),
    `the agent while on: the symbol named (${on?.message})`
  );
  t.end();
});

test('r113b (ui-dev for r158b): the read’s symbolIssues as codes; the save’s seriesStoredAs; the status tool’s view through the same builder', async (t) => {
  const { companyToday } = await import('models/companyTimeZone');
  const year = Number((await companyToday(fyo)).slice(0, 4));
  const yy = String(year % 100).padStart(2, '0');
  const read = async () => (await einvoiceSettings(fyo)) as Any;
  t.deepEqual(
    (await read()).symbolIssues,
    [],
    'a good pair (on, 1 and CTAA): no issues'
  );
  try {
    await fyo.db.update('AccountingSettings', { einvoiceSeries: '' });
    t.deepEqual(
      (await read()).symbolIssues,
      ['EINVOICE_SERIES_MISSING'],
      'on with no series (books saved before the check): seriesMissing'
    );
    await fyo.db.update('AccountingSettings', {
      einvoiceTemplate: '2',
      einvoiceSeries: '1CTAA',
    });
    t.deepEqual(
      [(await read()).symbolIssues, (await read()).symbol],
      [['EINVOICE_TEMPLATE_DIGIT'], null],
      'template 2 beside 1CTAA: the digit fault, no symbol'
    );
  } finally {
    await fyo.db.update('AccountingSettings', {
      einvoiceTemplate: '1',
      einvoiceSeries: 'CTAA',
    });
  }
  const owner = {
    kind: 'owner' as const,
    approverId: 'Owner (synthetic)',
    approverKind: 'human' as const,
    reason: 'the provider’s series',
  };
  const typedWithYear = (await setEInvoiceSymbol(
    fyo,
    { series: 'C27TBB' },
    owner
  )) as Any;
  const typedYearless = (await setEInvoiceSymbol(
    fyo,
    { series: 'CTAA' },
    owner
  )) as Any;
  t.deepEqual(
    [typedWithYear.seriesStoredAs, typedYearless.seriesStoredAs],
    ['CTBB', null],
    'seriesStoredAs: the stored form when the typed one had its year; null otherwise'
  );
  const view = (await run('get_einvoice_status', {})).einvoicing as Any;
  t.deepEqual(
    [view.series, view.symbol, view.symbolYear, view.symbolIssues],
    ['CTAA', `1C${yy}TAA`, year, []],
    'get_einvoice_status: today’s symbol and its year, no issue'
  );
  t.end();
});

test('r113c (ui-dev for r158b): seriesRead, the series as read without its year; symbolNext, only in the company’s December; the series-length words name the shape', async (t) => {
  const read = async (at?: Date) => (await einvoiceSettings(fyo, at)) as Any;
  const stored = async (series: string, template = '1') =>
    fyo.db.update('AccountingSettings', {
      einvoiceTemplate: template,
      einvoiceSeries: series,
    });
  try {
    const seen: unknown[] = [];
    for (const [template, series] of [
      ['1', 'CTAA'],
      ['1', 'C26TAA'],
      ['1', '1C26TAA'],
      ['1', 'CABTAA'],
      ['2', '1CTAA'],
    ]) {
      await stored(series, template);
      seen.push((await read()).seriesRead);
    }
    await fyo.db.update('AccountingSettings', { einvoiceSeries: '' });
    seen.push((await read()).seriesRead);
    t.deepEqual(
      seen,
      ['CTAA', 'CTAA', 'CTAA', null, 'CTAA', null],
      'seriesRead: CTAA for CTAA, C26TAA and 1C26TAA (and beside a wrong template digit); null for a series that reads as none, and for none'
    );

    await stored('CTAA');
    const next = async (iso: string) => (await read(new Date(iso))).symbolNext;
    t.deepEqual(
      [
        await next('2026-12-15T05:00:00Z'),
        // 20:00 UTC on 30 November is already 1 December in Ho Chi Minh.
        await next('2026-11-30T20:00:00Z'),
        // 20:00 UTC on 31 December is already 1 January there.
        await next('2026-12-31T20:00:00Z'),
        await next('2026-06-15T05:00:00Z'),
        await next('2027-12-02T05:00:00Z'),
      ],
      ['1C27TAA', '1C27TAA', null, null, '1C28TAA'],
      'symbolNext: next year’s symbol only in the company’s December (its zone, not the machine’s)'
    );
    await stored('1CTAA', '2');
    t.equal(
      await next('2026-12-15T05:00:00Z'),
      null,
      'a pair that makes no symbol: no symbolNext either'
    );
  } finally {
    await stored('CTAA');
  }

  const words = String(
    symbolModule.symbolIssueText(
      symbolModule.einvoiceSeriesOf('1', 'CABTAA').issues
    )
  );
  t.ok(
    words.includes(
      'isn’t four characters without the year (such as CTAA), nor six with the year’s two digits after the first letter (such as C26TAA)'
    ),
    `the series-length words name the shape (${words})`
  );
  t.end();
});

test('teardown', async (t) => {
  uninstallProvider('fake');
  t.pass('done');
});

closeTestFyo(fyo, __filename);
