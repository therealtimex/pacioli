/**
 * #107 and #98, part 1 (core r95): the organization's type, one field for
 * both countries.
 *
 * - **Setup** takes `organizationType` (the setup page, a further company,
 *   the PACIOLI_* start) and stores it on the company. Vietnam: tt133, tt99,
 *   micro, household, landlord (#139), cooperative. The United States: sole-proprietor,
 *   partnership, s-corp, c-corp, nonprofit. Other countries: none.
 * - **A type without a pack yet is refused**, naming the issue that brings
 *   its pack, so no company is half set up. tt133 (the TT133 chart), tt99
 *   (the Circular 99 chart, #110), household (TT133's chart, hidden,
 *   #112), c-corp (the Standard chart),
 *   sole-proprietor (the Standard chart too, #99; the chart still reads as
 *   c-corp) and nonprofit (the US nonprofit chart, #89) have one.
 * - **Companies made before** read as their chart says: Vietnam on TT133 as
 *   tt133, the US Standard chart as c-corp, the US nonprofit chart as
 *   nonprofit. The migration writes that one setting and nothing else.
 * - **A change is an approver action** (POST /api/approvals/settings, as the
 *   second-approver switch), recorded. When the chart would change it is
 *   refused once there are posted entries, or while anything uses the
 *   accounts; on a company with nothing recorded the chart is replaced by
 *   the type's, as setup makes it.
 */
import Database from 'better-sqlite3';
import fs from 'fs';
import os from 'os';
import path from 'path';
import test from 'tape';
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import setupInstance from 'setup/setupInstance';
import { getTestFyo } from 'tests/helpers';
import { handleApprovalsRequest } from 'agent-tools/approverHttp';
import { AgentToolError } from 'agent-tools/errors';
import { invokeAgentTool } from 'agent-tools/invoke';
import {
  closeCore,
  NewCompanyOptions,
  openCompanyFyo,
  resolveSetupWizardOptions,
  SetupInputError,
} from 'server/core';
import {
  checkCompanySetupInput,
  CompanySetupFieldError,
  offeredCountries,
} from 'server/companySetup';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any;

const APPROVER_TOKEN = 'test-approver-token-orgtype-0123456789';
const AGENT_TOKEN = 'test-agent-token-orgtype-0123456789abcd';
process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
process.env.PACIOLI_AGENT_TOOL_TOKEN = AGENT_TOKEN;

const VN_CHART = 'Vietnam - Hệ thống tài khoản TT133';
const US_NONPROFIT_CHART = 'United States - Nonprofit (net assets)';
// #104 P0: the homeowners' or condo association's own chart.
const US_HOA_CHART = 'United States - Homeowners or condo association (funds)';
const STANDARD = 'Standard Chart of Accounts';

const VN_TYPES = [
  'tt133',
  'tt99',
  'micro',
  'household',
  // #139 (task hh5): the individual landlord, beside the household.
  'landlord',
  'cooperative',
];
const US_TYPES = [
  'sole-proprietor',
  'partnership',
  's-corp',
  'c-corp',
  'hoa',
  'nonprofit',
  // #105-1: the private foundation, on the nonprofit chart, shared.
  'private-foundation',
];
/** The types with a pack today, and the chart each gets. */
const WITH_PACK: Record<string, string> = {
  tt133: VN_CHART,
  tt99: 'Vietnam - Hệ thống tài khoản TT99',
  'c-corp': STANDARD,
  // #99 (task 99): the sole proprietor's pack is the Standard chart.
  'sole-proprietor': STANDARD,
  // #101 part 1 (tools r152): the S corporation shares it too.
  's-corp': STANDARD,
  // #100 P1 (core r115): the partnership shares it as well.
  partnership: STANDARD,
  // #116 (116-1): the micro-enterprise keeps TT133's chart, hidden.
  micro: VN_CHART,
  // #112 (task 112): the household keeps TT133's chart underneath, hidden.
  household: VN_CHART,
  // #139 (task hh5): the individual landlord, the same hidden chart.
  landlord: VN_CHART,
  // #113 C1 (core r139): the cooperative, a preview on TT133's chart.
  cooperative: VN_CHART,
  // #104 P0; before nonprofit, which the pack check below takes as the last.
  hoa: US_HOA_CHART,
  nonprofit: US_NONPROFIT_CHART,
  // #105-1: the private foundation shares the nonprofit chart.
  'private-foundation': US_NONPROFIT_CHART,
};
/** The types without one, and the issue that brings it. */
// #113 C1 (core r139): the cooperative was the last; none waits now.
const PACK_ISSUE: Record<string, number> = {};

const FIXTURES = path.join(__dirname, '..', '..', 'tests', 'fixtures');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-orgtype-'));

const opened: Fyo[] = [];

async function company(input: Record<string, unknown>): Promise<Fyo> {
  const fyo = getTestFyo();
  const options = await resolveSetupWizardOptions(fyo, {
    companyName: 'Org Type Test Co',
    bankName: 'Test Bank',
    ...input,
  } as NewCompanyOptions);
  await setupInstance(':memory:', options, fyo);
  opened.push(fyo);
  return fyo;
}

async function stored(fyo: Fyo): Promise<unknown> {
  const rows = await fyo.db.getSingleValues({
    fieldname: 'organizationType',
    parent: ModelNameEnum.AccountingSettings,
  });
  return rows[0]?.value ?? null;
}

async function refusedAtSetup(input: Record<string, unknown>): Promise<string> {
  const fyo = getTestFyo();
  try {
    await resolveSetupWizardOptions(fyo, {
      companyName: 'Refused Co',
      ...input,
    } as NewCompanyOptions);
  } catch (e) {
    if (e instanceof SetupInputError) return e.message;
    throw e;
  }
  return '(not refused)';
}

function refusedOnPage(body: Record<string, unknown>): {
  field: string;
  message: string;
} {
  try {
    checkCompanySetupInput({ companyName: 'Page Co', ...body });
  } catch (e) {
    if (e instanceof CompanySetupFieldError)
      return { field: e.field, message: e.message };
    throw e;
  }
  return { field: '(none)', message: '(not refused)' };
}

const settings = (fyo: Fyo, body: unknown, token = APPROVER_TOKEN) =>
  handleApprovalsRequest(
    {
      method: body === undefined ? 'GET' : 'POST',
      action: 'settings',
      query: {},
      body,
      headers: token ? { authorization: `Bearer ${token}` } : {},
    },
    { getFyo: () => fyo }
  ) as Promise<{ status: number; payload: Json }>;

const change = (fyo: Fyo, organizationType: string, token?: string) =>
  settings(
    fyo,
    {
      organizationType,
      approverId: 'Jo Park',
      approverKind: 'human',
      reason: `the company is a ${organizationType}`,
    },
    token
  );

async function actions(fyo: Fyo): Promise<Json[]> {
  const out = (await handleApprovalsRequest(
    {
      method: 'GET',
      action: 'actions',
      query: {},
      body: undefined,
      headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
    },
    { getFyo: () => fyo }
  )) as { payload: Json };
  return out.payload.actions ?? [];
}

/** Every account (as setup makes it) and every setting that names one. */
async function chartState(fyo: Fyo) {
  const accounts = (
    (await fyo.db.getAllRaw(ModelNameEnum.Account, {
      fields: [
        'name',
        'parentAccount',
        'rootType',
        'accountType',
        'isGroup',
        'accountNumber',
      ],
    })) as Record<string, unknown>[]
  )
    .map((r) =>
      [
        r.name,
        r.parentAccount ?? '',
        r.rootType,
        r.accountType ?? '',
        r.isGroup ? 1 : 0,
        r.accountNumber ?? '',
      ].join(' | ')
    )
    .sort();
  const named: string[] = [];
  for (const schema of Object.values(fyo.schemaMap)) {
    if (!schema?.isSingle) continue;
    for (const f of schema.fields) {
      if (
        f.fieldtype !== 'Link' ||
        (f as { target?: string }).target !== 'Account'
      )
        continue;
      const v = (
        await fyo.db.getSingleValues({
          fieldname: f.fieldname,
          parent: schema.name,
        })
      )[0]?.value;
      named.push(`${schema.name}.${f.fieldname}=${String(v ?? '')}`);
    }
  }
  const pack = (
    await fyo.db.getSingleValues({
      fieldname: 'reportingPack',
      parent: ModelNameEnum.AccountingSettings,
    })
  )[0]?.value;
  // core-verify r58 S2-1: setup's regional records too (Vietnam's 12 VAT
  // templates name the chart's accounts).
  const taxes = (
    (await fyo.db.getAllRaw(ModelNameEnum.Tax, {
      fields: ['name'],
    })) as { name: string }[]
  )
    .map((r) => r.name)
    .sort();
  const taxLines = (
    (await fyo.db.getAllRaw(ModelNameEnum.TaxDetail, {
      fields: ['parent', 'account', 'payment_account', 'rate'],
    })) as Record<string, unknown>[]
  )
    .map((r) =>
      [r.parent, r.account ?? '', r.payment_account ?? '', String(r.rate)].join(
        ' | '
      )
    )
    .sort();
  return {
    accounts,
    named: named.sort(),
    reportingPack: pack ?? null,
    taxes,
    taxLines,
  };
}

async function leaf(fyo: Fyo, filters: Record<string, unknown>) {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.Account, {
    fields: ['name'],
    filters: { isGroup: false, ...filters },
    limit: 1,
  })) as { name: string }[];
  return rows[0].name;
}

async function journal(fyo: Fyo, post: boolean) {
  const expense = await leaf(fyo, { rootType: 'Expense' });
  const cash = await leaf(fyo, { accountType: 'Cash' });
  const je = fyo.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType: 'Journal Entry',
    date: '2026-03-02',
    userRemark: 'org type test',
    accounts: [
      { account: expense, debit: fyo.pesa(100), credit: fyo.pesa(0) },
      { account: cash, debit: fyo.pesa(0), credit: fyo.pesa(100) },
    ],
  });
  await je.sync();
  if (post) await je.submit();
  return je.name as string;
}

/* ------------------------------------------------------------------ */
/* 1. Setup: every value in both countries                             */
/* ------------------------------------------------------------------ */

test('1a. setup: each type with a pack gets its chart, stored on the company', async (t) => {
  for (const [type, chart] of Object.entries(WITH_PACK)) {
    const country = VN_TYPES.includes(type) ? 'Vietnam' : 'United States';
    const fyo = await company({ country, organizationType: type });
    t.equal(await stored(fyo), type, `${country} ${type}: stored`);
    const options = await resolveSetupWizardOptions(getTestFyo(), {
      country,
      organizationType: type,
    } as NewCompanyOptions);
    t.equal(options.chartOfAccounts, chart, `${type}: the chart is ${chart}`);
    const ctx = (await invokeAgentTool(fyo, 'get_company_context', {}))
      .result as Json;
    t.equal(ctx.organizationType, type, `${type}: get_company_context says so`);
    const status = (await invokeAgentTool(fyo, 'get_setup_status', {}))
      .result as Json;
    t.equal(
      status.company?.organizationType,
      type,
      `${type}: get_setup_status says so`
    );
  }
  const np = opened[opened.length - 1];
  t.equal(
    (await chartState(np)).reportingPack,
    'us-nonprofit',
    'nonprofit: the US nonprofit pack, as chartOfAccounts "us-nonprofit" gives'
  );
});

test('1b. setup: a type without a pack yet is refused, naming its issue', async (t) => {
  t.deepEqual(
    Object.keys(PACK_ISSUE),
    [],
    'no type waits on a pack (#113 C1 lifted the cooperative)'
  );
  for (const [type, issue] of Object.entries(PACK_ISSUE)) {
    const country = VN_TYPES.includes(type) ? 'Vietnam' : 'United States';
    const message = await refusedAtSetup({ country, organizationType: type });
    t.ok(
      message.startsWith('organizationType:') && message.includes(`#${issue}`),
      `${country} ${type}: refused, naming #${issue} (${message})`
    );
    t.ok(
      /Nothing was set up/.test(message),
      `${type}: says nothing was set up`
    );
    const page = refusedOnPage({ country, organizationType: type });
    t.equal(
      page.field,
      'organizationType',
      `${type}: the page names the field`
    );
    t.ok(
      page.message.includes(`#${issue}`),
      `${type}: the page names #${issue}`
    );
  }
});

test('1c. setup: a type of the other country, or for a country with none, is refused', async (t) => {
  for (const [country, type] of [
    ['United States', 'tt133'],
    ['Vietnam', 'c-corp'],
    ['Vietnam', 'nonprofit'],
    ['India', 'c-corp'],
    ['Vietnam', 'Tt133'],
    ['United States', 'llc'],
  ]) {
    const message = await refusedAtSetup({ country, organizationType: type });
    t.ok(
      message.startsWith('organizationType:'),
      `${country} "${type}": refused (${message})`
    );
    t.equal(
      refusedOnPage({ country, organizationType: type }).field,
      'organizationType',
      `${country} "${type}": the page refuses it on the field`
    );
  }
  t.ok(
    (
      await refusedAtSetup({ country: 'India', organizationType: 'c-corp' })
    ).includes('India has no organization types'),
    'India: says it has none'
  );
});

test("1d. setup: a chart that is not the type's is refused; the matching one is fine", async (t) => {
  const message = await refusedAtSetup({
    country: 'United States',
    organizationType: 'nonprofit',
    chartOfAccounts: STANDARD,
  });
  t.ok(
    message.startsWith('chartOfAccounts:') && message.includes('nonprofit'),
    `nonprofit with the Standard chart: refused (${message})`
  );
  t.equal(
    refusedOnPage({
      country: 'United States',
      organizationType: 'c-corp',
      chartOfAccounts: 'us-nonprofit',
    }).field,
    'chartOfAccounts',
    'the page: c-corp with the nonprofit chart, refused on chartOfAccounts'
  );
  const both = await company({
    country: 'United States',
    organizationType: 'nonprofit',
    chartOfAccounts: 'us-nonprofit',
  });
  t.equal(await stored(both), 'nonprofit', 'both given and matching: set up');
});

test('1e. setup: without a type, the chart decides it, as before', async (t) => {
  for (const [input, type] of [
    [{ country: 'Vietnam' }, 'tt133'],
    [{ country: 'United States' }, 'c-corp'],
    [
      { country: 'United States', chartOfAccounts: 'us-nonprofit' },
      'nonprofit',
    ],
    [{ country: 'Vietnam', chartOfAccounts: STANDARD }, null],
    [{ country: 'India' }, null],
  ] as [Record<string, unknown>, string | null][]) {
    const fyo = await company(input);
    t.equal(
      await stored(fyo),
      type,
      `${JSON.stringify(input)}: ${String(type)}`
    );
    const ctx = (await invokeAgentTool(fyo, 'get_company_context', {}))
      .result as Json;
    t.equal(
      ctx.organizationType,
      type,
      `${JSON.stringify(input)}: get_company_context reads ${String(type)}`
    );
  }
});

test('1f. the setup page offers each country its types, with and without a pack', (t) => {
  const countries = offeredCountries() as Json[];
  const vn = countries.find((c) => c.name === 'Vietnam');
  const us = countries.find((c) => c.name === 'United States');
  const india = countries.find((c) => c.name === 'India');
  t.deepEqual(
    (vn.organizationTypes ?? []).map((x: Json) => x.value),
    VN_TYPES,
    'Vietnam: its six, in order'
  );
  t.deepEqual(
    (us.organizationTypes ?? []).map((x: Json) => x.value),
    US_TYPES,
    'United States: its six, in order'
  );
  t.deepEqual(india.organizationTypes, [], 'India: none');
  t.equal(vn.defaultOrganizationType, 'tt133', 'Vietnam defaults to tt133');
  t.equal(us.defaultOrganizationType, 'c-corp', 'the US defaults to c-corp');
  t.equal(india.defaultOrganizationType, null, 'India: no default');
  for (const x of [
    ...(vn.organizationTypes ?? []),
    ...(us.organizationTypes ?? []),
  ]) {
    t.equal(
      x.available,
      x.value in WITH_PACK,
      `${String(x.value)}: available ${String(x.value in WITH_PACK)}`
    );
    t.equal(
      x.issue ?? null,
      PACK_ISSUE[x.value] ?? null,
      `${String(x.value)}: issue ${String(PACK_ISSUE[x.value] ?? null)}`
    );
    t.equal(
      x.chartOfAccounts ?? null,
      WITH_PACK[x.value] ?? null,
      `${String(x.value)}: chart`
    );
    t.ok(typeof x.label === 'string' && x.label, `${String(x.value)}: a label`);
  }
  t.end();
});

/* ------------------------------------------------------------------ */
/* 2. Companies made before: read as their chart says                  */
/* ------------------------------------------------------------------ */

function dump(file: string): Record<string, string> {
  const db = new Database(file, { readonly: true });
  const out: Record<string, string> = {};
  const tables = db
    .prepare(
      "select name from sqlite_master where type = 'table' order by name"
    )
    .all() as { name: string }[];
  for (const { name } of tables) {
    out[name] = JSON.stringify(db.prepare(`select * from "${name}"`).all());
  }
  db.close();
  return out;
}

function forget(file: string) {
  const db = new Database(file);
  db.prepare(
    "delete from SingleValue where parent = 'AccountingSettings' and fieldname = 'organizationType'"
  ).run();
  db.close();
}

test('2a. old fixtures: Vietnam on TT133 reads tt133, the US Standard chart c-corp', async (t) => {
  for (const [fixture, type] of [
    ['approval-content-v1', 'tt133'],
    ['approval-content-v2', 'tt133'],
    ['approval-content-v3', 'c-corp'],
  ]) {
    const file = path.join(tmp, `${fixture}.books.db`);
    fs.copyFileSync(path.join(FIXTURES, fixture, `${fixture}.books.db`), file);
    const fyo = await openCompanyFyo(file);
    t.equal(await stored(fyo), type, `${fixture}: ${type}`);
    const ctx = (await invokeAgentTool(fyo, 'get_company_context', {}))
      .result as Json;
    t.equal(ctx.organizationType, type, `${fixture}: get_company_context`);
    await fyo.close();
  }
});

// The fixtures' first open above also ran the open-time steps of earlier
// rounds (default accounts, repairs). This one isolates r95's: the same
// file, opened, with only the setting taken away.
test('2b. the migration writes the one setting and nothing else', async (t) => {
  for (const fixture of ['approval-content-v2', 'approval-content-v3']) {
    const file = path.join(tmp, `${fixture}.books.db`);
    // Opened once above (every other open-time step done); then as a file
    // from before r95 again: without the setting.
    forget(file);
    const before = dump(file);
    const fyo = await openCompanyFyo(file);
    await fyo.close();
    const after = dump(file);
    const changed = Object.keys(after).filter((k) => after[k] !== before[k]);
    t.deepEqual(
      changed,
      ['SingleValue'],
      `${fixture}: only SingleValue changes`
    );
    // Misc.openCount counts every open (fyo's own); it isn't the books.
    const rows = (s: string) =>
      (JSON.parse(s) as Record<string, unknown>[])
        .filter((r) => !(r.parent === 'Misc' && r.fieldname === 'openCount'))
        .map((r) => JSON.stringify([r.parent, r.fieldname, r.value]));
    const added = rows(after.SingleValue).filter(
      (r) => !rows(before.SingleValue).includes(r)
    );
    const removed = rows(before.SingleValue).filter(
      (r) => !rows(after.SingleValue).includes(r)
    );
    t.equal(added.length, 1, `${fixture}: one setting added`);
    t.ok(
      added[0]?.includes('"organizationType"'),
      `${fixture}: it is organizationType (${String(added[0])})`
    );
    t.deepEqual(removed, [], `${fixture}: none removed or changed`);
  }
});

test('2c. made before r95: the nonprofit chart reads nonprofit; Vietnam on the Standard chart reads none', async (t) => {
  for (const [input, type] of [
    [
      { country: 'United States', chartOfAccounts: 'us-nonprofit' },
      'nonprofit',
    ],
    [{ country: 'United States' }, 'c-corp'],
    [{ country: 'Vietnam', chartOfAccounts: STANDARD }, null],
    [{ country: 'India' }, null],
  ] as [Record<string, unknown>, string | null][]) {
    const file = path.join(
      tmp,
      `old-${Object.values(input).join('-')}.books.db`
    );
    const fyo = getTestFyo();
    const options = await resolveSetupWizardOptions(fyo, {
      companyName: 'Old Co',
      bankName: 'Old Bank',
      ...input,
    } as NewCompanyOptions);
    await setupInstance(file, options, fyo);
    await fyo.close();
    forget(file);
    const again = await openCompanyFyo(file);
    t.equal(
      await stored(again),
      type,
      `${JSON.stringify(input)}: ${String(type)}`
    );
    await again.close();
  }
});

/* ------------------------------------------------------------------ */
/* 3. A change is an approver action                                   */
/* ------------------------------------------------------------------ */

test('3a. agents cannot change it: the agent token and the agent tool are refused', async (t) => {
  const fyo = await company({ country: 'United States' });
  t.equal(
    (await change(fyo, 'nonprofit', AGENT_TOKEN)).status,
    403,
    'agent token: 403'
  );
  t.equal((await change(fyo, 'nonprofit', '')).status, 401, 'no token: 401');
  let code = '';
  try {
    await invokeAgentTool(fyo, 'update_accounting_settings', {
      idempotencyKey: 'orgtype-agent-1',
      agentId: 'agent',
      reason: 'try',
      organizationType: 'nonprofit',
    });
  } catch (e) {
    code = e instanceof AgentToolError ? e.code : String(e);
  }
  t.equal(
    code,
    'VALIDATION_ERROR',
    'update_accounting_settings refuses organizationType'
  );
  t.equal(await stored(fyo), 'c-corp', 'still c-corp');
  const got = await settings(fyo, undefined);
  t.equal(got.status, 200);
  t.equal(
    got.payload.settings.organizationType,
    'c-corp',
    'GET settings: c-corp'
  );
  t.deepEqual(
    (got.payload.settings.organizationTypes ?? []).map((x: Json) => x.value),
    US_TYPES,
    "GET settings: the country's types"
  );
});

test("3b. nothing recorded yet: the approver changes it, the chart becomes the type's as setup makes it, recorded", async (t) => {
  const fyo = await company({ country: 'United States' });
  const freshNonprofit = await chartState(
    await company({ country: 'United States', organizationType: 'nonprofit' })
  );
  const freshStandard = await chartState(fyo);

  const out = await change(fyo, 'nonprofit');
  t.equal(
    out.status,
    200,
    `changed (${JSON.stringify(out.payload.error ?? '')})`
  );
  t.equal(
    out.payload.settings?.organizationType,
    'nonprofit',
    'settings say nonprofit'
  );
  t.equal(out.payload.changed, true, 'changed: true');
  t.ok(out.payload.actionId, 'an approver action id');
  t.equal(await stored(fyo), 'nonprofit', 'stored');
  t.deepEqual(
    await chartState(fyo),
    freshNonprofit,
    "the chart and its settings: a fresh nonprofit setup's"
  );
  const ctx = (await invokeAgentTool(fyo, 'get_company_context', {}))
    .result as Json;
  t.equal(ctx.reportingPack, 'us-nonprofit', 'reportingPack us-nonprofit');

  const action = (await actions(fyo)).find(
    (a) => a.action === 'set_organization_type'
  );
  t.ok(action, 'recorded as set_organization_type');
  t.equal(action?.approverId, 'Jo Park', 'by the approver');
  t.equal(action?.detail?.from, 'c-corp', 'from c-corp');
  t.equal(action?.detail?.to, 'nonprofit', 'to nonprofit');
  t.deepEqual(
    action?.detail?.chart,
    { from: STANDARD, to: US_NONPROFIT_CHART },
    'the chart it replaced, and with what'
  );
  t.ok(
    Number(action?.detail?.accountsRemoved) > 0 &&
      Number(action?.detail?.accountsAdded) > 0,
    'how many accounts went and came'
  );

  const back = await change(fyo, 'c-corp');
  t.equal(back.status, 200, 'and back to c-corp');
  t.deepEqual(
    await chartState(fyo),
    freshStandard,
    'the Standard chart again, as setup makes it'
  );
  const again = await change(fyo, 'c-corp');
  t.equal(again.payload.changed, false, 'the same type again: changed false');
  t.equal(again.payload.actionId ?? null, null, 'and no action recorded');
});

test('3c. a type without a pack, or of another country, is refused; nothing changes', async (t) => {
  const fyo = await company({ country: 'United States' });
  const before = await chartState(fyo);
  // #100 P1 (core r115): no US type is without a pack any more (the
  // partnership's own rules: agent-tools/tests/testPartners100.spec.ts), so
  // this checks the other country's type only.
  const vn = await change(fyo, 'tt133');
  t.equal(vn.status, 400, 'tt133 for a US company: 400');
  t.equal(await stored(fyo), 'c-corp', 'still c-corp');
  t.deepEqual(await chartState(fyo), before, 'the chart untouched');
  t.equal(
    (await actions(fyo)).filter((a) => a.action === 'set_organization_type')
      .length,
    0,
    'no action recorded'
  );
});

test('3h. #99: c-corp ↔ sole-proprietor keeps the Standard chart, so posted entries never stop it', async (t) => {
  const fyo = await company({ country: 'United States' });
  await journal(fyo, true);
  const before = await chartState(fyo);
  const out = await change(fyo, 'sole-proprietor');
  t.equal(
    out.status,
    200,
    `changed (${JSON.stringify(out.payload.error ?? '')})`
  );
  t.equal(await stored(fyo), 'sole-proprietor', 'stored');
  // Issue 170: the owner's two accounts are added beside Capital Stock,
  // and linked; nothing else in the chart changes.
  const withOwner = {
    ...before,
    accounts: [
      ...before.accounts,
      "Owner's Capital | Equity | Equity | Equity | 0 | ",
      "Owner's Draws | Equity | Equity | Equity | 0 | ",
    ].sort(),
    named: before.named.map((n: string) =>
      n === 'AccountingSettings.ownerCapitalAccount='
        ? "AccountingSettings.ownerCapitalAccount=Owner's Capital"
        : n === 'AccountingSettings.ownerDrawsAccount='
        ? "AccountingSettings.ownerDrawsAccount=Owner's Draws"
        : n
    ),
  };
  t.deepEqual(
    await chartState(fyo),
    withOwner,
    "the chart untouched, but for Owner's Capital and Owner's Draws (issue 170)"
  );
  const action = (await actions(fyo)).find(
    (a) => a.action === 'set_organization_type'
  );
  t.deepEqual(
    [
      action?.detail?.from,
      action?.detail?.to,
      action?.detail?.chart,
      action?.detail?.ownerAccounts,
    ],
    [
      'c-corp',
      'sole-proprietor',
      undefined,
      ["Owner's Capital", "Owner's Draws"],
    ],
    'recorded, with no chart replaced, and the accounts made'
  );
  t.ok(
    /Added for the owner: Owner's Capital, Owner's Draws\./.test(
      out.payload.words ?? JSON.stringify(out.payload)
    ),
    'the answer says what was added'
  );
  const back = await change(fyo, 'c-corp');
  t.equal(back.status, 200, 'and back to c-corp');
  t.deepEqual(
    await chartState(fyo),
    withOwner,
    'the chart still as it was: the owner’s accounts stay'
  );
});

test('3d. refused once there are posted entries, when the chart would change; says why', async (t) => {
  const fyo = await company({ country: 'United States' });
  await journal(fyo, true);
  const before = await chartState(fyo);
  const out = await change(fyo, 'nonprofit');
  t.equal(out.status, 422, `refused: ${out.status}`);
  t.equal(out.payload.code, 'BUSINESS_RULE_VIOLATION');
  t.equal(
    out.payload.details?.reason,
    'POSTED_ENTRIES',
    'reason POSTED_ENTRIES'
  );
  const words = String(out.payload.error);
  t.ok(
    words.includes('posted entries') &&
      words.includes(STANDARD) &&
      words.includes(US_NONPROFIT_CHART) &&
      words.includes('Nothing was changed'),
    `the words say why (${words})`
  );
  t.equal(await stored(fyo), 'c-corp', 'still c-corp');
  t.deepEqual(await chartState(fyo), before, 'the chart untouched');
});

test('3e. refused while anything uses the accounts (a draft, an item), with what', async (t) => {
  const fyo = await company({ country: 'United States' });
  await journal(fyo, false);
  const item = fyo.doc.getNewDoc(ModelNameEnum.Item, {
    name: 'Org Type Widget',
    itemType: 'Product',
    incomeAccount: await leaf(fyo, { rootType: 'Income' }),
    expenseAccount: await leaf(fyo, { rootType: 'Expense' }),
  });
  await item.sync();
  const before = await chartState(fyo);
  const out = await change(fyo, 'nonprofit');
  t.equal(out.status, 422, `refused: ${out.status}`);
  t.equal(
    out.payload.details?.reason,
    'ACCOUNTS_IN_USE',
    'reason ACCOUNTS_IN_USE'
  );
  const words = String(out.payload.error);
  t.ok(
    /Journal Entr/i.test(words) && /Item/.test(words),
    `names what uses them (${words})`
  );
  t.ok(/Nothing was changed/.test(words), 'says nothing changed');
  t.deepEqual(await chartState(fyo), before, 'the chart untouched');
});

test('3f. Vietnam: tt133, tt99 (#110), micro (#116), household (#112) and the cooperative (#113 C1, a preview) have a pack', async (t) => {
  const fyo = await company({ country: 'Vietnam' });
  t.equal(
    (await change(fyo, 'tt133')).payload.changed,
    false,
    'tt133 again: changed false'
  );
  // #113 C1 (core r139): into the cooperative, on the same chart.
  const out = await change(fyo, 'cooperative');
  t.equal(
    out.status,
    200,
    `cooperative: 200 (${JSON.stringify(out.payload.error ?? '')})`
  );
  t.equal(await stored(fyo), 'cooperative', 'now a cooperative');
});

// core-verify r58 S2-1: a Vietnamese company on the Standard chart (type
// none) set to tt133 with nothing recorded gets what a TT133 setup makes:
// the chart, its account settings and Vietnam's VAT templates.
test("3g. Vietnam on the Standard chart → tt133: a fresh TT133 setup's chart, settings and VAT templates", async (t) => {
  const fyo = await company({ country: 'Vietnam', chartOfAccounts: STANDARD });
  t.equal(await stored(fyo), null, 'type none on the Standard chart');
  const freshTT133 = await chartState(await company({ country: 'Vietnam' }));
  t.ok(
    freshTT133.taxes.length > 0,
    `a fresh TT133 setup has VAT templates (${freshTT133.taxes.length})`
  );

  const out = await change(fyo, 'tt133');
  t.equal(
    out.status,
    200,
    `changed (${JSON.stringify(out.payload.error ?? '')})`
  );
  t.equal(await stored(fyo), 'tt133', 'stored tt133');
  const after = await chartState(fyo);
  t.deepEqual(
    after.accounts,
    freshTT133.accounts,
    "the accounts: a fresh TT133 setup's"
  );
  t.deepEqual(
    after.named,
    freshTT133.named,
    "the account settings: a fresh TT133 setup's (round off, write off, exchange accounts)"
  );
  t.deepEqual(
    after.taxes,
    freshTT133.taxes,
    "the VAT templates: a fresh TT133 setup's"
  );
  t.deepEqual(
    after.taxLines,
    freshTT133.taxLines,
    "their lines and accounts: a fresh TT133 setup's"
  );
  t.deepEqual(after, freshTT133, 'all of it');
});

test('cleanup', async (t) => {
  for (const fyo of opened) await fyo.close().catch(() => undefined);
  await closeCore();
  fs.rmSync(tmp, { recursive: true, force: true });
  t.end();
});
