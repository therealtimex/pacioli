/**
 * Issue 191, on the server's own posting gate: the till's payments go
 * through the same tax transfer (Payment.getTaxSummary), so a till sale at
 * 8% and 10% on one holding account (80 + 100 posted) moves 180, not 181.
 * And a payment drafted, asked for and approved while it moved 181 (as
 * before this fix) isn't posted as approved: its content is worked out again
 * at posting, the approval no longer matches, and it is asked again.
 *
 * A synthetic Vietnam company (VND, TT133); names and figures are made up.
 */
import { Payment } from 'models/baseModels/Payment/Payment';
import { createSubAccount } from 'models/baseModels/Account/accountCode';
import { ModelNameEnum } from 'models/types';
import { openTillSession } from 'models/inventory/Point of Sale/tillSessionCore';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { decideApproval } from '../approvals';
import { postUiBatch } from '../approverPost';
import { decideBatch } from '../batches';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { closeSession } from '../till/tillWrites';
import { accountName, setupVnTestFyo } from './vnFixture';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const TOKEN = 'test-approver-token-issue-191-0123456789';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(fyo, __filename, { fiscalYear: new Date().getFullYear() });

const CUSTOMER = 'Khách Hàng 191';
const ITEM = 'Dịch vụ 191';
let held = '';
let due = '';
let seq = 0;
const key = (what: string) => `issue-191-${what}-${++seq}-abcdefgh`;
const human = {
  decision: 'approve' as const,
  approverId: 'human-191',
  approverKind: 'human' as const,
  reason: 'checked',
};

const run = async (tool: string, input: Record<string, unknown>) =>
  (
    await invokeAgentTool(fyo, tool, {
      idempotencyKey: key(tool),
      agentId: 'agent-191',
      reason: 'issue 191 test',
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

async function changes(run: () => Promise<void>) {
  const before = [await balance(held), await balance(due)];
  await run();
  return [
    (await balance(held)).sub(before[0]).round(0),
    (await balance(due)).sub(before[1]).round(0),
  ];
}

/** A sale of 1,006 at 8% and 1,004 at 10%: rows 80 and 100, 2,190 in all. */
async function sale(terms: Record<string, unknown> = {}) {
  const doc = fyo.doc.getNewDoc(ModelNameEnum.SalesInvoice, {
    party: CUSTOMER,
    date: new Date(),
    ...terms,
  }) as Any;
  for (const [rate, tax] of [
    [1006, 'VAT 8 held 191'],
    [1004, 'VAT 10 held 191'],
  ] as const)
    await doc.append('items', {
      item: ITEM,
      quantity: 1,
      rate: fyo.pesa(rate),
      tax,
    });
  await doc.sync();
  return doc;
}

function payment(doc: Any, terms: Record<string, unknown> = {}) {
  const amount = doc.grandTotal;
  return fyo.doc.getNewDoc(ModelNameEnum.Payment, {
    party: CUSTOMER,
    date: doc.date,
    paymentType: 'Receive',
    paymentMethod: 'Cash',
    account: doc.account,
    paymentAccount: accountName('1111'),
    amount,
    for: [
      {
        referenceType: ModelNameEnum.SalesInvoice,
        referenceName: doc.name,
        amount,
      },
    ],
    ...terms,
  } as Any) as Any;
}

test('setup: a holding and a due VAT account, 8% and 10% templates moving between them', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  held = (
    await createSubAccount(fyo, {
      parent: '3331',
      code: '33311-91',
      name: 'Thuế GTGT tạm giữ (thử nghiệm)',
    })
  ).name;
  due = (
    await createSubAccount(fyo, {
      parent: '3331',
      code: '33311-92',
      name: 'Thuế GTGT phải nộp (thử nghiệm)',
    })
  ).name;
  for (const [name, rate] of [
    ['VAT 8 held 191', 8],
    ['VAT 10 held 191', 10],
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
      defaultAccount: accountName('131'),
    })
    .sync();
  t.ok(held && due, `${held}, ${due}`);
});

test('a till sale: the session posts, and the holding account ends at 0', async (t) => {
  const session = (
    await openTillSession(fyo, {
      cashier: 'Mai',
      openingCount: [{ denomination: 500000, count: 1 }],
    })
  ).session as string;
  const moved = await changes(async () => {
    const doc = await sale({ tillSession: session, isPOS: true });
    t.deepEqual(
      (doc.taxes as Any[]).map((r) => [r.rate, r.amount.round(0)]),
      [
        [8, '80'],
        [10, '100'],
      ],
      'one row per rate, each rounded'
    );
    const pay = payment(doc, { tillSession: session });
    await pay.sync();
    const closed = (await closeSession(fyo, session, {
      idempotencyKey: key('close'),
      closingCount: [
        { denomination: '500000', count: 1 },
        { denomination: '1', count: 2190 },
      ],
      cashOut: null,
      closedBy: 'Mai',
    } as Any)) as Any;
    await decideBatch(fyo, closed.batch.id, human, TOKEN);
    const posted = await postUiBatch(fyo, closed.batch.id, 'Mai');
    t.equal(posted.result.complete, true, 'the session posted');
    const stored = (await fyo.db.getAllRaw('TaxSummary', {
      fields: ['amount'],
      filters: { parent: pay.name },
    })) as Any[];
    t.deepEqual(
      stored.map((r) => fyo.pesa(r.amount).round(0)),
      ['180'],
      'its payment moved 180'
    );
  });
  t.deepEqual(moved, ['0', '-180'], 'held back to 0, 180 due');
});

test('a payment approved while it moved 181 is asked again, then moves 180', async (t) => {
  const doc = await sale();
  const req = await run('request_batch_approval', {
    documents: [{ schemaName: ModelNameEnum.SalesInvoice, name: doc.name }],
  });
  await decideBatch(fyo, req.batch.id, human, TOKEN);
  const sent = await run('submit_batch', { batchId: req.batch.id });
  t.equal(sent.complete, true, 'the sale posted');

  // Drafted, asked for and approved as the code before this fix worked it
  // out (the items summed, then rounded: 181); posted after it. A request
  // asked before and decided after is refused at the decision instead
  // ("changed after approval … was requested").
  const pay = payment(doc);
  const fixed = Payment.prototype.heldTaxMoves;
  Payment.prototype.heldTaxMoves = async function (this: Payment, ref) {
    const moves = await fixed.call(this, ref);
    return moves.map((mv) => ({ ...mv, amount: mv.amount.add(1) }));
  };
  const signed = (a: Any) =>
    (a.approval.snapshot?.taxes ?? []).map((r: Any) =>
      fyo.pesa(r.amount).round(0)
    );
  try {
    await pay.sync();
    const asked = await run('request_approval', {
      schemaName: ModelNameEnum.Payment,
      name: pay.name,
    });
    t.deepEqual(signed(asked), ['181'], 'the approver saw 181');
    await decideApproval(fyo, asked.approval.id, human, TOKEN);
  } finally {
    // The fix is in from here: what posting works out now.
    Payment.prototype.heldTaxMoves = fixed;
  }

  const moved = await changes(async () => {
    const refused = await fails('submit_document', {
      schemaName: ModelNameEnum.Payment,
      name: pay.name,
    });
    t.ok(refused, 'not posted as approved');
    t.ok(
      /APPROVAL_(STALE|REQUIRED|INVALID)/.test(String(refused?.code)),
      `refused: ${String(refused?.code)}`
    );
    t.equal(
      (await fyo.db.get(ModelNameEnum.Payment, pay.name, 'submitted'))
        .submitted,
      false,
      'the payment is still a draft'
    );

    const again = await run('request_approval', {
      schemaName: ModelNameEnum.Payment,
      name: pay.name,
    });
    t.deepEqual(signed(again), ['180'], 'asked again: 180');
    await decideApproval(fyo, again.approval.id, human, TOKEN);
    await run('submit_document', {
      schemaName: ModelNameEnum.Payment,
      name: pay.name,
    });
    t.equal(
      (await fyo.db.get(ModelNameEnum.Payment, pay.name, 'submitted'))
        .submitted,
      true,
      'posted on the new approval'
    );
  });
  t.deepEqual(moved, ['180', '-180'], 'held back to 0, 180 due');
});

closeTestFyo(fyo, __filename);
