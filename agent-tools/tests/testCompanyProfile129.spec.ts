/**
 * Task set1 (#129): Settings' Company group, the server half.
 *
 * - **checkTaxCode,** one rule per country for the owner and the agent:
 *   - Vietnam's MST is 10 digits, or 13 for a dependent unit; a household
 *     business may also use a 12-digit personal number;
 *   - the US EIN and India's GSTIN keep their rules;
 *   - Poland's NIP is 10 digits with its check digit;
 *   - refusals name the format.
 * - **GET settings `company`:** name, country, currency, the fiscal year,
 *   the chart, the tax code with its country's label, the contact details,
 *   and the lapse counts.
 * - **The owner** (POST `companyTaxCode`, `companyContact`) and **the agent**
 *   (update_accounting_settings `taxCode`, set_company_contact) change the
 *   same values the same way. The owner's change is an ApproverAction.
 * - **Signed values:** an address change stales every approved, unposted
 *   invoice, and in Vietnam with e-invoicing on, so does a tax code or
 *   email change. The count GET gives before is the number refused at
 *   posting after; a posted invoice keeps its address.
 * - **Singapore** is unchanged: the owner sets the UEN through this route as
 *   well, and the agent's taxCode is refused.
 * - **Poland:** a file made before the NIP field opens with it empty, and the
 *   owner then sets it.
 *
 * Synthetic names and numbers only (rule 9). The NIP 1234563218 is
 * constructed to pass the check digit.
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import test from 'tape';
import type { Fyo } from 'fyo';
import regionalSchemas from 'schemas/regional';
import {
  NewCompanyOptions,
  openCompanyFyo,
  resolveSetupWizardOptions,
} from 'server/core';
import setupInstance from 'setup/setupInstance';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { getAccountByCode } from 'models/baseModels/Account/accountCode';
import { companyToday } from 'models/companyTimeZone';
import { handleApprovalsRequest } from '../approverHttp';
import {
  checkTaxCode,
  companyChangeLapses,
  nipCheckDigitOk,
} from '../companyProfile';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { accountName, setupVnTestFyo } from './vnFixture';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const APPROVER_TOKEN = 'test-approver-token-company-profile-129';
const auth = { authorization: `Bearer ${APPROVER_TOKEN}` };
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026 });
const opened: Fyo[] = [];
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-set1-'));

const who = { agentId: 'set1-agent', reason: 'synthetic company details' };
let seq = 0;
const run = async (
  f: Fyo,
  tool: string,
  input: Record<string, unknown>
): Promise<Any> =>
  (
    await invokeAgentTool(f, tool, {
      idempotencyKey: `set1-${tool}-${++seq}`,
      ...who,
      ...input,
    })
  ).result;
async function refusal(p: Promise<unknown>): Promise<Any> {
  try {
    await p;
  } catch (e) {
    return e;
  }
  return null;
}
const codeOf = (f: () => unknown) => {
  try {
    f();
  } catch (e) {
    return [(e as Any).code, (e as Any).details?.reason, (e as Any).message];
  }
  return null;
};

const settings = async (f: Fyo, method: 'GET' | 'POST', body: Any = {}) =>
  (await handleApprovalsRequest(
    {
      method,
      action: 'settings',
      query: {},
      body:
        method === 'POST'
          ? {
              ...body,
              approverId: 'Owner (synthetic)',
              approverKind: 'human',
              reason: 'the company details (synthetic)',
            }
          : {},
      headers: auth,
    },
    { getFyo: () => f }
  )) as { status: number; payload: Any };

async function decide(id: string) {
  const out = await handleApprovalsRequest(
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
      headers: auth,
    },
    { getFyo: () => fyo }
  );
  if (out.status !== 200) throw new Error(JSON.stringify(out.payload));
}

const SI = 'SalesInvoice';
const PARTY = 'Công ty Mẫu Khách Set1';
const ITEM = 'Dịch vụ mẫu Set1';
async function draft(date: string): Promise<string> {
  const d = await run(fyo, 'create_draft_sales_invoice', {
    party: PARTY,
    date,
    items: [{ item: ITEM, quantity: 1, rate: '1000000', tax: 'VAT-10-OUT' }],
  });
  return d.name as string;
}
async function approve(name: string) {
  const req = await run(fyo, 'request_approval', { schemaName: SI, name });
  await decide(req.approval.id);
}
const submit = (name: string) =>
  run(fyo, 'submit_document', { schemaName: SI, name });
const submitted = async (name: string) =>
  Number(await fyo.getValue(SI, name, 'submitted'));
const actions = async (f: Fyo, action: string) =>
  (
    (await f.db.getAllRaw('ApproverAction', {
      fields: ['name', 'action', 'detail'],
    })) as Any[]
  ).filter((a) => a.action === action);

const ADDRESS = {
  addressLine1: 'Số 1 Đường Mẫu',
  city: 'Phường Mẫu',
  state: 'Hà Nội',
  postalCode: '100000',
  country: 'Vietnam',
};

const newCompany = (country: string) =>
  ({
    companyName: `Sample Set1 ${country} (synthetic)`,
    bankName: 'Synthetic Bank',
    country,
    fiscalYearStart: '2026-01-01',
    fiscalYearEnd: '2026-12-31',
  } as NewCompanyOptions);
async function company(
  country: string,
  organizationType?: string
): Promise<Fyo> {
  const f = getTestFyo();
  await setupInstance(
    ':memory:',
    await resolveSetupWizardOptions(f, {
      ...newCompany(country),
      ...(organizationType ? { organizationType } : {}),
    } as NewCompanyOptions),
    f
  );
  opened.push(f);
  return f;
}

test('setup', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  await run(fyo, 'create_party', { name: PARTY, role: 'Customer' });
  const p = await fyo.doc.getDoc('Party', PARTY, { skipDocumentCache: true });
  await p.setAndSync({
    defaultAccount: (await getAccountByCode(fyo, '131'))!.name,
  } as never);
  await run(fyo, 'create_item', {
    name: ITEM,
    for: 'Sales',
    itemType: 'Service',
    incomeAccount: accountName('5113-05'),
    expenseAccount: accountName('64227'),
    tax: null,
    rate: '1000000',
  });
  t.pass('ready');
});

test('checkTaxCode: Vietnam', (t) => {
  t.equal(
    checkTaxCode('vn', ' 0101234567 '),
    '0101234567',
    '10 digits, trimmed'
  );
  t.equal(
    checkTaxCode('vn', '0101234567-001'),
    '0101234567-001',
    'a dependent unit'
  );
  t.equal(
    checkTaxCode('vn', '0101234567001'),
    '0101234567-001',
    'without the hyphen: stored with it'
  );
  t.equal(checkTaxCode('vn', '0101 234 567'), '0101234567', 'spaces dropped');
  for (const bad of [
    '010123456',
    '01012345678',
    '0101234567-000',
    '0101234567-01',
    'O101234567',
    '',
  ])
    t.deepEqual(
      codeOf(() => checkTaxCode('vn', bad))?.slice(0, 2),
      ['VALIDATION_ERROR', 'TAX_CODE_VN_SHAPE'],
      `"${bad}" refused`
    );
  t.deepEqual(
    codeOf(() => checkTaxCode('vn', '001234567890'))?.slice(0, 2),
    ['VALIDATION_ERROR', 'TAX_CODE_VN_SHAPE'],
    '12 digits: refused for a company that is not a household business'
  );
  t.equal(
    checkTaxCode('vn', '001234567890', { household: true }),
    '001234567890',
    '12 digits: a household business (a personal identification number)'
  );
  t.deepEqual(
    codeOf(() => checkTaxCode('vn', '00123456789', { household: true }))?.slice(
      0,
      2
    ),
    ['VALIDATION_ERROR', 'TAX_CODE_VN_HOUSEHOLD_SHAPE'],
    "a household's refusal names the 12 digits too"
  );
  t.match(
    String(codeOf(() => checkTaxCode('vn', '123'))?.[2]),
    /10 digits, or 13 for a dependent unit, such as 0101234567 or 0101234567-001\. Nothing was changed\./,
    'the words name the format'
  );
  t.end();
});

test('checkTaxCode: the US, India, Poland, others', (t) => {
  t.equal(
    checkTaxCode('us', '123456789'),
    '12-3456789',
    'EIN: stored with the hyphen'
  );
  t.deepEqual(
    codeOf(() => checkTaxCode('us', '12-345678', { field: 'ein' })),
    [
      'VALIDATION_ERROR',
      'TAX_CODE_EIN_SHAPE',
      'ein: an EIN is 9 digits, e.g. "12-3456789" (the hyphen is optional)',
    ],
    "EIN: #91's words, on the field asked"
  );
  t.equal(
    checkTaxCode('in', '27aapfu0939f1zv'),
    '27AAPFU0939F1ZV',
    'GSTIN: upper case'
  );
  t.equal(
    codeOf(() => checkTaxCode('in', '27AAPFU0939F1ZX'))?.[1],
    'TAX_CODE_GSTIN_SHAPE',
    'GSTIN: a wrong check character refused'
  );
  t.ok(
    nipCheckDigitOk('1234563218'),
    'NIP: 6·1+5·2+7·3+2·4+3·5+4·6+5·3+6·2+7·1 = 118, mod 11 = 8'
  );
  t.notOk(nipCheckDigitOk('1234563219'), 'NIP: another last digit fails');
  for (const last of '0123456789')
    t.notOk(
      nipCheckDigitOk(`020000000${last}`),
      `NIP: a sum of 10 mod 11 (5·2) checks no last digit (${last})`
    );
  t.equal(
    checkTaxCode('pl', '123-456-32-18'),
    '1234563218',
    'NIP: hyphens dropped'
  );
  t.equal(
    checkTaxCode('pl', '123 456 32 18'),
    '1234563218',
    'NIP: spaces dropped'
  );
  t.deepEqual(
    codeOf(() => checkTaxCode('pl', '1234563219'))?.slice(0, 2),
    ['VALIDATION_ERROR', 'TAX_CODE_NIP_CHECK'],
    'NIP: a wrong check digit refused'
  );
  t.deepEqual(
    codeOf(() => checkTaxCode('pl', '12345632'))?.slice(0, 2),
    ['VALIDATION_ERROR', 'TAX_CODE_NIP_SHAPE'],
    'NIP: not 10 digits refused'
  );
  t.equal(
    checkTaxCode('ch', ' CHE-123.456.789 '),
    'CHE-123.456.789',
    'another country: trimmed, no check'
  );
  t.end();
});

test('GET company: what the company is', async (t) => {
  const out = await settings(fyo, 'GET');
  const c = out.payload.settings.company;
  t.equal(out.status, 200);
  t.equal(c.countryCode, 'vn', 'Vietnam');
  t.equal(c.currency, 'VND', 'the currency');
  // Task ck1 (Refs #152): the year of the company's today, the day the
  // tool reads (companyProfile.ts), not a fixed 2026: from 2027 that is
  // another year.
  const y = (await companyToday(fyo)).slice(0, 4);
  t.deepEqual(
    c.fiscalYear,
    { start: `${y}-01-01`, end: `${y}-12-31` },
    'the fiscal year today is in'
  );
  t.deepEqual(
    [c.taxCode.label, c.taxCode.value, c.taxCode.household],
    ['MST', null, false],
    'the tax code, labelled MST, not yet set'
  );
  t.deepEqual(
    c.lapses,
    { address: 0, taxCode: 0, email: 0, name: 0 },
    'nothing approved yet'
  );
  t.ok(typeof c.name === 'string' && c.name, 'the name');
  t.end();
});

test('the owner sets the MST: stored, recorded; the same again changes nothing; a bad one refused', async (t) => {
  const out = await settings(fyo, 'POST', {
    companyTaxCode: { value: '0109999999' },
  });
  t.equal(out.status, 200);
  t.deepEqual(
    [
      out.payload.companyTaxCodeRequest.changed,
      out.payload.settings.company.taxCode.value,
    ],
    [true, '0109999999'],
    'saved'
  );
  const recs = await actions(fyo, 'set_company_tax_code');
  t.equal(recs.length, 1, "the owner's action");
  t.deepEqual(
    JSON.parse(recs[0].detail),
    { field: 'taxId', label: 'MST', before: null, after: '0109999999' },
    'before and after'
  );
  const again = await settings(fyo, 'POST', {
    companyTaxCode: { value: '0109999999' },
  });
  t.equal(
    again.payload.companyTaxCodeRequest.changed,
    false,
    'the same again: nothing'
  );
  t.equal(
    (await actions(fyo, 'set_company_tax_code')).length,
    1,
    'no second record'
  );
  const bad = await settings(fyo, 'POST', {
    companyTaxCode: { value: '010999999' },
  });
  t.deepEqual(
    [bad.status, bad.payload.code, bad.payload.details?.reason],
    [400, 'VALIDATION_ERROR', 'TAX_CODE_VN_SHAPE'],
    'refused with the format'
  );
  t.equal(
    (await settings(fyo, 'GET')).payload.settings.company.taxCode.value,
    '0109999999',
    'nothing changed'
  );
  t.end();
});

test('the agent sets the MST with the same rule (update_accounting_settings taxCode)', async (t) => {
  const bad = await refusal(
    run(fyo, 'update_accounting_settings', { taxCode: '0101234567-000' })
  );
  t.deepEqual(
    [bad?.code, bad?.details?.reason],
    ['VALIDATION_ERROR', 'TAX_CODE_VN_SHAPE'],
    'the same refusal'
  );
  const out = await run(fyo, 'update_accounting_settings', {
    taxCode: '0109999999001',
  });
  t.deepEqual(
    [out.before.taxCode, out.after.taxCode],
    ['0109999999', '0109999999-001'],
    'stored as the owner would store it'
  );
  const both = await refusal(
    run(fyo, 'update_accounting_settings', {
      taxCode: '0109999999',
      ein: '12-3456789',
    })
  );
  t.equal(both?.details?.field, 'taxCode', 'taxCode with ein: refused');
  await run(fyo, 'update_accounting_settings', { taxCode: '0109999999' });
  t.end();
});

let a1 = '';
test('the address is signed: the count before Save is what goes stale', async (t) => {
  await run(fyo, 'set_company_contact', {
    address: ADDRESS,
    email: 'ketoan@example.vn',
  });
  a1 = await draft('2026-04-03');
  await approve(a1);
  const posted = await draft('2026-04-04');
  await approve(posted);
  await submit(posted);
  const snapshotOf = async (n: string) =>
    (
      (await fyo.db.getAllRaw(SI, {
        fields: ['companyAddressSnapshot'],
        filters: { name: n },
      })) as Any[]
    )[0].companyAddressSnapshot;
  const postedSnapshot = await snapshotOf(posted);
  const before = (await settings(fyo, 'GET')).payload.settings.company.lapses;
  t.deepEqual(
    before,
    { address: 1, taxCode: 0, email: 0, name: 0 },
    'one approved, unposted invoice; e-invoicing off'
  );
  const out = await settings(fyo, 'POST', {
    companyContact: { address: { ...ADDRESS, addressLine1: 'Số 2 Đường Mẫu' } },
  });
  t.deepEqual(
    [
      out.payload.companyContactRequest.changed,
      out.payload.companyContactRequest.lapsed,
    ],
    [true, 1],
    'saved; 1 lapsed'
  );
  t.match(
    out.payload.companyContactRequest.words,
    /1 approved invoice now needs approval again\./,
    'said in words'
  );
  const ownerActs = await actions(fyo, 'set_company_contact');
  t.equal(ownerActs.length, 1, "the owner's action");
  const detail = JSON.parse(ownerActs[0].detail);
  t.deepEqual(
    [
      String(detail.before.address).includes('Số 1 Đường Mẫu'),
      String(detail.after.address).includes('Số 2 Đường Mẫu'),
      detail.after.email,
    ],
    [true, true, 'ketoan@example.vn'],
    'recorded from → to: the old address before, the new one after'
  );
  const e = await refusal(submit(a1));
  t.equal(e?.code, 'APPROVAL_STALE', `refused at posting: ${e?.message}`);
  t.equal(await submitted(a1), 0, 'not posted');
  t.equal(
    await snapshotOf(posted),
    postedSnapshot,
    'the posted invoice keeps the address it was posted with'
  );
  t.deepEqual(
    (await settings(fyo, 'GET')).payload.settings.company.lapses.address,
    0,
    'none left to lapse'
  );
  t.end();
});

test("the agent's address change stales the same way", async (t) => {
  await approve(a1);
  t.equal(
    (await companyChangeLapses(fyo)).address,
    1,
    'approved again: 1 to lapse'
  );
  await run(fyo, 'set_company_contact', {
    address: { ...ADDRESS, addressLine1: 'Số 3 Đường Mẫu' },
  });
  const e = await refusal(submit(a1));
  t.equal(e?.code, 'APPROVAL_STALE', 'refused at posting');
  const same = await settings(fyo, 'POST', {
    companyContact: { address: { ...ADDRESS, addressLine1: 'Số 3 Đường Mẫu' } },
  });
  t.deepEqual(
    [
      same.payload.companyContactRequest.changed,
      same.payload.companyContactRequest.lapsed,
    ],
    [false, 0],
    'the owner giving the same address: nothing changes, nothing lapses'
  );
  const bad = await settings(fyo, 'POST', {
    companyContact: { email: 'not-an-email' },
  });
  t.equal(
    bad.payload.code,
    'VALIDATION_ERROR',
    "a bad email refused, as the agent's is"
  );
  await approve(a1);
  await submit(a1);
  t.equal(await submitted(a1), 1, 'approved again: posted');
  t.end();
});

test('Vietnam with e-invoicing on: the tax code and email are signed too', async (t) => {
  const s = await fyo.doc.getDoc('AccountingSettings', 'AccountingSettings', {
    skipDocumentCache: true,
  });
  await s.setAndSync({
    einvoiceProvider: 'fake',
    einvoiceTemplate: '1',
    einvoiceSeries: 'C26TAA',
    einvoiceFrom: '2026-04-01',
  } as never);
  const d = await draft('2026-04-05');
  await approve(d);
  const lapses = (await settings(fyo, 'GET')).payload.settings.company.lapses;
  t.deepEqual(
    lapses,
    { address: 1, taxCode: 1, email: 1, name: 0 },
    'the e-invoice block signs the tax code and email; the seller name is the print name here, so a rename stales nothing'
  );
  const ps = await fyo.doc.getDoc('PrintSettings', 'PrintSettings', {
    skipDocumentCache: true,
  });
  const printName = ps.companyName;
  await ps.setAndSync({ companyName: null } as never);
  await fyo.db.delete('PrintSettings', 'companyName');
  t.equal(
    (await companyChangeLapses(fyo)).name,
    1,
    'no print name: the block reads the company name (the same words here), so a rename would stale it'
  );
  await ps.setAndSync({ companyName: printName } as never);
  await approve(d);
  const out = await settings(fyo, 'POST', {
    companyTaxCode: { value: '0108888888' },
  });
  t.equal(
    out.payload.companyTaxCodeRequest.lapsed,
    1,
    'the MST change: 1 lapsed'
  );
  t.equal(
    (await refusal(submit(d)))?.code,
    'APPROVAL_STALE',
    'refused at posting'
  );
  await approve(d);
  const mail = await settings(fyo, 'POST', {
    companyContact: { email: 'ketoan2@example.vn' },
  });
  t.deepEqual(
    [
      mail.payload.companyContactRequest.changedFields,
      mail.payload.companyContactRequest.lapsed,
    ],
    [['email'], 1],
    'the email change: 1 lapsed'
  );
  t.equal(
    (await refusal(submit(d)))?.code,
    'APPROVAL_STALE',
    'refused at posting'
  );
  const phone = await settings(fyo, 'POST', {
    companyContact: { phone: '+84 24 0000 0000' },
  });
  t.equal(
    phone.payload.companyContactRequest.lapsed,
    0,
    'the phone is signed by nothing'
  );
  t.end();
});

test('Singapore: the owner sets the UEN here too; the agent’s taxCode is refused', async (t) => {
  const sg = await company('Singapore');
  const c = (await settings(sg, 'GET')).payload.settings.company;
  t.deepEqual(
    [c.taxCode.label, c.taxCode.value, c.taxCode.gstRegistrationNumber],
    ['UEN', null, null],
    'the UEN and GST registration number'
  );
  const out = await settings(sg, 'POST', {
    companyTaxCode: {
      value: '201888888a',
      gstRegistrationNumber: 'M2-1234567-K',
    },
  });
  t.deepEqual(
    [
      out.payload.companyTaxCodeRequest.changed,
      out.payload.settings.company.taxCode.value,
      out.payload.settings.company.taxCode.gstRegistrationNumber,
      (await actions(sg, 'set_sg_identifiers')).length,
    ],
    [true, '201888888A', 'M21234567K', 1],
    "SG5's rule and record, unchanged"
  );
  const e = await refusal(
    run(sg, 'update_accounting_settings', { taxCode: '201999999B' })
  );
  t.deepEqual(
    [e?.code, e?.details?.reason],
    ['BUSINESS_RULE_VIOLATION', 'TAX_CODE_SG_OWNER_ONLY'],
    "refused: the owner's, in Settings"
  );
  t.end();
});

test('the US: taxCode is the EIN', async (t) => {
  const us = await company('United States');
  t.equal(
    (await settings(us, 'GET')).payload.settings.company.taxCode.label,
    'EIN',
    'labelled EIN'
  );
  const out = await run(us, 'update_accounting_settings', {
    taxCode: '123456789',
  });
  t.deepEqual(
    [out.after.taxCode, out.after.ein],
    ['12-3456789', '12-3456789'],
    'the same value as ein'
  );
  const owner = await settings(us, 'POST', {
    companyTaxCode: { value: '1234' },
  });
  t.equal(
    owner.payload.details?.reason,
    'TAX_CODE_EIN_SHAPE',
    "the owner's refusal, the same rule"
  );
  t.end();
});

test('Poland: a file made before the NIP field opens with it empty; the owner then sets it', async (t) => {
  const file = path.join(dir, 'before-129.db');
  const plSchemas = (regionalSchemas as Record<string, unknown>).pl;
  delete (regionalSchemas as Record<string, unknown>).pl;
  try {
    const made = await openCompanyFyo(file, newCompany('Poland'));
    t.notOk(
      made.schemaMap.AccountingSettings?.fields.some(
        (f) => f.fieldname === 'taxId'
      ),
      'made without the field'
    );
    await made.close();
  } finally {
    (regionalSchemas as Record<string, unknown>).pl = plSchemas;
  }
  const pl = await openCompanyFyo(file);
  opened.push(pl);
  const c = (await settings(pl, 'GET')).payload.settings.company;
  t.deepEqual(
    [c.taxCode.label, c.taxCode.value],
    ['NIP', null],
    'reopened: NIP, empty'
  );
  const bad = await settings(pl, 'POST', {
    companyTaxCode: { value: '1234563219' },
  });
  t.equal(
    bad.payload.details?.reason,
    'TAX_CODE_NIP_CHECK',
    'a wrong check digit refused'
  );
  const out = await settings(pl, 'POST', {
    companyTaxCode: { value: '123-456-32-18' },
  });
  t.equal(
    out.payload.settings.company.taxCode.value,
    '1234563218',
    'saved as 10 digits'
  );
  const agent = await run(pl, 'update_accounting_settings', { taxCode: null });
  t.deepEqual(
    [agent.before.taxCode, agent.after.taxCode],
    ['1234563218', null],
    'the agent clears it'
  );
  // verifier v3 follow-up 1 (M5): the owner's clear, not only the agent's.
  await settings(pl, 'POST', { companyTaxCode: { value: '1234563218' } });
  const cleared = await settings(pl, 'POST', {
    companyTaxCode: { value: null },
  });
  t.deepEqual(
    [
      cleared.payload.companyTaxCodeRequest.changed,
      cleared.payload.settings.company.taxCode.value,
    ],
    [true, null],
    'the owner clears it'
  );
  t.end();
});

// verifier v3 follow-up 1 (M3): the agent's taxCode keeps the household rule.
test('a Vietnamese household business: the agent sets a 12-digit MST, a company may not', async (t) => {
  const hh = await company('Vietnam', 'household');
  t.equal(
    (await settings(hh, 'GET')).payload.settings.company.taxCode.household,
    true,
    'a household business'
  );
  const out = await run(hh, 'update_accounting_settings', {
    taxCode: '001234567890',
  });
  t.equal(out.after.taxCode, '001234567890', 'the agent sets 12 digits');
  const co = await company('Vietnam');
  const bad = await refusal(
    run(co, 'update_accounting_settings', { taxCode: '001234567890' })
  );
  t.deepEqual(
    [bad?.code, bad?.details?.reason],
    ['VALIDATION_ERROR', 'TAX_CODE_VN_SHAPE'],
    'a company: 12 digits refused'
  );
  t.end();
});

test('cleanup', async (t) => {
  for (const f of opened) await f.close();
  fs.rmSync(dir, { recursive: true, force: true });
  delete process.env.PACIOLI_APPROVER_TOKEN;
  await closeTestFyo(fyo, __filename);
  t.end();
});
