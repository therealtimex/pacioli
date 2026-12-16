/**
 * Issue 138 (task vn9 piece 2): the Household page's card for the owner's
 * money, and the answers given on it.
 *
 * - The clock is 1 January 2027 in Vietnam (still 31 December in UTC): the
 *   period bar has moved to 2027, the card stays on 2026, whose settlement
 *   is due on 31 March 2027 (Product/UX vn9 ask 1 S2-1; the lead's must).
 * - An answer is the owner's or a named approver's. No agent tool sets one,
 *   and it posts, approves and cancels nothing (the lead).
 * - Costs and sales keep their own figures, never netted (the lead).
 *
 * Synthetic names and amounts only (rule 9).
 */
import { readdirSync, readFileSync } from 'fs';
import path from 'path';
import { Fyo } from 'fyo';
import { makeCredential } from 'server/credentials';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { pinClock } from 'tests/pinClock';
import { handleApprovalsRequest } from '../approverHttp';
import { decideBatch } from '../batches';
import { runInCompany } from '../companyContext';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { AGENT_TOOLS } from '../registry';
import { handleViewRequest } from '../viewHttp';

pinClock('2027-01-01T00:30:00+07:00');

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const TOKEN = 'test-approver-token-vn9-answers-0123456789';
const AGENT = 'test-agent-token-vn9-answers-0123456789';
process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
const M = (n: number) => `${Math.round(n * 1e6)}.00`;
const ROUTE = 'household-owner-answer';
const decision = {
  decision: 'approve' as const,
  approverId: 'chu',
  approverKind: 'human' as const,
  reason: 'ok',
};
let seq = 0;

const http = async (fyo: Fyo, req: Any, token = TOKEN) =>
  (await handleApprovalsRequest(
    {
      method: 'POST',
      query: {},
      headers: { authorization: `Bearer ${token}` },
      ...req,
    } as Any,
    { getFyo: () => fyo } as Any
  )) as Any;
const answer = (fyo: Fyo, name: string, value: string, more: Any = {}) =>
  http(
    fyo,
    {
      id: ROUTE,
      body: {
        schemaName: 'JournalEntry',
        name,
        answer: value,
        approverId: 'Chủ Hộ',
        approverKind: 'human',
        reason: 'trả lời trên trang',
        ...more.body,
      },
    },
    more.token
  );
const tool = async (fyo: Fyo, name: string, input: Any) =>
  (await invokeAgentTool(fyo, name, input)).result as Any;
const write = (fyo: Fyo, name: string, input: Any) =>
  tool(fyo, name, {
    idempotencyKey: `vn9-answers-${++seq}`,
    agentId: 'agent',
    reason: 'owner answers test',
    ...input,
  });
/** The Household page with its period bar on 2027. */
const page = async (fyo: Fyo, token = TOKEN) => {
  const r = (await handleViewRequest(
    {
      method: 'GET',
      route: 'household',
      query: { from: '2027-01-01', to: '2027-12-31' },
      headers: { authorization: `Bearer ${token}` },
    } as Any,
    { getFyo: () => fyo } as Any
  )) as Any;
  if (r.status !== 200) throw new Error(JSON.stringify(r.payload));
  return r.payload.household as Any;
};

async function post(fyo: Fyo, name: string) {
  const req = await write(fyo, 'request_batch_approval', {
    documents: [{ schemaName: 'JournalEntry', name }],
  });
  await decideBatch(fyo, req.batch.id, decision, TOKEN);
  await write(fyo, 'submit_batch', { batchId: req.batch.id });
}
async function je(
  fyo: Fyo,
  date: string,
  userRemark: string,
  lines: [string, number][]
) {
  const d = await write(fyo, 'create_draft_journal_entry', {
    date,
    userRemark,
    lines: lines.map(([account, v]) => ({
      account,
      ...(v > 0 ? { debit: M(v) } : { credit: M(-v) }),
    })),
  });
  await post(fyo, d.name);
  return d.name as string;
}

/** Sales 1,500 m, goods 900 m; 55 m of costs and 50 m of sales to ask. */
async function household(name: string) {
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  await setupInstance(
    ':memory:',
    await resolveSetupWizardOptions(fyo, {
      companyName: name,
      bankName: 'NH Thử',
      country: 'Vietnam',
      currency: 'VND',
      organizationType: 'household',
      fiscalYearStart: '2026-01-01',
      fiscalYearEnd: '2026-12-31',
    } as Any),
    fyo
  );
  const r = await http(fyo, {
    action: 'settings',
    body: {
      timeZone: 'Asia/Ho_Chi_Minh',
      householdTaxStatus: {
        status: 'taxableIncome',
        effectiveFrom: '2026-01-01',
      },
      approverId: 'Chủ Hộ',
      approverKind: 'human',
      reason: 'thử',
    },
  });
  if (r.status !== 200) throw new Error(JSON.stringify(r.payload));
  await je(fyo, '2026-03-10', 'Bán hàng', [
    ['1121', 1500],
    ['5111', -1500],
  ]);
  await je(fyo, '2026-03-11', 'Giá vốn', [
    ['632', 900],
    ['1561', -900],
  ]);
  const cash = await je(fyo, '2026-04-01', 'Chủ hộ rút tiền', [
    ['6422', 30],
    ['1121', -30],
  ]);
  const school = await je(fyo, '2026-05-01', 'Tiền học của con', [
    ['6422', 25],
    ['1121', -25],
  ]);
  const sale = await je(fyo, '2026-06-01', 'Chủ hộ nộp tiền', [
    ['1121', 50],
    ['5111', -50],
  ]);
  return { fyo, cash, school, sale };
}
const count = async (fyo: Fyo, schema: string) =>
  ((await fyo.db.getAllRaw(schema, { fields: ['name'] })) as Any[]).length;
const names = (list: Any[]) => list.map((d) => d.referenceName);

test('on 1 January the card still asks about 2026, the year whose settlement is due', async (t) => {
  const { fyo, cash, school, sale } = await household('Hộ Thử Đầu Năm');
  const h = await page(fyo);
  t.deepEqual(
    [h.from, h.returns.year, h.ownerMoney.year],
    ['2027-01-01', 2026, 2026],
    'the period bar is on 2027; the returns and the card on 2026'
  );
  t.deepEqual(
    [h.ownerMoney.from, h.ownerMoney.to],
    ['2026-01-01', '2026-12-31'],
    'the whole year'
  );
  const q = h.ownerMoney.toCheck;
  t.deepEqual(
    [names(q.costs.documents), names(q.revenue.documents), q.unanswered],
    [[cash, school], [sale], 3],
    'the questions are still there'
  );

  // Apart: income 1,550 − 955 = 595 m, 15 % less 30 % = 62.475 m.
  t.deepEqual(
    [q.costs.effect.pitAsBooked, q.costs.effect.pitIfAllOwners],
    [M(62.475), M(68.25)],
    'the costs alone: 650 m, the tax goes up'
  );
  t.deepEqual(
    [q.revenue.effect.pitAsBooked, q.revenue.effect.pitIfAllOwners],
    [M(62.475), M(57.225)],
    'the sale alone: 545 m, the tax goes down'
  );
  t.notOk('effect' in q, 'no figure for both together');
  t.ok(/If all 2 are/.test(q.costs.effectWords.en), 'says how many');
  t.ok(/If this entry is/.test(q.revenue.effectWords.en), 'one: this entry');
  await fyo.close();
  t.end();
});

test('an answer: recorded, read by the agent, and nothing in the books moves', async (t) => {
  const { fyo, cash, school, sale } = await household('Hộ Thử Trả Lời');
  const books = async () => [
    await count(fyo, 'AccountingLedgerEntry'),
    await count(fyo, 'JournalEntry'),
    await count(fyo, 'AgentApproval'),
    await count(fyo, 'AgentApprovalBatch'),
    JSON.stringify(
      await tool(fyo, 'get_trial_balance', {
        fromDate: '2026-01-01',
        toDate: '2026-12-31',
      })
    ),
    JSON.stringify(
      (
        await tool(fyo, 'get_accounting_book', {
          book: 'VN-S2c-HKD',
          fromDate: '2026-01-01',
          toDate: '2026-12-31',
        })
      ).sections
    ),
  ];
  const before = await books();

  const r = await answer(fyo, school, 'business');
  t.equal(r.status, 200);
  t.equal(r.payload.ownerAnswer.changed, true);
  let q = (await page(fyo)).ownerMoney.toCheck;
  t.deepEqual(
    [
      names(q.costs.documents),
      q.answered.map((d: Any) => [d.referenceName, d.side, d.answer.by]),
      q.count,
      q.unanswered,
    ],
    [[cash], [[school, 'costs', 'Chủ Hộ']], 2, 2],
    'the business’s: out of the question, kept as answered'
  );
  t.equal(
    q.costs.effect.pitIfAllOwners,
    M(65.625),
    'and out of the figure: 625 m if the 30 m is the owner’s'
  );

  await answer(fyo, cash, 'owner');
  // The settlement's note says how many of them are still to answer.
  const note = async () =>
    (
      await tool(fyo, 'get_household_income_settlement', { year: 2026 })
    ).notes.find((n: Any) => n.key === 'ownerToCheck').words.en as string;
  t.ok(
    /^2 entries .*before you file\. 1 still to answer\.$/.test(await note()),
    'one of two answered the owner’s'
  );
  await answer(fyo, sale, 'owner');
  t.ok(
    /before you file\. Answered: the owner’s money\./.test(await note()),
    'both: none still to answer'
  );
  await answer(fyo, sale, 'undone');
  q = (await page(fyo)).ownerMoney.toCheck;
  t.deepEqual(
    [q.costs.documents[0].answer.answer, q.count, q.unanswered],
    ['owner', 2, 1],
    'the owner’s: still counted until corrected, no longer unanswered'
  );
  const seen = await tool(fyo, 'get_household_owner_money', {
    fromDate: '2026-01-01',
    toDate: '2026-12-31',
  });
  t.deepEqual(seen.toCheck, q, 'the agent reads the same answers');

  t.equal(
    (await answer(fyo, cash, 'owner')).payload.ownerAnswer.changed,
    false,
    'the same answer again records nothing'
  );
  await answer(fyo, school, 'undone');
  q = (await page(fyo)).ownerMoney.toCheck;
  t.deepEqual(
    [names(q.costs.documents), q.answered],
    [[cash, school], []],
    'Undo brings it back'
  );
  t.deepEqual(
    (
      (await fyo.db.getAllRaw('HouseholdOwnerAnswer', {
        fields: ['name', 'answer'],
        orderBy: 'name',
        order: 'asc',
      })) as Any[]
    ).map((x) => x.answer),
    ['business', 'owner', 'owner', 'undone', 'undone'],
    'each answer kept, none rewritten'
  );
  t.deepEqual(await books(), before, 'no posting, draft or approval moved');
  await fyo.close();
  t.end();
});

test('who may answer, and what about', async (t) => {
  const { fyo, cash } = await household('Hộ Thử Quyền');
  const other = await je(fyo, '2026-07-01', 'Tiền điện', [
    ['6422', 3],
    ['1121', -3],
  ]);
  const no = await answer(fyo, other, 'owner');
  t.deepEqual(
    [no.status, no.payload.details?.reason],
    [422, 'NOT_ASKED'],
    'an entry Pacioli doesn’t ask about'
  );
  t.equal(
    (await answer(fyo, 'JV-9999', 'owner')).payload.details?.reason,
    'NOT_ASKED',
    'nor one that doesn’t exist'
  );
  t.equal((await answer(fyo, cash, 'maybe')).status, 400, 'nor another answer');
  // Recorded as who it was: never a Delegate's answer as a person's.
  const kinds = async () =>
    (
      (await fyo.db.getAllRaw('ApproverAction', {
        fields: ['name', 'approverKind', 'approverId'],
        filters: { action: 'answer_household_owner_money' },
        orderBy: 'name',
        order: 'asc',
      })) as Any[]
    ).map((r) => [r.approverKind, r.approverId]);
  const as = (approverKind: string, approverId: string, value: string) =>
    answer(fyo, cash, value, { body: { approverKind, approverId } });
  t.equal((await as('delegate', 'delegate-thu', 'owner')).status, 200);
  t.equal((await as('human', 'Chủ Hộ', 'undone')).status, 200);
  t.deepEqual(
    await kinds(),
    [
      ['delegate', 'delegate-thu'],
      ['human', 'Chủ Hộ'],
    ],
    'a Delegate’s answer as a Delegate’s, the owner’s as a person’s'
  );
  t.equal(
    (await answer(fyo, cash, 'owner', { body: { approverKind: undefined } }))
      .status,
    400,
    'and with the owner’s key, who answers must be said'
  );

  await runInCompany(
    {
      id: 'main',
      fyo: () => fyo,
      approverToken: () => TOKEN,
      agentToken: () => AGENT,
    } as Any,
    async () => {
      const sign = async (kind: string, fullName: string) => {
        const made = (await makeCredential(
          fyo,
          { kind, fullName } as Any,
          {
            approverId: 'Chủ Hộ',
            approverKind: 'human',
            reason: 'thử',
          } as Any
        )) as Any;
        // Never undefined: the helpers would use the owner's key.
        if (!made.token) throw new Error('no sign-in token');
        return made.token as string;
      };
      const viewer = await sign('viewer', 'Người Xem');
      const approver = await sign('approver', 'Lan Mẫu');
      t.equal(
        (await answer(fyo, cash, 'owner', { token: viewer })).status,
        403,
        'a viewer can’t'
      );
      t.ok(
        [401, 403].includes(
          (await answer(fyo, cash, 'owner', { token: AGENT })).status
        ),
        'the agent’s key can’t'
      );
      t.equal(
        (await page(fyo, viewer)).ownerMoney.toCheck.unanswered,
        3,
        'a viewer reads the questions, unanswered still'
      );
      const ok = await answer(fyo, cash, 'owner', {
        token: approver,
        body: { approverId: undefined, approverKind: undefined },
      });
      t.equal(ok.status, 200, 'a named approver can');
      t.equal(
        (await page(fyo)).ownerMoney.toCheck.costs.documents[0].answer.by,
        'Lan Mẫu',
        'in their sign-in’s name'
      );
      t.equal((await kinds()).pop()?.[0], 'human', 'as a person');
      t.equal(
        (
          await answer(fyo, cash, 'undone', {
            token: approver,
            body: { approverId: undefined, approverKind: 'delegate' },
          })
        ).status,
        400,
        'never as a Delegate'
      );
      t.equal(
        (
          await answer(fyo, cash, 'undone', {
            token: approver,
            body: { approverId: 'Chủ Hộ' },
          })
        ).status,
        400,
        'and in no other'
      );
    }
  );
  await fyo.close();
  t.end();
});

test('a correction waiting: named on the row, and the answer holds until it is decided', async (t) => {
  const { fyo, cash } = await household('Hộ Thử Sửa');
  await answer(fyo, cash, 'owner');
  const req = await write(fyo, 'request_approval', {
    schemaName: 'JournalEntry',
    name: cash,
    action: 'cancel',
  });
  const id = req.approval?.id ?? req.id;
  t.deepEqual(
    (await page(fyo)).ownerMoney.toCheck.costs.documents[0].correction,
    { approval: id, status: 'pending' },
    'the row names the request'
  );
  const no = await answer(fyo, cash, 'undone');
  t.deepEqual(
    [no.status, no.payload.details?.reason, no.payload.details?.approval],
    [422, 'CORRECTION_WAITING', id],
    'the answer can’t be taken back under it'
  );
  await http(fyo, { id, action: 'decide', body: decision });
  await write(fyo, 'cancel_document', {
    schemaName: 'JournalEntry',
    name: cash,
  });
  const right = await write(fyo, 'create_draft_household_owner_money', {
    kind: 'takenOut',
    amount: M(30),
    date: '2026-04-01',
    account: '1121',
  });
  await post(fyo, right.journalEntry.name);
  const m = (await page(fyo)).ownerMoney;
  t.deepEqual(
    [
      names(m.toCheck.costs.documents).includes(cash),
      m.takenOut.byKind.takenOut,
    ],
    [false, M(30)],
    'corrected: gone from the question, and under taken out'
  );
  await fyo.close();
  t.end();
});

test('no agent tool sets an answer', async (t) => {
  const e = (await invokeAgentTool(
    getTestFyo(),
    'answer_household_owner_money',
    {}
  ).catch((x) => x)) as Any;
  t.deepEqual(
    [e.code, e.details?.reason],
    ['FORBIDDEN', 'OWNER_ONLY'],
    'asked for by name: the owner’s'
  );
  t.deepEqual(
    Object.values(AGENT_TOOLS)
      .filter((x: Any) => x.kind !== 'read')
      .filter((x: Any) =>
        /HouseholdOwnerAnswer|ownerAnswer/i.test(JSON.stringify(x.input))
      )
      .map((x: Any) => x.name),
    [],
    'no write tool takes one'
  );
  // Only the approver surface reaches the writer.
  const root = path.join(__dirname, '../..');
  const users: string[] = [];
  const walk = (dir: string) => {
    for (const f of readdirSync(path.join(root, dir), {
      withFileTypes: true,
    })) {
      const p = `${dir}/${f.name}`;
      if (f.isDirectory()) {
        if (f.name !== 'tests' && f.name !== 'node_modules') walk(p);
      } else if (
        f.name.endsWith('.ts') &&
        /\b(setOwnerAnswer|answerHouseholdOwnerMoney|HOUSEHOLD_OWNER_ANSWER)\b/.test(
          readFileSync(path.join(root, p), 'utf8')
        )
      )
        users.push(p);
    }
  };
  for (const d of ['agent-tools', 'models', 'server']) walk(d);
  t.deepEqual(
    users.sort(),
    [
      'agent-tools/approverHttp.ts',
      'agent-tools/householdOwnerAnswers.ts',
      'agent-tools/householdOwnerCard.ts',
    ],
    'the writer is reached from the approver surface alone'
  );
  t.end();
});
