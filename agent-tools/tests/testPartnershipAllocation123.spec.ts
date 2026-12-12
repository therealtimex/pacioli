/**
 * Pacioli (#123, task p123; team/task/p123/plan.md): the Form 1065
 * allocation method a partnership's owner records for a year, through
 * POST /api/approvals/settings `partnershipAllocation`: interim closing (the
 * default) or proration with the date of the partners' written selection.
 * Synthetic companies only.
 */
import BetterSQLite3 from 'better-sqlite3';
import fs from 'fs';
import os from 'os';
import path from 'path';
import test from 'tape';
import type { Fyo } from 'fyo';
import {
  NewCompanyOptions,
  openCompanyFyo,
  resolveSetupWizardOptions,
} from 'server/core';
import setupInstance from 'setup/setupInstance';
import { getTestFyo } from 'tests/helpers';
import { handleApprovalsRequest } from '../approverHttp';
import {
  allocationFor,
  dueDateWithExtensions,
  PARTNERSHIP_ALLOCATION,
  setPartnershipAllocation,
} from '../partnershipAllocation';
import { listApproverActions } from '../selfApproval';
import { toAgentToolError } from '../errors';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const APPROVER_TOKEN = 'test-approver-token-allocation-p123-0123456789';
const WHY = "partners' consent of 2026-02-10, in the minute book (synthetic)";
const opened: Fyo[] = [];
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-p123-'));
const owner = {
  approverId: 'Owner (synthetic)',
  approverKind: 'human' as const,
  reason: 'the partners’ consent (synthetic)',
};

async function company(organizationType = 'partnership'): Promise<Fyo> {
  const fyo = getTestFyo();
  const options = await resolveSetupWizardOptions(fyo, {
    companyName: `Allocation Sample ${organizationType} (synthetic)`,
    bankName: 'Synthetic Bank',
    country: 'United States',
    organizationType,
    fiscalYearStart: '2025-01-01',
    fiscalYearEnd: '2025-12-31',
  } as NewCompanyOptions);
  await setupInstance(':memory:', options, fyo);
  opened.push(fyo);
  return fyo;
}

const settings = (
  fyo: Fyo,
  method: 'GET' | 'POST',
  body: Record<string, unknown> = {},
  token = APPROVER_TOKEN
) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  return handleApprovalsRequest(
    {
      method,
      action: 'settings',
      query: {},
      body:
        method === 'POST'
          ? {
              ...body,
              approverId: owner.approverId,
              approverKind: owner.approverKind,
              reason: "the partners' consent (synthetic)",
            }
          : undefined,
      headers: { authorization: `Bearer ${token}` },
    },
    { getFyo: () => fyo }
  ) as Promise<{ status: number; payload: Any }>;
};

async function refusal(p: Promise<unknown>) {
  try {
    await p;
    return null;
  } catch (e) {
    const tool = toAgentToolError(e);
    return {
      code: tool.code,
      message: String((e as Error).message),
      details: (tool.details ?? {}) as Any,
    };
  }
}

const set = (fyo: Fyo, input: Record<string, unknown>) =>
  setPartnershipAllocation(fyo, { why: WHY, ...input, ...owner } as Any);

test('the due date with extensions: the 15th day of the 9th month after the year ends', (t) => {
  t.deepEqual(
    ['2025-12-31', '2026-06-30', '2025-03-31'].map(dueDateWithExtensions),
    ['2026-09-15', '2027-03-15', '2025-12-15']
  );
  t.end();
});

test('nothing recorded: an interim closing, said as the default', async (t) => {
  const fyo = await company();
  const a = await allocationFor(fyo, '2025');
  t.deepEqual(
    [a.method, a.recorded, a.selectedOn, a.words],
    [
      'interim-closing',
      false,
      null,
      '2025: an interim closing of the books, the default when no proration is recorded.',
    ]
  );
  t.end();
});

test('the owner records proration, the same again, then interim closing: each change an approver action with what it replaced; the latest row is in force', async (t) => {
  const fyo = await company();
  const a = await set(fyo, {
    taxYear: '2025',
    method: 'proration',
    selectedOn: '2026-02-10',
  });
  t.deepEqual(
    [a.changed, a.words.replace(a.actionId!, '<id>')],
    [
      true,
      `2025's Form 1065 now uses proration by days, selected in writing on 2026-02-10, as you recorded: '${WHY}'. It used an interim closing of the books. Recorded as <id>.`,
    ]
  );
  const again = await set(fyo, {
    taxYear: '2025',
    method: 'proration',
    selectedOn: '2026-02-10',
    why: 'said again (synthetic)',
  });
  t.deepEqual(
    [again.changed, again.actionId, again.words],
    [
      false,
      null,
      '2025 already uses proration by days, selected in writing on 2026-02-10. Nothing changed.',
    ],
    'the same choice again changes nothing'
  );
  const redated = await set(fyo, {
    taxYear: '2025',
    method: 'proration',
    selectedOn: '2026-03-01',
    why: 'the signed copy is dated 2026-03-01 (synthetic)',
  });
  t.deepEqual(
    [redated.changed, (await allocationFor(fyo, '2025')).selectedOn],
    [true, '2026-03-01'],
    'proration with another date is a change'
  );
  const back = await set(fyo, {
    taxYear: '2025',
    method: 'interim-closing',
    why: 'the selection was withdrawn (synthetic)',
  });
  t.ok(back.changed, 'back to interim closing, recorded');
  const now = await allocationFor(fyo, '2025');
  t.deepEqual(
    [now.method, now.recorded, now.selectedOn, now.recordedBy],
    ['interim-closing', true, null, owner.approverId],
    'the latest row is in force'
  );
  const actions = (await listApproverActions(fyo)).filter(
    (x) => x.action === 'set_partnership_allocation'
  );
  t.deepEqual(
    actions.map((x) => [x.detail.method, x.detail.before]),
    [
      [
        'interim-closing',
        { method: 'proration', selectedOn: '2026-03-01', recorded: true },
      ],
      [
        'proration',
        { method: 'proration', selectedOn: '2026-02-10', recorded: true },
      ],
      [
        'proration',
        { method: 'interim-closing', selectedOn: null, recorded: false },
      ],
    ],
    'three actions, latest first, each with what it replaced'
  );
  t.equal(
    (await fyo.db.getAllRaw(PARTNERSHIP_ALLOCATION, { fields: ['name'] }))
      .length,
    3,
    'three rows: nothing rewritten, nothing for the unchanged request'
  );
  t.equal(
    (await allocationFor(fyo, '2026')).recorded,
    false,
    'another year keeps the default'
  );
  t.end();
});

test('refused in words, nothing saved', async (t) => {
  const fyo = await company();
  const cases: [Record<string, unknown>, string, string][] = [
    [
      { taxYear: '2024', method: 'interim-closing' },
      'partnershipAllocation.taxYear',
      "partnershipAllocation.taxYear: Pacioli's Form 1065 preview starts with 2025, so a method can be recorded from 2025 on. Nothing was saved.",
    ],
    [
      { taxYear: '2025', method: 'proration' },
      'partnershipAllocation.selectedOn',
      "partnershipAllocation.selectedOn: Proration needs the date of the partners' written selection (selectedOn). Without one, 2025 uses an interim closing of the books. Nothing was saved.",
    ],
    [
      { taxYear: '2025', method: 'interim-closing', selectedOn: '2026-02-10' },
      'partnershipAllocation.selectedOn',
      'partnershipAllocation.selectedOn: An interim closing is the default and needs no selection date. Leave selectedOn out. Nothing was saved.',
    ],
    [
      { taxYear: '2025', method: 'proration', selectedOn: '2026-09-16' },
      'partnershipAllocation.selectedOn',
      "partnershipAllocation.selectedOn: A selection for 2025 must be made by the return's due date with extensions, 2026-09-15. One dated 2026-09-16 is too late, so 2025 stays on an interim closing of the books. Nothing was saved.",
    ],
    [
      { taxYear: '2025', method: 'proration', selectedOn: '2024-12-31' },
      'partnershipAllocation.selectedOn',
      'partnershipAllocation.selectedOn: A selection for 2025 is made in that year or after it; 2024-12-31 is before it starts on 2025-01-01. Nothing was saved.',
    ],
    [
      {
        taxYear: '2025',
        method: 'proration',
        selectedOn: '2026-02-10',
        why: '  ',
      },
      'partnershipAllocation.why',
      'partnershipAllocation.why: Say where the written selection is kept, or why, so it can be checked later. Nothing was saved.',
    ],
  ];
  for (const [input, field, words] of cases) {
    const r = await refusal(set(fyo, input));
    t.deepEqual(
      [r?.code, r?.details.field, r?.message],
      ['VALIDATION_ERROR', field, words],
      words
    );
  }
  const ok = await refusal(
    set(fyo, { taxYear: '2025', method: 'proration', selectedOn: '2026-09-15' })
  );
  t.equal(ok, null, 'on the due date itself: accepted');
  const other = await company('s-corp');
  const r = await refusal(
    set(other, {
      taxYear: '2025',
      method: 'proration',
      selectedOn: '2026-02-10',
    })
  );
  t.deepEqual(
    [r?.code, r?.details.reason, r?.message],
    [
      'BUSINESS_RULE_VIOLATION',
      'PARTNERSHIP_ALLOCATION_NOT_A_PARTNERSHIP',
      "This company is an S corporation on 2025-01-01, not a US partnership for all of 2025, so there's no Form 1065 allocation to choose. Nothing was saved.",
    ],
    'not a partnership'
  );
  t.equal(
    (await fyo.db.getAllRaw(PARTNERSHIP_ALLOCATION, { fields: ['name'] }))
      .length,
    1,
    'only the accepted one was saved'
  );
  t.end();
});

test('POST /api/approvals/settings partnershipAllocation: the owner records it, GET reads it with the partners; a wrong key changes nothing', async (t) => {
  const fyo = await company();
  const wrong = await settings(
    fyo,
    'POST',
    {
      partnershipAllocation: {
        taxYear: '2025',
        method: 'proration',
        selectedOn: '2026-02-10',
        why: WHY,
      },
    },
    'not-the-approver-token-0123456789-abcdef'
  ).catch((e) => ({ status: toAgentToolError(e).code, payload: null }));
  t.notEqual(wrong.status, 200, 'refused without the approver key');
  t.equal((await allocationFor(fyo, '2025')).recorded, false, 'nothing saved');
  const r = await settings(fyo, 'POST', {
    partnershipAllocation: {
      taxYear: '2025',
      method: 'proration',
      selectedOn: '2026-02-10',
      why: WHY,
    },
  });
  t.deepEqual(
    [
      r.status,
      r.payload.changed,
      r.payload.partnershipAllocationRequest.method,
      r.payload.actionIds.length,
      r.payload.actionId === r.payload.partnershipAllocationRequest.actionId,
    ],
    [200, true, 'proration', 1, true]
  );
  const g = await settings(fyo, 'GET');
  t.deepEqual(
    g.payload.settings.partners.allocation.map((a: Any) => [
      a.taxYear,
      a.method,
      a.selectedOn,
      a.recorded,
    ]),
    [['2025', 'proration', '2026-02-10', true]],
    'GET settings: the recorded year with the partners'
  );
  t.ok(
    /The Form 1065 preview splits the year at each change instead/.test(
      g.payload.settings.partners.notes.split
    ),
    'the split note names both: the close by days, the preview by the method'
  );
  const bad = await settings(fyo, 'POST', {
    partnershipAllocation: {
      taxYear: '2025',
      method: 'by-days',
      why: WHY,
    },
  }).catch((e) => ({ status: toAgentToolError(e).code, payload: null }));
  t.notEqual(bad.status, 200, 'an unknown method is refused by the spec');
  t.end();
});

test('migration: a company file saved without the table gets it, empty, on open', async (t) => {
  const file = path.join(dir, 'before-p123.db');
  const made = await openCompanyFyo(file, {
    companyName: 'Before p123 (synthetic)',
    bankName: 'Synthetic Bank',
    country: 'United States',
    organizationType: 'partnership',
    fiscalYearStart: '2025-01-01',
    fiscalYearEnd: '2025-12-31',
  } as NewCompanyOptions);
  await made.close();
  const raw = new BetterSQLite3(file);
  raw.exec(`DROP TABLE "${PARTNERSHIP_ALLOCATION}"`);
  const tables = () =>
    (
      raw
        .prepare("select name from sqlite_master where type='table'")
        .all() as { name: string }[]
    ).map((x) => x.name);
  t.notOk(tables().includes(PARTNERSHIP_ALLOCATION), 'saved without it');
  raw.close();
  const fyo = await openCompanyFyo(file);
  t.deepEqual(
    await fyo.db.getAllRaw(PARTNERSHIP_ALLOCATION, { fields: ['name'] }),
    [],
    'there on open, empty'
  );
  const a = await set(fyo, {
    taxYear: '2025',
    method: 'proration',
    selectedOn: '2026-02-10',
  });
  t.ok(a.changed, 'and it records');
  await fyo.close();
  t.end();
});

test('teardown', async (t) => {
  for (const f of opened) await f.close();
  fs.rmSync(dir, { recursive: true, force: true });
  t.end();
});
