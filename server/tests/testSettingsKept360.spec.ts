/**
 * Issue 360: with passkeys, four of the owner's settings were answered with
 * "Recorded" and not kept: the route didn't count them as a change, so the
 * try, which is undone, was taken for the whole answer.
 *
 * 1. Each of them waits, is signed on the device, and is then there.
 * 2. Every setting's answer is counted, and what records an act without
 *    saying so waits all the same.
 *
 * A synthetic company in the run's temp folder only (shared rule 9).
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import type { Fyo } from 'fyo';
import { postedLines } from 'models/cooperative/linePurposes';
import { ModelNameEnum } from 'models/types';
import { RunningServer, startServer } from 'server/app';
import test, { Test } from 'tape';
import { decideApproval } from '../../agent-tools/approvals';
import type { ApproverWho } from '../../agent-tools/approverHttp';
import { invokeAgentTool } from '../../agent-tools/invoke';
import {
  finishChange,
  proposeChange,
  startChange,
} from '../../agent-tools/passkeyChanges';
import { recordApproverAction } from '../../agent-tools/selfApproval';
import { Device, ORIGIN } from '../../agent-tools/tests/passkeyDevice360';
import { Person } from '../../agent-tools/tests/passkeyPerson360';
import { companyFyo } from '../companies';
import { setBackupAppRoot } from '../companyArchive';
import { performer } from '../passkeyGuard';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const OWNER = 'main-approver-token-for-settings-kept-0123456789';
const AGENT = 'main-agent-token-for-settings-kept-0123456789abc';
const VARS = ['PACIOLI_APPROVER_TOKEN', 'PACIOLI_AGENT_TOOL_TOKEN'] as const;
const saved = VARS.map((k) => [k, process.env[k]] as const);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-kept-'));
const act = {
  approverId: 'Sample Owner',
  approverKind: 'human',
  reason: 'synthetic, for a test',
};
const ME: ApproverWho = { kind: 'owner' };
const SETTINGS = '/api/approvals/settings';
const MEMBER = 'Member A (synthetic)';
const ABROAD = 'Contractor X (synthetic)';

let running: RunningServer | null = null;
let fyo: Fyo;
let owner: Person;
let phone: Device;

async function call(method: string, p: string, body?: unknown) {
  const res = await fetch(`${running!.url}${p}`, {
    method,
    headers: {
      authorization: `Bearer ${OWNER}`,
      ...(body ? { 'content-type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, json: (await res.json()) as Any };
}
const post = (body: object) => call('POST', SETTINGS, { ...act, ...body });
const count = async (table: string) =>
  ((await fyo.db.getAllRaw(table, { fields: ['name'] })) as Any[]).length;
let seq = 0;
const tool = async (name: string, input: object) =>
  (
    await invokeAgentTool(fyo, name, {
      idempotencyKey: `settings-kept-${++seq}`,
      agentId: 'sample-agent',
      reason: 'synthetic, for a test',
      ...input,
    })
  ).result as Any;

/** The line of a posted entry that the owner says what it was for. */
let mark: { documentType: string; document: string; line: string };

test('a cooperative in Vietnam, and then a passkey', async (t) => {
  [process.env.PACIOLI_APPROVER_TOKEN, process.env.PACIOLI_AGENT_TOOL_TOKEN] = [
    OWNER,
    AGENT,
  ];
  setBackupAppRoot(fs.mkdtempSync(path.join(dir, 'app-')));
  running = await startServer({
    port: 0,
    dbPath: path.join(dir, 'pacioli.books.db'),
    newCompany: {
      companyName: 'Synthetic Kept Cooperative',
      country: 'Vietnam',
      organizationType: 'cooperative',
      fiscalYearStart: '2026-01-01',
    } as Any,
  });
  fyo = companyFyo()!;
  const accounts = (await fyo.db.getAllRaw('Account', {
    fields: ['name', 'accountNumber'],
  })) as Any[];
  const acc = (code: string) =>
    String(accounts.find((a) => a.accountNumber === code)?.name);
  for (const [name, role, code] of [
    [MEMBER, 'Customer', '131'],
    [ABROAD, 'Supplier', '331'],
  ])
    await fyo.doc
      .getNewDoc(ModelNameEnum.Party, { name, role, defaultAccount: acc(code) })
      .sync();
  for (const before of [
    {
      cooperativeCharter: {
        date: '2026-01-01',
        kind: 'cooperative',
        funds: [
          {
            name: 'Fund (synthetic)',
            fromMembersPercent: '5',
            fromOthersPercent: '5',
            indivisible: true,
          },
        ],
        useSharePercent: '100',
        externalBasis: 'use',
        useMeasure: 'sales',
      },
    },
    {
      cooperativeMember: {
        action: 'admit',
        party: MEMBER,
        date: '2026-01-01',
        kind: 'official',
      },
    },
  ]) {
    const { status, json } = await post(before);
    t.equal(status, 200, JSON.stringify(json).slice(0, 200));
  }
  const { name } = await tool('create_draft_journal_entry', {
    date: '2026-05-31',
    entryType: 'Journal Entry',
    lines: [
      { account: acc('6422'), debit: '1000000' },
      { account: acc('331'), party: ABROAD, credit: '1000000' },
    ],
  });
  const { approval } = await tool('request_approval', {
    schemaName: 'JournalEntry',
    name,
    action: 'submit',
  });
  await decideApproval(
    fyo,
    approval.id,
    { decision: 'approve', ...act, approverKind: 'human' },
    OWNER
  );
  await tool('submit_document', { schemaName: 'JournalEntry', name });
  const [posted] = await postedLines(fyo, 'JournalEntry', name);
  mark = { documentType: 'JournalEntry', document: name, line: posted.line };

  owner = new Person(fyo);
  phone = (await owner.first()).device;
  await fyo.db.update('AccountingSettings', { approvalOrigin: ORIGIN });
});

/** What is recorded of an act, by its own name. */
const recorded = async (action: string) =>
  (
    (await fyo.db.getAllRaw('ApproverAction', {
      fields: ['name'],
      filters: { action },
    })) as Any[]
  ).length;
/** Where the owner reads what they said about a cooperative's year. */
const yearAnswers = async () =>
  (
    (await call('GET', '/api/view/income-distribution?year=2026')).json
      .incomeDistribution.answers as Any[]
  ).map((a) => a.what);
const signed = async (change: string): Promise<Any> => {
  const asked = (await startChange(
    owner.here,
    { id: change, by: await owner.name(phone) },
    ME,
    performer(running!.router)
  )) as Any;
  // On a phone it takes a while: what it does goes by the signed time.
  await new Promise((done) => setTimeout(done, 5));
  return finishChange(
    owner.here,
    asked.ceremony,
    phone.sign({
      challenge: Buffer.from(asked.options.challenge, 'base64url'),
    }),
    ME,
    performer(running!.router)
  );
};
const MARK = () => ({ ...mark, purpose: 'others' });
const YEAR = { fiscalYear: '2026', kind: 'tax' };
const ACTS = new Map<string, string>();
const FIGURES = {
  figures: { '40': '0', '43': '0' },
  shown: { '40': '0', '43': '0' },
  filedOn: '2026-08-20',
};
/** Its name, the request, and what it is recorded as; `table`: what it adds to. */
const CASES: [string, () => object, string, string?][] = [
  [
    'a VAT return as filed',
    () => ({ vatFiled: { period: '2026-07', kind: 'first', ...FIGURES } }),
    'set_vat_filed',
    'VatReturnFiling',
  ],
  [
    'a further one',
    () => ({
      vatFiled: { period: '2026-07', kind: 'resent', record: 1, ...FIGURES },
    }),
    'set_vat_filed',
    'VatReturnFiling',
  ],
  [
    'a typing mistake put right',
    () => ({
      vatFiled: {
        period: '2026-07',
        kind: 'corrected',
        record: 2,
        ...FIGURES,
        filedOn: '2026-08-21',
      },
    }),
    'set_vat_filed',
    'VatReturnFiling',
  ],
  [
    'a record taken back',
    () => ({ vatFiled: { period: '2026-07', kind: 'undone', record: 3 } }),
    'set_vat_filed',
    'VatReturnFiling',
  ],
  [
    'one with a correction in [37]',
    () => ({
      vatFiled: {
        period: '2026-08',
        kind: 'first',
        ...FIGURES,
        figures: { '37': '100000', '40': '100000', '43': '0' },
        shown: { '40': '100000', '43': '0' },
        filedOn: '2026-09-18',
      },
    }),
    'set_vat_filed',
    'VatReturnFiling',
  ],
  [
    'what its [37] was for',
    () => ({
      vatAnswered: {
        period: '2026-08',
        // Every row so far is one record more, whatever its period.
        record: 5,
        answers: {
          '37': [{ of: 'else', period: '', way: 'against', vat: '100000' }],
        },
      },
    }),
    'answer_vat_filed',
  ],
  [
    'an extension of the 8% rate',
    () => ({
      vatCutExtensions: {
        cuts: [{ through: '2027-06-30', basis: 'Decree 1/2027 (synthetic)' }],
      },
    }),
    'set_vat_cut_extensions',
    'TaxFilingChoice',
  ],
  [
    'goods and services with prices of their own',
    () => ({
      goodsPricedApart: {
        party: ABROAD,
        apart: true,
        ratesAreForServices: true,
      },
    }),
    'set_fct_goods_priced_apart',
    'FctReturnChoice',
  ],
  [
    'what a line was for',
    () => ({ cooperativePurposes: [MARK()] }),
    'mark_cooperative_purposes',
  ],
  [
    'that taken back',
    () => ({ withdrawCooperativePurpose: mark }),
    'withdraw_cooperative_purpose',
  ],
  [
    'a member agreement',
    () => ({ memberAgreement: { party: MEMBER, began: '2026-01-01' } }),
    'record_member_agreement',
  ],
  [
    'that taken back',
    () => ({
      withdrawMemberAgreement: { change: ACTS.get('record_member_agreement') },
    }),
    'withdraw_member_agreement',
  ],
  [
    'no agreement in the year',
    () => ({ noMemberAgreement: { party: MEMBER, fiscalYear: '2026' } }),
    'record_no_member_agreement',
  ],
  [
    'an answer about the year',
    () => ({
      cooperativeYear: {
        ...YEAR,
        tax: { members: '0', others: '0', fund: '0' },
      },
    }),
    'state_cooperative_year',
  ],
  [
    'that taken back',
    () => ({ withdrawCooperativeYear: YEAR }),
    'withdraw_cooperative_year',
  ],
];

test('360: each waits for the passkey, and is then kept', async (t) => {
  for (const [name, body, action, table] of CASES) {
    const now = async () => [
      await recorded(action),
      table ? await count(table) : 0,
    ];
    const [acts, rows] = await now();
    const { status, json } = await post(body());
    t.equal(status, 202, `${name}: ${JSON.stringify(json).slice(-330)}`);
    t.deepEqual(await now(), [acts, rows], `${name}: nothing is there yet`);
    if (status !== 202) continue;
    t.deepEqual(
      json.does.map((d: Any) => d.action),
      [action]
    );
    const done = await signed(json.change);
    t.equal(done.status, 200, JSON.stringify(done.payload).slice(0, 200));
    t.equal(done.payload.changed, true, `${name}: said to have changed`);
    t.equal(done.payload.actionIds.length, 1);
    t.equal(done.payload.actionId, done.payload.actionIds[0]);
    ACTS.set(action, done.payload.actionId);
    t.deepEqual(
      await now(),
      [acts + 1, table ? rows + 1 : 0],
      `${name}: it is there`
    );
  }
});

test('360: the page shows what was confirmed, and the same again is nothing', async (t) => {
  t.deepEqual(await yearAnswers(), ['agreement']);
  for (const [name, body] of CASES.filter(([n]) =>
    /8%|prices|in the/.test(n)
  )) {
    const { status, json } = await post(body());
    t.deepEqual([status, json.changed], [200, false], `${name}: as it is`);
  }
  await signed((await post({ cooperativePurposes: [MARK()] })).json.change);
  t.deepEqual((await yearAnswers()).sort(), ['agreement', 'mark']);
});

test('360: whatever recorded or wrote something waits, whatever it says', async (t) => {
  const says = (run: () => Promise<unknown>) =>
    proposeChange(
      fyo,
      { method: 'POST', path: SETTINGS, body: { ...act, tried: ++seq } },
      ME,
      async () => {
        await run();
        return { status: 200, payload: { success: true, changed: false } };
      }
    ) as Promise<Any>;
  t.equal((await says(() => Promise.resolve())).answer?.status, 200, 'nothing');
  const acts = await recorded('made_up');
  const one = await says(() =>
    recordApproverAction(fyo, {
      action: 'made_up',
      ...act,
      approverKind: 'human',
      detail: {},
    })
  );
  t.deepEqual([one.waitsFor, one.does?.length], ['passkey', 1], 'an act');
  t.equal(await recorded('made_up'), acts, 'undone');
  const other = await says(() =>
    fyo.db.update('AccountingSettings', { approvalOrigin: `${ORIGIN}/x` })
  );
  t.deepEqual([other.waitsFor, other.does], ['passkey', []], 'only a write');
  // The same on the device: what waited is never answered as done there.
  const again = (await startChange(
    owner.here,
    { id: other.change, by: await owner.name(phone) },
    ME,
    async () => {
      await fyo.db.update('AccountingSettings', { approvalOrigin: 'x' });
      return { status: 200, payload: { success: true, changed: false } };
    }
  )) as Any;
  t.ok(again.statement, 'it is there to sign');
});

test('360: every setting that is answered is counted as a change', (t) => {
  const source = fs.readFileSync(
    path.join(__dirname, '../../agent-tools/approverHttp.ts'),
    'utf8'
  );
  const from = source.lastIndexOf('changed: Boolean(');
  const counted = source.slice(from, source.indexOf('),', from));
  const answered = [
    ...source
      .slice(0, from)
      .matchAll(/\.\.\.\((\w+)\s*\?\s*\{\s*(\w+Request):/g),
  ].map(([, value, name]) => [value, name]);
  t.ok(answered.length > 45, `${answered.length} settings are answered`);
  t.deepEqual(
    answered.filter(
      ([value]) =>
        value !== 'cooperativeSplit' && !counted.includes(`${value}?.changed`)
    ),
    [],
    'each is in the list, or its save would wait for no passkey'
  );
  t.ok(/splitSaved\.length > 0/.test(counted), 'a cooperative’s, as several');
  t.end();
});

test('360: a rule given again as it is waits, and is answered as always', async (t) => {
  await running?.close();
  running = await startServer({
    port: 0,
    dbPath: path.join(dir, 'association.books.db'),
    newCompany: {
      companyName: 'Synthetic Kept Association',
      country: 'United States',
      organizationType: 'hoa',
    } as Any,
  });
  fyo = companyFyo()!;
  const accounts = (await fyo.db.getAllRaw('Account', {
    fields: ['name', 'accountNumber'],
  })) as Any[];
  const acc = (code: string) =>
    String(accounts.find((a) => a.accountNumber === code)?.name);
  await tool('create_item', {
    name: 'Late fee',
    for: 'Sales',
    itemType: 'Service',
    incomeAccount: acc('4200'),
    expenseAccount: acc('9100'),
    tax: null,
    rate: '1.00',
  });
  const rule = {
    lateFeeRule: { graceDays: 15, amount: '25.00', item: 'Late fee' },
  };
  t.equal((await post(rule)).json.changed, true);
  const same = await post(rule);
  t.deepEqual([same.status, same.json.changed], [200, false], 'no passkey yet');
  owner = new Person(fyo);
  phone = (await owner.first()).device;
  await fyo.db.update('AccountingSettings', { approvalOrigin: ORIGIN });
  // It writes the same values once more, so it isn't answered as done.
  const { status, json } = await post(rule);
  t.deepEqual([status, json.does], [202, []]);
  const done = await signed(json.change);
  t.deepEqual([done.status, done.payload.changed], [200, false]);
  t.equal(await recorded('set_late_fee_rule'), 1);
});

test('teardown', async (t) => {
  await running?.close();
  for (const [k, v] of saved)
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  fs.rmSync(dir, { recursive: true, force: true });
  t.end();
});
