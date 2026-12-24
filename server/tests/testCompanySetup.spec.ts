/**
 * #25, the setup page's server side (lead core-task r8 item 2).
 *
 * With PACIOLI_COMPANY_SETUP=page and no company file, the server starts
 * without a company and creates it once, from POST /api/setup/company:
 * - meanwhile /health and /api/health answer 200 with setupNeeded, the
 *   routes that need the books 503 setup_required, get_setup_status says
 *   setup is needed and other agent tools are unavailable;
 * - GET /api/setup/company (no credentials) offers the countries with their
 *   currency, fiscal year, date format and charts; once a company exists it
 *   says setupNeeded: false and nothing else;
 * - POST needs the approver token (not the agent's), and in plugin mode the
 *   /setup claim done first; bad input is refused naming the field; a
 *   second POST finds the company (409);
 * - the company has the stated fiscal year (the follow-up queue's bug).
 * A synthetic company name; tokens made up for the test.
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import { RunningServer, startServer } from 'server/app';
import { getFyo } from 'server/core';
import { keyIdFor } from 'agent-tools/approvals';
import test from 'tape';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const APPROVER = 'approver-token-company-setup-0123456789';
const AGENT = 'agent-token-company-setup-0123456789';
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-setup-'));
const saved = {
  approver: process.env.PACIOLI_APPROVER_TOKEN,
  agent: process.env.PACIOLI_AGENT_TOOL_TOKEN,
  claim: process.env.PACIOLI_SETUP_CLAIM_FILE,
};
let running: RunningServer | undefined;

/**
 * Start a server, closing any left open: a test that fails midway must not
 * leave one running (the spec would never exit).
 */
async function restart(
  config: Parameters<typeof startServer>[0]
): Promise<RunningServer> {
  if (running) {
    await running.close();
    running = undefined;
  }
  return startServer(config);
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

const VN = {
  companyName: 'Công ty TNHH Thiết Lập Mẫu',
  country: 'Vietnam',
  fiscalYearStart: '2026-04-01',
  fiscalYearEnd: '2027-03-31',
};

test('setup: tokens, no claim file (a developer install)', (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER;
  process.env.PACIOLI_AGENT_TOOL_TOKEN = AGENT;
  delete process.env.PACIOLI_SETUP_CLAIM_FILE;
  t.end();
});

test('page mode, no company file: the server waits for the setup page', async (t) => {
  const dbPath = path.join(tmpDir, 'page.books.db');
  running = await restart({
    port: 0,
    dbPath,
    newCompany: {},
    companySetup: 'page',
  });
  t.equal(running.setupPending, true, 'started without a company');
  t.notOk(fs.existsSync(dbPath), 'no company file yet');

  const health = await call('GET', '/health');
  t.deepEqual(
    [health.status, health.json],
    [200, { ok: true, setupNeeded: true }],
    '/health: 200, setupNeeded'
  );
  const host = await call('GET', '/api/health');
  t.deepEqual(
    [host.status, host.json.status, host.json.setupNeeded, host.json.company],
    [200, 'ok', true, null],
    "/api/health (the host's check): 200 ok, setupNeeded, no company"
  );

  const status = await call('GET', '/api/setup/company');
  t.equal(status.status, 200, 'GET /api/setup/company with no credentials');
  t.equal(status.json.setupNeeded, true, 'setupNeeded');
  t.deepEqual(
    status.json.claim,
    { required: false, done: true },
    'a developer install has no claim to wait for'
  );
  const vn = status.json.countries.find((c: Any) => c.name === 'Vietnam');
  t.deepEqual(
    [vn.currency, vn.fiscalYearStart, vn.dateFormat, vn.defaultChart],
    ['VND', '01-01', 'dd/MM/yyyy', 'Vietnam - Hệ thống tài khoản TT133'],
    "Vietnam's defaults"
  );
  t.deepEqual(
    vn.charts,
    [
      'Vietnam - Hệ thống tài khoản TT133',
      'Vietnam - Hệ thống tài khoản TT99',
      'Standard Chart of Accounts',
    ],
    "Vietnam's charts: TT133 (the default), TT99 (#110) and the standard one"
  );
  const us = status.json.countries.find((c: Any) => c.name === 'United States');
  t.deepEqual(
    [us.currency, us.defaultChart],
    ['USD', 'Standard Chart of Accounts'],
    'the US: USD, the standard chart'
  );
  t.deepEqual(
    us.charts,
    [
      'United States - Nonprofit (net assets)',
      // #104 P0
      'United States - Homeowners or condo association (funds)',
      'Standard Chart of Accounts',
    ],
    '#89: the US offers the nonprofit chart next to the standard one (the standard one stays the default)'
  );

  const books = await call(
    'GET',
    '/api/view/trial-balance',
    undefined,
    APPROVER
  );
  t.deepEqual(
    [books.status, books.json.code, books.json.details?.setupRequired],
    [503, 'SERVICE_UNAVAILABLE', true],
    'the view: 503, setupRequired'
  );
  const approvals = await call('GET', '/api/approvals', undefined, APPROVER);
  t.deepEqual(
    [approvals.status, approvals.json.details?.setupRequired],
    [503, true],
    'the approver surface: 503, setupRequired'
  );
  const ui = await call('GET', '/api/ui/me', undefined, APPROVER);
  t.ok(
    ui.status === 503 || ui.status === 404,
    `a ui route: not served without a company (${ui.status})`
  );
  const tool = await call(
    'POST',
    '/api/agent-tools/get_setup_status',
    {},
    AGENT
  );
  t.deepEqual(
    [tool.status, tool.json.result.setupNeeded, tool.json.result.claimDone],
    [200, true, true],
    'get_setup_status: setup needed'
  );
  const other = await call(
    'POST',
    '/api/agent-tools/get_trial_balance',
    { fromDate: '2026-04-01', toDate: '2026-04-30' },
    AGENT
  );
  t.deepEqual(
    [other.status, other.json.code, other.json.details.setupRequired],
    [503, 'SERVICE_UNAVAILABLE', true],
    'any other tool: unavailable until the company exists'
  );
});

test('POST /api/setup/company: who may create it, and what it takes', async (t) => {
  let r = await call('POST', '/api/setup/company', VN);
  t.deepEqual(
    [r.status, r.json.error?.code],
    [401, 'approver_token_required'],
    'no token: 401'
  );
  r = await call('POST', '/api/setup/company', VN, AGENT);
  t.deepEqual(
    [r.status, r.json.error?.code],
    [403, 'setup_not_for_agents'],
    "the agent's token: 403"
  );
  r = await call(
    'POST',
    '/api/setup/company',
    VN,
    'not-the-approver-token-0000'
  );
  t.deepEqual(
    [r.status, r.json.error?.code],
    [401, 'approver_token_required'],
    'a wrong token: 401'
  );

  const refused = async (body: unknown) => {
    const out = await call('POST', '/api/setup/company', body, APPROVER);
    return [out.status, out.json.error?.code, out.json.error?.field];
  };
  t.deepEqual(
    await refused({ country: 'Vietnam' }),
    [400, 'invalid_setup', 'companyName'],
    'no name'
  );
  t.deepEqual(
    await refused({ companyName: 'X', country: 'Atlantis' }),
    [400, 'invalid_setup', 'country'],
    'a country not offered'
  );
  t.deepEqual(
    await refused({
      companyName: 'X',
      country: 'Vietnam',
      chartOfAccounts: 'India - Chart of Accounts',
    }),
    [400, 'invalid_setup', 'chartOfAccounts'],
    "another country's chart"
  );
  t.deepEqual(
    await refused({
      ...VN,
      fiscalYearStart: '2026-01-01',
    }),
    [400, 'invalid_setup', 'fiscalYearStart'],
    'a fifteen-month year'
  );
  t.deepEqual(
    await refused({ ...VN, currency: 'dong' }),
    [400, 'invalid_setup', 'currency'],
    'a currency that is not an ISO code'
  );
  t.deepEqual(
    await refused({ ...VN, logo: 'x' }),
    [400, 'invalid_setup', 'logo'],
    'a field setup does not take'
  );
  t.equal(running!.setupPending, true, 'still no company after the refusals');
});

test('POST creates the company once, with the stated fiscal year', async (t) => {
  const r = await call('POST', '/api/setup/company', VN, APPROVER);
  t.equal(r.status, 200, 'created');
  t.deepEqual(
    r.json,
    {
      created: true,
      company: {
        name: VN.companyName,
        country: 'Vietnam',
        countryCode: 'vn',
        currency: 'VND',
        fiscalYearStart: '2026-04-01',
        fiscalYearEnd: '2027-03-31',
        chartOfAccounts: 'Vietnam - Hệ thống tài khoản TT133',
        dateFormat: 'dd/MM/yyyy',
        // #107/#98 (core r95): the chart's type, none given.
        organizationType: 'tt133',
      },
    },
    "the country's currency, chart and date format; the stated year, kept"
  );
  t.ok(
    fs.existsSync(path.join(tmpDir, 'page.books.db')),
    'the company file exists'
  );
  t.equal(
    await getFyo().getValue('AccountingSettings', 'chartOfAccounts'),
    'Vietnam - Hệ thống tài khoản TT133',
    'a new company keeps the chart chosen at setup for later new-company links'
  );
  t.equal(
    (
      await getFyo().db.getSingleValues({
        fieldname: 'keyId',
        parent: 'ApproverKey',
      })
    )[0]?.value,
    keyIdFor(APPROVER),
    "milestone v0.4.4 note 2: the approver key's id stored when the company is made"
  );

  const status = await call('GET', '/api/setup/company');
  t.deepEqual(
    status.json,
    { setupNeeded: false },
    'GET: setup done, nothing about the company'
  );
  const again = await call('POST', '/api/setup/company', VN, APPROVER);
  t.deepEqual(
    [again.status, again.json.error?.code],
    [409, 'company_exists'],
    'a second POST: 409'
  );
  const health = await call('GET', '/health');
  t.equal(
    health.json.companyName,
    VN.companyName,
    '/health reports the company'
  );
  const tool = await call(
    'POST',
    '/api/agent-tools/get_setup_status',
    {},
    AGENT
  );
  t.deepEqual(
    tool.json.result,
    {
      setupNeeded: false,
      // Issue 363: a new company's agents always need their key.
      agentKeyRequired: true,
      keptOn: false,
      company: {
        name: VN.companyName,
        country: 'Vietnam',
        currency: 'VND',
        // Issue 168 (task cur2): a current currency: null.
        currencyWithdrawn: null,
        fiscalYearStart: '2026-04-01',
        fiscalYearEnd: '2027-03-31',
        dateFormat: 'dd/MM/yyyy',
        organizationType: 'tt133',
      },
    },
    'get_setup_status: the company'
  );
  const books = await call(
    'GET',
    '/api/view/trial-balance',
    undefined,
    APPROVER
  );
  t.notEqual(books.status, 503, 'the books answer now');
  await running!.close();
  running = undefined;
});

test('page mode with a company file: it is opened, no setup', async (t) => {
  running = await restart({
    port: 0,
    dbPath: path.join(tmpDir, 'page.books.db'),
    newCompany: {},
    companySetup: 'page',
  });
  t.equal(running.setupPending, false, 'opened');
  t.equal(running.core.companyName, VN.companyName, 'the same company');
  const r = await call('POST', '/api/setup/company', VN, APPROVER);
  t.deepEqual(
    [r.status, r.json.error?.code],
    [409, 'company_exists'],
    'POST: 409'
  );
  await running.close();
  running = undefined;
});

test('plugin mode: the /setup claim comes first', async (t) => {
  const claim = path.join(tmpDir, 'approver.claimed');
  process.env.PACIOLI_SETUP_CLAIM_FILE = claim;
  running = await restart({
    port: 0,
    dbPath: path.join(tmpDir, 'plugin.books.db'),
    newCompany: {},
    companySetup: 'page',
  });
  const status = await call('GET', '/api/setup/company');
  t.deepEqual(
    status.json.claim,
    { required: true, done: false },
    'the claim is pending'
  );
  const early = await call(
    'POST',
    '/api/setup/company',
    { companyName: 'Plugin Co', country: 'India' },
    APPROVER
  );
  t.deepEqual(
    [early.status, early.json.error?.code],
    [409, 'setup_claim_pending'],
    'before the token is shown: 409, even with the token'
  );
  // The Human claims the token on /setup (the claim writes this file).
  fs.writeFileSync(
    claim,
    JSON.stringify({ shownAt: '2026-11-29T00:00:00.000Z' })
  );
  t.deepEqual(
    (await call('GET', '/api/setup/company')).json.claim,
    { required: true, done: true },
    'after the claim'
  );
  const noToken = await call('POST', '/api/setup/company', {
    companyName: 'Plugin Co',
    country: 'India',
  });
  t.equal(noToken.status, 401, 'still needs the token');
  const r = await call(
    'POST',
    '/api/setup/company',
    { companyName: 'Plugin Co', country: 'India' },
    APPROVER
  );
  t.deepEqual(
    [r.status, r.json.company?.currency, r.json.company?.chartOfAccounts],
    [200, 'INR', 'India - Chart of Accounts'],
    "created with India's defaults"
  );
  await running.close();
  running = undefined;
});

test('env mode (the default) creates the company at start, as before', async (t) => {
  delete process.env.PACIOLI_SETUP_CLAIM_FILE;
  running = await restart({
    port: 0,
    dbPath: path.join(tmpDir, 'env.books.db'),
    newCompany: { companyName: 'Env Co', country: 'United States' },
  });
  t.equal(running.setupPending, false, 'not waiting');
  t.equal(running.core.created, true, 'created from the variables');
  const status = await call('GET', '/api/setup/company');
  t.deepEqual(status.json, { setupNeeded: false }, 'GET: no setup needed');
  const r = await call(
    'POST',
    '/api/setup/company',
    { companyName: 'X', country: 'India' },
    APPROVER
  );
  t.equal(r.status, 409, 'POST: 409');
  await running.close();
  running = undefined;
});

test('verifier-2 r13: PACIOLI_* of another country do not leak into the page’s choice', async (t) => {
  // Vietnamese defaults in the variables; the Human picks the United States.
  const vnDefaults = {
    companyName: 'Biến môi trường',
    country: 'Vietnam',
    currency: 'VND',
    chartOfAccounts: 'Vietnam - Hệ thống tài khoản TT133',
    fiscalYearStart: '2026-04-01',
    fiscalYearEnd: '2027-03-31',
    fullname: 'Người Thiết Lập',
  };
  running = await restart({
    port: 0,
    dbPath: path.join(tmpDir, 'leak-us.books.db'),
    newCompany: vnDefaults,
    companySetup: 'page',
  });
  const status = await call('GET', '/api/setup/company');
  const us = status.json.countries.find((c: Any) => c.name === 'United States');
  const vn = status.json.countries.find((c: Any) => c.name === 'Vietnam');
  t.deepEqual(
    [us.dateFormat, vn.dateFormat],
    ['MMM d, y', 'dd/MM/yyyy'],
    'GET says the date format the company will have (note 1)'
  );
  const zzz = await call(
    'POST',
    '/api/setup/company',
    {
      companyName: 'Odd Currency Co',
      country: 'United States',
      currency: 'ZZZ',
    },
    APPROVER
  );
  t.deepEqual(
    [zzz.status, zzz.json.error?.code, zzz.json.error?.field],
    [400, 'invalid_setup', 'currency'],
    'an unknown currency: 400 naming the field (item 2), not 417'
  );
  const r = await call(
    'POST',
    '/api/setup/company',
    { companyName: 'Leak Test Inc', country: 'United States' },
    APPROVER
  );
  t.equal(r.status, 200, 'created');
  t.deepEqual(
    [
      r.json.company?.currency,
      r.json.company?.chartOfAccounts,
      r.json.company?.fiscalYearStart?.slice(5),
      r.json.company?.dateFormat,
    ],
    ['USD', 'Standard Chart of Accounts', '01-01', 'MMM d, y'],
    "the United States' own currency, chart and calendar year, not the variables' Vietnamese ones"
  );
  const fyo = getFyo();
  const tt133 = (await fyo.db.getAllRaw('Account', {
    fields: ['name'],
    filters: { accountNumber: ['in', ['111', '5111', '911']] },
  })) as unknown[];
  t.equal(
    tt133.length,
    0,
    'no TT133 account was installed: the answer says what is in the file'
  );
  t.equal(fyo.singles.SystemSettings?.currency, 'USD', 'the file says USD');
  await running.close();
  running = undefined;

  // The variables' own country: their currency, chart and year apply.
  running = await restart({
    port: 0,
    dbPath: path.join(tmpDir, 'leak-vn.books.db'),
    newCompany: vnDefaults,
    companySetup: 'page',
  });
  const v = await call(
    'POST',
    '/api/setup/company',
    { companyName: 'Cùng Quốc Gia', country: 'Vietnam' },
    APPROVER
  );
  t.deepEqual(
    [
      v.json.company?.currency,
      v.json.company?.chartOfAccounts,
      v.json.company?.fiscalYearStart,
      v.json.company?.fiscalYearEnd,
    ],
    ['VND', 'Vietnam - Hệ thống tài khoản TT133', '2026-04-01', '2027-03-31'],
    "Vietnam chosen: the variables' currency, chart and April–March year"
  );
  await running.close();
  running = undefined;
});

test('cleanup', async (t) => {
  await running?.close();
  for (const [key, value] of [
    ['PACIOLI_APPROVER_TOKEN', saved.approver],
    ['PACIOLI_AGENT_TOOL_TOKEN', saved.agent],
    ['PACIOLI_SETUP_CLAIM_FILE', saved.claim],
  ] as const) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  t.end();
});
