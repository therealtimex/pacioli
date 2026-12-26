/**
 * #96: volunteer expense claims on the #44 tools, in a US company (USD).
 * A volunteer is any party; a line may have no receipt (marked, counted for
 * the approver); cash the volunteer collected (raffle sales, a change float)
 * is netted against the claim; the payment drafted from the bank line
 * settles it, and the claim reads `paid` from posted payments only.
 *
 * Every party, organisation and amount is made up (shared rule 9).
 */
import fs from 'fs';
import { companyToday } from 'models/companyTimeZone';
import os from 'os';
import path from 'path';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { handleApprovalsRequest } from '../approverHttp';
import { decideApproval } from '../approvals';
import { decideBatch } from '../batches';
import { CLAIM_SOURCE } from '../claims/claims';
import { AgentToolError } from '../errors';
import { AGENT_IMPORT_RECORD } from '../imports/records';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { setSourcesDir } from '../sources/store';
import { claimReceiptsOf } from '../tools/expenseClaims';

const APPROVER_TOKEN = 'test-approver-token-volunteer-claims-01';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
const sources = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-vclaims-'));

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
let seq = 0;
const read = async (tool: string, input: Record<string, unknown>) =>
  (await invokeAgentTool(fyo, tool, input)).result as Any;
const write = (tool: string, input: Record<string, unknown>) =>
  read(tool, {
    idempotencyKey: `vclaims-${tool}-${++seq}`,
    agentId: 'claims-agent',
    reason: 'volunteer claims test',
    ...input,
  });
async function refusal(
  tool: string,
  input: Record<string, unknown>
): Promise<AgentToolError> {
  try {
    await write(tool, input);
  } catch (e) {
    if (e instanceof AgentToolError) return e;
    throw e;
  }
  throw new Error(`${tool}: expected a refusal`);
}
const fieldsOf = (e: AgentToolError) =>
  ((e.details?.issues as Any[]) ?? [{ field: e.details?.field }]).map(
    (i) => i.field as string
  );

async function post(docs: { schemaName: string; name: string }[]) {
  const req = await write('request_batch_approval', { documents: docs });
  await decideBatch(
    fyo,
    req.batch.id,
    {
      decision: 'approve',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'ok',
    },
    APPROVER_TOKEN
  );
  const out = await write('submit_batch', { batchId: req.batch.id });
  if (out.posted !== docs.length) throw new Error(JSON.stringify(out));
}

/** [account, debit − credit, party] per line of a serialized entry. */
const lines = (je: Any) =>
  je.accounts.map((r: Any) => [
    r.account,
    Number(r.debit) - Number(r.credit),
    r.party ?? null,
  ]);

async function leaf(filters: Record<string, unknown>) {
  const [row] = (await fyo.db.getAllRaw('Account', {
    fields: ['name'],
    filters: { isGroup: false, ...filters },
    orderBy: 'name',
    order: 'asc',
    limit: 1,
  })) as { name: string }[];
  return row.name;
}
async function group(rootType: string) {
  const [row] = (await fyo.db.getAllRaw('Account', {
    fields: ['name'],
    filters: { isGroup: true, rootType },
    orderBy: 'lft',
    order: 'desc',
    limit: 1,
  })) as { name: string }[];
  return row.name;
}

const VOL = 'Volunteer A (sample)';
const VOL2 = 'Volunteer B (sample)';
const EMP = 'E-21 Robin (sample)';
const PAYABLE = 'Volunteer Reimbursements';
const pdf = Buffer.from(
  '%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n',
  'latin1'
);
const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64'
);
const a: Record<string, string> = {};

test('setup: a synthetic USD organisation, its accounts and volunteers', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  setSourcesDir(sources);
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'United States',
    companyName: 'Example Garden Club',
    fiscalYearStart: '2026-01-01',
  });
  await setupInstance(':memory:', options, fyo);
  for (const [name, rootType] of [
    [PAYABLE, 'Liability'],
    ['Volunteer Advances', 'Asset'],
    ['Cash float', 'Asset'],
    ['Raffle income', 'Income'],
    ['Decorations', 'Expense'],
    ['Raffle prizes', 'Expense'],
  ]) {
    await write('create_account', {
      name,
      parentAccount: await group(rootType),
      isGroup: false,
    });
  }
  a.bank = await leaf({ rootType: 'Asset', accountType: 'Bank' });
  a.receivable = await leaf({ rootType: 'Asset', accountType: 'Receivable' });
  // A volunteer is any party: a customer here, both roles for the second.
  await write('create_party', { name: VOL, role: 'Customer' });
  await write('create_party', { name: VOL2, role: 'Both' });
  await write('create_party', { name: EMP, role: 'Supplier' });
  t.pass('ok');
});

/** Lead r175's festival: 800.00, two lines without receipts, 650.00 netted. */
const festival = (extra: Record<string, unknown> = {}) => ({
  volunteer: VOL,
  date: '2026-05-10',
  reference: 'VC-2026-01',
  payableAccount: PAYABLE,
  receipts: [
    {
      date: '2026-05-02',
      description: 'paper lanterns',
      expenseAccount: 'Decorations',
      amount: '300.00',
      source: {
        fileName: 'lanterns.pdf',
        mediaType: 'application/pdf',
        contentBase64: pdf.toString('base64'),
      },
    },
    {
      date: '2026-05-03',
      description: 'table cloths',
      expenseAccount: 'Decorations',
      amount: '150.00',
      source: {
        fileName: 'cloths.png',
        mediaType: 'image/png',
        contentBase64: png.toString('base64'),
      },
    },
    {
      date: '2026-05-04',
      description: 'raffle prizes, market',
      expenseAccount: 'Raffle prizes',
      amount: '200.00',
      noReceipt: true,
      noReceiptReason: 'cash at a market stall',
    },
    {
      date: '2026-05-04',
      description: 'raffle prizes, fair',
      expenseAccount: 'Raffle prizes',
      amount: '150.00',
      noReceipt: true,
      noReceiptReason: 'receipt lost',
    },
  ],
  collected: [
    {
      description: 'change float back',
      amount: '50.00',
      account: 'Cash float',
    },
    { description: 'raffle sales', amount: '600.00', account: 'Raffle income' },
  ],
  ...extra,
});
let claimJe = '';

test('#96 the festival claim: 800.00 less 50.00 and 600.00 collected, 150.00 to pay', async (t) => {
  const out = await write('create_draft_expense_claim', festival());
  claimJe = out.journalEntry.name;
  t.deepEqual(
    [out.claimant, out.employee, out.receiptLines, out.withoutReceipt],
    ['volunteer', VOL, 4, 2],
    'a volunteer (a customer party), 4 lines, 2 without a receipt'
  );
  t.deepEqual(
    lines(out.journalEntry),
    [
      ['Decorations', 300, null],
      ['Decorations', 150, null],
      ['Raffle prizes', 200, null],
      ['Raffle prizes', 150, null],
      ['Cash float', -50, null],
      ['Raffle income', -600, null],
      [PAYABLE, -150, VOL],
    ],
    'Dr the four receipts / Cr each item collected, one line each / Cr the payable 150.00 (the volunteer)'
  );
  t.deepEqual(
    [out.settled, out.collected],
    [
      { advance: '0.00', payable: '150.00' },
      [
        {
          description: 'change float back',
          account: 'Cash float',
          amount: '50.00',
        },
        {
          description: 'raffle sales',
          account: 'Raffle income',
          amount: '600.00',
        },
      ],
    ],
    'settled: 150.00 on the payable; the collected items as given'
  );
  t.deepEqual(
    out.warnings,
    [],
    'no SOURCE_MISSING: the two lines without a file are marked'
  );
  t.equal(
    out.journalEntry.userRemark,
    'Volunteer expense claim VC-2026-01 (Volunteer A (sample)): paper lanterns; table cloths; raffle prizes, market (no receipt: cash at a market stall); raffle prizes, fair (no receipt: receipt lost); less collected: change float back 50.00; raffle sales 600.00; to pay 150.00',
    'the remark: a volunteer, each line without a receipt and why, the netting, what is left to pay (Product/UX r175 S4)'
  );
});

test('#96 the approval card and the batch page say how many lines have no receipt', async (t) => {
  const asked = await write('request_approval', {
    schemaName: 'JournalEntry',
    name: claimJe,
  });
  const single = (await handleApprovalsRequest(
    {
      method: 'GET',
      id: asked.approval.id,
      query: {},
      headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
    } as Any,
    { getFyo: () => fyo }
  )) as { status: number; payload: Any };
  t.deepEqual(
    single.payload.approval.claimReceipts,
    {
      claimant: 'volunteer',
      party: VOL,
      reference: 'VC-2026-01',
      lines: 4,
      withoutReceipt: 2,
    },
    'the approval: claimReceipts { volunteer, 4 lines, 2 without }'
  );
  t.notOk(
    JSON.stringify(single.payload.approval.snapshot ?? {}).includes(
      'withoutReceipt'
    ),
    'not part of the signed snapshot'
  );

  // A second claim, all receipts on file, in a batch.
  const other = await write('create_draft_expense_claim', {
    volunteer: VOL2,
    date: '2026-05-11',
    reference: 'VC-2026-02',
    payableAccount: PAYABLE,
    receipts: [
      {
        date: '2026-05-05',
        description: 'bunting',
        expenseAccount: 'Decorations',
        amount: '40.00',
        noReceipt: true,
        noReceiptReason: 'bought at a jumble sale',
      },
    ],
  });
  const req = await write('request_batch_approval', {
    documents: other.drafts,
  });
  const batch = (await handleApprovalsRequest(
    {
      method: 'GET',
      id: req.batch.id,
      query: { items: '1' },
      headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
    } as Any,
    { getFyo: () => fyo }
  )) as { status: number; payload: Any };
  t.deepEqual(
    batch.payload.batch.items.map((i: Any) => i.claimReceipts),
    [
      {
        claimant: 'volunteer',
        party: VOL2,
        reference: 'VC-2026-02',
        lines: 1,
        withoutReceipt: 1,
      },
    ],
    'the batch item: its only line without a receipt'
  );
  t.equal(
    await claimReceiptsOf(fyo, 'JournalEntry', 'JV-NOT-A-CLAIM'),
    null,
    'a document no claim filed lines on: null'
  );
});

test('#96 refusals: claimant, lines without a receipt, cash collected', async (t) => {
  const before = await fyo.db.count('JournalEntry');
  const one = (extra: Record<string, unknown>) => ({
    date: '2026-05-12',
    reference: 'VC-2026-09',
    payableAccount: PAYABLE,
    receipts: [
      {
        date: '2026-05-12',
        description: 'tape',
        expenseAccount: 'Decorations',
        amount: '100.00',
      },
    ],
    ...extra,
  });
  const both = await refusal(
    'create_draft_expense_claim',
    one({ employee: EMP, volunteer: VOL })
  );
  t.deepEqual(
    fieldsOf(both),
    ['volunteer'],
    'employee and volunteer: not both'
  );
  const neither = await refusal('create_draft_expense_claim', one({}));
  t.deepEqual(fieldsOf(neither), ['employee'], 'one of the two is required');
  const unknown = await refusal(
    'create_draft_expense_claim',
    one({ volunteer: 'Nobody (sample)' })
  );
  t.deepEqual(
    [unknown.code, fieldsOf(unknown)],
    ['NOT_FOUND', ['volunteer']],
    'a volunteer who is not a party'
  );
  t.match(
    unknown.message,
    /create the volunteer first with create_party \(any role\)/
  );

  const receipt = (r: Record<string, unknown>) =>
    one({
      volunteer: VOL,
      receipts: [
        {
          date: '2026-05-12',
          description: 'tape',
          expenseAccount: 'Decorations',
          amount: '100.00',
          ...r,
        },
      ],
    });
  const withFile = await refusal(
    'create_draft_expense_claim',
    receipt({
      noReceipt: true,
      noReceiptReason: 'lost',
      source: {
        fileName: 'tape.png',
        mediaType: 'image/png',
        contentBase64: png.toString('base64'),
      },
    })
  );
  t.deepEqual(
    fieldsOf(withFile),
    ['receipts[0].noReceipt'],
    'noReceipt with a file: refused'
  );
  const noWhy = await refusal(
    'create_draft_expense_claim',
    receipt({ noReceipt: true })
  );
  t.deepEqual(
    fieldsOf(noWhy),
    ['receipts[0].noReceiptReason'],
    'noReceipt needs why'
  );
  const whyAlone = await refusal(
    'create_draft_expense_claim',
    receipt({ noReceiptReason: 'lost' })
  );
  t.deepEqual(
    fieldsOf(whyAlone),
    ['receipts[0].noReceiptReason'],
    'a reason without noReceipt'
  );
  const digits = await refusal(
    'create_draft_expense_claim',
    receipt({ noReceipt: true, noReceiptReason: 'card 4111111111111111' })
  );
  t.deepEqual(
    fieldsOf(digits),
    ['receipts[0].noReceiptReason'],
    'a reason with a long run of digits'
  );

  const collect = (items: Record<string, unknown>[]) =>
    one({ volunteer: VOL, collected: items });
  const over = await refusal(
    'create_draft_expense_claim',
    collect([
      {
        description: 'raffle sales',
        amount: '80.00',
        account: 'Raffle income',
      },
      { description: 'float', amount: '20.01', account: 'Cash float' },
    ])
  );
  t.deepEqual(
    [over.code, fieldsOf(over), over.details?.reason, over.details?.collected],
    ['BUSINESS_RULE_VIOLATION', ['collected'], 'OVER_LIMIT', '100.01'],
    'collected above the receipts: refused on collected (OVER_LIMIT)'
  );
  t.match(over.message, /record the rest with its own income entry/);
  const equal = collect([
    { description: 'raffle sales', amount: '100.00', account: 'Raffle income' },
  ]);
  const onPayable = await refusal(
    'create_draft_expense_claim',
    collect([{ description: 'x', amount: '10.00', account: PAYABLE }])
  );
  t.deepEqual(
    fieldsOf(onPayable),
    ['collected[0].account'],
    'the payable itself'
  );
  const onAdvance = await refusal(
    'create_draft_expense_claim',
    one({
      volunteer: VOL,
      advanceAccount: 'Volunteer Advances',
      collected: [
        { description: 'x', amount: '10.00', account: 'Volunteer Advances' },
      ],
    })
  );
  t.deepEqual(
    fieldsOf(onAdvance),
    ['collected[0].account'],
    'the advance named'
  );
  const expense = await refusal(
    'create_draft_expense_claim',
    collect([{ description: 'x', amount: '10.00', account: 'Decorations' }])
  );
  t.deepEqual(
    [
      fieldsOf(expense),
      /an expense account; cash collected is income/.test(expense.message),
    ],
    [['collected[0].account'], true],
    'an expense account'
  );
  const typed = await refusal(
    'create_draft_expense_claim',
    collect([{ description: 'x', amount: '10.00', account: a.receivable }])
  );
  t.deepEqual(
    [
      fieldsOf(typed),
      /Receivable account, which takes a party/.test(typed.message),
    ],
    [['collected[0].account'], true],
    'a receivable (it takes a party)'
  );
  t.equal(await fyo.db.count('JournalEntry'), before, 'nothing was created');

  // Collected equal to the receipts: nothing to pay, no payable line.
  const even = await write('create_draft_expense_claim', equal);
  t.deepEqual(
    [lines(even.journalEntry), even.settled.payable],
    [
      [
        ['Decorations', 100, null],
        ['Raffle income', -100, null],
      ],
      '0.00',
    ],
    'collected = receipts: no payable line'
  );
  await write('discard_draft', {
    schemaName: 'JournalEntry',
    name: even.journalEntry.name,
  });
});

test('#96 the same claim again; a changed float is another claim', async (t) => {
  const again = await write('create_draft_expense_claim', festival());
  t.deepEqual(
    [again.created, again.duplicate, again.journalEntry.name],
    [false, true, claimJe],
    'the same festival claim: the same entry'
  );
  const changed = await refusal(
    'create_draft_expense_claim',
    festival({
      collected: [
        {
          description: 'change float back',
          amount: '60.00',
          account: 'Cash float',
        },
        {
          description: 'raffle sales',
          amount: '600.00',
          account: 'Raffle income',
        },
      ],
    })
  );
  t.deepEqual(
    [changed.code, fieldsOf(changed)],
    ['CONFLICT', ['reference']],
    'the float changed: a different claim under the reference'
  );
  const asEmployee = await refusal('create_draft_expense_claim', {
    ...festival(),
    volunteer: undefined,
    employee: VOL,
  });
  t.equal(
    asEmployee.code,
    'CONFLICT',
    'the same lines filed as an employee: a different claim'
  );
  // Verifier r130 note 2: a no-receipt mark is part of the claim.
  const base = festival();
  const fewer = await refusal('create_draft_expense_claim', {
    ...base,
    receipts: base.receipts.map((r, i) =>
      i === 3
        ? {
            ...r,
            noReceipt: undefined,
            noReceiptReason: undefined,
          }
        : r
    ),
  });
  t.deepEqual(
    [fewer.code, fieldsOf(fewer)],
    ['CONFLICT', ['reference']],
    'one mark fewer: a different claim, not the same one again'
  );
  const why = await refusal('create_draft_expense_claim', {
    ...base,
    receipts: base.receipts.map((r, i) =>
      i === 3 ? { ...r, noReceiptReason: 'left at the fair' } : r
    ),
  });
  t.equal(why.code, 'CONFLICT', 'another reason: a different claim');
});

test('#96 the bank-line payment settles it; paid reads posted payments only', async (t) => {
  const state = async (party: string, reference: string) => {
    const out = await read('get_expense_claims', {
      volunteer: party,
      payableAccount: PAYABLE,
      status: 'all',
    });
    const row = out.employees.find((e: Any) => e.employee === party);
    const c = row?.claims.find((x: Any) => x.reference === reference);
    return [c?.state, row?.owed, c?.claimant, c?.withoutReceipt, c?.collected];
  };
  await post([{ schemaName: 'JournalEntry', name: claimJe }]);
  t.deepEqual(
    await state(VOL, 'VC-2026-01'),
    ['posted', '150.00', 'volunteer', 2, '650.00'],
    'posted: 150.00 owed; volunteer, 2 lines without, 650.00 collected'
  );

  await write('import_bank_statement', {
    account: a.bank,
    content: [
      'Date,Description,Amount',
      '2026-05-15,Zelle to Volunteer A,-150.00',
      '2026-05-16,Venmo to Volunteer A,-25.00',
    ].join('\r\n'),
    mapping: { date: 'Date', description: 'Description', amount: 'Amount' },
  });
  const lineOf = async (text: string) =>
    (
      (await fyo.db.getAllRaw('BankStatementLine', {
        fields: ['name', 'description'],
      })) as { name: string; description: string }[]
    ).find((l) => l.description.includes(text))!.name;
  const pay = await write('create_draft_from_bank_line', {
    line: await lineOf('Zelle'),
    type: 'JournalEntry',
    account: PAYABLE,
    party: VOL,
  });
  t.deepEqual(
    [lines(pay.draft).sort(), pay.warnings],
    [
      [
        [a.bank, -150, null],
        [PAYABLE, 150, VOL],
      ],
      undefined,
    ],
    'Dr the payable (the volunteer) / Cr the bank; owed covers it: no warning'
  );
  t.deepEqual(
    (await state(VOL, 'VC-2026-01')).slice(0, 2),
    ['posted', '150.00'],
    'the payment drafted, not posted: not paid (drafts never count)'
  );

  // A second line while the first is still a draft: 150.00 owed, less the
  // 150.00 the draft pays: 0.00 left, so 25.00 is more than owed.
  const extra = await write('create_draft_from_bank_line', {
    line: await lineOf('Venmo'),
    type: 'JournalEntry',
    account: PAYABLE,
    party: VOL,
  });
  t.deepEqual(
    extra.warnings?.map((w: Any) => [w.code, w.amount, w.owed]),
    [['MORE_THAN_OWED', '25.00', '0.00']],
    'MORE_THAN_OWED: a warning, the draft still made'
  );
  await write('discard_draft', {
    schemaName: 'JournalEntry',
    name: extra.draft.name,
  });

  await post([{ schemaName: 'JournalEntry', name: pay.draft.name }]);
  t.deepEqual(
    (await state(VOL, 'VC-2026-01')).slice(0, 2),
    ['paid', '0.00'],
    'the payment posted: paid, nothing owed'
  );
  // Bookkeeper v0.4.6 S4: the default answer (status open) hides a
  // claimant with nothing open, so it says how many paid claims it hid.
  const open = await read('get_expense_claims', {
    volunteer: VOL,
    payableAccount: PAYABLE,
  });
  t.deepEqual(
    [
      open.employees.length,
      open.paidClaimsHidden,
      open.paidFrom,
      open.note.endsWith(
        `. (1 claim paid before ${open.paidFrom} hidden: status all, or an earlier paidFrom)`
      ),
    ],
    [0, 1, `${(await companyToday(fyo)).slice(0, 7)}-01`, true],
    "status open: paid on 2026-05-15, before this month's first day: hidden, and said so"
  );
  // r180 (lead, bookkeeper v0.4.6): the default lists what is open and
  // the claims paid in the period: from asOf's month's first day, or
  // paidFrom.
  const inMay = await read('get_expense_claims', {
    volunteer: VOL,
    payableAccount: PAYABLE,
    asOf: '2026-05-31',
  });
  const mayClaim = inMay.employees[0]?.claims.find(
    (c: Any) => c.reference === 'VC-2026-01'
  );
  t.deepEqual(
    [
      inMay.paidFrom,
      inMay.employees.map((e: Any) => e.employee),
      mayClaim?.state,
      mayClaim?.paidOn,
      inMay.paidClaimsHidden,
    ],
    ['2026-05-01', [VOL], 'paid', '2026-05-15', 0],
    'asOf 2026-05-31: paid on 2026-05-15, in May: listed, with paidOn'
  );
  const from = async (paidFrom: string) => {
    const out = await read('get_expense_claims', {
      volunteer: VOL,
      payableAccount: PAYABLE,
      paidFrom,
    });
    return [out.employees.length, out.paidClaimsHidden];
  };
  t.deepEqual(
    [await from('2026-05-15'), await from('2026-05-16')],
    [
      [1, 0],
      [0, 1],
    ],
    'paidFrom: the day it was paid lists it; the day after hides it'
  );
  const all = await read('get_expense_claims', {
    volunteer: VOL,
    payableAccount: PAYABLE,
    status: 'all',
  });
  t.deepEqual(
    [
      all.paidFrom,
      all.employees[0]?.claims.find((c: Any) => c.reference === 'VC-2026-01')
        ?.paidOn,
    ],
    [null, '2026-05-15'],
    'status all: no paidFrom; paidOn still given'
  );

  // Verifier r130 note 1: a cancelled payment no longer pays it.
  const req = await write('request_approval', {
    schemaName: 'JournalEntry',
    name: pay.draft.name,
    action: 'cancel',
  });
  await decideApproval(
    fyo,
    req.approval.id,
    {
      decision: 'approve',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'paid to the wrong account',
    },
    APPROVER_TOKEN
  );
  await write('cancel_document', {
    schemaName: 'JournalEntry',
    name: pay.draft.name,
  });
  t.deepEqual(
    (await state(VOL, 'VC-2026-01')).slice(0, 2),
    ['posted', '150.00'],
    'the payment cancelled: posted again, 150.00 owed'
  );
});

test('#96 Q4 suggest_matches: a journal entry on the payable for a claimant owed exactly the line', async (t) => {
  // VC-2026-01 is posted and its payment cancelled: 150.00 owed to VOL.
  await fyo.doc
    .getNewDoc('Account', {
      name: 'PayPal',
      parentAccount: 'Bank Accounts',
      rootType: 'Asset',
      isGroup: false,
      accountType: 'Bank',
    })
    .sync();
  await write('import_bank_statement', {
    account: a.bank,
    content: [
      'Date,Description,Amount',
      '2026-07-01,Zelle payment to Volunteer A (sample) Conf# q4zelle1,-150.00',
      '2026-07-01,Zelle payment to Volunteer A (sample) Conf# q4zelle2,-100.00',
      '2026-07-01,Zelle payment from Volunteer A (sample) Conf# q4zelle3,150.00',
    ].join('\r\n'),
    mapping: { date: 'Date', description: 'Description', amount: 'Amount' },
  });
  await write('import_bank_statement', {
    account: 'PayPal',
    layout: 'paypal',
    content: [
      '"Date","Time","TimeZone","Name","Type","Status","Currency","Gross","Fee","Net","From Email Address","To Email Address","Transaction ID","Item Title","Reference Txn ID","Balance","Subject","Note","Balance Impact"',
      '"07/02/2026","10:00:00","PST","Volunteer A (sample)","General Payment","Completed","USD","-150.00","0.00","-150.00","club@example.org","volunteer.a@example.com","7VC00000000000001","","","850.00","Festival claim","","Debit"',
    ].join('\n'),
  });
  const lineOf = async (account: string, amount: number, text = '') =>
    (
      (await fyo.db.getAllRaw('BankStatementLine', {
        fields: ['name', 'account', 'amount', 'description'],
      })) as Any[]
    ).find(
      (l) =>
        l.account === account &&
        Number(l.amount) === amount &&
        String(l.description ?? '').includes(text)
    )!.name as string;
  const suggest = async (line: string) => {
    const s = await read('suggest_matches', { line });
    return [s.partyMatch, s.candidates.length, s.suggestedDraft];
  };
  const zelle = await lineOf(a.bank, -150, 'q4zelle1');
  const paypal = await lineOf('PayPal', -150);
  const je = { type: 'JournalEntry', account: PAYABLE, party: VOL };
  const payment = { type: 'Payment', party: VOL };
  t.deepEqual(
    await suggest(zelle),
    [VOL, 0, je],
    'Zelle, 150.00 out, 150.00 owed on the payable: the journal entry on it'
  );
  t.deepEqual(
    await suggest(paypal),
    [VOL, 0, je],
    'a PayPal-layout line (the export’s Name), 150.00 out: the same'
  );
  t.deepEqual(
    await suggest(await lineOf(a.bank, -100, 'q4zelle2')),
    [VOL, 0, payment],
    '100.00 out, 150.00 owed: not exactly, the Payment as before'
  );
  t.deepEqual(
    await suggest(await lineOf(a.bank, 150, 'q4zelle3')),
    [VOL, 0, payment],
    '150.00 in from the claimant: the Payment as before'
  );

  // The suggestion passes straight to create_draft_from_bank_line.
  const pay = await write('create_draft_from_bank_line', {
    line: zelle,
    ...je,
  });
  t.deepEqual(
    [lines(pay.draft).sort(), pay.warnings],
    [
      [
        [a.bank, -150, null],
        [PAYABLE, 150, VOL],
      ],
      undefined,
    ],
    'drafted as suggested: Dr the payable (the volunteer) / Cr the bank, no warning'
  );
  t.deepEqual(
    await suggest(paypal),
    [VOL, 0, payment],
    'with that draft, nothing is left owed (posted less draft payments): the Payment'
  );
  await write('discard_draft', {
    schemaName: 'JournalEntry',
    name: pay.draft.name,
  });
  t.deepEqual(
    await suggest(paypal),
    [VOL, 0, je],
    'the draft discarded: 150.00 owed again, the journal entry again'
  );

  // agent r189 (verifier r132 note 2): two payables each owing the claimant
  // exactly the line: no one account to name, so the Payment as before.
  const other = 'Event float owed';
  await write('create_account', {
    name: other,
    parentAccount: await group('Liability'),
    isGroup: false,
  });
  const owe = async (dr: string, cr: string) => {
    const d = await write('create_draft_journal_entry', {
      date: '2026-06-30',
      lines: [
        {
          account: dr,
          debit: '150.00',
          ...(dr === other ? { party: VOL } : {}),
        },
        {
          account: cr,
          credit: '150.00',
          ...(cr === other ? { party: VOL } : {}),
        },
      ],
    });
    await post([{ schemaName: 'JournalEntry', name: d.name ?? d.draft?.name }]);
  };
  await owe('Decorations', other);
  t.deepEqual(
    await suggest(paypal),
    [VOL, 0, payment],
    'a second untyped liability owing 150.00 too: ambiguous, the Payment'
  );
  await owe(other, 'Decorations');
  t.deepEqual(
    await suggest(paypal),
    [VOL, 0, je],
    'the second one settled: the claims payable alone, the journal entry again'
  );
});

test('#96 paid: the oldest claim first', async (t) => {
  // VC-2026-02 (VOL2, 40.00) is in a pending batch; post it, then pay 30.00.
  const claims = await read('get_expense_claims', {
    volunteer: VOL2,
    payableAccount: PAYABLE,
    status: 'all',
  });
  const docs = claims.employees[0].claims[0].documents.map((d: Any) => ({
    schemaName: d.schemaName,
    name: d.name,
  }));
  const batches = (await fyo.db.getAllRaw('AgentApprovalBatch', {
    fields: ['name'],
    filters: { status: 'pending' },
  })) as { name: string }[];
  for (const b of batches)
    await decideBatch(
      fyo,
      b.name,
      {
        decision: 'approve',
        approverId: 'human-1',
        approverKind: 'human',
        reason: 'ok',
      },
      APPROVER_TOKEN
    );
  for (const b of batches) await write('submit_batch', { batchId: b.name });
  const later = await write('create_draft_expense_claim', {
    volunteer: VOL2,
    date: '2026-05-20',
    reference: 'VC-2026-03',
    payableAccount: PAYABLE,
    receipts: [
      {
        date: '2026-05-19',
        description: 'balloons',
        expenseAccount: 'Decorations',
        amount: '30.00',
        source: {
          fileName: 'balloons.png',
          mediaType: 'image/png',
          contentBase64: png.toString('base64'),
        },
      },
    ],
  });
  await post(later.drafts);
  const reimb = await write('create_draft_reimbursement', {
    volunteer: VOL2,
    date: '2026-05-21',
    bankAccount: a.bank,
    amount: '40.00',
    payableAccount: PAYABLE,
  });
  t.equal(reimb.claimant, 'volunteer', 'a volunteer reimbursement');
  await post(reimb.drafts);
  const after = await read('get_expense_claims', {
    volunteer: VOL2,
    payableAccount: PAYABLE,
    status: 'all',
  });
  t.deepEqual(
    [
      docs.length,
      after.employees[0].owed,
      after.employees[0].claims.map((c: Any) => [c.reference, c.state]),
    ],
    [
      1,
      '30.00',
      [
        ['VC-2026-02', 'paid'],
        ['VC-2026-03', 'posted'],
      ],
    ],
    '40.00 paid covers the older claim only'
  );
});

test('#96 a volunteer with an open advance: credited only when it is named', async (t) => {
  const adv = await write('create_draft_employee_advance', {
    employee: VOL2,
    date: '2026-06-01',
    amount: '70.00',
    bankAccount: a.bank,
    advanceAccount: 'Volunteer Advances',
  });
  await post(adv.drafts);
  const claim = (reference: string, extra: Record<string, unknown> = {}) => ({
    volunteer: VOL2,
    date: '2026-06-05',
    reference,
    payableAccount: PAYABLE,
    receipts: [
      {
        date: '2026-06-04',
        description: 'chairs hire',
        expenseAccount: 'Decorations',
        amount: '50.00',
        noReceipt: true,
        noReceiptReason: 'paid in cash',
      },
    ],
    ...extra,
  });
  const plain = await write('create_draft_expense_claim', claim('VC-2026-04'));
  t.deepEqual(
    lines(plain.journalEntry).slice(1),
    [[PAYABLE, -50, VOL2]],
    'no advance named: the payable only'
  );
  const named = await write(
    'create_draft_expense_claim',
    claim('VC-2026-05', { advanceAccount: 'Volunteer Advances' })
  );
  t.deepEqual(
    lines(named.journalEntry).slice(1),
    [['Volunteer Advances', -50, VOL2]],
    'the advance named: credited first'
  );
  // Product/UX r175 S4: netted, the remark closes on the advance and what
  // is left to pay (70.00 open, 50.00 already in a draft: 20.00 left).
  const both = await write(
    'create_draft_expense_claim',
    claim('VC-2026-07', {
      advanceAccount: 'Volunteer Advances',
      receipts: [
        {
          date: '2026-06-04',
          description: 'tables hire',
          expenseAccount: 'Decorations',
          amount: '50.00',
          noReceipt: true,
          noReceiptReason: 'paid in cash',
        },
      ],
      collected: [
        {
          description: 'raffle sales',
          amount: '10.00',
          account: 'Raffle income',
        },
      ],
    })
  );
  t.deepEqual(
    [lines(both.journalEntry).slice(1), both.journalEntry.userRemark],
    [
      [
        ['Raffle income', -10, null],
        ['Volunteer Advances', -20, VOL2],
        [PAYABLE, -20, VOL2],
      ],
      `Volunteer expense claim VC-2026-07 (${VOL2}): tables hire (no receipt: paid in cash); less collected: raffle sales 10.00; from the advance 20.00; to pay 20.00`,
    ],
    'the advance takes what is open, the payable the rest; the remark says both'
  );
  t.equal(
    plain.journalEntry.userRemark,
    `Volunteer expense claim VC-2026-04 (${VOL2}): chairs hire (no receipt: paid in cash)`,
    'nothing netted: no "to pay" (the #44 remark plus the mark)'
  );
});

test('#96 an employee claim reads as before', async (t) => {
  const out = await write('create_draft_expense_claim', {
    employee: EMP,
    date: '2026-06-10',
    reference: 'EC-2026-01',
    payableAccount: PAYABLE,
    receipts: [
      {
        date: '2026-06-09',
        description: 'stamps',
        expenseAccount: 'Decorations',
        amount: '12.00',
      },
    ],
  });
  t.deepEqual(
    [
      out.claimant,
      out.receiptLines,
      out.withoutReceipt,
      out.journalEntry.userRemark,
      out.warnings.map((w: Any) => w.code),
      'collected' in out,
    ],
    [
      'employee',
      1,
      0,
      `Expense claim EC-2026-01 (${EMP}): stamps`,
      ['SOURCE_MISSING'],
      false,
    ],
    'employee, the #44 remark, SOURCE_MISSING for a line with no file and no mark'
  );
});

test('#96 a discarded claim filed again: its line records are the new filing’s', async (t) => {
  const first = await write('create_draft_expense_claim', {
    volunteer: VOL,
    date: '2026-06-20',
    reference: 'VC-2026-06',
    payableAccount: PAYABLE,
    receipts: ['a', 'b', 'c'].map((d, i) => ({
      date: '2026-06-19',
      description: `cups ${d}`,
      expenseAccount: 'Decorations',
      amount: '10.00',
      ...(i > 0 ? { noReceipt: true, noReceiptReason: 'none given' } : {}),
    })),
  });
  t.deepEqual(
    await claimReceiptsOf(fyo, 'JournalEntry', first.journalEntry.name),
    {
      claimant: 'volunteer',
      party: VOL,
      reference: 'VC-2026-06',
      lines: 3,
      withoutReceipt: 2,
    },
    'first filing: 3 lines, 2 without'
  );
  await write('discard_draft', {
    schemaName: 'JournalEntry',
    name: first.journalEntry.name,
  });
  const second = await write('create_draft_expense_claim', {
    volunteer: VOL,
    date: '2026-06-21',
    reference: 'VC-2026-06',
    payableAccount: PAYABLE,
    receipts: [
      {
        date: '2026-06-19',
        description: 'cups a',
        expenseAccount: 'Decorations',
        amount: '10.00',
        noReceipt: true,
        noReceiptReason: 'none given',
      },
      {
        date: '2026-06-19',
        description: 'cups b',
        expenseAccount: 'Decorations',
        amount: '10.00',
        source: {
          fileName: 'cups.pdf',
          mediaType: 'application/pdf',
          contentBase64: pdf.toString('base64'),
        },
      },
    ],
  });
  t.deepEqual(
    [second.created, second.receiptLines, second.withoutReceipt],
    [true, 2, 1],
    'filed again: 2 lines, 1 without (index 0, not the first filing’s 1 and 2)'
  );
  t.deepEqual(
    await claimReceiptsOf(fyo, 'JournalEntry', second.journalEntry.name),
    {
      claimant: 'volunteer',
      party: VOL,
      reference: 'VC-2026-06',
      lines: 2,
      withoutReceipt: 1,
    },
    'the card reads the new filing'
  );
  t.equal(
    await claimReceiptsOf(fyo, 'JournalEntry', first.journalEntry.name),
    null,
    'the discarded entry: no lines'
  );
  // The records themselves: index 0 and 1 rewritten for the new filing; the
  // first filing's index 2 and its no-receipt marks on 1 and 2 stay, under
  // the old filing's key, and are not read.
  const key = `${VOL}\u0000VC-2026-06`;
  const rec = (await fyo.db.getAllRaw(AGENT_IMPORT_RECORD, {
    fields: ['source', 'sourceKey', 'importKey', 'referenceName'],
    filters: {
      source: ['in', [CLAIM_SOURCE.receipt, CLAIM_SOURCE.noReceipt]],
    } as never,
  })) as Any[];
  const ours = rec.filter((r) => r.sourceKey.startsWith(`${key}\u0000`));
  const [filing] = (await fyo.db.getAllRaw(AGENT_IMPORT_RECORD, {
    fields: ['importKey'],
    filters: { source: CLAIM_SOURCE.claim, sourceKey: key },
  })) as Any[];
  const shape = ours
    .map((r) => [
      r.source === CLAIM_SOURCE.receipt ? 'line' : 'none',
      Number(r.sourceKey.split('\u0000')[2]),
      r.importKey === filing.importKey ? 'current' : 'old',
      r.referenceName === second.journalEntry.name ? 'new JE' : 'old JE',
    ])
    .sort((x, y) => String(x).localeCompare(String(y)));
  t.deepEqual(
    shape,
    [
      ['line', 0, 'current', 'new JE'],
      ['line', 1, 'current', 'new JE'],
      ['line', 2, 'old', 'old JE'],
      ['none', 0, 'current', 'new JE'],
      ['none', 1, 'old', 'old JE'],
      ['none', 2, 'old', 'old JE'],
    ],
    'records: the current filing’s rewritten, the old ones left and not read'
  );
});

test('agent r189 (verifier r132 note 1): paidClaimsHidden counts paid claims only', async (t) => {
  // A claimant with nothing open: one claim paid in May, one cancelled.
  const VOL3 = 'Volunteer C (sample)';
  await write('create_party', { name: VOL3, role: 'Customer' });
  const claim = async (reference: string, amount: string) =>
    write('create_draft_expense_claim', {
      volunteer: VOL3,
      date: '2026-05-04',
      reference,
      payableAccount: PAYABLE,
      receipts: [
        {
          date: '2026-05-03',
          description: `streamers ${reference}`,
          expenseAccount: 'Decorations',
          amount,
          source: {
            fileName: 'streamers.png',
            mediaType: 'image/png',
            contentBase64: png.toString('base64'),
          },
        },
      ],
    });
  const paid = await claim('VC-C-01', '20.00');
  await post(paid.drafts);
  const reimb = await write('create_draft_reimbursement', {
    volunteer: VOL3,
    date: '2026-05-06',
    bankAccount: a.bank,
    amount: '20.00',
    payableAccount: PAYABLE,
  });
  await post(reimb.drafts);
  const gone = await claim('VC-C-02', '12.00');
  await post(gone.drafts);
  const je = gone.drafts[0];
  const req = await write('request_approval', { ...je, action: 'cancel' });
  await decideApproval(
    fyo,
    req.approval.id,
    {
      decision: 'approve',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'filed twice',
    },
    APPROVER_TOKEN
  );
  await write('cancel_document', je);

  const all = await read('get_expense_claims', {
    volunteer: VOL3,
    payableAccount: PAYABLE,
    status: 'all',
  });
  t.deepEqual(
    all.employees[0].claims.map((c: Any) => [c.reference, c.state]),
    [
      ['VC-C-01', 'paid'],
      ['VC-C-02', 'cancelled'],
    ],
    'status all: one paid, one cancelled'
  );
  const open = await read('get_expense_claims', {
    volunteer: VOL3,
    payableAccount: PAYABLE,
    paidFrom: '2026-06-01',
  });
  t.deepEqual(
    [open.employees.length, open.paidClaimsHidden],
    [0, 1],
    'status open: hidden, and only the paid claim counted, not the cancelled one'
  );
});

test('the source folder is set back', (t) => {
  setSourcesDir(null);
  t.end();
});

closeTestFyo(fyo, __filename);
