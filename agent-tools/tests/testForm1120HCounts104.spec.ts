/**
 * Pacioli (#104 P5b, tools-dev; words-104-p5b and Product/UX's answer):
 * the owner records how an account counts on Form 1120-H from a fiscal
 * year on (POST /api/approvals/settings `form1120hCount`), and the preview
 * follows the choice in force for its year.
 *
 * - Recording: new, the same again, changed, back to the default, the
 *   default when nothing was chosen; each recorded as an approver action,
 *   and the settings answer's `changed` and `actionId` say so (with
 *   105-3a's value, which a value-only POST left out).
 * - Refused in words with nothing saved: an unknown account, a balance
 *   sheet account, a group, a choice or line for the other kind of
 *   account, a line the form doesn't have, a line for exempt function
 *   income or the default, no reason, a year before the form's table, a
 *   company that isn't an association. No agent tool writes a choice.
 * - The preview: an unsorted account chosen as exempt function income
 *   leaves `unclassed`; use fees moved to line 3; an expense not for the
 *   property and directly connected on line 15; the owner's note with the
 *   default beside it, replacing the default's own; a later year's choice
 *   not applied; back to the default the same year.
 * Synthetic figures only (rule 9).
 */
import test from 'tape';
import type { Fyo } from 'fyo';
import { resolveSetupWizardOptions, NewCompanyOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import { getTestFyo } from 'tests/helpers';
import { ModelNameEnum } from 'models/types';
import { handleApprovalsRequest } from '../approverHttp';
import { invokeAgentTool } from '../invoke';
import { AGENT_TOOLS } from '../registry';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const APPROVER_TOKEN = 'test-approver-token-form-1120h-p5b-0123456789';
const WHY = 'Preparer, letter of 2027-02-01 (synthetic)';
const opened: Fyo[] = [];
let seq = 0;

async function company(organizationType: string): Promise<Fyo> {
  const fyo = getTestFyo();
  const options = await resolveSetupWizardOptions(fyo, {
    companyName: `Choice Sample ${organizationType} (synthetic)`,
    bankName: 'Synthetic Bank',
    country: 'United States',
    organizationType,
    fiscalYearStart: '2026-01-01',
    fiscalYearEnd: '2026-12-31',
  } as NewCompanyOptions);
  await setupInstance(':memory:', options, fyo);
  opened.push(fyo);
  if (organizationType !== 'hoa') return fyo;
  await fyo.doc
    .getNewDoc(ModelNameEnum.Account, {
      name: '4400 - Parking (synthetic)',
      accountNumber: '4400',
      parentAccount: '4900 - Other income',
      rootType: 'Income',
      isGroup: false,
    })
    .sync();
  return fyo;
}

const record = (fyo: Fyo, form1120hCount: Record<string, unknown>) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  return handleApprovalsRequest(
    {
      method: 'POST',
      action: 'settings',
      query: {},
      body: {
        form1120hCount,
        approverId: 'Owner (synthetic)',
        approverKind: 'human',
        reason: 'the preparer’s answer (synthetic)'.replace('’', "'"),
      },
      headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
    },
    { getFyo: () => fyo }
  ) as Promise<{ status: number; payload: Any }>;
};

const read = async (fyo: Fyo, tool: string, input: Record<string, unknown>) =>
  (await invokeAgentTool(fyo, tool, input)).result as Any;
const write = (fyo: Fyo, tool: string, input: Record<string, unknown>) =>
  read(fyo, tool, {
    idempotencyKey: `p5b-${tool}-${++seq}`,
    agentId: 'p5b-agent',
    reason: 'the association year (synthetic)',
    ...input,
  });
const preview = (fyo: Fyo) =>
  read(fyo, 'get_form_1120h_preview', { fiscalYear: '2026' });

async function post(fyo: Fyo, date: string, rows: [string, number, number][]) {
  const names = new Map<string, string>();
  for (const r of (await fyo.db.getAllRaw('Account', {
    fields: ['name', 'accountNumber'],
  })) as Any[])
    if (r.accountNumber) names.set(String(r.accountNumber), String(r.name));
  const je = fyo.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType: 'Journal Entry',
    date: new Date(`${date}T00:00:00`),
  });
  for (const [n, debit, credit] of rows)
    await je.append('accounts', {
      account: names.get(n),
      debit: fyo.pesa(debit),
      credit: fyo.pesa(credit),
    } as Any);
  await je.sync();
  await je.submit();
}

test('the owner records how an account counts: new, the same again, changed, back to the default; each an approver action', async (t) => {
  const fyo = await company('hoa');
  const a = await record(fyo, {
    account: '4400',
    fromYear: '2026',
    countsAs: 'exempt',
    why: WHY,
  });
  const again = await record(fyo, {
    account: '4400 - Parking (synthetic)',
    fromYear: '2026',
    countsAs: 'exempt',
    why: 'Said again (synthetic)',
  });
  const changed = await record(fyo, {
    account: '4400',
    fromYear: '2027',
    countsAs: 'other',
    line: '3',
    why: 'Preparer, letter of 2028-01-15 (synthetic)',
  });
  const back = await record(fyo, {
    account: '4400',
    fromYear: '2028',
    countsAs: 'default',
    why: 'Preparer, letter of 2029-01-15 (synthetic)',
  });
  const nothing = await record(fyo, {
    account: '6700',
    fromYear: '2026',
    countsAs: 'default',
    why: 'Checking (synthetic)',
  });
  const connected = await record(fyo, {
    account: '6600',
    fromYear: '2026',
    countsAs: 'notProperty',
    line: '15',
    why: WHY,
  });
  const actions = (await fyo.db.getAllRaw('ApproverAction', {
    fields: ['name', 'action'],
  })) as Any[];
  const ids = [a, changed, back, connected].map(
    (r) => r.payload.form1120hCountRequest.actionId as string
  );
  const rows = (await fyo.db.getAllRaw('Form1120HCount', {
    fields: ['account', 'fromYear', 'countsAs', 'line', 'why', 'actionId'],
  })) as Any[];
  t.deepEqual(
    [
      [a.status, a.payload.form1120hCountRequest.words],
      [a.payload.changed, a.payload.actionId === ids[0], a.payload.actionIds],
      [
        again.status,
        again.payload.form1120hCountRequest.words,
        again.payload.changed,
        again.payload.actionId,
      ],
      [changed.status, changed.payload.form1120hCountRequest.words],
      [back.status, back.payload.form1120hCountRequest.words],
      [
        nothing.status,
        nothing.payload.form1120hCountRequest.words,
        nothing.payload.changed,
      ],
      [connected.status, connected.payload.form1120hCountRequest.words],
      ids.every((id) =>
        actions.some(
          (x) => x.name === id && x.action === 'set_form_1120h_count'
        )
      ),
      rows.length,
    ],
    [
      [
        200,
        `4400 - Parking (synthetic) counts as exempt function income from 2026, as you recorded: '${WHY}'. Recorded as ${ids[0]}.`,
      ],
      [true, true, [ids[0]]],
      [
        200,
        '4400 - Parking (synthetic) already counts as exempt function income from 2026. Nothing changed.',
        false,
        null,
      ],
      [
        200,
        `4400 - Parking (synthetic) now counts as other income, line 3 (Gross rents), from 2027. It counted as exempt function income. Reason: 'Preparer, letter of 2028-01-15 (synthetic)'. Recorded as ${ids[1]}.`,
      ],
      [
        200,
        `4400 - Parking (synthetic) goes back to Pacioli's default from 2028: other income, line 7. Recorded as ${ids[2]}.`,
      ],
      [
        200,
        "6700 - Repairs, maintenance and grounds already follows Pacioli's default in 2026: spending for the association's property. Nothing changed.",
        false,
      ],
      [
        200,
        `6600 - Utilities counts as spending not for the association's property, directly connected on line 15 (Other deductions), from 2026, as you recorded: '${WHY}'. Recorded as ${ids[3]}.`,
      ],
      true,
      4,
    ]
  );
  // Other income with no line is line 7, stored so (not left empty).
  const seven = await record(fyo, {
    account: '4950',
    fromYear: '2026',
    countsAs: 'other',
    why: WHY,
  });
  t.deepEqual(
    [
      seven.payload.form1120hCountRequest.line,
      seven.payload.form1120hCountRequest.words.startsWith(
        '4950 - Interest - reserve counts as other income, line 7, from 2026,'
      ),
      (
        (await fyo.db.getAllRaw('Form1120HCount', {
          fields: ['account', 'line'],
        })) as Any[]
      ).find((r) => r.account === '4950 - Interest - reserve')?.line,
    ],
    ['7', true, '7'],
    'other income with no line: line 7, stored'
  );
  // verifier-2 r188 S4-1: a change of line alone is a change.
  const lineOnly = await record(fyo, {
    account: '4950',
    fromYear: '2026',
    countsAs: 'other',
    line: '3',
    why: WHY,
  });
  // verifier-2 r188: one POST sets the kind and records a choice (the kind
  // first); both are recorded, and the answer names both actions.
  const both = (await handleApprovalsRequest(
    {
      method: 'POST',
      action: 'settings',
      query: {},
      body: {
        associationKind: 'residential',
        form1120hCount: {
          account: '4920',
          fromYear: '2026',
          countsAs: 'exempt',
          why: WHY,
        },
        approverId: 'Owner (synthetic)',
        approverKind: 'human',
        reason: 'both at once (synthetic)',
      },
      headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
    },
    { getFyo: () => fyo }
  )) as { status: number; payload: Any };
  t.deepEqual(
    [
      lineOnly.payload.form1120hCountRequest.changed,
      lineOnly.payload.form1120hCountRequest.words.replace(
        / Recorded as .*$/,
        ''
      ),
      both.status,
      both.payload.associationKindRequest?.changed,
      both.payload.form1120hCountRequest?.changed,
      both.payload.actionIds.length,
    ],
    [
      true,
      `4950 - Interest - reserve now counts as other income, line 3 (Gross rents), from 2026. It counted as other income, line 7. Reason: '${WHY}'.`,
      200,
      true,
      true,
      2,
    ],
    'a line-only change is recorded; the kind and a choice in one POST'
  );
  t.ok(
    Object.keys(AGENT_TOOLS).every(
      (name) => !/1120h_count|count_1120h/.test(name)
    ),
    'no agent tool writes a choice'
  );
  t.end();
});

test('refused in words, nothing saved', async (t) => {
  const fyo = await company('hoa');
  const corp = await company('c-corp');
  const ok = { fromYear: '2026', countsAs: 'exempt', why: WHY };
  const said = async (f: Fyo, body: Record<string, unknown>) => {
    const r = await record(f, body);
    return [r.status, r.payload.error, r.payload.details?.field];
  };
  const results = [
    await said(fyo, { ...ok, account: '9999' }),
    await said(fyo, { ...ok, account: '1010' }),
    await said(fyo, { ...ok, account: '4100' }),
    await said(fyo, { ...ok, account: '4400', countsAs: 'other', line: '10' }),
    await said(fyo, {
      ...ok,
      account: '6700',
      countsAs: 'property',
      line: '3',
    }),
    await said(fyo, { ...ok, account: '4400', countsAs: 'property' }),
    await said(fyo, { ...ok, account: '6700', countsAs: 'exempt' }),
    await said(fyo, { ...ok, account: '4400', countsAs: 'other', line: '8' }),
    await said(fyo, { ...ok, account: '4400', countsAs: 'other', line: '21' }),
    await said(fyo, {
      ...ok,
      account: '6700',
      countsAs: 'property',
      line: '19',
    }),
    await said(fyo, { ...ok, account: '4400', line: '3' }),
    await said(fyo, { ...ok, account: '4400', countsAs: 'default', line: '7' }),
    await said(fyo, { ...ok, account: '4400', why: '  ' }),
    await said(fyo, { ...ok, account: '4400', fromYear: '2024' }),
    await said(corp, { ...ok, account: '4110' }),
  ];
  const rows = [
    ...((await fyo.db.getAllRaw('Form1120HCount', {
      fields: ['name'],
    })) as Any[]),
    ...((await corp.db.getAllRaw('Form1120HCount', {
      fields: ['name'],
    })) as Any[]),
  ];
  const F = 'form1120hCount';
  t.deepEqual(
    [results, rows.length],
    [
      [
        [
          400,
          `${F}.account: 9999 isn't an account in this company's chart. Nothing was saved.`,
          `${F}.account`,
        ],
        [
          400,
          `${F}.account: 1010 - Cash on hand is a balance sheet account, so it doesn't count on Form 1120-H's income or expense lines. Capital spending (15xx) and transfers (39xx) count by their numbers. Nothing was saved.`,
          `${F}.account`,
        ],
        [
          400,
          `${F}.account: 4100 - Assessments is a group. Choose for each account in it instead. Nothing was saved.`,
          `${F}.account`,
        ],
        [
          400,
          `${F}.line: Line 10 is a deduction line, and 4400 - Parking (synthetic) is an income account. Choose line 1–7, or exempt function income. Nothing was saved.`,
          `${F}.line`,
        ],
        [
          400,
          `${F}.line: Line 3 is an income line, and 6700 - Repairs, maintenance and grounds is an expense account. Choose line 9–15 if it's directly connected, or no line. Nothing was saved.`,
          `${F}.line`,
        ],
        [
          400,
          `${F}.countsAs: 4400 - Parking (synthetic) is an income account. Choose exempt function income, or other income on one of lines 1–7. Nothing was saved.`,
          `${F}.countsAs`,
        ],
        [
          400,
          `${F}.countsAs: 6700 - Repairs, maintenance and grounds is an expense account. Choose for the association's property or not, and one of lines 9–15 if it's directly connected. Nothing was saved.`,
          `${F}.countsAs`,
        ],
        [
          400,
          `${F}.line: Line 8 is a total, so no account goes on it. Choose one of lines 1–7. Nothing was saved.`,
          `${F}.line`,
        ],
        [
          400,
          `${F}.line: Form 1120-H has no line 21. Choose one of lines 1–7. Nothing was saved.`,
          `${F}.line`,
        ],
        [
          400,
          `${F}.line: Line 19 is worked out on the form, so no account goes on it. Choose one of lines 9–15. Nothing was saved.`,
          `${F}.line`,
        ],
        [
          400,
          `${F}.line: Exempt function income isn't taxed, so it goes on no line. Choose it without a line. Nothing was saved.`,
          `${F}.line`,
        ],
        [
          400,
          `${F}.line: Pacioli's default sets its own line. Choose the default without a line. Nothing was saved.`,
          `${F}.line`,
        ],
        [
          400,
          `${F}.why: Say why, for example your preparer's advice, so the choice can be checked later. Nothing was saved.`,
          `${F}.why`,
        ],
        [
          400,
          `${F}.fromYear: Pacioli's Form 1120-H preview starts with 2025, so a choice can be recorded from 2025 on. Nothing was saved.`,
          `${F}.fromYear`,
        ],
        [
          422,
          "Form 1120-H is for a homeowners' or condo association, and this company is a C corporation in 2026, so there's nothing to sort. Nothing was saved.",
          `${F}.fromYear`,
        ],
      ],
      0,
    ]
  );
  t.end();
});

test('the preview follows the choice in force: exempt, line 3, not for the property and directly connected; the default beside it; a later year’s not applied; back to the default', async (t) => {
  const fyo = await company('hoa');
  await write(fyo, 'update_hoa_settings', { associationKind: 'condominium' });
  for (const [name, share, area] of [
    ['Unit 1 (synthetic)', '45', '1000'],
    ['Unit 2 (synthetic)', '55', '1250'],
  ])
    await write(fyo, 'create_property_unit', { name, share, area });
  await post(fyo, '2026-02-01', [
    ['1010', 99000, 0],
    ['4110', 0, 99000],
  ]);
  await post(fyo, '2026-03-01', [
    ['1051', 1000, 0],
    ['4950', 0, 1000],
  ]);
  await post(fyo, '2026-03-15', [
    ['1010', 12000, 0],
    ['4400', 0, 10000],
    ['4300', 0, 2000],
  ]);
  await post(fyo, '2026-04-01', [
    ['6700', 50000, 0],
    ['6500', 20000, 0],
    ['6600', 1500, 0],
    ['1010', 0, 71500],
  ]);
  const before = await preview(fyo);
  for (const body of [
    { account: '4400', fromYear: '2026', countsAs: 'exempt', why: WHY },
    {
      account: '4300',
      fromYear: '2026',
      countsAs: 'other',
      line: '3',
      why: WHY,
    },
    {
      account: '6600',
      fromYear: '2026',
      countsAs: 'notProperty',
      line: '15',
      why: WHY,
    },
    // A later year's choice: not in force for 2026.
    {
      account: '6500',
      fromYear: '2027',
      countsAs: 'notProperty',
      why: WHY,
    },
  ])
    t.equal((await record(fyo, body)).status, 200, `recorded ${body.account}`);
  const p = await preview(fyo);
  const lines = (q: Any) =>
    (q.lines as Any[])
      .filter((l) => l.amount !== '0.00')
      .map((l) => [l.line, l.amount]);
  const byAccount = (q: Any) =>
    Object.fromEntries((q.notes as Any[]).map((n) => [n.account, n.note]));
  t.deepEqual(
    [
      [before.grossIncome.exempt, before.taxableIncome, before.tax],
      before.unclassed.map((u: Any) => u.account),
      [p.grossIncome.result, p.grossIncome.exempt, p.grossIncome.total],
      [p.expenditure.result, p.expenditure.property, p.expenditure.total],
      lines(p),
      [p.taxableIncome, p.tax],
      [p.unclassed, p.unclassedWords],
      byAccount(p),
      (p.notes as Any[]).every(
        (n) =>
          n.recordAt.account === n.account && n.recordAt.fromYear === '2026'
      ),
      (p.counts as Any[]).map((c) => [c.account, c.countsAs, c.line]),
    ],
    [
      ['99000.00', '12900.00', '3870.00'],
      ['4400 - Parking (synthetic)'],
      ['met', '109000.00', '112000.00'],
      ['met', '70000.00', '71500.00'],
      [
        ['2', '1000.00'],
        ['3', '2000.00'],
        ['8', '3000.00'],
        ['15', '1500.00'],
        ['16', '1500.00'],
        ['17', '1500.00'],
        ['18', '100.00'],
        ['19', '1400.00'],
        ['20', '420.00'],
      ],
      ['1400.00', '420.00'],
      [[], null],
      {
        '4300 - Member use fees': `Counts as other income, line 3 (Gross rents), from 2026, as you recorded ('${WHY}'). Pacioli's default: other income, line 7.`,
        '4400 - Parking (synthetic)': `Counts as exempt function income from 2026, as you recorded ('${WHY}'). Pacioli's default: other income, line 7.`,
        '4950 - Interest - reserve':
          "Interest earned on the reserve (money set aside for future costs) isn't exempt function income (Form 1120-H instructions).",
        '6600 - Utilities': `Counts as spending not for the association's property, directly connected on line 15 (Other deductions), from 2026, as you recorded ('${WHY}'). Pacioli's default: spending for the association's property, not directly connected.`,
      },
      true,
      [
        ['4300 - Member use fees', 'other', '3'],
        ['4400 - Parking (synthetic)', 'exempt', null],
        ['6600 - Utilities', 'notProperty', '15'],
      ],
    ]
  );
  // Back to the default for 4300, the same year: the latest row wins.
  t.equal(
    (
      await record(fyo, {
        account: '4300',
        fromYear: '2026',
        countsAs: 'default',
        why: 'Preparer, second letter (synthetic)',
      })
    ).status,
    200
  );
  const q = await preview(fyo);
  t.deepEqual(
    [
      lines(q).filter(([l]) => l === '3' || l === '7'),
      byAccount(q)['4300 - Member use fees'].startsWith(
        "Members' payments for special use"
      ),
      (q.counts as Any[]).map((c) => c.account),
    ],
    [
      [['7', '2000.00']],
      true,
      ['4400 - Parking (synthetic)', '6600 - Utilities'],
    ],
    '4300 on line 7 again, with its default note'
  );
  t.end();
});

test('close the companies', async (t) => {
  for (const fyo of opened) await fyo.close();
  t.end();
});
