/**
 * Issue 241, round 2a: the owner's covenant setting (spec 06 §4.6).
 *
 * - nothing saved: GET settings and get_covenants give no sets;
 * - the owner saves one lender's set: one approver action, its row carrying
 *   it; shown in GET settings with its version and day; get_covenants
 *   expands a named group to its leaves, and a child added later joins
 *   without a new save;
 * - append-only: nothing changed records nothing; a later save wins and the
 *   history stays; a set with no covenants is in force; a saved row is never
 *   changed or deleted;
 * - refusals name their field and save nothing;
 * - the owner only: a named approver OWNER_ONLY, a viewer
 *   VIEWER_NOT_ALLOWED, the agent key FORBIDDEN, a Delegate with the
 *   owner's key OWNER_ONLY (B4); the agent's set_covenants is FORBIDDEN.
 *
 * Synthetic data only: a Singapore company named "(synthetic)".
 */
import test from 'tape';
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import { NewCompanyOptions, resolveSetupWizardOptions } from 'server/core';
import { makeCredential } from 'server/credentials';
import setupInstance from 'setup/setupInstance';
import { getTestFyo } from 'tests/helpers';
import { handleApprovalsRequest } from '../approverHttp';
import { runInCompany } from '../companyContext';
import { COVENANT_SET, setCovenants } from '../covenants';
import { invokeAgentTool } from '../invoke';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const APPROVER_TOKEN = 'test-approver-token-covenants-241-00001';
const AGENT_TOKEN = 'test-agent-token-covenants-241-000000001';
const owner = {
  approverId: 'Owner (synthetic)',
  approverKind: 'human',
  reason: "the bank's facility letter (synthetic)",
};
const opened: Fyo[] = [];
let C: Fyo;
let group = '';

const call = (
  fyo: Fyo,
  method: 'GET' | 'POST',
  body: Record<string, unknown> | null,
  token = APPROVER_TOKEN
) =>
  handleApprovalsRequest(
    {
      method,
      action: 'settings',
      query: {},
      body: body ?? undefined,
      headers: { authorization: `Bearer ${token}` },
    },
    { getFyo: () => fyo }
  ).then(
    (r) => r as { status: number; payload: Any },
    (e) => ({ status: 0, payload: { error: e } })
  );
const save = (
  covenants: unknown,
  token?: string,
  who: Record<string, unknown> = owner
) => call(C, 'POST', { covenants, ...who }, token);
/** A refusal: its code, message and details, thrown or answered. */
const errOf = (r: { payload: Any }) => {
  const p = r.payload;
  if (p.error instanceof Error) return p.error as Any;
  if (p.success !== false) return null;
  return { code: p.code, message: p.error, details: p.details };
};
const rows = async () =>
  (await C.db.getAllRaw(COVENANT_SET, {
    fields: ['name', 'lender', 'value', 'approverId', 'reason', 'actionId'],
    orderBy: 'name',
    order: 'asc',
  })) as Any[];
const actions = async () =>
  (await C.db.getAllRaw('ApproverAction', {
    fields: ['name'],
    filters: { action: 'set_covenants' },
  })) as Any[];
const counts = async () => [(await rows()).length, (await actions()).length];
const read = async () => {
  const r = (await invokeAgentTool(C, 'get_covenants', {})) as Any;
  return r.result;
};

/** Bank D's set (spec 6.3), its loans named by a group. */
const bankD = () => ({
  lender: 'Bank D',
  covenants: [
    {
      measure: 'currentRatio',
      comparator: '>=',
      threshold: '1.50',
      testFrequency: 'quarterly',
    },
    {
      measure: 'debtToEquity',
      comparator: '<=',
      threshold: '2.00',
      testFrequency: 'quarterly',
    },
    {
      measure: 'dscr',
      comparator: '>=',
      threshold: '1.25',
      testFrequency: 'quarterly',
    },
    {
      measure: 'minimumCash',
      comparator: '>=',
      threshold: '100000',
      testFrequency: 'monthly',
    },
  ],
  loanAccounts: [group, 'Loans-Non Current'],
  interestAccounts: ['Interest on Loan'],
  nextTwelveMonthsDebtService: { amount: '148000', statedOn: '2026-12-31' },
  note: 'facility letter of 2026-01-15 (synthetic)',
});

async function account(
  name: string,
  parentAccount: string,
  rootType: string,
  isGroup = false
) {
  await C.doc
    .getNewDoc(ModelNameEnum.Account, {
      name,
      parentAccount,
      rootType,
      isGroup,
    })
    .sync();
}

test('setup: tokens; company C with a loan group of two leaves', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  process.env.PACIOLI_AGENT_TOOL_TOKEN = AGENT_TOKEN;
  C = getTestFyo();
  const options = await resolveSetupWizardOptions(C, {
    country: 'Singapore',
    companyName: 'Covenant Sample Pte. Ltd. (synthetic)',
    bankName: 'Sample Bank',
    fiscalYearStart: '2026-01-01',
    fiscalYearEnd: '2026-12-31',
  } as NewCompanyOptions);
  await setupInstance(':memory:', options, C);
  opened.push(C);
  const [secured] = (await C.db.getAllRaw('Account', {
    fields: ['parentAccount'],
    filters: { name: 'Secured Loans' },
  })) as Any[];
  group = 'Bank D Facilities';
  await account(group, String(secured.parentAccount), 'Liability', true);
  await account('Term Loan D', group, 'Liability');
  await account('Revolving Credit D', group, 'Liability');
  t.pass('set up');
  t.end();
});

test('nothing saved: GET settings and get_covenants give no sets', async (t) => {
  const r = await call(C, 'GET', null);
  t.deepEqual(r.payload.settings?.covenants ?? r.payload.covenants, []);
  t.deepEqual(await read(), { count: 0, sets: [] });
  t.end();
});

let first: Any;
test('the owner saves: one action, its row carries it; GET settings and get_covenants show it', async (t) => {
  const r = await save(bankD());
  t.equal(errOf(r), null, 'saved');
  first = r.payload.covenantsRequest;
  t.ok(first?.changed, 'changed');
  t.ok(/^APA-\d+$/.test(first.actionId), first.actionId);
  t.equal(
    first.words,
    `Saved 4 covenants for Bank D: current ratio at least 1.50, tested quarterly; debt to equity at most 2.00, tested quarterly; debt service cover (DSCR) at least 1.25, tested quarterly; minimum cash at least 100000, tested monthly. Recorded as ${first.actionId}.`
  );
  const [row] = await rows();
  t.deepEqual(
    [row.lender, row.approverId, row.reason, row.actionId],
    ['Bank D', owner.approverId, owner.reason, first.actionId],
    'the row carries the action'
  );
  t.deepEqual(await counts(), [1, 1]);
  const got = await call(C, 'GET', null);
  const sets = got.payload.settings?.covenants ?? got.payload.covenants;
  t.equal(sets.length, 1);
  t.deepEqual(
    [
      sets[0].lender,
      sets[0].actionId,
      /^\d{4}-\d{2}-\d{2}$/.test(sets[0].savedOn),
    ],
    ['Bank D', first.actionId, true],
    'with its version and the day it was saved'
  );
  const a = await read();
  t.equal(a.count, 1);
  const s = a.sets[0];
  t.deepEqual(
    s.covenants[1],
    {
      measure: 'debtToEquity',
      comparator: '<=',
      threshold: '2.00',
      testFrequency: 'quarterly',
      basis: 'totalLiabilities',
    },
    'debt to equity on total liabilities unless another basis is given'
  );
  t.deepEqual(
    [s.incomeTaxAccounts, s.depreciationAccounts, s.amortisationAccounts],
    [null, null, null],
    'lists not named stay null: the pack defaults apply'
  );
  t.deepEqual(
    s.leaves,
    {
      loanAccounts: ['Revolving Credit D', 'Term Loan D', 'Loans-Non Current'],
      interestAccounts: ['Interest on Loan'],
    },
    'a group is read as its leaves'
  );
  t.deepEqual(s.nextTwelveMonthsDebtService, {
    amount: '148000',
    statedOn: '2026-12-31',
  });
  await account('Equipment Loan D', group, 'Liability');
  t.deepEqual(
    (await read()).sets[0].leaves.loanAccounts,
    [
      'Equipment Loan D',
      'Revolving Credit D',
      'Term Loan D',
      'Loans-Non Current',
    ],
    'a child added later joins without a new save'
  );
  t.deepEqual(await counts(), [1, 1], 'and nothing was saved for it');
  t.end();
});

test('append-only: nothing changed records nothing; a later save wins, the history stays; no covenants stops the testing', async (t) => {
  const same = await save(bankD());
  t.deepEqual(
    [
      same.payload.covenantsRequest.changed,
      same.payload.covenantsRequest.actionId,
    ],
    [false, null]
  );
  t.deepEqual(await counts(), [1, 1], 'nothing recorded');
  const lowered = bankD();
  lowered.covenants[3].threshold = '80000';
  const r = await save(lowered);
  const second = r.payload.covenantsRequest;
  t.ok(second.changed && second.actionId !== first.actionId, 'a new version');
  t.deepEqual(await counts(), [2, 2], 'a new row; the first stays');
  const s = (await read()).sets[0];
  t.deepEqual(
    [s.actionId, s.covenants[3].threshold],
    [second.actionId, '80000'],
    'the latest row is in force'
  );
  const other = await save({
    lender: 'Lender E',
    covenants: [
      {
        measure: 'minimumCash',
        comparator: '>=',
        threshold: '50000',
        testFrequency: 'monthly',
      },
    ],
  });
  t.equal(errOf(other), null);
  t.deepEqual(
    (await read()).sets.map((x: Any) => x.lender),
    ['Bank D', 'Lender E'],
    'one set per lender, in the order first saved'
  );
  const stop = await save({ lender: 'Lender E', covenants: [] });
  t.equal(
    stop.payload.covenantsRequest.words,
    `Saved: Lender E has no covenants to test. Recorded as ${stop.payload.covenantsRequest.actionId}.`
  );
  const e = (await read()).sets.find((x: Any) => x.lender === 'Lender E');
  t.deepEqual(e.covenants, [], 'in force, with nothing to test');

  const [row] = await rows();
  const doc = await C.doc.getDoc(COVENANT_SET, row.name);
  let changeRefused = '';
  try {
    await doc.set('reason', 'edited');
    await doc.sync();
  } catch (err) {
    changeRefused = (err as Error).message;
  }
  t.ok(/never changed/.test(changeRefused), `a saved row: ${changeRefused}`);
  let deleteRefused = '';
  try {
    await C.doc.getDoc(COVENANT_SET, row.name).then((d) => d.delete());
  } catch (err) {
    deleteRefused = (err as Error).message;
  }
  t.ok(/never deleted/.test(deleteRefused), deleteRefused);
  t.equal((await rows())[0].reason, owner.reason, 'unchanged');
  t.end();
});

test('refusals: each names its field and saves nothing', async (t) => {
  const before = await counts();
  // The page says a refusal in the reader's words by its code (refusal).
  const cases: [string, Any, string, RegExp, string?][] = [
    [
      'no lender',
      { ...bankD(), lender: '  ' },
      'covenants.lender',
      /must not be empty/,
    ],
    [
      'an account not in the chart',
      { ...bankD(), interestAccounts: ['Interest Paid'] },
      'covenants.interestAccounts[0]',
      /"Interest Paid" isn't in this company's chart of accounts/,
      'notInChart',
    ],
    [
      // Verifier r2a S4-1: a repeat dropped, the bad name keeps its own index.
      'a repeated name, then one not in the chart: its own index',
      {
        ...bankD(),
        loanAccounts: ['Term Loan D', 'Term Loan D', 'No Such Account'],
      },
      'covenants.loanAccounts[2]',
      /"No Such Account" isn't in this company's chart of accounts/,
      'notInChart',
    ],
    [
      // Verifier r2a S4-4: minimum cash is a floor.
      'minimum cash at most',
      {
        ...bankD(),
        covenants: [
          {
            measure: 'minimumCash',
            comparator: '<=',
            threshold: '100000',
            testFrequency: 'monthly',
          },
        ],
      },
      'covenants.covenants[0].comparator',
      /minimum cash is a floor/,
      'minimumAtLeast',
    ],
    [
      'a loan account that is not a liability',
      { ...bankD(), loanAccounts: ['Interest on Loan'] },
      'covenants.loanAccounts[0]',
      /"Interest on Loan" is an expense account, and loan accounts are liability accounts/,
      'rootType',
    ],
    [
      'an interest account that is not an expense',
      { ...bankD(), interestAccounts: ['Secured Loans'] },
      'covenants.interestAccounts[0]',
      /"Secured Loans" is a liability account, and interest accounts are expense accounts/,
      'rootType',
    ],
    [
      'a threshold of 0',
      {
        ...bankD(),
        covenants: [
          {
            measure: 'currentRatio',
            comparator: '>=',
            threshold: '0',
            testFrequency: 'monthly',
          },
        ],
      },
      'covenants.covenants[0].threshold',
      /greater than zero/,
    ],
    [
      'a measure twice',
      {
        ...bankD(),
        covenants: [
          {
            measure: 'quickRatio',
            comparator: '>=',
            threshold: '1',
            testFrequency: 'monthly',
          },
          {
            measure: 'quickRatio',
            comparator: '>=',
            threshold: '1.2',
            testFrequency: 'annually',
          },
        ],
      },
      'covenants.covenants[1].measure',
      /quick ratio is already in this set: each measure appears once/,
      'measureTwice',
    ],
    [
      'a basis on another measure',
      {
        ...bankD(),
        covenants: [
          {
            measure: 'currentRatio',
            comparator: '>=',
            threshold: '1',
            testFrequency: 'monthly',
            basis: 'borrowings',
          },
        ],
      },
      'covenants.covenants[0].basis',
      /for debt to equity only/,
      'basisOnlyDebt',
    ],
    [
      'DSCR with no loan accounts',
      { ...bankD(), loanAccounts: [] },
      'covenants.loanAccounts',
      /name the loan accounts/,
      'needsAccounts',
    ],
    [
      'debt to equity on borrowings with no loan accounts',
      {
        lender: 'Lender F',
        covenants: [
          {
            measure: 'debtToEquity',
            comparator: '<=',
            threshold: '3',
            testFrequency: 'annually',
            basis: 'borrowings',
          },
        ],
      },
      'covenants.loanAccounts',
      /debt to equity on borrowings reads the loan accounts: name the loan accounts/,
      'needsAccounts',
    ],
  ];
  for (const [what, body, field, words, refusal] of cases) {
    const e = errOf(await save(body));
    t.deepEqual(
      [e?.code, e?.details?.field, e?.details?.refusal],
      ['VALIDATION_ERROR', field, refusal],
      `${what}: ${field}${refusal ? `, ${refusal}` : ''}`
    );
    t.ok(words.test(String(e?.message)), `${what}: ${String(e?.message)}`);
  }
  t.deepEqual(await counts(), before, 'nothing saved');
  t.end();
});

test('the owner only: a named approver, a viewer, the agent key and a Delegate are refused', async (t) => {
  const people: Record<string, string> = {};
  for (const [kind, fullName] of [
    ['approver', 'Finance Manager (synthetic)'],
    ['viewer', 'Board Member (synthetic)'],
  ] as const) {
    const made = await makeCredential(C, { kind, fullName }, {
      approverId: owner.approverId,
      approverKind: 'human',
      reason: owner.reason,
    } as never);
    people[kind] = made.token;
  }
  const before = await counts();
  const co = {
    id: 'main',
    fyo: () => C,
    approverToken: () => APPROVER_TOKEN,
    agentToken: () => AGENT_TOKEN,
  };
  const got: unknown[] = [];
  for (const token of [people.approver, people.viewer, AGENT_TOKEN]) {
    const r = await runInCompany(co, () => save(bankD(), token));
    got.push(errOf(r)?.code ?? r.status);
  }
  t.deepEqual(got, ['OWNER_ONLY', 'VIEWER_NOT_ALLOWED', 'FORBIDDEN']);
  // B4: the settings body accepts a Delegate; this key refuses one itself.
  const settingsBefore = (await call(C, 'GET', null)).payload;
  const delegate = errOf(
    await runInCompany(co, () =>
      save(bankD(), APPROVER_TOKEN, {
        ...owner,
        approverKind: 'delegate',
        timeZone: 'Asia/Tokyo',
      })
    )
  );
  t.deepEqual(
    [delegate?.code, delegate?.details?.field],
    ['OWNER_ONLY', 'approverKind'],
    'a Delegate with the owner key: OWNER_ONLY'
  );
  t.ok(
    /Nothing was saved\.$/.test(String(delegate?.message)),
    delegate?.message
  );
  t.deepEqual(
    (await call(C, 'GET', null)).payload,
    settingsBefore,
    'the time zone given in the same body was not saved either'
  );
  // Verifier r2a S4-2: setCovenants refuses a Delegate itself, without the
  // route (each layer pinned on its own).
  const direct = (await setCovenants(C, {
    ...(bankD() as Any),
    lender: 'Lender H',
    approverId: owner.approverId,
    approverKind: 'delegate',
    reason: owner.reason,
  }).catch((e) => e)) as Any;
  t.deepEqual(
    [direct.code, direct.details?.field],
    ['OWNER_ONLY', 'approverKind'],
    'setCovenants called directly with a Delegate: OWNER_ONLY'
  );
  const agent = (await invokeAgentTool(C, 'set_covenants', {}).catch(
    (e) => e
  )) as Any;
  t.deepEqual(
    [
      agent.code,
      /only the owner saves a lender's covenants/.test(agent.message),
    ],
    ['FORBIDDEN', true],
    "the agent's set_covenants: FORBIDDEN, naming where the owner does it"
  );
  t.deepEqual(await counts(), before, 'nothing saved');
  t.end();
});

test('no internal names in the words returned', async (t) => {
  const r = await save({ ...bankD(), lender: 'Lender G' });
  const words = String(r.payload.covenantsRequest.words);
  t.notOk(/#\d|\bround\b|CovenantSet|\bB4\b|issue/i.test(words), words);
  t.end();
});

test('a latest row that cannot be read: the lender stays, nothing tested, never the older set', async (t) => {
  // Verifier r2a S4-4. Written past the model (the db), as a damaged file
  // would hold it.
  const latest = (await rows()).filter((r) => r.lender === 'Bank D').pop();
  await C.db.update(COVENANT_SET, { name: latest.name, value: '{not json' });
  const set = (await read()).sets.find((x: Any) => x.lender === 'Bank D');
  t.deepEqual(
    [set?.unreadable, set?.covenants],
    [true, []],
    'unreadable, with no covenants: the older set does not come back'
  );
  const before = await counts();
  const r = await save({ lender: 'Bank D', covenants: [] });
  t.deepEqual(
    [r.payload.covenantsRequest?.changed, await counts()],
    [true, [before[0] + 1, before[1] + 1]],
    'saving again records, even a set with no covenants'
  );
  t.notOk(
    (await read()).sets.find((x: Any) => x.lender === 'Bank D')?.unreadable,
    'and the new row reads'
  );
  t.end();
});

test('close', async (t) => {
  for (const f of opened) await f.close();
  t.end();
});
