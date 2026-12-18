/**
 * Issue 229, on the server's own posting gate. A journal entry settling an
 * invoice whose VAT is held until payment moves its part of it, as a
 * payment does, and every settlement counts the others:
 * - in a batch, a payment and an entry of one invoice, either order: the
 *   second counts the first as posted, and the holding account ends at 0;
 * - an entry approved, then a payment of the same invoice posted first:
 *   the entry's part changes, so it is refused (APPROVAL_STALE) and asked
 *   again;
 * - a payment with a held tax asked for and approved before its tax rows
 *   named their invoice goes stale and is asked again;
 * - a payment without a held tax signs the same content as before;
 * - readers: an entry's ledger rows are a payment's, the cash flow
 *   statement reads them alike, and the settlements view counts the entry
 *   once.
 *
 * A synthetic Vietnam company (VND, TT133); names and figures are made up.
 */
import { Payment } from 'models/baseModels/Payment/Payment';
import { createSubAccount } from 'models/baseModels/Account/accountCode';
import { ModelNameEnum } from 'models/types';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { decideApproval } from '../approvals';
import { decideBatch } from '../batches';
import { invoiceSettlements } from '../invoiceSettlements';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { accountName, setupVnTestFyo } from './vnFixture';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const TOKEN = 'test-approver-token-issue-229-0123456789';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
const YEAR = new Date().getFullYear();
setupVnTestFyo(fyo, __filename, { fiscalYear: YEAR });

const CUSTOMER = 'Khách Hàng 229';
const ITEM = 'Dịch vụ 229';
let held = '';
let due = '';
let cash = '';
let receivable = '';
let seq = 0;
const key = (what: string) => `issue-229-${what}-${++seq}-abcdefgh`;
const human = {
  decision: 'approve' as const,
  approverId: 'human-229',
  approverKind: 'human' as const,
  reason: 'checked',
};

const run = async (tool: string, input: Record<string, unknown>) =>
  (
    await invokeAgentTool(fyo, tool, {
      idempotencyKey: key(tool),
      agentId: 'agent-229',
      reason: 'issue 229 test',
      ...input,
    })
  ).result as Any;
const fails = (tool: string, input: Record<string, unknown>) =>
  run(tool, input).then(
    () => null,
    (e) => e as Any
  );

async function balance(account: string) {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['debit', 'credit'],
    filters: { account, reverted: false },
  })) as { debit: string; credit: string }[];
  return rows.reduce((a, r) => a.add(r.debit).sub(r.credit), fyo.pesa(0));
}

async function changes(body: () => Promise<void>) {
  const before = [await balance(held), await balance(due)];
  await body();
  return [
    (await balance(held)).sub(before[0]).round(0),
    (await balance(due)).sub(before[1]).round(0),
  ];
}

async function postBatch(docs: { schemaName: string; name: string }[]) {
  const req = await run('request_batch_approval', { documents: docs });
  await decideBatch(fyo, req.batch.id, human, TOKEN);
  const out = await run('submit_batch', { batchId: req.batch.id });
  if (out.posted !== docs.length) {
    throw new Error(JSON.stringify(out).slice(0, 800));
  }
  return req;
}

/** A sale of 1,006 at 8% and 1,004 at 10%: VAT 80 + 100, 2,190 in all; posted. */
async function sale(date = `${YEAR}-03-10`) {
  const doc = fyo.doc.getNewDoc(ModelNameEnum.SalesInvoice, {
    party: CUSTOMER,
    date,
  }) as Any;
  for (const [rate, tax] of [
    [1006, 'VAT 8 held 229'],
    [1004, 'VAT 10 held 229'],
  ] as const)
    await doc.append('items', {
      item: ITEM,
      quantity: 1,
      rate: fyo.pesa(rate),
      tax,
    });
  await doc.sync();
  await postBatch([{ schemaName: ModelNameEnum.SalesInvoice, name: doc.name }]);
  return doc;
}

async function payment(doc: Any, amount: number, date = doc.date) {
  const p = fyo.doc.getNewDoc(ModelNameEnum.Payment, {
    party: CUSTOMER,
    date,
    paymentType: 'Receive',
    paymentMethod: 'Cash',
    account: receivable,
    paymentAccount: cash,
    amount: fyo.pesa(amount),
    for: [
      {
        referenceType: ModelNameEnum.SalesInvoice,
        referenceName: doc.name,
        amount: fyo.pesa(amount),
      },
    ],
  } as Any) as Any;
  await p.sync();
  return p;
}

async function entry(doc: Any, amount: number, date = doc.date) {
  const je = fyo.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType: 'Journal Entry',
    date,
    accounts: [
      { account: cash, debit: fyo.pesa(amount), credit: fyo.pesa(0) },
      {
        account: receivable,
        party: CUSTOMER,
        debit: fyo.pesa(0),
        credit: fyo.pesa(amount),
        referenceType: ModelNameEnum.SalesInvoice,
        referenceName: doc.name,
      },
    ],
  } as Any) as Any;
  await je.sync();
  return je;
}

const ref = (d: Any) => ({ schemaName: d.schemaName, name: d.name });
const submitted = async (d: Any) =>
  Boolean(
    (await fyo.db.get(d.schemaName, d.name, 'submitted')).submitted as unknown
  );

test('setup: a holding and a due VAT account, 8% and 10% templates moving between them', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  held = (
    await createSubAccount(fyo, {
      parent: '3331',
      code: '33311-93',
      name: 'Thuế GTGT tạm giữ 229 (thử nghiệm)',
    })
  ).name;
  due = (
    await createSubAccount(fyo, {
      parent: '3331',
      code: '33311-94',
      name: 'Thuế GTGT phải nộp 229 (thử nghiệm)',
    })
  ).name;
  cash = accountName('1111');
  receivable = accountName('131');
  for (const [name, rate] of [
    ['VAT 8 held 229', 8],
    ['VAT 10 held 229', 10],
  ] as const)
    await fyo.doc
      .getNewDoc(ModelNameEnum.Tax, {
        name,
        details: [{ account: held, payment_account: due, rate }],
      })
      .sync();
  await fyo.doc
    .getNewDoc(ModelNameEnum.Item, {
      name: ITEM,
      rate: fyo.pesa(1),
      for: 'Both',
      itemType: 'Service',
      trackItem: false,
      incomeAccount: accountName('5111'),
    })
    .sync();
  await fyo.doc
    .getNewDoc(ModelNameEnum.Party, {
      name: CUSTOMER,
      role: 'Customer',
      defaultAccount: receivable,
    })
    .sync();
  await fyo.singles.AccountingSettings!.setAndSync(
    'enablePartialPayment',
    true
  );
  t.ok(held && due, `${held}, ${due}`);
});

test('a batch: a payment, then an entry for the rest; the entry counts the payment before it', async (t) => {
  const doc = await sale();
  const moved = await changes(async () => {
    const p = await payment(doc, 1000);
    const je = await entry(doc, 1190);
    await postBatch([ref(p), ref(je)]);
  });
  t.deepEqual(moved, ['180', '-180'], 'held back to 0, 180 due');
});

test('a batch: an entry, then a payment for the rest; the payment counts the entry before it', async (t) => {
  const doc = await sale();
  const moved = await changes(async () => {
    const je = await entry(doc, 1000);
    const p = await payment(doc, 1190);
    await postBatch([ref(je), ref(p)]);
  });
  t.deepEqual(moved, ['180', '-180'], 'held back to 0, 180 due');
});

test('a batch of three: payment 100, entry 101, payment for the rest; each counts those before it', async (t) => {
  const doc = await sale();
  let je: Any;
  const moved = await changes(async () => {
    const p1 = await payment(doc, 100);
    je = await entry(doc, 101);
    const p3 = await payment(doc, 1989);
    await postBatch([ref(p1), ref(je), ref(p3)]);
  });
  const posted = await fyo.doc.getDoc(ModelNameEnum.JournalEntry, je.name);
  t.deepEqual(
    ((posted.accounts ?? []) as Any[])
      .filter((l) => l.heldTaxOf && l.account === due)
      .map((l) => l.credit.round(0)),
    ['9'],
    'the entry moves 9: 17 for 201 settled, less the 8 the payment before it moved (alone: 8)'
  );
  t.deepEqual(moved, ['180', '-180'], 'held back to 0, 180 due');
});

test('an entry approved, then a payment of the same invoice posted first: stale, asked again', async (t) => {
  const doc = await sale();
  const moved = await changes(async () => {
    const je = await entry(doc, 100);
    const asked = await run('request_approval', ref(je));
    const signed = (a: Any) =>
      ((a.approval.snapshot?.accounts ?? []) as Any[])
        .filter((l) => l.heldTaxOf && l.account === due)
        .map((l) => fyo.pesa(l.credit).round(0));
    t.deepEqual(signed(asked), ['8'], 'approved moving 8');
    await decideApproval(fyo, asked.approval.id, human, TOKEN);

    const p = await payment(doc, 101);
    await postBatch([ref(p)]);

    const refused = await fails('submit_document', ref(je));
    t.equal(String(refused?.code), 'APPROVAL_STALE', 'refused: APPROVAL_STALE');
    t.equal(await submitted(je), false, 'still a draft');
    const again = await run('request_approval', ref(je));
    t.deepEqual(signed(again), ['9'], 'asked again: 9 (17 for both, less 8)');
    await decideApproval(fyo, again.approval.id, human, TOKEN);
    await run('submit_document', ref(je));
    t.equal(await submitted(je), true, 'posted on the new approval');
    await postBatch([ref(await payment(doc, 1989))]);
  });
  t.deepEqual(moved, ['180', '-180'], 'held back to 0, 180 due');
});

test('a held-tax payment approved with rows that named no invoice goes stale and is asked again', async (t) => {
  const doc = await sale();
  const pay = await payment(doc, 2190);
  const fixed = Payment.prototype.getTaxSummary;
  Payment.prototype.getTaxSummary = async function (this: Payment) {
    const rows = await fixed.call(this);
    return rows.map((r) => ({ ...r, heldTaxOfType: '', heldTaxOf: '' }));
  };
  try {
    await pay.sync();
    const asked = await run('request_approval', ref(pay));
    t.ok(
      !JSON.stringify(asked.approval.snapshot).includes('heldTaxOf'),
      'signed as before: rows naming no invoice'
    );
    await decideApproval(fyo, asked.approval.id, human, TOKEN);
  } finally {
    Payment.prototype.getTaxSummary = fixed;
  }
  const moved = await changes(async () => {
    const refused = await fails('submit_document', ref(pay));
    t.equal(String(refused?.code), 'APPROVAL_STALE', 'refused: APPROVAL_STALE');
    const again = await run('request_approval', ref(pay));
    await decideApproval(fyo, again.approval.id, human, TOKEN);
    await run('submit_document', ref(pay));
    t.equal(await submitted(pay), true, 'posted on the new approval');
  });
  t.deepEqual(moved, ['180', '-180'], 'held back to 0, 180 due');
});

test('a payment without a held tax signs what it signed before: no tax rows, no new keys', async (t) => {
  const plain = fyo.doc.getNewDoc(ModelNameEnum.SalesInvoice, {
    party: CUSTOMER,
    date: `${YEAR}-03-10`,
  }) as Any;
  await plain.append('items', {
    item: ITEM,
    quantity: 1,
    rate: fyo.pesa(500),
  });
  await plain.sync();
  await postBatch([ref(plain)]);
  const p = await payment(plain, 500);
  const asked = await run('request_approval', ref(p));
  t.deepEqual(asked.approval.snapshot.taxes, [], 'no tax rows');
  t.notOk(
    JSON.stringify(asked.approval.snapshot).includes('heldTax'),
    'nothing of issue 229 in its content'
  );
  const je = await entry(plain, 500);
  t.notOk(
    ((je.accounts ?? []) as Any[]).some((l) => l.heldTaxOf),
    'an entry settling no held tax gets no generated line'
  );
});

test('readers: an entry posts the rows a payment posts; cash flow alike; the settlements view counts it once', async (t) => {
  const a = await sale(`${YEAR}-04-10`);
  const p = await payment(a, 2190);
  await postBatch([ref(p)]);
  const b = await sale(`${YEAR}-05-10`);
  const je = await entry(b, 2190);
  await postBatch([ref(je)]);

  const rows = async (name: string) =>
    (
      (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
        fields: ['account', 'debit', 'credit'],
        filters: { referenceName: name, reverted: false },
      })) as Any[]
    )
      .map((r) =>
        [
          r.account,
          fyo.pesa(r.debit).round(0),
          fyo.pesa(r.credit).round(0),
        ].join(' ')
      )
      .sort();
  t.deepEqual(await rows(je.name), await rows(p.name), 'the same ledger rows');

  const flow = (
    await invokeAgentTool(fyo, 'get_cash_flow_statement', {
      fromDate: `${YEAR}-04-01`,
      toDate: `${YEAR}-05-31`,
    })
  ).result as Any;
  // Each period's figures: every `amounts` array taken at index i.
  const period = (x: Any, i: number): Any =>
    Array.isArray(x)
      ? x.map((y) => period(y, i))
      : x && typeof x === 'object'
      ? Object.fromEntries(
          Object.entries(x)
            .filter(([k]) => k !== 'total')
            .map(([k, v]) => [
              k,
              k === 'amounts' && Array.isArray(v) ? v[i] : period(v, i),
            ])
        )
      : x;
  const april = period(flow.operating, 0);
  const may = period(flow.operating, 1);
  t.deepEqual(may, april, 'operating cash flow alike in both months');

  const view = await invoiceSettlements(
    fyo,
    ModelNameEnum.SalesInvoice,
    b.name
  );
  t.equal(view.settlements.length, 1, 'one settlement: the entry');
  t.equal(view.owedTies, true, 'what it owes ties');
});

closeTestFyo(fyo, __filename);
