/**
 * #74 (agent r203c, the lead's decisions in team/ui-dev/api-request-74-u1.md):
 * the approver surface's three card-clearing routes, over HTTP.
 *
 * 1. GET /api/view/card-clearing: the card methods and get_card_clearing's
 *    answer; read as bank-lines is (owner, named approver, viewer); the
 *    agent key is refused.
 * 2. POST /api/approvals/card-clearing: the owner turns card clearing on
 *    (set_till_settings, audited); the agent key, a viewer and a named
 *    approver are refused; refusals keep details.reason.
 * 3. POST /api/card-clearing/payout: drafts through draft_card_payout and
 *    requests approval as a UI draft; it never posts. The agent key and a
 *    viewer are refused; PAYOUT_ABOVE_CLEARING and BANK_LINE_NOT_OPEN keep
 *    their details. Whether the drafter may approve it is #11's rule as it
 *    stands (selfApproved; SECOND_APPROVER_REQUIRED with a second approver
 *    required).
 * All names and figures are made up (rule 9).
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import { companyToday } from 'models/companyTimeZone';
import { companyFyo } from 'server/companies';
import { recordConfigAudit } from 'agent-tools/auditLog';
import { RunningServer, startServer } from 'server/app';
import test from 'tape';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-card74-'));
const dbPath = path.join(dir, 'pacioli.books.db');
const OWNER_KEY = 'card74-owner-approver-key-QRSTUVWXYZqrstuvwxyz01';
const AGENT = 'card74-agent-token-QRSTUVWXYZqrstuvwxyz0123456789';
const OWNER = 'Card Owner Example';
const saved = {
  approver: process.env.PACIOLI_APPROVER_TOKEN,
  agent: process.env.PACIOLI_AGENT_TOOL_TOKEN,
  claim: process.env.PACIOLI_SETUP_CLAIM_FILE,
};
let running: RunningServer | undefined;
const viewer = { id: '', token: '' };
const approver = { id: '', token: '', name: 'Card Approver Example' };
const n: Record<string, string> = {};

type Answer = { status: number; json: Any; text: string };

async function call(
  method: string,
  p: string,
  token: string | null,
  body?: unknown
): Promise<Answer> {
  const res = await fetch(`${running!.url}${p}`, {
    method,
    headers: {
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json: Any = {};
  try {
    json = text ? JSON.parse(text) : {};
  } catch {
    json = {};
  }
  return { status: res.status, json, text };
}

const codeOf = (r: Answer): string | undefined =>
  (r.json?.error && typeof r.json.error === 'object'
    ? r.json.error.code
    : undefined) ?? r.json?.code;
const detailsOf = (r: Answer): Any =>
  (r.json?.error && typeof r.json.error === 'object'
    ? r.json.error.details
    : undefined) ?? r.json?.details;

let seq = 0;
async function tool(name: string, input: Record<string, unknown>) {
  const r = await call('POST', `/api/agent-tools/${name}`, AGENT, {
    idempotencyKey: `card74-${++seq}`,
    agentId: 'card74-agent',
    reason: '#74 test',
    ...input,
  });
  if (!r.json.success) throw new Error(`${name}: ${r.text.slice(0, 400)}`);
  return r.json.result as Any;
}

const ownerAct = (extra: Record<string, unknown> = {}) => ({
  approverId: OWNER,
  approverKind: 'human',
  reason: '#74 test',
  ...extra,
});

const decide = (token: string, id: string, approverId: string) =>
  call('POST', `/api/approvals/${id}/decide`, token, {
    decision: 'approve',
    approverId,
    approverKind: 'human',
    reason: 'checked (synthetic)',
  });

/** A journal entry is posted (submitted), read from the company. */
const submitted = async (name: string): Promise<boolean> =>
  Boolean(await companyFyo()!.getValue('JournalEntry', name, 'submitted'));

test('setup: a US company, a viewer and a named approver', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = OWNER_KEY;
  process.env.PACIOLI_AGENT_TOOL_TOKEN = AGENT;
  delete process.env.PACIOLI_SETUP_CLAIM_FILE;
  running = await startServer({
    port: 0,
    dbPath,
    newCompany: {
      companyName: 'Card Routes Example Co (synthetic)',
      country: 'United States',
    },
  });
  const v = await call(
    'POST',
    '/api/approvals/credentials',
    OWNER_KEY,
    ownerAct({ kind: 'viewer', fullName: 'Card Viewer Example' })
  );
  Object.assign(viewer, { id: v.json.credential?.id, token: v.json.token });
  const a = await call(
    'POST',
    '/api/approvals/credentials',
    OWNER_KEY,
    ownerAct({ kind: 'approver', fullName: approver.name })
  );
  Object.assign(approver, { id: a.json.credential?.id, token: a.json.token });
  t.deepEqual([v.status, a.status], [201, 201], 'a viewer and an approver');
  const fyo = companyFyo()!;
  const leaf = async (filters: Record<string, unknown>) =>
    (
      (await fyo.db.getAllRaw('Account', {
        fields: ['name'],
        filters: { isGroup: false, ...filters },
        orderBy: 'name',
        order: 'asc',
      })) as Any[]
    )[0].name as string;
  n.income = await leaf({ rootType: 'Income' });
  n.bank = await leaf({ accountType: 'Bank' });
  n.day = await companyToday(fyo);
  t.end();
});

test('2. the owner turns card clearing on; the agent key, a viewer and a named approver cannot', async (t) => {
  const body = ownerAct({ cardClearing: { on: true } });
  const agent = await call('POST', '/api/approvals/card-clearing', AGENT, body);
  const view = await call(
    'POST',
    '/api/approvals/card-clearing',
    viewer.token,
    body
  );
  const appr = await call(
    'POST',
    '/api/approvals/card-clearing',
    approver.token,
    body
  );
  const none = await call('POST', '/api/approvals/card-clearing', null, body);
  t.deepEqual(
    [
      [agent.status, codeOf(agent)],
      [view.status, codeOf(view)],
      [appr.status, codeOf(appr)],
      none.status,
    ],
    [[403, 'FORBIDDEN'], [403, 'VIEWER_NOT_ALLOWED'], [403, 'OWNER_ONLY'], 401],
    'the agent key, a viewer, a named approver: refused; no key: 401'
  );
  t.equal(
    await companyFyo()!.db.exists('PaymentMethod', 'Card'),
    false,
    'nothing made by any of them'
  );

  const notCard = await call(
    'POST',
    '/api/approvals/card-clearing',
    OWNER_KEY,
    ownerAct({ cardClearing: { on: true, method: 'Bank' } })
  );
  t.deepEqual(
    [notCard.status, codeOf(notCard), detailsOf(notCard)?.reason],
    [400, 'VALIDATION_ERROR', 'NOT_A_CARD_METHOD'],
    'the owner, method Bank: refused, details.reason kept'
  );
  const off = await call(
    'POST',
    '/api/approvals/card-clearing',
    OWNER_KEY,
    ownerAct({ cardClearing: { on: false } })
  );
  t.deepEqual(
    [
      off.status,
      codeOf(off),
      (detailsOf(off)?.issues ?? []).map((i: Any) => i.field),
    ],
    [400, 'VALIDATION_ERROR', ['cardClearing.on']],
    'off: refused in words'
  );

  const approvalsBefore = await companyFyo()!.db.getAllRaw('AgentApproval', {
    fields: ['name', 'status'],
  });
  const on = await call(
    'POST',
    '/api/approvals/card-clearing',
    OWNER_KEY,
    body
  );
  // r203c2 (lead): the switch decides nothing: no approval is made or
  // changed, and its answer carries none.
  t.deepEqual(
    [
      await companyFyo()!.db.getAllRaw('AgentApproval', {
        fields: ['name', 'status'],
      }),
      'approval' in (on.json ?? {}),
    ],
    [approvalsBefore, false],
    'the switch decides nothing: no approval made or changed'
  );
  t.deepEqual(
    [
      on.status,
      on.json.cardClearing?.method,
      on.json.cardClearing?.clearingAccount?.name,
      on.json.cardClearing?.feeAccount?.name,
      typeof on.json.auditRecord,
    ],
    [
      200,
      {
        name: 'Card',
        account: 'Card Clearing',
        created: true,
        onClearing: true,
      },
      'Card Clearing',
      'Merchant Fees',
      'string',
    ],
    'the owner: on; the answer says what was made, audited'
  );
  const again = await call(
    'POST',
    '/api/approvals/card-clearing',
    OWNER_KEY,
    body
  );
  t.deepEqual(
    [again.status, again.json.cardClearing?.method?.created],
    [200, false],
    'twice: nothing new'
  );
  t.end();
});

test('agent r203 (agent-verify r148 S3-2): the switch is audited as the owner who pressed it', async (t) => {
  const rows = (await companyFyo()!.db.getAllRaw('AuditRecord', {
    fields: ['note', 'after'],
    filters: { kind: 'SettingChanged' },
  })) as Any[];
  const mine = rows.filter((r) => String(r.after).includes('cardClearing'));
  t.ok(mine.length > 0, 'the switch wrote an audit row');
  t.ok(
    mine.every((r) =>
      String(r.note).startsWith(`set_till_settings by human:${OWNER}:`)
    ),
    `each names the owner as the actor: ${JSON.stringify(
      mine.map((r) => r.note)
    )}`
  );
  t.end();
});

test('1. the card clearing view: read as bank-lines is; the agent key is refused', async (t) => {
  // Takings on the clearing account: an agent's entry, decided by the owner.
  const je = await tool('create_draft_journal_entry', {
    date: n.day,
    userRemark: 'card takings (synthetic)',
    lines: [
      { account: 'Card Clearing', debit: '30.00' },
      { account: n.income, credit: '30.00' },
    ],
  });
  const req = await tool('request_approval', {
    schemaName: 'JournalEntry',
    name: je.name,
  });
  const d = await decide(OWNER_KEY, req.approval.id, OWNER);
  t.equal(d.status, 200, 'decided by the owner');
  await tool('submit_document', { schemaName: 'JournalEntry', name: je.name });

  const reads: Record<string, Answer> = {};
  for (const [who, token] of [
    ['owner', OWNER_KEY],
    ['approver', approver.token],
    ['viewer', viewer.token],
    ['agent', AGENT],
  ] as const) {
    reads[who] = await call('GET', '/api/view/card-clearing', token);
    reads[`${who}-lines`] = await call('GET', '/api/view/bank/lines', token);
  }
  t.deepEqual(
    ['owner', 'approver', 'viewer', 'agent'].map((w) => [
      w,
      reads[w].status,
      reads[`${w}-lines`].status,
    ]),
    [
      ['owner', 200, 200],
      ['approver', 200, 200],
      ['viewer', 200, 200],
      ['agent', 403, 403],
    ],
    'who reads it: as bank-lines, the viewer included; the agent key refused'
  );
  const o = reads.owner.json;
  t.deepEqual(
    [o.methods, o.method, o.clearing?.balance, o.clearing?.clearingAccount],
    [
      [
        {
          name: 'Card',
          account: 'Card Clearing',
          onClearing: true,
          clearingAccount: 'Card Clearing',
          // task set3 P3b: where the switch put its fees; no payment yet.
          feeAccount: 'Merchant Fees',
          posted: false,
          note: null,
        },
      ],
      'Card',
      '30.00',
      'Card Clearing',
    ],
    'the card methods (Bank and Transfer left out), the only one chosen, its balance'
  );
  const none = await call(
    'GET',
    '/api/view/card-clearing?method=Nowhere',
    OWNER_KEY
  );
  t.equal(none.status >= 400, true, 'an unknown method: refused');
  t.end();
});

test('3. the payout: drafted and asked for, never posted; refusals keep their details; the agent key and a viewer cannot', async (t) => {
  const lines = await tool('import_bank_statement', {
    account: n.bank,
    content: [
      'Date,Description,Reference,Amount',
      `${n.day},Card processor payout,PO-74-R1,29.00`,
      `${n.day},Card processor payout,PO-74-R2,40.00`,
    ].join('\r\n'),
    mapping: {
      date: 'Date',
      description: 'Description',
      reference: 'Reference',
      amount: 'Amount',
    },
  });
  [n.line1, n.line2] = lines.createdLines as string[];
  const body = (extra: Record<string, unknown> = {}) => ({
    method: 'Card',
    bankLine: n.line1,
    fees: '1.00',
    remark: 'payout (synthetic)',
    idempotencyKey: 'card74-payout-1',
    ...extra,
  });

  const agent = await call('POST', '/api/card-clearing/payout', AGENT, body());
  const view = await call(
    'POST',
    '/api/card-clearing/payout',
    viewer.token,
    body()
  );
  const none = await call('POST', '/api/card-clearing/payout', null, body());
  t.deepEqual(
    [[agent.status, codeOf(agent)], [view.status, codeOf(view)], none.status],
    [[403, 'FORBIDDEN'], [403, 'VIEWER_NOT_ALLOWED'], 401],
    'the agent key and a viewer: refused; no key: 401'
  );
  const draftsBefore = await companyFyo()!.db.count('JournalEntry', {
    filters: { submitted: false },
  });
  t.equal(draftsBefore, 0, 'nothing drafted by them');

  const over = await call(
    'POST',
    '/api/card-clearing/payout',
    OWNER_KEY,
    body({
      bankLine: n.line2,
      draftedBy: OWNER,
      idempotencyKey: 'card74-payout-over',
    })
  );
  const det = detailsOf(over);
  t.deepEqual(
    [over.status, codeOf(over), det?.reason, det?.balance, det?.lowest],
    [409, 'CONFLICT', 'PAYOUT_ABOVE_CLEARING', '30.00', '30.00'],
    'more than is waiting: refused, with balance and lowest'
  );
  t.ok('lowestOn' in (det ?? {}), 'and lowestOn');

  // agent-verify r148 S3-1: an approver can't draft as someone else (the
  // owner), or they could then be the payout's "second approver".
  const asOwner = await call(
    'POST',
    '/api/card-clearing/payout',
    approver.token,
    body({ draftedBy: OWNER, idempotencyKey: 'card74-payout-as-owner' })
  );
  t.deepEqual(
    [asOwner.status, codeOf(asOwner), detailsOf(asOwner)?.issues?.[0]?.field],
    [400, 'VALIDATION_ERROR', 'draftedBy'],
    'an approver naming the owner as the drafter: refused on draftedBy'
  );
  // agent-verify r148 S4: a field the payout doesn't take is refused.
  const extra = await call(
    'POST',
    '/api/card-clearing/payout',
    OWNER_KEY,
    body({
      draftedBy: OWNER,
      account: n.bank,
      idempotencyKey: 'card74-payout-extra',
    })
  );
  t.deepEqual(
    [extra.status, codeOf(extra), detailsOf(extra)?.issues?.[0]?.field],
    [400, 'VALIDATION_ERROR', 'account'],
    'an unknown field: refused on it'
  );
  t.ok(
    /not a field of a card payout \(method, bankLine, fees, feeAccount, remark\)/.test(
      String(detailsOf(extra)?.issues?.[0]?.message)
    ),
    'in words that list the fields a payout takes'
  );
  t.equal(
    await companyFyo()!.db.count('JournalEntry', {
      filters: { submitted: false },
    }),
    0,
    'nothing drafted by either'
  );

  const made = await call(
    'POST',
    '/api/card-clearing/payout',
    OWNER_KEY,
    body({ draftedBy: OWNER })
  );
  const je = made.json.payout?.name as string;
  t.deepEqual(
    [
      made.status,
      made.json.draftedBy,
      made.json.payout?.payout?.gross,
      made.json.payout?.payout?.feeAccount,
      made.json.approval?.kind,
    ],
    [201, OWNER, '30.00', 'Merchant Fees', 'approval'],
    'drafted (the fee account card clearing set up), and asked for'
  );
  t.equal(await submitted(je), false, 'never posted');
  t.equal(
    await companyFyo()!.getValue('JournalEntry', je, 'userRemark'),
    'payout (synthetic)',
    "remark: kept as the entry's remark (agent-verify r148 S4)"
  );
  const list = await call('GET', '/api/approvals', OWNER_KEY);
  const mine = ((list.json.approvals ?? []) as Any[]).find(
    (a) => a.documentName === je || a.name === je || a.document?.name === je
  );
  t.ok(mine, 'it is in the approvals list');
  t.equal(
    await companyFyo()!.getValue('BankStatementLine', n.line1, 'status'),
    'Drafted',
    'the line is Drafted with it'
  );

  const replay = await call(
    'POST',
    '/api/card-clearing/payout',
    OWNER_KEY,
    body({ draftedBy: OWNER })
  );
  t.deepEqual(
    [replay.status, replay.json.replayed, replay.json.payout?.name],
    [200, true, je],
    'the same press again: replayed, no second draft'
  );
  const used = await call(
    'POST',
    '/api/card-clearing/payout',
    OWNER_KEY,
    body({ draftedBy: OWNER, idempotencyKey: 'card74-payout-used' })
  );
  t.deepEqual(
    [used.status, codeOf(used), detailsOf(used)?.reason],
    [409, 'CONFLICT', 'BANK_LINE_NOT_OPEN'],
    'its line again: refused, BANK_LINE_NOT_OPEN'
  );

  // #11's rule as it stands: with a second approver required, the person
  // who drafted it can't approve it; another approver can. Deciding posts
  // nothing.
  const set = await call(
    'POST',
    '/api/approvals/settings',
    OWNER_KEY,
    ownerAct({ requireSecondApprover: true })
  );
  t.equal(set.status, 200, 'a second approver required');
  const id = made.json.approval.approval.id as string;
  const self = await decide(OWNER_KEY, id, OWNER);
  t.deepEqual(
    [self.status, codeOf(self)],
    [403, 'SECOND_APPROVER_REQUIRED'],
    'the drafter approving their own payout: refused (#11)'
  );
  const other = await decide(approver.token, id, approver.name);
  t.equal(other.status, 200, 'another approver approves it');
  t.equal(
    await submitted(je),
    false,
    'still not posted: deciding posts nothing'
  );
  t.end();
});

test('agent r204 (ui r157): a card method with no account, and one never put on clearing, are answered per method; neither fails the view', async (t) => {
  const fyo = companyFyo()!;
  await fyo.doc
    .getNewDoc('PaymentMethod', { name: 'Card Two', type: 'Bank' })
    .sync();
  await fyo.doc
    .getNewDoc('PaymentMethod', {
      name: 'Card Three',
      type: 'Bank',
      account: n.bank,
    })
    .sync();
  const all = await call('GET', '/api/view/card-clearing', viewer.token);
  t.equal(all.status, 200, 'the view still answers');
  t.deepEqual(
    (all.json.methods as Any[]).map((m) => [m.name, m.onClearing]),
    [
      ['Card', true],
      ['Card Three', false],
      ['Card Two', false],
    ],
    'each method says whether card clearing is on for it'
  );
  t.deepEqual(
    [all.json.method, all.json.clearing?.clearingAccount, all.json.note],
    ['Card', 'Card Clearing', null],
    'the only one on clearing is still chosen and read'
  );
  const two = await call(
    'GET',
    '/api/view/card-clearing?method=Card%20Two',
    OWNER_KEY
  );
  t.deepEqual(
    [two.status, two.json.method, two.json.clearing],
    [200, 'Card Two', null],
    'the method with no account: answered, nothing read'
  );
  t.ok(
    /"Card Two" has no account/.test(String(two.json.note)),
    `in words: ${two.json.note}`
  );
  const three = await call(
    'GET',
    '/api/view/card-clearing?method=Card%20Three',
    OWNER_KEY
  );
  t.deepEqual(
    [three.status, three.json.clearing],
    [200, null],
    'the method on the bank, never put on clearing: not counted (its bank balance would have been read as waiting card money)'
  );
  t.ok(
    /Card clearing isn't on for "Card Three"/.test(String(three.json.note)),
    `in words: ${three.json.note}`
  );
  // A method switched on and later moved off its clearing account.
  await fyo.db.update('PaymentMethod', { name: 'Card', account: n.bank });
  const moved = await call('GET', '/api/view/card-clearing', OWNER_KEY);
  t.deepEqual(
    [moved.status, moved.json.method, moved.json.clearing],
    [200, null, null],
    'Card moved to the bank: none on clearing, none chosen, nothing read'
  );
  const card = (moved.json.methods as Any[]).find((m) => m.name === 'Card');
  t.ok(
    /posts to .+, not to its clearing account Card Clearing/.test(
      String(card?.note)
    ),
    `and Card says so: ${card?.note}`
  );
  await fyo.db.update('PaymentMethod', {
    name: 'Card',
    account: 'Card Clearing',
  });
  t.end();
});

test('agent r205 (verifier r153 S4-1): the latest switch record for a method is the one read', async (t) => {
  const fyo = companyFyo()!;
  // Card Three posts to the bank. An earlier record says its clearing
  // account was the bank; a later one says Card Clearing: the later wins,
  // so it is not on clearing.
  const record = (key: string, clearingAccount: string) =>
    recordConfigAudit(fyo, {
      tool: 'set_till_settings',
      kind: 'SettingChanged',
      key,
      agentId: 'human:Card Owner Example',
      reason: 'synthetic',
      targetType: 'PaymentMethod',
      targetName: 'Card Three',
      before: {},
      after: { cardClearing: { method: 'Card Three', clearingAccount } },
    });
  // Audit records are insert-only: "later" is inserted later (a pause
  // between, so their created times differ).
  const pause = () => new Promise((r) => setTimeout(r, 25));
  await record('r205-early', n.bank);
  await pause();
  await record('r205-late', 'Card Clearing');
  const read = async () =>
    (
      (await call('GET', '/api/view/card-clearing', OWNER_KEY)).json
        .methods as Any[]
    ).find((m) => m.name === 'Card Three');
  const three = await read();
  t.deepEqual(
    [three.onClearing, three.clearingAccount],
    [false, 'Card Clearing'],
    'the later record (Card Clearing) is read, not the earlier (the bank)'
  );
  // A third record, the bank again, is now the latest.
  await pause();
  await record('r205-latest', n.bank);
  const again = await read();
  t.deepEqual(
    [again.onClearing, again.clearingAccount],
    [true, n.bank],
    'a later record for the bank: it is read'
  );
  t.end();
});

test('task set3 P3b (Product/UX P3a, card clearing): each method says where the switch put its fees, and whether it has takings posted (a cancelled payment is not)', async (t) => {
  const fyo = companyFyo()!;
  const methods = async () =>
    (
      (await call('GET', '/api/view/card-clearing', OWNER_KEY)).json
        .methods as Any[]
    ).map((m) => [m.name, m.feeAccount, m.posted]);
  const before = await methods();
  // Synthetic payment rows, as the view reads them (method, live, posted).
  const party = 'Card Customer Example (synthetic)';
  if (!(await fyo.db.exists('Party', party)))
    await fyo.doc.getNewDoc('Party', { name: party, role: 'Customer' }).sync();
  const row = (name: string, method: string, cancelled: boolean) =>
    fyo.db.insert('Payment', {
      name,
      numberSeries: 'PAY-',
      party,
      paymentType: 'Receive',
      account: n.income,
      paymentAccount: 'Card Clearing',
      paymentMethod: method,
      submitted: true,
      cancelled,
      date: n.day,
      amount: '10.00',
      created: new Date().toISOString(),
      modified: new Date().toISOString(),
      createdBy: 'synthetic',
      modifiedBy: 'synthetic',
    });
  await row('PAY-SET3-1', 'Card Three', true);
  await row('PAY-SET3-2', 'Card', false);
  try {
    t.deepEqual(
      [before, await methods()],
      [
        [
          ['Card', 'Merchant Fees', false],
          ['Card Three', null, false],
          ['Card Two', null, false],
        ],
        [
          ['Card', 'Merchant Fees', true],
          ['Card Three', null, false],
          ['Card Two', null, false],
        ],
      ],
      'fees only for a method on clearing; posted once a live payment uses it'
    );
  } finally {
    for (const name of ['PAY-SET3-1', 'PAY-SET3-2'])
      await fyo.db.delete('Payment', name);
  }
  t.end();
});

test('close', async (t) => {
  await running?.close();
  running = undefined;
  for (const [k, v] of [
    ['PACIOLI_APPROVER_TOKEN', saved.approver],
    ['PACIOLI_AGENT_TOOL_TOKEN', saved.agent],
    ['PACIOLI_SETUP_CLAIM_FILE', saved.claim],
  ] as const) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  t.end();
});
