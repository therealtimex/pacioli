/**
 * #105 105-2c (plan-105 §2; Product/UX words-105-2c with its S4s): a
 * private foundation's grants, read. get_grants (the headline, each grant
 * with what waits for approval, Part XIV for a year), get_grant (the
 * entries and Part XIV by year), the view /api/view/grants for the owner
 * and a viewer (#95, the read recorded), and the refusals: a name that
 * isn't a grant, a company that has never been a private foundation.
 */
import test from 'tape';
import type { Fyo } from 'fyo';
import { resolveSetupWizardOptions, NewCompanyOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import { getTestFyo } from 'tests/helpers';
import { ModelNameEnum } from 'models/types';
import { makeCredential } from 'server/credentials';
import { toAgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { VIEWER_VIEWS } from '../approverHttp';
import { runInCompany } from '../companyContext';
import { handleViewRequest } from '../viewHttp';
import {
  entryLineWords,
  grantCodesWords,
  grantsHeadline,
  neverFoundationWords,
  noGrantsWords,
} from '../tools/grants';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const opened: Fyo[] = [];
const READING = 'Reading Bridge (synthetic)';
const CLINIC = 'Harbor Clinic (synthetic)';
const DENTAL = 'Smile Dental Fund (synthetic)';
const APPROVER = 'test-approver-token-grants-read-0123456789abcdef';
const AGENT = 'test-agent-token-grants-read-0123456789abcdef';

async function company(organizationType: string): Promise<Fyo> {
  const fyo = getTestFyo();
  const options = await resolveSetupWizardOptions(fyo, {
    companyName: `Grant Read Sample ${organizationType} (synthetic)`,
    bankName: 'Synthetic Bank',
    country: 'United States',
    organizationType,
    fiscalYearStart: '2026-01-01',
    fiscalYearEnd: '2026-12-31',
  } as NewCompanyOptions);
  await setupInstance(':memory:', options, fyo);
  for (const name of [READING, CLINIC, DENTAL])
    await fyo.doc.getNewDoc(ModelNameEnum.Party, { name, role: 'Both' }).sync();
  opened.push(fyo);
  return fyo;
}

async function entry(
  fyo: Fyo,
  date: string,
  rows: [string, number, number, string?][],
  submit = true
) {
  const m = new Map<string, string>();
  for (const r of (await fyo.db.getAllRaw('Account', {
    fields: ['name', 'accountNumber'],
  })) as Any[])
    if (r.accountNumber) m.set(String(r.accountNumber), String(r.name));
  const je = fyo.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType: 'Journal Entry',
    date: new Date(`${date}T00:00:00`),
  });
  for (const [account, debit, credit, party] of rows)
    await je.append('accounts', {
      account: m.get(account),
      debit: fyo.pesa(debit),
      credit: fyo.pesa(credit),
      ...(party ? { party } : {}),
    } as Any);
  await je.sync();
  if (submit) await je.submit();
  return je;
}

async function grant(
  fyo: Fyo,
  over: Record<string, unknown>,
  entries: { kind: string; journalEntry: string }[]
) {
  const g = fyo.doc.getNewDoc(ModelNameEnum.Grant, {
    unconditional: true,
    ...over,
  } as Any);
  for (const e of entries) await g.append('entries', e as Any);
  await g.sync();
  return String(g.name);
}

/** One more entry on a grant, fresh from the database. */
async function link(fyo: Fyo, name: string, kind: string, je: string) {
  const g = await fyo.doc.getDoc(ModelNameEnum.Grant, name);
  await g.load();
  await g.append('entries', { kind, journalEntry: je } as Any);
  await g.sync();
}

const tool = async (fyo: Fyo, name: string, input: Record<string, unknown>) => {
  try {
    return (await invokeAgentTool(fyo, name, input)).result as Any;
  } catch (e) {
    const x = toAgentToolError(e);
    return {
      refused: [x.code, x.details?.reason ?? x.details?.field, x.message],
    };
  }
};

const view = (fyo: Fyo, query: Record<string, string>, token: string) =>
  handleViewRequest(
    {
      method: 'GET',
      route: 'grants',
      query,
      headers: { authorization: `Bearer ${token}` },
    } as Any,
    { getFyo: () => fyo } as Any
  ) as Promise<{ status: number; payload: Any }>;

test('the words (Product/UX words-105-2c and its S4s)', (t) => {
  const p = (n: number) => getTestFyo().pesa(n);
  t.deepEqual(
    [
      grantsHeadline({
        counted: 4,
        awaiting: 0,
        approved: p(120000),
        paid: p(64000),
        reduced: p(10000),
        left: p(46000),
      }),
      grantsHeadline({
        counted: 1,
        awaiting: 0,
        approved: p(30000),
        paid: p(18000),
        reduced: p(0),
        left: p(12000),
      }),
      grantsHeadline({
        counted: 1,
        awaiting: 2,
        approved: p(30000),
        paid: p(18000),
        reduced: p(0),
        left: p(12000),
      }),
      grantsHeadline({
        counted: 0,
        awaiting: 1,
        approved: p(0),
        paid: p(0),
        reduced: p(0),
        left: p(0),
      }),
      noGrantsWords(),
      noGrantsWords(true),
      grantCodesWords('None', 'PC'),
      grantCodesWords('Blood', 'SO I'),
      entryLineWords({
        kind: 'commitment',
        entry: 'JV-1001',
        date: '2026-03-10',
        amount: p(30000),
        state: 'posted',
      }),
      entryLineWords({
        kind: 'payment',
        entry: 'JV-1009',
        date: '2026-09-01',
        amount: p(6000),
        state: 'waiting',
      }),
      entryLineWords({
        kind: 'payment',
        entry: 'JV-1010',
        date: '2026-10-01',
        amount: p(500),
        state: 'cancelled',
      }),
      neverFoundationWords('Sample Club (synthetic)'),
    ],
    [
      '4 grants: 120,000.00 approved, 64,000.00 paid, 10,000.00 reduced, 46,000.00 left to pay.',
      '1 grant: 30,000.00 approved, 18,000.00 paid, 12,000.00 left to pay.',
      "1 grant: 30,000.00 approved, 18,000.00 paid, 12,000.00 left to pay; 2 more are waiting for their commitment entries to be approved, so they aren't counted yet.",
      "1 grant is waiting for its commitment entry to be approved, so it isn't counted yet.",
      'No grants recorded yet. When the board approves a grant, ask your agent to record it; the commitment entry comes to you to approve.',
      'No grants recorded yet.',
      'relationship: none; status: PC',
      'relationship: blood; status: SO I',
      'Commitment JV-1001, 2026-03-10, 30,000.00, posted',
      'Payment JV-1009, 2026-09-01, 6,000.00, waiting for approval',
      'Payment JV-1010, 2026-10-01, 500.00, cancelled, not counted',
      "Grants are for a private foundation's books: Sample Club (synthetic) has never been one (Settings, Type of organization).",
    ],
    'the headline (reduced before left; awaiting, one and more), none yet (a viewer’s without approving), the codes in the form’s order, the entry states, never a foundation'
  );
  t.end();
});

test('get_grants and get_grant on a foundation’s 2026 grants; the view for the owner and a viewer', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER;
  process.env.PACIOLI_AGENT_TOOL_TOKEN = AGENT;
  const fyo = await company('private-foundation');
  await entry(fyo, '2025-12-31', [
    ['1010', 100000, 0],
    ['3100', 0, 100000],
  ]);
  // A: committed 30,000; 18,000 paid; 6,000 waiting for approval.
  const aCommit = await entry(fyo, '2026-03-10', [
    ['5500', 30000, 0],
    ['2500', 0, 30000, READING],
  ]);
  const aPaid = await entry(fyo, '2026-06-01', [
    ['2500', 18000, 0, READING],
    ['1010', 0, 18000],
  ]);
  const a = await grant(
    fyo,
    {
      grantee: READING,
      recipientStatus: 'PC',
      purpose: 'After-school reading program 2026–27',
      approvedOn: '2026-03-10',
      amount: fyo.pesa(30000),
    },
    [
      { kind: 'commitment', journalEntry: String(aCommit.name) },
      { kind: 'payment', journalEntry: String(aPaid.name) },
    ]
  );
  const aWaiting = await entry(
    fyo,
    '2026-09-01',
    [
      ['2500', 6000, 0, READING],
      ['1010', 0, 6000],
    ],
    false
  );
  await link(fyo, a, 'payment', String(aWaiting.name));
  // B: its commitment waits for approval, so it counts nowhere.
  const bCommit = await entry(
    fyo,
    '2026-04-01',
    [
      ['5500', 5000, 0],
      ['2500', 0, 5000, CLINIC],
    ],
    false
  );
  await grant(
    fyo,
    {
      grantee: CLINIC,
      recipientStatus: 'SO I',
      relationship: 'Employment',
      purpose: 'Free dental clinic for children',
      approvedOn: '2026-04-01',
      amount: fyo.pesa(5000),
    },
    [{ kind: 'commitment', journalEntry: String(bCommit.name) }]
  );
  // C: paid on approval, and that payment cancelled.
  const cPaid = await entry(fyo, '2026-05-01', [
    ['5500', 3000, 0],
    ['1010', 0, 3000],
  ]);
  const c = await grant(
    fyo,
    {
      grantee: DENTAL,
      recipientStatus: 'PC',
      purpose: 'Dental supplies for the free clinic',
      approvedOn: '2026-05-01',
      amount: fyo.pesa(3000),
    },
    [{ kind: 'payment', journalEntry: String(cPaid.name) }]
  );
  await cPaid.cancel();

  const list = await tool(fyo, 'get_grants', {});
  const year = await tool(fyo, 'get_grants', { fiscalYear: '2026' });
  const one = await tool(fyo, 'get_grant', { name: a });
  const cancelled = await tool(fyo, 'get_grant', { name: c });
  const missing = await tool(fyo, 'get_grant', { name: 'NO-SUCH-GRANT' });
  const byName = (n: string) => list.grants.find((g: Any) => g.grant === n);

  t.deepEqual(
    [
      list.headline,
      list.totals,
      [byName(a).codes, byName(a).waiting, byName(a).history],
      list.grants.map((g: Any) => [g.grantee, g.awaiting, g.codes]),
      list.partXIV,
      year.partXIV && [
        year.partXIV.line3aHeading,
        year.partXIV.line3a,
        year.partXIV.line3bHeading,
        year.partXIV.line3b,
        year.partXIV.line3bWords,
      ],
      one.entries.map((e: Any) => e.words),
      one.partXIV,
      [cancelled.history, cancelled.entries.map((e: Any) => e.words)],
      missing.refused,
    ],
    [
      "2 grants: 33,000.00 approved, 18,000.00 paid, 15,000.00 left to pay; 1 more is waiting for its commitment entry to be approved, so it isn't counted yet.",
      {
        counted: 2,
        awaiting: 1,
        approved: '33000.00',
        paid: '18000.00',
        reduced: '0.00',
        left: '15000.00',
        waiting: '6000.00',
      },
      [
        'relationship: none; status: PC',
        '6000.00',
        'Approved 2026-03-10 · 30,000.00 · paid 18,000.00 · 12,000.00 left · 6,000.00 waiting for approval',
      ],
      [
        [READING, false, 'relationship: none; status: PC'],
        [CLINIC, true, 'relationship: employment; status: SO I'],
        [DENTAL, false, 'relationship: none; status: PC'],
      ],
      null,
      [
        'Part XIV for 2026, line 3a (paid in the year)',
        [
          {
            grant: a,
            recipient: READING,
            codes: 'relationship: none; status: PC',
            purpose: 'After-school reading program 2026–27',
            amount: '18000.00',
          },
        ],
        'Part XIV for 2026, line 3b (approved in the year, not paid by its end)',
        [
          {
            grant: a,
            recipient: READING,
            codes: 'relationship: none; status: PC',
            purpose: 'After-school reading program 2026–27',
            amount: '12000.00',
          },
        ],
        "Part XIV line 3b lists only grants approved in 2026: an older grant still unpaid isn't listed again (Form 990-PF instructions).",
      ],
      [
        `Commitment ${aCommit.name}, 2026-03-10, 30,000.00, posted`,
        `Payment ${aPaid.name}, 2026-06-01, 18,000.00, posted`,
        `Payment ${aWaiting.name}, 2026-09-01, 6,000.00, waiting for approval`,
      ],
      [
        {
          fiscalYear: '2026',
          line3a: '18000.00',
          line3b: '12000.00',
          words: '2026: line 3a 18,000.00; line 3b 12,000.00',
        },
      ],
      [
        'Approved 2026-05-01 · 3,000.00 · paid 0.00 · 3,000.00 left',
        [`Payment ${cPaid.name}, 2026-05-01, 3,000.00, cancelled, not counted`],
      ],
      [
        'NOT_FOUND',
        'name',
        "There's no grant NO-SUCH-GRANT. Ask for the list of grants to see their names.",
      ],
    ],
    'the list, its totals and rows; Part XIV for a year only; one grant’s entries and years; a cancelled payment not counted; not found'
  );

  // The view: the owner's answer is the tool's; a viewer reads it too, and
  // the read is recorded as the viewer's (#95).
  const owner = await view(fyo, {}, APPROVER);
  const ownerOne = await view(fyo, { name: a }, APPROVER);
  const empty = await company('private-foundation');
  const asViewer = await runInCompany(
    {
      id: 'main',
      fyo: () => empty,
      approverToken: () => APPROVER,
      agentToken: () => AGENT,
    } as Any,
    async () => {
      const made = await makeCredential(
        empty,
        { kind: 'viewer', fullName: 'Viewer (synthetic)' },
        {
          approverId: 'Owner (synthetic)',
          approverKind: 'human',
          reason: '105-2c test',
        } as Any
      );
      const res = await view(empty, {}, made.token);
      const reads = (await empty.db.getAllRaw('CredentialRead', {
        fields: ['credential', 'credentialKind', 'route'],
        filters: { route: 'grants' },
      })) as Any[];
      return {
        res,
        reads: reads.map((r) => [
          r.credential === made.credential.id,
          r.credentialKind,
          r.route,
        ]),
      };
    }
  );
  const ownerEmpty = await view(empty, {}, APPROVER);
  t.deepEqual(
    [
      owner.status,
      owner.payload.grants.headline === list.headline,
      owner.payload.grants.grants.length,
      ownerOne.payload.grant.history,
      VIEWER_VIEWS.has('grants'),
      asViewer.res.status,
      asViewer.res.payload.grants.headline,
      asViewer.reads,
      ownerEmpty.payload.grants.headline,
    ],
    [
      200,
      true,
      3,
      'Approved 2026-03-10 · 30,000.00 · paid 18,000.00 · 12,000.00 left · 6,000.00 waiting for approval',
      true,
      200,
      'No grants recorded yet.',
      [[true, 'viewer', 'grants']],
      noGrantsWords(),
    ],
    'the view: the list and one grant; a viewer reads it, without "comes to you to approve", and the read is recorded'
  );
  t.end();
});

test('get_grant: a reduction recorded with no entry (105-2b, a grant paid on approval) is one of its entries', async (t) => {
  const fyo = await company('private-foundation');
  await entry(fyo, '2025-12-31', [
    ['1010', 100000, 0],
    ['3100', 0, 100000],
  ]);
  const paid = await entry(fyo, '2026-04-15', [
    ['5500', 3000, 0],
    ['1010', 0, 3000],
  ]);
  const d = await grant(
    fyo,
    {
      grantee: CLINIC,
      recipientStatus: 'PC',
      purpose: 'Free dental clinic days, spring 2026',
      approvedOn: '2026-04-01',
      amount: fyo.pesa(4000),
    },
    [{ kind: 'payment', journalEntry: String(paid.name) }]
  );
  const g = await fyo.doc.getDoc(ModelNameEnum.Grant, d);
  await g.load();
  await g.append('entries', {
    kind: 'reduction',
    amount: fyo.pesa(1000),
    date: '2026-06-30',
  } as Any);
  await g.sync();

  const one = await tool(fyo, 'get_grant', { name: d });
  t.deepEqual(
    [
      one.history,
      one.entries.map((e: Any) => [e.kind, e.entry, e.date, e.amount, e.state]),
      one.entries.map((e: Any) => e.words),
    ],
    [
      'Approved 2026-04-01 · 4,000.00 · paid 3,000.00 · 0.00 left · reduced 1,000.00 on 2026-06-30',
      [
        ['payment', String(paid.name), '2026-04-15', '3000.00', 'posted'],
        ['reduction', null, '2026-06-30', '1000.00', 'recorded'],
      ],
      [
        `Payment ${paid.name}, 2026-04-15, 3,000.00, posted`,
        'Reduction, 2026-06-30, 1,000.00, recorded with no entry (nothing was booked as payable)',
      ],
    ],
    "the reduction with no entry is listed, in the grant's order, with its own amount and date"
  );
  t.end();
});

test('a company that has never been a private foundation: the list is refused', async (t) => {
  const fyo = await company('nonprofit');
  const r = await tool(fyo, 'get_grants', {});
  t.deepEqual(
    r.refused,
    [
      'BUSINESS_RULE_VIOLATION',
      'NOT_A_FOUNDATION',
      neverFoundationWords('Grant Read Sample nonprofit (synthetic)'),
    ],
    'NOT_A_FOUNDATION, in the list’s words'
  );
  t.end();
});

test('close the companies', async (t) => {
  for (const fyo of opened) await fyo.close();
  delete process.env.PACIOLI_APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  t.end();
});
