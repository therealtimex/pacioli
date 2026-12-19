/**
 * #168, task cur2: the currency a new company is created with is checked
 * once, after the PACIOLI_* variables are applied, wherever the company is
 * made (server/core.ts resolveSetupWizardOptions → server/setupCurrency.ts):
 * - at the server's start (PACIOLI_COMPANY_SETUP=env): a withdrawn or
 *   unknown PACIOLI_CURRENCY, or none for a country with none, stops the
 *   start in the variable's name, with no company file made. Before, BGN
 *   was created as given, and Antarctica silently got AFN (the setup
 *   wizard's first listed currency);
 * - on the setup page's POST: a variable's withdrawn code that fills a POST
 *   giving none is refused on `currency`, naming what replaced it; a
 *   variable's valid code still fills it (Antarctica + USD, refused before);
 * - for a further company (POST /api/companies): refused before its folder;
 * - setupInstance makes no INR company for a country with no currency;
 * - an existing company whose stored currency is withdrawn starts as
 *   before, even with PACIOLI_CURRENCY=BGN set (lead's OK, item 1).
 *
 * Synthetic names and made-up tokens only (shared rule 9).
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import { ModelNameEnum } from 'models/types';
import { RunningServer, startServer } from 'server/app';
import {
  assertSetupCurrency,
  closeCore,
  createServerFyo,
  getFyo,
  openCompanyFyo,
  SetupInputError,
} from 'server/core';
import { setupCurrencyRefusal } from 'server/setupCurrency';
import { offeredCountries } from 'server/companySetup';
import setupInstance from 'setup/setupInstance';
import type { SetupWizardOptions } from 'setup/types';
import test from 'tape';
import withdrawnFixture from '../../fixtures/withdrawnCurrencies.json';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const APPROVER = 'approver-token-cur2-effective-0123456789';
const AGENT = 'agent-token-cur2-effective-0123456789ab';
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-cur2-'));
const saved = {
  approver: process.env.PACIOLI_APPROVER_TOKEN,
  agent: process.env.PACIOLI_AGENT_TOOL_TOKEN,
  claim: process.env.PACIOLI_SETUP_CLAIM_FILE,
};
const WITHDRAWN = withdrawnFixture.withdrawnCurrencies as Record<
  string,
  { country: string; replacedBy: string }
>;
const NO_CURRENCY = [
  'Antarctica',
  'Palestinian Territory, Occupied',
  'South Georgia and the South Sandwich Islands',
];
let running: RunningServer | undefined;
let n = 0;
const fresh = (name: string) => path.join(tmpDir, `${++n}-${name}.books.db`);

async function stop() {
  if (running) {
    await running.close();
    running = undefined;
  }
  // A refused start leaves no core open; a passed one is closed above.
  await closeCore().catch(() => undefined);
}

async function call(
  method: string,
  url: string,
  body?: unknown,
  token?: string
): Promise<{ status: number; json: Any }> {
  const res = await fetch(`${running!.url}${url}`, {
    method,
    headers: {
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  return { status: res.status, json: text ? JSON.parse(text) : null };
}

/** Start in env mode; the error's message, or null when it started. */
async function startEnv(
  dbPath: string,
  newCompany: Record<string, string>
): Promise<string | null> {
  await stop();
  try {
    running = await startServer({ port: 0, dbPath, newCompany });
    return null;
  } catch (e) {
    return (e as Error).message;
  }
}

const storedCurrency = () =>
  getFyo().singles.SystemSettings?.currency as string | undefined;

test('cur2: tokens, no claim file', (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER;
  process.env.PACIOLI_AGENT_TOOL_TOKEN = AGENT;
  delete process.env.PACIOLI_SETUP_CLAIM_FILE;
  t.end();
});

test('the one check: every withdrawn code, every offered code, the three without one', (t) => {
  for (const [code, old] of Object.entries(WITHDRAWN)) {
    const r = setupCurrencyRefusal(old.country, code);
    t.ok(
      r?.message.endsWith(`Choose ${old.replacedBy}.`),
      `${code}: refused, naming ${old.replacedBy}`
    );
    t.deepEqual(
      r?.withdrawn && [r.withdrawn.code, r.withdrawn.replacedBy],
      [code, old.replacedBy],
      `${code}: what replaced it, for the page`
    );
    t.equal(
      r?.withdrawn?.euro,
      old.replacedBy === 'EUR',
      `${code}: euro ${String(old.replacedBy === 'EUR')}`
    );
  }
  const wrong = offeredCountries()
    .filter((c) => c.currency)
    .filter(
      (c) =>
        setupCurrencyRefusal(c.name, c.currency) !== null ||
        setupCurrencyRefusal(c.name, undefined) !== null
    )
    .map((c) => c.name);
  t.deepEqual(wrong, [], "every country's own code passes, given or not");
  for (const country of NO_CURRENCY) {
    t.equal(
      setupCurrencyRefusal(country, undefined)?.message,
      `is required: ${country} has no currency of its own. Give a three-letter code.`,
      `${country}, none given: refused`
    );
    t.equal(setupCurrencyRefusal(country, 'USD'), null, `${country} + USD`);
    t.deepEqual(
      setupCurrencyRefusal(country, ''),
      setupCurrencyRefusal(country, undefined),
      `${country}, "" is none`
    );
  }
  t.ok(
    setupCurrencyRefusal('Vietnam', 'XYZ')?.message.includes(
      'is not a currency setup knows'
    ),
    'an unknown code: refused'
  );
  // Sweep 12-19 (cur2 FU 5): the country's code, for its name on a page.
  t.deepEqual(
    [
      setupCurrencyRefusal('Bulgaria', 'BGN')?.withdrawn?.countryCode,
      setupCurrencyRefusal('Mauritania', 'MRO')?.withdrawn?.countryCode,
    ],
    ['bg', 'mr'],
    'a withdrawn code carries its country’s code'
  );
  // Sweep 12-19 (cur2 FU 2): the facts the setup page words them from.
  t.deepEqual(
    [
      setupCurrencyRefusal('Vietnam', 'XYZ')?.unknown,
      setupCurrencyRefusal(NO_CURRENCY[0], undefined)?.required,
    ],
    [{ code: 'XYZ' }, { country: NO_CURRENCY[0] }],
    'an unknown code and a missing one carry their facts'
  );
  t.throws(
    () => assertSetupCurrency('Vietnam', 'XYZ'),
    (e: unknown) =>
      e instanceof SetupInputError &&
      JSON.stringify((e as { details?: unknown }).details) ===
        JSON.stringify({ unknown: { code: 'XYZ' } }),
    'and the setup refusal passes them on'
  );
  t.equal(
    setupCurrencyRefusal('Bulgaria', ' bgn ')?.withdrawn?.code,
    'BGN',
    'lower case and spaces: still BGN'
  );
  t.throws(
    () => assertSetupCurrency('Bulgaria', 'BGN'),
    (e: unknown) =>
      e instanceof SetupInputError &&
      e.field === 'currency' &&
      e.message.startsWith('currency: "BGN" is no longer in use'),
    'assertSetupCurrency throws on currency'
  );
  t.end();
});

test('start-up: a refused PACIOLI_CURRENCY stops the start, naming the variable; no file', async (t) => {
  const cases: [Record<string, string>, string][] = [
    [
      { country: 'Bulgaria', currency: 'BGN' },
      'PACIOLI_CURRENCY: "BGN" is no longer in use: Bulgaria has used the euro (EUR) since January 2026. Choose EUR.',
    ],
    [
      { country: 'Mauritania', currency: 'MRO' },
      'PACIOLI_CURRENCY: "MRO" is no longer in use: it was withdrawn in December 2017 and replaced by MRU. Choose MRU.',
    ],
    [
      { country: 'Bulgaria', currency: 'XYZ' },
      'PACIOLI_CURRENCY: "XYZ" is not a currency setup knows (a 3-letter ISO code of one of the countries offered, e.g. VND, USD)',
    ],
    // The AFN finding: no currency for a country with none.
    [
      { country: 'Antarctica' },
      'PACIOLI_CURRENCY is required: Antarctica has no currency of its own. Give a three-letter code.',
    ],
  ];
  for (const [vars, words] of cases) {
    const dbPath = fresh('refused');
    const said = await startEnv(dbPath, {
      companyName: 'Sample Start Co',
      ...vars,
    });
    t.equal(said, words, `${JSON.stringify(vars)}: ${String(said)}`);
    t.notOk(fs.existsSync(dbPath), `${JSON.stringify(vars)}: no company file`);
    t.equal(running, undefined, `${JSON.stringify(vars)}: not running`);
  }
  t.end();
});

test('start-up: a variable a country can take still creates the company', async (t) => {
  for (const [vars, currency] of [
    [{ country: 'Antarctica', currency: 'USD' }, 'USD'],
    [{ country: 'Bulgaria' }, 'EUR'],
    [{ country: 'Bulgaria', currency: 'EUR' }, 'EUR'],
  ] as [Record<string, string>, string][]) {
    const said = await startEnv(fresh('made'), {
      companyName: 'Sample Start Co',
      ...vars,
    });
    t.equal(said, null, `${JSON.stringify(vars)}: started`);
    t.equal(storedCurrency(), currency, `${JSON.stringify(vars)}: ${currency}`);
  }
  await stop();
  t.end();
});

/** A page-mode server with the variables `vars`, waiting for the POST. */
async function startPage(vars: Record<string, string>) {
  await stop();
  running = await startServer({
    port: 0,
    dbPath: fresh('page'),
    newCompany: vars,
    companySetup: 'page',
  });
}

const post = (body: Record<string, string>) =>
  call(
    'POST',
    '/api/setup/company',
    { companyName: 'Sample Page Co', ...body },
    APPROVER
  );

test('page: a variable’s withdrawn code filling an empty POST is refused on currency', async (t) => {
  await startPage({ country: 'Bulgaria', currency: 'BGN' });
  const r = await post({ country: 'Bulgaria' });
  t.deepEqual(
    [r.status, r.json.error.code, r.json.error.field, r.json.error.message],
    [
      400,
      'invalid_setup',
      'currency',
      'currency: "BGN" is no longer in use: Bulgaria has used the euro (EUR) since January 2026. Choose EUR.',
    ],
    'BGN from PACIOLI_CURRENCY: 400 on currency, with its words'
  );
  t.deepEqual(
    r.json.error.withdrawn,
    {
      code: 'BGN',
      country: 'Bulgaria',
      countryCode: 'bg',
      replacedBy: 'EUR',
      since: '2026-01',
      euro: true,
    },
    'and what replaced it, for the page'
  );
  const status = await call('GET', '/api/setup/company');
  t.equal(status.json.setupNeeded, true, 'setup still waits');
  const ok = await post({ country: 'Bulgaria', currency: 'EUR' });
  t.deepEqual(
    [ok.status, ok.json.company?.currency],
    [200, 'EUR'],
    'the same server takes EUR given on the page'
  );
  t.end();
});

test('page: a variable’s valid code still fills a POST that gives none', async (t) => {
  for (const [vars, country, currency] of [
    // Refused before task cur2: the input check ran before the variable.
    [{ country: 'Antarctica', currency: 'USD' }, 'Antarctica', 'USD'],
    [{ country: 'Vietnam', currency: 'VND' }, 'Vietnam', 'VND'],
    // Another country than the variables': its own currency, as before.
    [{ country: 'Vietnam', currency: 'VND' }, 'United States', 'USD'],
  ] as [Record<string, string>, string, string][]) {
    await startPage(vars);
    const r = await post({ country });
    t.deepEqual(
      [r.status, r.json.company?.currency],
      [200, currency],
      `${JSON.stringify(vars)}, POST ${country}: ${currency}`
    );
  }
  t.end();
});

test('page: the POST’s own codes, refused on currency with the field', async (t) => {
  await startPage({});
  for (const [body, words] of [
    [
      { country: 'Bulgaria', currency: 'bgn' },
      'currency: "bgn" is no longer in use: Bulgaria has used the euro (EUR) since January 2026. Choose EUR.',
    ],
    [
      { country: 'Antarctica' },
      'currency: is required: Antarctica has no currency of its own. Give a three-letter code.',
    ],
    [
      { country: 'Vietnam', currency: 'XYZ' },
      'currency: "XYZ" is not a currency setup knows (a 3-letter ISO code of one of the countries offered, e.g. VND, USD)',
    ],
  ] as [Record<string, string>, string][]) {
    const r = await post(body);
    t.deepEqual(
      [r.status, r.json.error.field, r.json.error.message],
      [400, 'currency', words],
      `${JSON.stringify(body)}: refused`
    );
  }
  const status = await call('GET', '/api/setup/company');
  t.equal(status.json.setupNeeded, true, 'nothing was made');
  await stop();
  t.end();
});

test('a further company: a refused currency leaves no folder', async (t) => {
  const dbPath = fresh('main');
  t.equal(
    await startEnv(dbPath, {
      companyName: 'Sample Main Co',
      country: 'Vietnam',
    }),
    null,
    'main started'
  );
  for (const [body, words] of [
    [
      { id: 'bg-lev', country: 'Bulgaria', currency: 'BGN' },
      'currency: "BGN" is no longer in use: Bulgaria has used the euro (EUR) since January 2026. Choose EUR.',
    ],
    [
      { id: 'aq-none', country: 'Antarctica' },
      'currency: is required: Antarctica has no currency of its own. Give a three-letter code.',
    ],
  ] as [Record<string, string>, string][]) {
    const r = await call(
      'POST',
      '/api/companies',
      { companyName: 'Sample Further Co', ...body },
      APPROVER
    );
    t.deepEqual(
      [
        r.status,
        r.json.error?.code ?? r.json.code,
        r.json.error?.message ?? r.json.message,
      ],
      [400, 'company_fields', words],
      `${body.id}: 400 company_fields`
    );
    t.notOk(
      fs.existsSync(path.join(path.dirname(dbPath), 'companies', body.id)),
      `${body.id}: no folder left behind`
    );
  }
  const made = await call(
    'POST',
    '/api/companies',
    { id: 'bg-euro', companyName: 'Sample Euro OOD', country: 'Bulgaria' },
    APPROVER
  );
  t.equal(made.status, 200, 'Bulgaria with none given: made (in EUR)');
  await stop();
  t.end();
});

test('setupInstance: no INR company for a country with no currency', async (t) => {
  const fyo = createServerFyo();
  try {
    await setupInstance(
      ':memory:',
      {
        companyName: 'Sample Station',
        country: 'Antarctica',
        fullname: 'Sample Person',
        email: 'sample@example.com',
        bankName: 'Sample Bank',
        fiscalYearStart: new Date(2026, 0, 1),
        fiscalYearEnd: new Date(2026, 11, 31),
        chartOfAccounts: 'Standard Chart of Accounts',
      } as unknown as SetupWizardOptions,
      fyo
    );
    t.fail(`made a company in ${String(fyo.singles.SystemSettings?.currency)}`);
  } catch (e) {
    t.equal(
      (e as Error).message,
      'Cannot set up the company: Antarctica has no currency of its own and none was given.',
      'refused, no INR'
    );
  } finally {
    await fyo.close().catch(() => undefined);
  }
  t.end();
});

test('an existing company in a withdrawn currency still starts, even with PACIOLI_CURRENCY=BGN', async (t) => {
  const dbPath = fresh('existing-bgn');
  // Made as an older Pacioli made it: in BGN, with BGN's record.
  const fyo = await openCompanyFyo(dbPath, {
    companyName: 'Sample Lev OOD',
    country: 'Bulgaria',
    currency: 'EUR',
  });
  try {
    await fyo.doc
      .getNewDoc(ModelNameEnum.Currency, {
        name: 'BGN',
        fraction: 'Stotinka',
        fractionUnits: 100,
        smallestValue: 0.01,
        symbol: 'лв',
      })
      .sync();
    await fyo.db.update(ModelNameEnum.SystemSettings, { currency: 'BGN' });
    // Made by an older Pacioli: the first open after an upgrade saves
    // SystemSettings (setup/initialization.ts setVersion), which checks
    // the currency against its list. cur1 took BGN out of that list.
    await fyo.db.update(ModelNameEnum.SystemSettings, { version: '0.36.0' });
  } finally {
    await fyo.close();
  }
  for (const vars of [
    { country: 'Bulgaria', currency: 'BGN' },
    { country: 'Antarctica' },
    {},
  ] as Record<string, string>[]) {
    const said = await startEnv(dbPath, {
      companyName: 'Sample Lev OOD',
      ...vars,
    });
    t.equal(said, null, `${JSON.stringify(vars)}: started`);
    t.equal(storedCurrency(), 'BGN', `${JSON.stringify(vars)}: still BGN`);
  }
  // Its settings still save (the currency is checked on every save).
  const settings = await getFyo().doc.getDoc(ModelNameEnum.SystemSettings);
  let saved = 'saved';
  try {
    await settings.setAndSync('displayPrecision', 3);
  } catch (e) {
    saved = (e as Error).message;
  }
  t.equal(saved, 'saved', 'a setting saves in a BGN company');
  // Page mode with a company file opens it too: no setup, no check.
  await stop();
  running = await startServer({
    port: 0,
    dbPath,
    newCompany: { country: 'Bulgaria', currency: 'BGN' },
    companySetup: 'page',
  });
  t.equal(running.setupPending, false, 'page mode: opened, no setup');
  t.equal(storedCurrency(), 'BGN', 'page mode: still BGN');
  await stop();
  t.end();
});

test('cur2: restore the environment', (t) => {
  for (const [name, value] of [
    ['PACIOLI_APPROVER_TOKEN', saved.approver],
    ['PACIOLI_AGENT_TOOL_TOKEN', saved.agent],
    ['PACIOLI_SETUP_CLAIM_FILE', saved.claim],
  ] as const) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
  t.end();
});
