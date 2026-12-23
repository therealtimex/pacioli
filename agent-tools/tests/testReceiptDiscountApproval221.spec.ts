/**
 * Issue 221, Product/UX's two S2 (2026-12-18), on the approver's pages:
 *
 * S2-1. A batch shows each purchase invoice's discount note, worked out
 * after the batch's earlier drafts as its signed rows are: a shipment
 * earlier in the batch takes goods the note must not count as in stock.
 *
 * S2-2. A correction whose goods moved after it was drafted (and asked
 * for) can't post: its page says so with issue 215's can't-post stop and
 * shows no split other than its signed rows, and approving it is refused.
 *
 * The posting gate is on only for the approvals; the goods are posted
 * around them without it. All names and figures are made up (rule 9).
 */
import { Fyo } from 'fyo';
import type { DocValueMap } from 'fyo/core/types';
import { Doc } from 'fyo/model/doc';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { draftInvoiceFromStockTransfer } from 'models/inventory/stockLinks';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import {
  allowAllPostingGateForTests,
  getTestFyo,
  withReturnReason,
} from 'tests/helpers';
import { VN_CHART } from 'tests/vietnam';
import { withReceiptDiscount } from '../approvalReceiptDiscount';
import { decideApproval, describeApproval, getApproval } from '../approvals';
import { describeBatch, getBatch, getBatchItems } from '../batches';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const APPROVER_TOKEN = 'test-approver-token-receipt-discount-221';
const HUMAN = {
  approverId: 'human-1',
  approverKind: 'human' as const,
  reason: 'checked',
};
let gated = false;
const fyo: Fyo = getTestFyo({
  postingGate: {
    ...approvalsPostingGate,
    check: (...args: Any[]) =>
      (
        (gated ? approvalsPostingGate : allowAllPostingGateForTests) as Any
      ).check(...args),
    confirmed: (...args: Any[]) =>
      gated
        ? (approvalsPostingGate as Any).confirmed(...args)
        : Promise.resolve(),
  } as typeof approvalsPostingGate,
});
const day = (d: string) => new Date(`${d}T00:00:00`);
let key = 0;
const write = async (tool: string, input: Record<string, unknown>) =>
  (
    await invokeAgentTool(fyo, tool, {
      idempotencyKey: `duyet-221-key-${++key}`,
      agentId: 'agent-duyet',
      reason: 'synthetic: issue 221 approvals',
      ...input,
    })
  ).result as Any;
const refused = async (f: () => Promise<unknown>) => {
  try {
    await f();
    return null;
  } catch (e) {
    return e as { message: string; details?: Record<string, unknown> };
  }
};
const accountOf = async (number: string) =>
  (
    (await fyo.db.getAllRaw('Account', {
      fields: ['name'],
      filters: { accountNumber: number },
    })) as { name: string }[]
  )[0].name;

async function made(
  schemaName: string,
  head: DocValueMap,
  rows: DocValueMap[],
  submit = true
) {
  const doc = fyo.doc.getNewDoc(schemaName, head);
  for (const r of rows) await doc.append('items', r);
  await doc.sync();
  if (submit) await doc.submit();
  return doc;
}
const receipt = (item: string, date: string) =>
  made('PurchaseReceipt', { party: 'NCC Duyệt', date: day(date) }, [
    { item, location: 'Kho Duyệt', quantity: 10, rate: 100000 },
  ]);
const ship = (item: string, date: string, quantity: number, submit = true) =>
  made(
    'Shipment',
    { party: 'KH Duyệt', date: day(date) },
    [{ item, location: 'Kho Duyệt', quantity, rate: 150000 }],
    submit
  );
/** A 10% discount before tax; `old`: posted as before issue 221 (no split). */
async function invoiceOf(receiptName: string, date: string, old: boolean) {
  const d = await draftInvoiceFromStockTransfer(fyo, {
    transferType: 'PurchaseReceipt',
    transfer: receiptName,
    date,
  });
  const i = (await fyo.doc.getDoc('PurchaseInvoice', d.name)) as Invoice;
  await (i.items as Doc[])[0].set('itemDiscountPercent', 10);
  await i.sync();
  if (!old) return i;
  const before = i.beforeSubmit.bind(i);
  i.beforeSubmit = async () => {
    await before();
    (i as unknown as { _receiptParts: unknown[] })._receiptParts = [];
  };
  await i.submit();
  return i;
}
/** A posting's credits by account number. */
const credits = (rows: { account: string; credit: string }[]) =>
  Object.fromEntries(
    rows
      .filter((r) => Number(r.credit))
      .map((r) => [r.account.split(' ')[0], Number(r.credit)])
  );

/** Every test leaves the gate off, even when it fails. */
const ungated =
  (fn: (t: test.Test) => Promise<void>) => async (t: test.Test) => {
    try {
      await fn(t);
    } finally {
      gated = false;
    }
  };

test('setup: a Vietnamese company with stock and discounting', async () => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'Vietnam',
    companyName: 'Công ty TNHH Duyệt Thử',
    currency: 'VND',
    chartOfAccounts: VN_CHART,
    fiscalYearStart: '2026-01-01',
  });
  await setupInstance(':memory:', options, fyo);
  const income = await accountOf('5111');
  for (const name of ['Hàng Duyệt Một', 'Hàng Duyệt Hai', 'Hàng Duyệt Ba'])
    await fyo.doc
      .getNewDoc('Item', {
        name,
        rate: 100000,
        for: 'Both',
        trackItem: true,
        incomeAccount: income,
      })
      .sync();
  await fyo.doc.getNewDoc('Location', { name: 'Kho Duyệt' }).sync();
  for (const [name, role, account] of [
    ['NCC Duyệt', 'Supplier', '331'],
    ['KH Duyệt', 'Customer', '131'],
  ])
    await fyo.doc
      .getNewDoc('Party', {
        name,
        role,
        defaultAccount: await accountOf(account),
      })
      .sync();
  await (
    await fyo.doc.getDoc('InventorySettings')
  ).setAndSync('valuationMethod', 'FIFO');
  await fyo.singles.AccountingSettings!.setAndSync({
    enableDiscounting: true,
    discountAccount: await accountOf('711'),
  });
});

test(
  "S2-1: a batch's purchase invoice shows its note, after the batch's shipment",
  ungated(async (t) => {
    const item = 'Hàng Duyệt Một';
    const r = await receipt(item, '2026-11-01');
    const s = await ship(item, '2026-11-05', 4, false);
    const i = await invoiceOf(r.name!, '2026-11-10', false);
    gated = true;
    const req = await write('request_batch_approval', {
      documents: [
        { schemaName: 'Shipment', name: s.name },
        { schemaName: 'PurchaseInvoice', name: i.name },
      ],
    });
    const batch = (await getBatch(fyo, req.batch.id))!;
    const view = (await describeBatch(fyo, batch, {
      items: true,
      checkCurrent: true,
      costsNothing: true,
    })) as Any;
    const of = view.items.find((x: Any) => x.name === i.name);
    const signed = (await getBatchItems(fyo, req.batch.id)).find(
      (x) => x.name === i.name
    )!.posting as { account: string; credit: string }[];
    t.deepEqual(
      credits(signed),
      { '1561': 60000, '331': 900000, '632': 40000 },
      'its signed rows: 60,000 off stock, 40,000 off cost of goods sold (4 go out first)'
    );
    t.deepEqual(
      of.receiptDiscount?.rows.map((x: Any) => [x.left, x.inStock, x.sold]),
      [[6, '60000.00', '40000.00']],
      'the note beside it says the same: 6 left, 60,000 and 40,000'
    );
    t.equal(of.receiptDiscount?.receipt, r.name, 'it names the receipt');
    t.notOk(
      view.items.find((x: Any) => x.name === s.name).receiptDiscount,
      'the shipment has none'
    );
  })
);

test(
  "S2-2: a correction whose goods moved since its request can't be approved",
  ungated(async (t) => {
    const item = 'Hàng Duyệt Hai';
    const r = await receipt(item, '2026-11-01');
    const i = await invoiceOf(r.name!, '2026-11-10', true);
    const drafted = await write('draft_receipt_discount_correction', {
      invoice: i.name,
      date: '2026-11-20',
    });
    const name = drafted.journalEntry.name as string;
    gated = true;
    const req = await write('request_approval', {
      schemaName: 'JournalEntry',
      name,
    });
    const id = req.approval.id as string;
    const page = async () => ({
      ...(await describeApproval(fyo, (await getApproval(fyo, id))!, {
        checkPosting: true,
      })),
      ...(await withReceiptDiscount(fyo, { schemaName: 'JournalEntry', name })),
    });
    const fresh = (await page()) as Any;
    t.notOk(fresh.cantPost, 'asked with all 10 in stock: it can post');
    t.deepEqual(
      fresh.receiptDiscount?.rows.map((x: Any) => [x.inStock, x.sold]),
      [['100000.00', '0.00']],
      'its note: all 100,000 off stock'
    );

    gated = false;
    await ship(item, '2026-11-15', 3);
    gated = true;
    const after = (await page()) as Any;
    t.ok(
      after.cantPost?.[0]?.name === name &&
        String(after.cantPost[0].message).includes('draft it again'),
      `3 shipped before its day since: the can't-post stop: ${after.cantPost?.[0]?.message}`
    );
    t.notOk(
      after.receiptDiscount,
      'and no note with a split its signed rows (100,000 off stock) do not post'
    );
    const decided = await refused(() =>
      decideApproval(fyo, id, { decision: 'approve', ...HUMAN }, APPROVER_TOKEN)
    );
    t.ok(
      decided?.details?.reason === 'CANT_POST' &&
        decided.message.includes('Nothing was approved'),
      `approving it is refused: ${decided?.message}`
    );
    t.equal(
      (await getApproval(fyo, id))?.status,
      'pending',
      'it still waits: the owner can reject it'
    );
    const rnb = (
      await invokeAgentTool(fyo, 'get_received_not_billed', {
        asOf: '2026-12-31',
      })
    ).result as Any;
    t.deepEqual(
      rnb.receipts
        .find((x: Any) => x.receipt === r.name)
        ?.discountsNotCleared.map((d: Any) => [d.draft, d.stale]),
      [[name, true]],
      "received not billed: the draft can't post as it stands"
    );
  })
);

test(
  "S3 (the lead's conditions 4 and 6): a receipt return's units as not yet invoiced and invoiced, at which rates; a debit note's split",
  ungated(async (t) => {
    const item = 'Hàng Duyệt Ba';
    const r = await receipt(item, '2026-11-01');
    const i = await invoiceOf(r.name!, '2026-11-10', false);
    await (i.items as Doc[])[0].set('quantity', 8);
    await i.sync();
    await i.submit();
    const back = fyo.doc.getNewDoc('PurchaseReceipt', {
      party: 'NCC Duyệt',
      date: day('2026-11-12'),
      returnAgainst: r.name,
      items: [{ item, location: 'Kho Duyệt', quantity: -3, rate: 100000 }],
    });
    await back.sync();
    const ofReturn = async () =>
      (
        (await withReceiptDiscount(fyo, {
          schemaName: 'PurchaseReceipt',
          name: back.name!,
        })) as Any
      ).receiptDiscount;
    const want = [[item, 2, 1, '100000.00', '90000.00']];
    const rows = (x: Any) =>
      x?.rows.map((w: Any) => [w.item, w.unbilled, w.billed, w.rate, w.net]);
    let view = await ofReturn();
    t.equal(view?.kind, 'return', 'the return: its own note');
    t.deepEqual(
      rows(view),
      want,
      'drafted: the 2 not yet invoiced at 100,000, then 1 invoiced at 90,000'
    );
    t.equal(view?.posted, false, 'said as to come');
    t.equal(view?.receipt, r.name, 'it names the receipt');
    await back.submit();
    view = await ofReturn();
    t.deepEqual(rows(view), want, 'posted: the same');
    t.equal(view?.posted, true, 'said as done');

    const note = withReturnReason((await i.getReturnDoc()) as Invoice);
    await note.set('date', day('2026-11-15'));
    await (note.items as Doc[])[0].set('quantity', -3);
    await note.sync();
    const ofNote = async () =>
      (
        (await withReceiptDiscount(fyo, {
          schemaName: 'PurchaseInvoice',
          name: note.name!,
        })) as Any
      ).receiptDiscount;
    const split = (x: Any) =>
      x?.rows.map((w: Any) => [w.atNet, w.rated, w.noted, w.inStock, w.sold]);
    let n = await ofNote();
    t.equal(n?.kind, 'note', 'the note: its own note');
    t.deepEqual(
      split(n),
      [[1, 0, 2, '0.00', '0.00']],
      'drafted: 1 went back at net; 2 are still in stock, and keep their value until they go back (issue 323)'
    );
    await note.submit();
    n = await ofNote();
    t.deepEqual(split(n), [[1, 0, 2, '0.00', '0.00']], 'posted: the same');
    t.equal(n?.posted, true, 'said as done');
    t.notOk(
      (
        (await withReceiptDiscount(fyo, {
          schemaName: 'PurchaseReceipt',
          name: r.name!,
        })) as Any
      ).receiptDiscount,
      'the receipt itself: none'
    );
    // testCantPost215 found it: a return that can't post as it stands (all
    // 7, then 1 shipped) shows no split and doesn't fail the page.
    const tooMany = fyo.doc.getNewDoc('PurchaseReceipt', {
      party: 'NCC Duyệt',
      date: day('2026-11-16'),
      returnAgainst: r.name,
      items: [{ item, location: 'Kho Duyệt', quantity: -7, rate: 100000 }],
    });
    await tooMany.sync();
    await ship(item, '2026-11-16', 1);
    t.deepEqual(
      await withReceiptDiscount(fyo, {
        schemaName: 'PurchaseReceipt',
        name: tooMany.name!,
      }),
      {},
      "a return that can't post: no split, no error"
    );
  })
);

test('close', async () => {
  await fyo.close();
});
