/**
 * #114 (agent r205): the e-invoice template and series.
 *
 * - set_einvoice_settings (the agent): core's save check decides, in its
 *   words and codes; nothing saved on a refusal; audited once; the same
 *   pair again changes nothing; a field left out is kept; refused while
 *   e-invoicing is on (the owner's then); refused outside Vietnam.
 * - POST /api/approvals/settings `einvoice` (the owner): the same check,
 *   any time; GET answers the pair. The route is owner-only already
 *   (testCredentials95 pins a named approver's OWNER_ONLY).
 * All names and figures are made up (rule 9).
 */
import test from 'tape';
import type { Fyo } from 'fyo';
import { resolveSetupWizardOptions, NewCompanyOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import { getTestFyo } from 'tests/helpers';
import { companyToday } from 'models/companyTimeZone';
import { handleApprovalsRequest } from '../approverHttp';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const APPROVER_TOKEN = 'test-approver-token-einvoice-settings-114';
const auth = { authorization: `Bearer ${APPROVER_TOKEN}` };
const opened: Fyo[] = [];
let seq = 0;

async function company(country: string): Promise<Fyo> {
  const fyo = getTestFyo();
  const options = await resolveSetupWizardOptions(fyo, {
    companyName: `E-invoice Settings ${country} (synthetic)`,
    bankName: 'Synthetic Bank',
    country,
    fiscalYearStart: '2026-01-01',
    fiscalYearEnd: '2026-12-31',
  } as NewCompanyOptions);
  await setupInstance(':memory:', options, fyo);
  opened.push(fyo);
  return fyo;
}

const set = async (
  fyo: Fyo,
  input: Record<string, unknown>,
  key = `einv-114-${++seq}`
) =>
  (
    await invokeAgentTool(fyo, 'set_einvoice_settings', {
      idempotencyKey: key,
      agentId: 'einvoice-agent',
      reason: 'issue 114 test',
      ...input,
    })
  ).result as Any;
async function fails(fyo: Fyo, input: Record<string, unknown>) {
  try {
    await set(fyo, input);
  } catch (err) {
    if (err instanceof AgentToolError) return err as Any;
    throw err;
  }
  throw new Error('set_einvoice_settings unexpectedly succeeded');
}
const stored = async (fyo: Fyo) => {
  const rows = (await fyo.db.getSingleValues(
    { fieldname: 'einvoiceTemplate', parent: 'AccountingSettings' },
    { fieldname: 'einvoiceSeries', parent: 'AccountingSettings' }
  )) as { fieldname: string; value: unknown }[];
  const v = (f: string) =>
    (rows.find((r) => r.fieldname === f)?.value as string) || null;
  return [v('einvoiceTemplate'), v('einvoiceSeries')];
};
const audits = async (fyo: Fyo) =>
  (
    (await fyo.db.getAllRaw('AuditRecord', {
      fields: ['name', 'note'],
      filters: { kind: 'SettingChanged' },
    })) as Any[]
  ).filter((r) => String(r.note).startsWith('set_einvoice_settings'));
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
              reason: 'e-invoice symbol (synthetic)',
            }
          : {},
      headers: auth,
    },
    { getFyo: () => fyo }
  )) as { status: number; payload: Any };
async function turnOn(fyo: Fyo) {
  const doc = await fyo.doc.getDoc('AccountingSettings', 'AccountingSettings', {
    skipDocumentCache: true,
  });
  await doc.setAndSync({
    einvoiceProvider: 'fake',
    einvoiceFrom: '2026-04-01',
  } as never);
}

// core r113b: the symbol an invoice dated the company's today prints.
const todaySymbol = async (
  f: Fyo,
  template: string,
  rest: string,
  later = 0
) => {
  const y = Number((await companyToday(f)).slice(0, 4)) + later;
  return `${template}C${String(y % 100).padStart(2, '0')}${rest}`;
};
const onCTBB = async (f: Fyo) => ({
  template: '1',
  series: 'CTBB',
  symbol: await todaySymbol(f, '1', 'TBB'),
  symbolYear: Number((await companyToday(f)).slice(0, 4)),
  // core r113c: next year's symbol only in the company's December.
  symbolNext:
    (await companyToday(f)).slice(5, 7) === '12'
      ? await todaySymbol(f, '1', 'TBB', 1)
      : null,
  seriesRead: 'CTBB',
  symbolIssues: [],
  einvoicing: 'on',
  seriesNote: null,
});

let vn: Fyo;

test('setup', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  vn = await company('Vietnam');
  t.deepEqual(await stored(vn), [null, null], 'no template or series yet');
  // A first good pair, so each refusal below is checked against it.
  await set(vn, { template: '1', series: 'C26TAA' });
  t.end();
});

test('the agent, e-invoicing off: a good pair saved, audited once; the same again changes nothing; a field left out is kept', async (t) => {
  const v2 = await company('Vietnam');
  const first = await set(
    v2,
    { template: '1', series: 'C26TAA' },
    'einv-114-one'
  );
  t.deepEqual(
    [
      first.changed,
      first.template,
      first.series,
      first.symbol,
      first.einvoicing,
    ],
    // core r113: stored without its year. r113b: the symbol for the
    // company's today.
    [true, '1', 'CTAA', await todaySymbol(v2, '1', 'TAA'), 'off'],
    'saved; the printed symbol; e-invoicing off'
  );
  t.ok(/E-invoicing is off/.test(first.words), 'the words say it is off');
  // agent r208 (verifier r158 S4-2): the agent's write records no owner's
  // action, so its actionId is null while its audit row is set.
  t.deepEqual(
    [first.actionId, typeof first.auditRecord],
    [null, 'string'],
    'the agent’s write: actionId null, auditRecord its SettingChanged'
  );
  t.equal((await audits(v2)).length, 1, 'one SettingChanged');
  const replay = await set(
    v2,
    { template: '1', series: 'C26TAA' },
    'einv-114-one'
  );
  t.deepEqual(replay, first, 'the same key again: the same answer');
  const same = await set(v2, { template: '1', series: 'C26TAA' });
  t.deepEqual(
    [same.changed, same.auditRecord, (await audits(v2)).length],
    [false, null, 1],
    'the same pair, another key: nothing changed, no second audit row'
  );
  const seriesOnly = await set(v2, { series: 'C26TBB' });
  t.deepEqual(
    [seriesOnly.template, seriesOnly.series, await stored(v2)],
    // core r113: stored without its year.
    ['1', 'CTBB', ['1', 'CTBB']],
    'only series given: the template is kept'
  );
  const none = await fails(v2, {});
  t.deepEqual(
    [none.code, none.details?.issues?.[0]?.field],
    ['VALIDATION_ERROR', 'template'],
    'neither given: refused'
  );
  t.end();
});

test("the agent, e-invoicing off: core's refusals, in its words; nothing saved", async (t) => {
  const before = await audits(vn);
  const cases: [Record<string, unknown>, string, string, RegExp][] = [
    [
      { template: '0' },
      'EINVOICE_TEMPLATE_INVALID',
      'template',
      /one digit from 1 to 9/,
    ],
    [
      { series: 'C26TA' },
      'EINVOICE_SERIES_LENGTH',
      'series',
      /four characters without the year/,
    ],
    [
      { template: '2', series: '1C26TAA' },
      'EINVOICE_TEMPLATE_DIGIT',
      'template',
      /starts with 1 but the template is 2/,
    ],
  ];
  for (const [input, reason, field, words] of cases) {
    const e = await fails(vn, input);
    t.deepEqual(
      [e.code, e.details?.reason, e.details?.field],
      ['VALIDATION_ERROR', reason, field],
      `${JSON.stringify(input)}: ${reason} on ${field}`
    );
    t.ok(words.test(String(e.message)), `in core's words: ${e.message}`);
  }
  t.deepEqual(await stored(vn), ['1', 'CTAA'], 'nothing saved by any');
  t.equal((await audits(vn)).length, before.length, 'no audit row for any');
  t.end();
});

test('e-invoicing on: the agent is refused in words; the owner changes it, through the same check', async (t) => {
  await turnOn(vn);
  const agent = await fails(vn, { series: 'C26TBB' });
  t.deepEqual(
    [agent.code, agent.details?.reason, agent.details?.field],
    ['BUSINESS_RULE_VIOLATION', 'EINVOICE_ON_OWNER_ONLY', 'series'],
    'the agent, while on: refused'
  );
  t.ok(
    /only the owner changes the template and series, in Settings/.test(
      String(agent.message)
    ),
    `in words: ${agent.message}`
  );
  t.deepEqual(await stored(vn), ['1', 'CTAA'], 'nothing saved');

  const cleared = await settings(vn, 'POST', { einvoice: { template: null } });
  t.deepEqual(
    [
      cleared.status,
      cleared.payload.error?.code ?? cleared.payload.code,
      await stored(vn),
    ],
    [400, 'VALIDATION_ERROR', ['1', 'CTAA']],
    "the owner clearing the template while on: core's TEMPLATE_MISSING, nothing saved"
  );
  t.equal(
    (cleared.payload.error?.details ?? cleared.payload.details)?.reason,
    'EINVOICE_TEMPLATE_MISSING',
    'its reason'
  );
  const owner = await settings(vn, 'POST', { einvoice: { series: 'C26TBB' } });
  t.deepEqual(
    [
      owner.status,
      owner.payload.einvoiceRequest?.changed,
      owner.payload.settings?.einvoice,
      await stored(vn),
    ],
    [
      200,
      true,
      // core r113: stored yearless; no symbol until an invoice's date.
      await onCTBB(vn),
      ['1', 'CTBB'],
    ],
    'the owner, while on: saved, and the settings answer it'
  );
  // agent r208 (verifier r154 S4-1): an einvoice-only POST answers its
  // action, top level, as the other keys do.
  t.deepEqual(
    [
      owner.payload.changed,
      typeof owner.payload.actionId,
      owner.payload.actionId,
      owner.payload.actionIds,
    ],
    [
      true,
      'string',
      owner.payload.einvoiceRequest?.auditRecord,
      [owner.payload.einvoiceRequest?.auditRecord],
    ],
    'top level: changed, actionId and actionIds name the owner’s action'
  );
  const again = await settings(vn, 'POST', { einvoice: { series: 'CTBB' } });
  t.deepEqual(
    [
      again.payload.changed,
      again.payload.actionId,
      again.payload.actionIds,
      again.payload.einvoiceRequest?.actionId,
    ],
    [false, null, [], null],
    'the same pair again: nothing changed, no action'
  );
  const actions = (await vn.db.getAllRaw('ApproverAction', {
    fields: ['action', 'approverId'],
  })) as Any[];
  t.ok(
    actions.some(
      (a) =>
        a.action === 'set_einvoice_settings' &&
        a.approverId === 'Owner (synthetic)'
    ),
    "recorded as the owner's action"
  );
  const read = await settings(vn, 'GET');
  t.deepEqual(
    read.payload.settings?.einvoice,
    // core r113: stored yearless; no symbol until an invoice's date.
    await onCTBB(vn),
    'GET answers the pair'
  );
  t.end();
});

test('another country: refused, and the settings say null', async (t) => {
  const us = await company('United States');
  const e = await fails(us, { template: '1', series: 'C26TAA' });
  t.deepEqual(
    [e.code, e.details?.reason],
    ['BUSINESS_RULE_VIOLATION', 'EINVOICE_NOT_AVAILABLE'],
    'refused'
  );
  t.equal(
    (await settings(us, 'GET')).payload.settings?.einvoice,
    null,
    'GET: einvoice null'
  );
  t.end();
});

test('close', async (t) => {
  for (const fyo of opened) await fyo.close();
  t.end();
});
