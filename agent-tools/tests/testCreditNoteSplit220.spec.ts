/**
 * #90 (agent r220; verifier-2's core2 r169d S3, the lead; Product/UX
 * words-r220): create_draft_credit_note lines name the restriction a
 * returned part takes from (the invoice line's own, or none), so a credit
 * note's way out can be followed with the tools: a split is the invoice
 * line given twice. Also r219's same-item refusal (words-r220 C).
 * All names and figures are made up (rule 9).
 */
import { Fyo } from 'fyo';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { decideApproval } from '../approvals';
import { decideBatch } from '../batches';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const APPROVER_TOKEN = 'test-approver-token-creditnotesplit220-01';
const fyo: Fyo = getTestFyo({ postingGate: approvalsPostingGate });
let seq = 0;
const writeInput = (tool: string, input: Record<string, unknown>) => ({
  idempotencyKey: `r220-${tool}-${++seq}`,
  agentId: 'invoice-restriction-agent',
  reason: 'restricted invoice lines by tool (synthetic)',
  ...input,
});
const read = async (tool: string, input: Record<string, unknown> = {}) =>
  (await invokeAgentTool(fyo, tool, input)).result as Any;
const write = (tool: string, input: Record<string, unknown>) =>
  read(tool, writeInput(tool, input));
async function refusedTool(tool: string, input: Record<string, unknown>) {
  try {
    await invokeAgentTool(fyo, tool, writeInput(tool, input));
  } catch (e) {
    if (e instanceof AgentToolError) return e as Any;
    throw e;
  }
  throw new Error(`${tool} was not refused`);
}
const SI = 'SalesInvoice';
const ROOF = 'Roof Fund';
const OLD = 'Old Organ (synthetic)';
const DONOR = 'Brook Family (synthetic)';
const SUPPLIER = 'Paper Mill (synthetic)';
const byNumber = new Map<string, string>();
const acc = (n: string) => byNumber.get(n)!;
let expense = '';

const line = (
  item: string,
  rate: string,
  more: Record<string, unknown> = {}
) => ({
  item,
  quantity: 1,
  rate,
  tax: null,
  ...more,
});
const invoiceCount = async () =>
  (await fyo.db.getAllRaw(SI, { fields: ['name'] })).length;

test('setup: Brook Hall (synthetic) on the us-nonprofit chart; restrictions, a donor, items', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'United States',
    companyName: 'Brook Hall (synthetic)',
    fiscalYearStart: '2026-01-01',
    chartOfAccounts: 'us-nonprofit',
  });
  await setupInstance(':memory:', options, fyo);
  for (const r of (await fyo.db.getAllRaw('Account', {
    fields: ['name', 'accountNumber', 'accountType', 'rootType', 'isGroup'],
  })) as Any[]) {
    if (r.accountNumber) byNumber.set(String(r.accountNumber), r.name);
    if (Number(r.isGroup)) continue;
    if (r.rootType === 'Expense' && !r.accountType && !expense)
      expense = r.name;
  }
  for (const name of [ROOF, OLD])
    await write('create_donor_restriction', { name, purpose: `For ${name}` });
  const old = await fyo.doc.getDoc('DonorRestriction', OLD);
  await old.setAndSync({ disabled: true });
  await write('create_party', {
    name: DONOR,
    role: 'Customer',
    defaultAccount: acc('1150'),
  });
  await write('create_party', { name: SUPPLIER, role: 'Supplier' });
  await write('create_item', {
    name: 'Gift',
    for: 'Both',
    itemType: 'Service',
    incomeAccount: acc('4110'),
    expenseAccount: expense,
    tax: null,
  });
  await write('create_item', {
    name: 'Bake sale',
    for: 'Sales',
    itemType: 'Service',
    incomeAccount: acc('4110'),
    expenseAccount: expense,
    tax: null,
  });
  t.ok(acc('4110') && acc('1150') && expense, 'chart read');
  t.end();
});

const HUMAN = {
  decision: 'approve' as const,
  approverId: 'human-1',
  approverKind: 'human' as const,
  reason: 'checked',
};
async function post(schemaName: string, name: string) {
  const req = await write('request_approval', { schemaName, name });
  await decideApproval(fyo, req.approval.id, HUMAN, APPROVER_TOKEN);
  await write('submit_document', { schemaName, name });
}
async function release(restriction: string, amount: string, date: string) {
  const je = (
    await write('create_draft_restriction_release', {
      restriction,
      amount,
      date,
    })
  ).journalEntry.name as string;
  const req = await write('request_batch_approval', {
    documents: [{ schemaName: 'JournalEntry', name: je }],
  });
  await decideBatch(fyo, req.batch.id, HUMAN, APPROVER_TOKEN);
  await write('submit_batch', { batchId: req.batch.id });
}
const left = async (name: string) =>
  (
    (await read('list_donor_restrictions', { status: 'all' }))
      .restrictions as Any[]
  ).find((r) => r.name === name).left as string;
async function ledger4110(name: string) {
  return (
    (await fyo.db.getAllRaw('AccountingLedgerEntry', {
      fields: ['account', 'debit', 'credit', 'donorRestriction'],
      filters: { referenceName: name, reverted: false, account: acc('4110') },
    })) as Any[]
  )
    .map((r) => [Number(r.debit).toFixed(2), r.donorRestriction ?? null])
    .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
}
async function gift(
  name: string,
  date: string,
  quantity: number,
  rate: string
) {
  await write('create_donor_restriction', { name, purpose: `For ${name}` });
  const g = (
    await write('create_draft_sales_invoice', {
      party: DONOR,
      date,
      items: [line('Gift', rate, { quantity, donorRestriction: name })],
    })
  ).name as string;
  await post(SI, g);
  return g;
}

const note = (invoice: string, lines: Any[], date = '2026-05-10') =>
  write('create_draft_credit_note', { returnReason: 'Goods returned (test)', invoiceType: SI, invoice, date, lines });
const refusedNote = (invoice: string, lines: Any[], date = '2026-05-10') =>
  refusedTool('create_draft_credit_note', {
    returnReason: 'Goods returned (test)',
    invoiceType: SI,
    invoice,
    date,
    lines,
  });

test("the lead's 300 / 100-left: the whole return refused with the way out (on lines[0]); followed with restrictedAmount, it posts 100.00 + 200.00 and the restriction ends at 0.00", async (t) => {
  const g = await gift('Piano A', '2026-05-01', 1, '300.00');
  await release('Piano A', '200.00', '2026-05-05');
  const e = await refusedNote(g, [{ item: 'Gift', quantity: 1 }]);
  t.deepEqual(
    [e.details?.reason, e.details?.field],
    ['RESTRICTION_EXCEEDED', 'lines[0].quantity'],
    'refused on the input line'
  );
  t.ok(
    e.message.includes(
      'Take at most 100.00 from it on this line, and put the rest on a line without a restriction.'
    ),
    e.message
  );
  const n = await note(g, [
    { item: 'Gift', quantity: 1, restrictedAmount: '100.00' },
  ]);
  t.deepEqual(
    (n.items as Any[]).map((l) => [l.amount, l.donorRestriction ?? null]),
    [
      ['-100.00', 'Piano A'],
      ['-200.00', null],
    ],
    'split by the tool: the restricted part first'
  );
  await post(SI, n.name);
  t.deepEqual(await ledger4110(n.name), [
    ['100.00', 'Piano A'],
    ['200.00', null],
  ]);
  t.equal(await left('Piano A'), '0.00', 'ends at 0.00, not below');
  t.end();
});

test('300 / 100-left, a partial return by quantity (2 of 3 × 100.00): 100.00 restricted + 100.00 without', async (t) => {
  const g = await gift('Piano B', '2026-05-01', 3, '100.00');
  await release('Piano B', '200.00', '2026-05-05');
  const n = await note(g, [
    { item: 'Gift', quantity: 2, restrictedAmount: '100.00' },
  ]);
  await post(SI, n.name);
  t.deepEqual(await ledger4110(n.name), [
    ['100.00', 'Piano B'],
    ['100.00', null],
  ]);
  t.equal(await left('Piano B'), '0.00');
  t.end();
});

test("a third that can't be exact: 1 × 100.00 with 33.33 left posts 33.33 + 66.67; 1 × 1,000,000.00 with 333,333.33 left posts 333,333.33 + 666,666.67 (by quantity it left 0.33)", async (t) => {
  for (const [name, rate, rel, part, rest] of [
    ['Piano C', '100.00', '66.67', '33.33', '66.67'],
    ['Piano D', '1000000.00', '666666.67', '333333.33', '666666.67'],
  ]) {
    const g = await gift(name, '2026-05-01', 1, rate);
    await release(name, rel, '2026-05-05');
    const n = await note(g, [
      { item: 'Gift', quantity: 1, restrictedAmount: part },
    ]);
    await post(SI, n.name);
    t.deepEqual(
      await ledger4110(n.name),
      [
        [part, name],
        [rest, null],
      ].sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))),
      `${name}: the restricted part exact, the total the line`
    );
    t.equal(await left(name), '0.00', `${name}: ends at 0.00`);
  }
  t.end();
});

test("the lead's check: the split is quantity × the line's own rate, so the return still matches its line: 1,000,000.00 / 333,333.33 left, half returned (ends at 0.00), then the rest; nothing is left to return after", async (t) => {
  const g = await gift('Piano G', '2026-05-01', 1, '1000000.00');
  await release('Piano G', '666666.67', '2026-05-05');
  const first = await note(g, [
    { item: 'Gift', quantity: 0.5, restrictedAmount: '333333.33' },
  ]);
  t.deepEqual(
    (first.items as Any[]).map((l) => [
      l.rate,
      l.amount,
      l.donorRestriction ?? null,
    ]),
    [
      ['1000000.00', '-333333.33', 'Piano G'],
      ['1000000.00', '-166666.67', null],
    ],
    "both parts at the invoice line's rate; the restricted part exact"
  );
  t.deepEqual(
    (first.items as Any[]).map((l) => l.quantity),
    [-0.33333333, -0.16666667],
    'the quantities read cleanly'
  );
  await post(SI, first.name);
  t.equal(await left('Piano G'), '0.00', 'ends at 0.00');
  const nothing = await refusedNote(g, [{ item: 'Gift', quantity: 0.5 }]);
  t.ok(
    nothing.message.includes('nothing is left in "Piano G"'),
    `the rest from the restriction: the core's words (${nothing.message})`
  );
  const tooMuch = await refusedNote(g, [
    { item: 'Gift', quantity: 0.6, donorRestriction: null },
  ]);
  t.ok(
    tooMuch.message.includes(
      'exceeds the 0.5 of "Gift" still returnable on line 1'
    ),
    `0.5 still returnable (${tooMuch.message})`
  );
  const rest = await note(g, [
    { item: 'Gift', quantity: 0.5, donorRestriction: null },
  ]);
  t.ok(rest.creditNote.completesReturn, 'the rest completes the return');
  await post(SI, rest.name);
  t.deepEqual(await ledger4110(rest.name), [['500000.00', null]]);
  const done = await refusedNote(g, [{ item: 'Gift', quantity: 0.1 }]);
  t.ok(
    done.message.includes('exceeds the 0 of "Gift"'),
    `nothing left to return (${done.message})`
  );
  t.equal(await left('Piano G'), '0.00', 'still 0.00');
  t.end();
});

test("donorRestriction: the line's own in any case, or null (the whole return from none); another, or an unknown one, refused", async (t) => {
  const g = await gift('Piano E', '2026-05-01', 1, '50.00');
  await write('create_donor_restriction', {
    name: 'Choir Robes',
    purpose: 'For robes',
  });
  const other = await refusedNote(g, [
    { item: 'Gift', quantity: 1, donorRestriction: 'choir robes' },
  ]);
  t.deepEqual(
    [other.details?.field, other.message],
    [
      'lines[0].donorRestriction',
      `lines[0].donorRestriction: line 1 of ${g} is a gift with the donor restriction "Piano E"; its return takes from that restriction or from none (null), not from "Choir Robes". Nothing was saved.`,
    ],
    'another restriction: refused (B2)'
  );
  const unknown = await refusedNote(g, [
    { item: 'Gift', quantity: 1, donorRestriction: 'Piano Z' },
  ]);
  t.deepEqual(
    [unknown.code, unknown.message],
    [
      'NOT_FOUND',
      'lines[0].donorRestriction: there is no donor restriction "Piano Z". See list_donor_restrictions for the names. Nothing was saved.',
    ],
    'unknown: NOT_FOUND (B1)'
  );
  const own = await note(g, [
    { item: 'Gift', quantity: 0.5, donorRestriction: 'piano e' },
  ]);
  t.equal(own.items[0].donorRestriction, 'Piano E', 'its own, any case');
  const none = await note(g, [
    { item: 'Gift', quantity: 0.5, donorRestriction: null },
  ]);
  t.notOk('donorRestriction' in none.items[0], 'null: none');
  t.end();
});

test('restrictedAmount refused: on a line without a restriction (D1), with donorRestriction null (D2), not less than the return (D3)', async (t) => {
  const plain = (
    await write('create_draft_sales_invoice', {
      party: DONOR,
      date: '2026-05-01',
      items: [line('Bake sale', '80.00')],
    })
  ).name as string;
  await post(SI, plain);
  const d1 = await refusedNote(plain, [
    { item: 'Bake sale', quantity: 1, restrictedAmount: '10.00' },
  ]);
  t.equal(
    d1.message,
    `lines[0].restrictedAmount: line 1 of ${plain} has no donor restriction, so there's nothing to split. Leave restrictedAmount out. Nothing was saved.`
  );
  // The returnable quantity in the words, as the tool takes quantities:
  // 1 - (0.1 + 0.7) reads 0.2, not 0.20000000000000007.
  await note(plain, [{ item: 'Bake sale', quantity: 0.1 }]);
  await note(plain, [{ item: 'Bake sale', quantity: 0.7 }]);
  const over = await refusedNote(plain, [{ item: 'Bake sale', quantity: 0.3 }]);
  t.equal(
    over.message,
    `lines[0].quantity: 0.3 exceeds the 0.2 of "Bake sale" still returnable on line 1 of ${plain} (posted and draft credit notes already return the rest)`
  );
  const g = await gift('Piano F', '2026-05-01', 1, '300.00');
  const d2 = await refusedNote(g, [
    {
      item: 'Gift',
      quantity: 1,
      donorRestriction: null,
      restrictedAmount: '10.00',
    },
  ]);
  t.equal(
    d2.message,
    'lines[0].restrictedAmount: with donorRestriction null, the whole return already comes from net assets without donor restrictions. Give restrictedAmount or donorRestriction null, not both. Nothing was saved.'
  );
  const d3 = await refusedNote(g, [
    { item: 'Gift', quantity: 1, restrictedAmount: '300.00' },
  ]);
  t.equal(
    d3.message,
    'lines[0].restrictedAmount: 300.00 isn\'t less than this line\'s return, 300.00 (1 × 300.00). Leave restrictedAmount out to take it all from "Piano F". Nothing was saved.'
  );
  const twice = await refusedNote(g, [
    { item: 'Gift', quantity: 0.5 },
    { item: 'Gift', quantity: 0.5, donorRestriction: null },
  ]);
  t.equal(
    twice.message,
    'lines[1]: invoice line 1 is returned twice; combine the lines',
    'the line given twice: refused as before'
  );
  t.end();
});

test("r219's S3 (the lead; words-r220 C): lines of one item differing only by restriction go on two invoices", async (t) => {
  const e = await refusedTool('create_draft_sales_invoice', {
    party: DONOR,
    date: '2026-05-02',
    items: [
      line('Gift', '50.00', { donorRestriction: ROOF }),
      line('Gift', '20.00'),
    ],
  });
  t.equal(
    e.message,
    'items[1].item: Item "Gift" is on line 1 already, with the same cost centre and project but another donor restriction. Lines of one item can\'t differ by donor restriction alone. Put the gift with "Roof Fund" and the one without a restriction on two invoices. Nothing was saved.'
  );
  const same = await refusedTool('create_draft_sales_invoice', {
    party: DONOR,
    date: '2026-05-02',
    items: [line('Gift', '50.00'), line('Gift', '20.00')],
  });
  t.ok(
    same.message.includes('combine the lines'),
    'the same restriction: as before'
  );
  t.end();
});

// agent r221 (the lead; verifier r176's "not checked"): a taxed line split
// by restrictedAmount. The restricted part is exact before tax; the core
// taxes the note's net total, so the tax and the total equal the original's.
const ledgerOf = async (name: string) =>
  (
    (await fyo.db.getAllRaw('AccountingLedgerEntry', {
      fields: ['account', 'debit', 'credit', 'donorRestriction'],
      filters: { referenceName: name, reverted: false },
    })) as Any[]
  )
    .map((r) => [
      r.account,
      Number(r.debit).toFixed(2),
      Number(r.credit).toFixed(2),
      r.donorRestriction ?? null,
    ])
    .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
async function taxedGift(name: string, quantity: number) {
  await write('create_donor_restriction', { name, purpose: `For ${name}` });
  const g = (
    await write('create_draft_sales_invoice', {
      party: DONOR,
      date: '2026-06-01',
      items: [
        line('Gift', '1000.00', {
          quantity,
          tax: 'Gift Tax 8.25',
          donorRestriction: name,
        }),
      ],
    })
  ).name as string;
  await post(SI, g);
  return g;
}

test('agent r221: a taxed line (1 × 1,000.00 at 8.25%) with 333.33 left, returned whole by restrictedAmount: 333.33 exact before tax + 666.67; tax 82.50 and total 1,082.50 as the invoice; ends at 0.00', async (t) => {
  const taxAccount = acc('2300');
  await write('create_tax_template', {
    name: 'Gift Tax 8.25',
    details: [{ account: taxAccount, rate: '8.25' }],
  });
  const g = await taxedGift('Piano T', 1);
  const inv = (await fyo.doc.getDoc(SI, g, { skipDocumentCache: true })) as Any;
  t.deepEqual(
    [inv.grandTotal.float, (inv.taxes as Any[]).map((x) => x.amount.float)],
    [1082.5, [82.5]],
    'the invoice: 1,000.00 + 82.50'
  );
  await release('Piano T', '666.67', '2026-06-05');
  const n = await note(
    g,
    [{ item: 'Gift', quantity: 1, restrictedAmount: '333.33' }],
    '2026-06-10'
  );
  t.deepEqual(
    [
      (n.items as Any[]).map((l) => [l.amount, l.donorRestriction ?? null]),
      (n.taxes as Any[]).map((x) => x.amount),
      n.netTotal,
      n.grandTotal,
    ],
    [
      [
        ['-333.33', 'Piano T'],
        ['-666.67', null],
      ],
      ['-82.50'],
      '-1000.00',
      '-1082.50',
    ],
    "the restricted part exact before tax; the tax and total the invoice line's"
  );
  await post(SI, n.name);
  t.deepEqual(
    await ledgerOf(n.name),
    [
      [acc('4110'), '333.33', '0.00', 'Piano T'],
      [acc('4110'), '666.67', '0.00', null],
      [taxAccount, '82.50', '0.00', null],
      [acc('1150'), '0.00', '1082.50', null],
    ].sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))),
    'posted: the tax row names no restriction'
  );
  t.equal(await left('Piano T'), '0.00');
  t.end();
});

test('agent r221: a partial taxed return (2 of 3 × 1,000.00) split by restrictedAmount: 333.33 + 1,666.67, tax 165.00; the rest later 82.50; the notes total the invoice (3,247.50)', async (t) => {
  const g = await taxedGift('Piano U', 3);
  await release('Piano U', '2666.67', '2026-06-05');
  const n = await note(
    g,
    [{ item: 'Gift', quantity: 2, restrictedAmount: '333.33' }],
    '2026-06-10'
  );
  t.deepEqual(
    [
      (n.items as Any[]).map((l) => [l.amount, l.donorRestriction ?? null]),
      (n.taxes as Any[]).map((x) => x.amount),
      n.grandTotal,
    ],
    [
      [
        ['-333.33', 'Piano U'],
        ['-1666.67', null],
      ],
      ['-165.00'],
      '-2165.00',
    ],
    'exact before tax; the tax on the two parts together'
  );
  await post(SI, n.name);
  t.equal(await left('Piano U'), '0.00');
  const rest = await note(
    g,
    [{ item: 'Gift', quantity: 1, donorRestriction: null }],
    '2026-06-11'
  );
  t.deepEqual(
    [
      (rest.taxes as Any[]).map((x) => x.amount),
      rest.grandTotal,
      rest.creditNote.completesReturn,
    ],
    [['-82.50'], '-1082.50', true],
    'the rest: 82.50 tax, completing'
  );
  const inv = (await fyo.doc.getDoc(SI, g, {
    skipDocumentCache: true,
  })) as Any;
  t.deepEqual(
    [
      (-(Number(n.grandTotal) + Number(rest.grandTotal))).toFixed(2),
      inv.grandTotal.float.toFixed(2),
    ],
    ['3247.50', '3247.50'],
    'the two notes total the invoice'
  );
  t.end();
});

test('agent r221b (verifier r177 S4): the tax is rounded once, not per part: 10% on a partial return of 1 of 3 × 1,000.00 split 333.35 + 666.65 is 100.00 (per part it would be 33.34 + 66.67 = 100.01; a whole return takes the remaining tax of the invoice, so it could not tell)', async (t) => {
  await write('create_tax_template', {
    name: 'Gift Tax 10',
    details: [{ account: acc('2300'), rate: '10' }],
  });
  await write('create_donor_restriction', {
    name: 'Piano V',
    purpose: 'For Piano V',
  });
  const g = (
    await write('create_draft_sales_invoice', {
      party: DONOR,
      date: '2026-06-01',
      items: [
        line('Gift', '1000.00', {
          quantity: 3,
          tax: 'Gift Tax 10',
          donorRestriction: 'Piano V',
        }),
      ],
    })
  ).name as string;
  await post(SI, g);
  await release('Piano V', '2666.65', '2026-06-05');
  const n = await note(
    g,
    [{ item: 'Gift', quantity: 1, restrictedAmount: '333.35' }],
    '2026-06-10'
  );
  t.deepEqual(
    [
      (n.items as Any[]).map((l) => l.amount),
      (n.taxes as Any[]).map((x) => x.amount),
      n.grandTotal,
    ],
    [['-333.35', '-666.65'], ['-100.00'], '-1100.00'],
    'one rounding: 100.00'
  );
  await post(SI, n.name);
  t.equal(n.creditNote.exact, false, 'not the exact path');
  t.equal(await left('Piano V'), '0.00');
  t.end();
});

test('close', async (t) => {
  await closeTestFyo(fyo, __filename);
  t.end();
});
