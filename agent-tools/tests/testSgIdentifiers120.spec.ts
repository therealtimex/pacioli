/**
 * #120 SG5 (plan-120; words-120 with Product/UX's edits): a Singapore
 * company's UEN and GST registration number, the owner's to set.
 *
 * - POST /api/approvals/settings `sgIdentifiers`: trimmed and uppercased,
 *   a GST number without its dashes; recorded as the owner's action; the
 *   same again changes nothing; a field left out is kept; null clears it
 *   (an empty string is refused by the input check, as other settings'
 *   strings are).
 * - The check is lenient (plan Q7 (a)): a value that isn't 9 or 10 letters
 *   and digits ending in a letter is saved, with Product/UX's warning, and
 *   GET says it too.
 * - GET answers `sgIdentifiers` for a Singapore company only; another
 *   country's POST is refused in words and nothing changes.
 * - A Singapore company file made before SG5 (made here with SG5's fields
 *   taken out of the regional schemas) opens and reads both as empty; the
 *   owner then sets them.
 * - Printed, the company's tax id is labelled "UEN".
 * All names and figures are made up (rule 9); the identifiers are the
 * examples ACRA and IRAS print (plan S8, S12).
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
import { getTestFyo } from 'tests/helpers';
import { handleApprovalsRequest } from '../approverHttp';
import { taxIdLabel } from '../print/language';
import {
  sgIdentifierLooksRight,
  sgIdentifiers,
  sgIdentifiersAvailable,
  sgIdentifierStored,
} from '../sgIdentifiers';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const APPROVER_TOKEN = 'test-approver-token-sg-identifiers-120';
const auth = { authorization: `Bearer ${APPROVER_TOKEN}` };
const opened: Fyo[] = [];
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-sg120-'));
const envBefore = {
  approver: process.env.PACIOLI_APPROVER_TOKEN,
  agent: process.env.PACIOLI_AGENT_TOOL_TOKEN,
};

const UEN_WARNING =
  "Saved, but this doesn't look like a UEN: one is 9 or 10 letters and digits ending in a letter, such as 201888888A. Check it against the company's ACRA BizFile record.";
const GST_WARNING =
  "Saved, but this doesn't look like a GST registration number: it is usually the company's UEN, or a number such as M21234567K. Check the company's GST registration letter.";

const newCompany = (country: string) =>
  ({
    companyName: `Sample Identifiers ${country} Pte. Ltd. (synthetic)`,
    bankName: 'Synthetic Bank',
    country,
    fiscalYearStart: '2026-01-01',
    fiscalYearEnd: '2026-12-31',
  } as NewCompanyOptions);
const options = (fyo: Fyo, country: string) =>
  resolveSetupWizardOptions(fyo, newCompany(country));

async function company(country: string): Promise<Fyo> {
  const fyo = getTestFyo();
  await setupInstance(':memory:', await options(fyo, country), fyo);
  opened.push(fyo);
  return fyo;
}

const settings = async (fyo: Fyo, method: 'GET' | 'POST', body: Any = {}) =>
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
              reason: 'the company identifiers (synthetic)',
            }
          : {},
      headers: auth,
    },
    { getFyo: () => fyo }
  )) as { status: number; payload: Any };

/** The rows as stored, read past any cache. */
const stored = async (fyo: Fyo) => {
  const rows = (await fyo.db.getSingleValues(
    { fieldname: 'taxId', parent: 'AccountingSettings' },
    { fieldname: 'gstRegistrationNumber', parent: 'AccountingSettings' }
  )) as { fieldname: string; value: unknown }[];
  return Object.fromEntries(rows.map((r) => [r.fieldname, r.value])) as Record<
    string,
    unknown
  >;
};
const actions = async (fyo: Fyo) =>
  (
    (await fyo.db.getAllRaw('ApproverAction', {
      fields: ['name', 'action', 'approverId', 'detail'],
    })) as Any[]
  ).filter((a) => a.action === 'set_sg_identifiers');

let sg: Fyo;

test('setup', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  sg = await company('Singapore');
  t.deepEqual(await stored(sg), {}, 'a new Singapore company: nothing stored');
  t.end();
});

test('the shape: the examples read look right; others do not; what is stored', (t) => {
  for (const v of ['201888888A', '53499999V', 'T18LL7777F', 'M21234567K'])
    t.ok(sgIdentifierLooksRight(v), `${v} looks right`);
  for (const v of [
    '2018888888',
    '201888888A1',
    'ABC',
    '201-888888A',
    '201888888a',
  ])
    t.notOk(sgIdentifierLooksRight(v), `${v} does not`);
  t.deepEqual(
    [
      sgIdentifierStored('uen', ' 201888888a '),
      sgIdentifierStored('uen', '201-888888A'),
      sgIdentifierStored('gstRegistrationNumber', 'm2-1234567-k'),
      sgIdentifierStored('gstRegistrationNumber', '  '),
      sgIdentifierStored('uen', null),
    ],
    ['201888888A', '201-888888A', 'M21234567K', null, null],
    'trimmed and uppercased; dashes dropped from a GST number only; empty is none'
  );
  t.end();
});

test('GET: a new Singapore company has neither, with no warning; another country has no sgIdentifiers', async (t) => {
  const read = await settings(sg, 'GET');
  t.equal(read.status, 200, 'GET 200');
  t.deepEqual(
    read.payload.settings.sgIdentifiers,
    { uen: null, gstRegistrationNumber: null, warnings: [] },
    'both empty'
  );
  const us = await company('United States');
  t.notOk(
    'sgIdentifiers' in (await settings(us, 'GET')).payload.settings,
    'a US company: no sgIdentifiers'
  );
  t.end();
});

test('POST: both saved as stored, recorded as the owner’s action; the same again changes nothing', async (t) => {
  const out = await settings(sg, 'POST', {
    sgIdentifiers: {
      uen: ' 201888888a ',
      gstRegistrationNumber: 'm2-1234567-k',
    },
  });
  t.equal(out.status, 200, 'POST 200');
  const req = out.payload.sgIdentifiersRequest;
  t.deepEqual(
    [req.uen, req.gstRegistrationNumber, req.warnings, req.changed],
    ['201888888A', 'M21234567K', [], true],
    'saved trimmed, uppercased, the GST number without dashes'
  );
  t.equal(
    req.words,
    'Saved: the UEN is 201888888A and the GST registration number is M21234567K.',
    'in words'
  );
  t.deepEqual(
    await stored(sg),
    { taxId: '201888888A', gstRegistrationNumber: 'M21234567K' },
    'stored: the UEN as the company’s taxId'
  );
  t.deepEqual(
    [out.payload.changed, out.payload.actionId, out.payload.actionIds],
    [true, req.actionId, [req.actionId]],
    'top level: changed, actionId and actionIds name the owner’s action'
  );
  const recorded = await actions(sg);
  t.equal(recorded.length, 1, 'one action recorded');
  t.deepEqual(
    [recorded[0].name, recorded[0].approverId, JSON.parse(recorded[0].detail)],
    [
      req.actionId,
      'Owner (synthetic)',
      {
        before: { uen: null, gstRegistrationNumber: null },
        after: { uen: '201888888A', gstRegistrationNumber: 'M21234567K' },
      },
    ],
    'the action: who, and before and after'
  );
  t.deepEqual(
    out.payload.settings.sgIdentifiers,
    { uen: '201888888A', gstRegistrationNumber: 'M21234567K', warnings: [] },
    'the settings answer them'
  );

  const again = await settings(sg, 'POST', {
    sgIdentifiers: { uen: '201888888A', gstRegistrationNumber: 'M2-1234567-K' },
  });
  t.deepEqual(
    [
      again.payload.changed,
      again.payload.actionId,
      again.payload.actionIds,
      again.payload.sgIdentifiersRequest.changed,
      (await actions(sg)).length,
    ],
    [false, null, [], false, 1],
    'the same again (the dashes dropped): nothing changed, no action'
  );
  t.equal(
    again.payload.sgIdentifiersRequest.words,
    'Nothing changed: these are the numbers already saved: the UEN is 201888888A and the GST registration number is M21234567K.',
    'in words'
  );
  t.end();
});

test('a field left out is kept; a malformed value is saved with Product/UX’s warning, and GET says it', async (t) => {
  const out = await settings(sg, 'POST', {
    sgIdentifiers: { gstRegistrationNumber: 'GST-12' },
  });
  const req = out.payload.sgIdentifiersRequest;
  t.deepEqual(
    [out.status, req.uen, req.gstRegistrationNumber],
    [200, '201888888A', 'GST12'],
    'saved (not refused); the UEN kept'
  );
  t.deepEqual(
    req.warnings,
    [
      {
        field: 'gstRegistrationNumber',
        code: 'SG_GST_NUMBER_SHAPE',
        text: GST_WARNING,
      },
    ],
    'the GST number’s warning'
  );
  t.equal(
    req.words,
    `Saved: the UEN is 201888888A and the GST registration number is GST12. ${GST_WARNING}`,
    'the words end with the warning'
  );

  const uen = await settings(sg, 'POST', {
    sgIdentifiers: { uen: '1234', gstRegistrationNumber: 'M21234567K' },
  });
  t.deepEqual(
    uen.payload.sgIdentifiersRequest.warnings.map((w: Any) => [
      w.field,
      w.code,
      w.text,
    ]),
    [['uen', 'SG_UEN_SHAPE', UEN_WARNING]],
    'the UEN’s warning, and none for a good GST number'
  );
  t.deepEqual(
    (await settings(sg, 'GET')).payload.settings.sgIdentifiers.warnings.map(
      (w: Any) => w.code
    ),
    ['SG_UEN_SHAPE'],
    'GET says the stored value’s warning'
  );
  t.end();
});

test('null clears; neither given, or an empty string, is refused, nothing changed', async (t) => {
  const none = await settings(sg, 'POST', { sgIdentifiers: {} });
  t.deepEqual(
    [none.status, none.payload.code],
    [400, 'VALIDATION_ERROR'],
    'neither: refused'
  );
  const empty = await settings(sg, 'POST', {
    sgIdentifiers: { gstRegistrationNumber: '  ' },
  });
  t.deepEqual(
    [empty.status, empty.payload.code, empty.payload.details?.field],
    [400, 'VALIDATION_ERROR', 'sgIdentifiers.gstRegistrationNumber'],
    'an empty string: refused at its field (null clears)'
  );
  const dashes = await settings(sg, 'POST', {
    sgIdentifiers: { gstRegistrationNumber: '---' },
  });
  t.deepEqual(
    [dashes.status, dashes.payload.code, dashes.payload.details?.field],
    [400, 'VALIDATION_ERROR', 'gstRegistrationNumber'],
    'a GST number of dashes only reads as nothing: refused as empty (verifier SG5 S4-2)'
  );
  t.equal((await stored(sg)).taxId, '1234', 'nothing changed');
  t.equal(
    (await stored(sg)).gstRegistrationNumber,
    'M21234567K',
    'the GST number kept'
  );

  const cleared = await settings(sg, 'POST', {
    sgIdentifiers: { uen: null, gstRegistrationNumber: null },
  });
  t.deepEqual(
    [
      cleared.payload.sgIdentifiersRequest.uen,
      cleared.payload.sgIdentifiersRequest.gstRegistrationNumber,
      cleared.payload.sgIdentifiersRequest.warnings,
    ],
    [null, null, []],
    'both cleared, no warning'
  );
  t.deepEqual(await stored(sg), {}, 'their stored rows are gone');
  t.equal(
    cleared.payload.sgIdentifiersRequest.words,
    'Saved: there is no UEN and there is no GST registration number.',
    'an empty one said in words (Product/UX S4)'
  );
  t.deepEqual(
    (await settings(sg, 'GET')).payload.settings.sgIdentifiers,
    { uen: null, gstRegistrationNumber: null, warnings: [] },
    'GET: both empty'
  );
  t.end();
});

test('another country: refused in words, nothing changed', async (t) => {
  const us = await company('United States');
  const out = await settings(us, 'POST', {
    sgIdentifiers: { uen: '201888888A' },
  });
  t.deepEqual(
    [out.status, out.payload.code, out.payload.details?.reason],
    [422, 'BUSINESS_RULE_VIOLATION', 'SG_IDENTIFIERS_NOT_AVAILABLE'],
    'refused'
  );
  t.equal(
    out.payload.error,
    'The UEN and GST registration number are for a company in Singapore; this company is in United States. Nothing was changed.',
    'in words'
  );
  t.notOk((await stored(us)).gstRegistrationNumber, 'nothing stored');
  t.end();
});

test('the country decides, not a field name: a company whose schema has gstRegistrationNumber but whose country code is another gets no Singapore route (core-dev SG5 S4-1)', async (t) => {
  const sg = await company('Singapore');
  t.equal(sgIdentifiersAvailable(sg), true, 'a Singapore company: available');
  // The schema map is frozen, so the field stays and the country code
  // changes, in memory only (nothing is saved).
  const system = sg.singles.SystemSettings as Any;
  system.countryCode = 'in';
  try {
    t.ok(
      sg.schemaMap.AccountingSettings?.fields.some(
        (f) => f.fieldname === 'gstRegistrationNumber'
      ),
      'the field is still in the schema'
    );
    t.equal(
      sgIdentifiersAvailable(sg),
      false,
      'another country code: not available'
    );
    const got = await settings(sg, 'GET');
    t.equal(
      got.payload.settings?.sgIdentifiers,
      undefined,
      'GET: no sgIdentifiers'
    );
    const out = await settings(sg, 'POST', {
      sgIdentifiers: { gstRegistrationNumber: 'M21234567K' },
    });
    t.equal(
      out.payload.details?.reason,
      'SG_IDENTIFIERS_NOT_AVAILABLE',
      'POST: refused'
    );
  } finally {
    system.countryCode = 'sg';
  }
  t.notOk((await stored(sg)).gstRegistrationNumber, 'nothing stored');
  t.end();
});

test('a Singapore company file made before SG5 opens with both empty; the owner then sets them', async (t) => {
  const file = path.join(dir, 'before-sg5.db');
  const sgSchemas = (regionalSchemas as Record<string, unknown>).sg;
  delete (regionalSchemas as Record<string, unknown>).sg;
  try {
    const made = await openCompanyFyo(file, newCompany('Singapore'));
    t.notOk(
      made.schemaMap.AccountingSettings?.fields.some(
        (f) => f.fieldname === 'gstRegistrationNumber'
      ),
      'made without SG5’s fields'
    );
    await made.close();
  } finally {
    (regionalSchemas as Record<string, unknown>).sg = sgSchemas;
  }
  const fyo = await openCompanyFyo(file);
  opened.push(fyo);
  t.deepEqual(
    await sgIdentifiers(fyo),
    { uen: null, gstRegistrationNumber: null, warnings: [] },
    'reopened with SG5: both empty, no warning'
  );
  const out = await settings(fyo, 'POST', {
    sgIdentifiers: { uen: '201888888A', gstRegistrationNumber: '201888888A' },
  });
  t.deepEqual(
    [out.status, out.payload.sgIdentifiersRequest.changed, await stored(fyo)],
    [200, true, { taxId: '201888888A', gstRegistrationNumber: '201888888A' }],
    'the owner sets them (the GST number the UEN, as it often is)'
  );
  t.end();
});

test('printed, the company’s tax id is labelled UEN', (t) => {
  t.deepEqual(
    [
      taxIdLabel('Singapore', 'en'),
      taxIdLabel('sg', 'en'),
      taxIdLabel('Singapore', 'vi'),
      taxIdLabel('Singapore', 'pl'),
    ],
    ['UEN', 'UEN', 'UEN', 'UEN'],
    'UEN in English; the language’s word with UEN in brackets otherwise'
  );
  t.end();
});

test('close', async (t) => {
  for (const fyo of opened) await fyo.close();
  fs.rmSync(dir, { recursive: true, force: true });
  if (envBefore.approver === undefined)
    delete process.env.PACIOLI_APPROVER_TOKEN;
  else process.env.PACIOLI_APPROVER_TOKEN = envBefore.approver;
  if (envBefore.agent !== undefined)
    process.env.PACIOLI_AGENT_TOOL_TOKEN = envBefore.agent;
  t.end();
});
