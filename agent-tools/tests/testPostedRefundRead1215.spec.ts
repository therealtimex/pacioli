/**
 * Pacioli (task w1215 item 1b, from the sg lane's L43 verifier): a posted
 * till refund, after tax, read after discounting has been switched off.
 * Its receipt reprinted without the line's "Discount incl. tax" row: the
 * refund's own reading of how it posted (Invoice.postedWithDiscounting /
 * loadPostedDiscounting for a stored return) fell back to today's setting.
 * A posted refund reads as it posted: its enableDiscounting and its line
 * discounts. Synthetic US company, 10% tax, 1 × 100.00 with 10.00 off
 * after tax; all names made up.
 */
import { Fyo } from 'fyo';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { openTillSession } from 'models/inventory/Point of Sale/tillSessionCore';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { postUiBatch } from '../approverPost';
import { decideBatch } from '../batches';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { closeSession, previewClose, recordReturn } from '../till/tillWrites';

const APPROVER_TOKEN = 'test-approver-token-w1215-0123456789';
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
let seq = 0;
const key = (what: string) => `w1215-${what}-${++seq}-abcdefgh`;

const TAX = 'Sales Tax 10 (synthetic)';
const A = {
  income: 'Sales Income (synthetic)',
  tax: 'Sales Tax Payable (synthetic)',
  discount: 'Discounts Given (synthetic)',
};
const CUSTOMER = 'Walk-in Dee';

function company(fyo: Fyo) {
  const write = async (tool: string, input: Record<string, unknown>) =>
    (
      await invokeAgentTool(fyo, tool, {
        idempotencyKey: key(tool),
        agentId: 'w1215-agent',
        reason: 'w1215 test',
        ...input,
      })
    ).result as Any;
  const discounting = (on: boolean) =>
    write('update_accounting_settings', { enableDiscounting: on });

  const setup = async () => {
    process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
    const options = await resolveSetupWizardOptions(fyo, {
      country: 'United States',
      companyName: 'Refund Reads Co',
      fiscalYearStart: '2026-01-01',
    });
    await setupInstance(':memory:', options, fyo);
    const group = async (rootType: string) =>
      (
        (await fyo.db.getAllRaw('Account', {
          fields: ['name'],
          filters: { rootType, isGroup: true },
          orderBy: 'lft',
          order: 'asc',
        })) as Any[]
      )[0].name as string;
    for (const [name, rootType, accountType] of [
      [A.income, 'Income', 'Income Account'],
      [A.tax, 'Liability', 'Tax'],
      [A.discount, 'Expense', 'Expense Account'],
    ])
      await fyo.doc
        .getNewDoc('Account', {
          name,
          rootType,
          parentAccount: await group(rootType),
          accountType,
          isGroup: false,
        })
        .sync();
    await write('update_accounting_settings', {
      enableDiscounting: true,
      discountAccount: A.discount,
    });
    await write('create_tax_template', {
      name: TAX,
      details: [{ account: A.tax, rate: '10' }],
    });
    for (const name of ['Till Muffin', 'Till Bagel'])
      await fyo.doc
        .getNewDoc('Item', {
          name,
          rate: fyo.pesa(100),
          for: 'Both',
          incomeAccount: A.income,
          tax: TAX,
        })
        .sync();
    await fyo.doc
      .getNewDoc('Party', {
        name: CUSTOMER,
        role: 'Customer',
        defaultAccount: 'Debtors',
      })
      .sync();
  };

  const open = async (float = 100) =>
    (
      await openTillSession(fyo, {
        cashier: 'Dee',
        openingCount: [{ denomination: 1, count: float }],
      })
    ).session;

  /**
   * A sale rung up in the session and paid in cash at its total, as the
   * till's own sale stores it (a draft with its session, paid in full).
   */
  const sell = async (
    session: string,
    afterTax: boolean,
    lines: {
      item: string;
      amount?: number;
      percent?: number;
      quantity?: number;
    }[]
  ) => {
    const inv = fyo.doc.getNewDoc('SalesInvoice', {
      party: CUSTOMER,
      date: new Date(),
      tillSession: session,
      isPOS: true,
      discountAfterTax: afterTax,
    });
    for (const l of lines)
      await inv.append('items', {
        item: l.item,
        quantity: l.quantity ?? (lines.length === 1 ? 4 : 2),
        rate: fyo.pesa(100),
        tax: TAX,
        ...(l.amount !== undefined
          ? {
              setItemDiscountAmount: true,
              itemDiscountAmount: fyo.pesa(l.amount),
            }
          : { itemDiscountPercent: l.percent ?? 0 }),
      });
    await inv.runFormulas();
    await inv.sync();
    const grand = (inv.grandTotal as Any).float as number;
    const pay = fyo.doc.getNewDoc('Payment', {
      party: CUSTOMER,
      date: inv.date as Date,
      paymentType: 'Receive',
      paymentMethod: 'Cash',
      account: 'Debtors',
      paymentAccount: 'Cash',
      amount: fyo.pesa(grand),
      tillSession: session,
    });
    await pay.append('for', {
      referenceType: 'SalesInvoice',
      referenceName: inv.name,
      amount: fyo.pesa(grand),
    });
    await pay.sync();
    return { name: inv.name!, grand, pay: pay.name! };
  };

  /** Counted as expected (`cash` in 1.00 notes): preview, close, post. */
  const close = async (session: string, cash: number) => {
    const body = () => ({
      idempotencyKey: key('close'),
      closingCount: [{ denomination: '1', count: cash }],
      cashOut: null,
      closedBy: 'Dee',
      expectedDifference: '0.00',
    });
    const { preview } = (await previewClose(fyo, session, body())) as Any;
    const closed = (await closeSession(fyo, session, body())) as Any;
    await decideBatch(
      fyo,
      closed.batch.id,
      {
        decision: 'approve',
        approverId: 'human-1',
        approverKind: 'human',
        reason: 'counted',
      },
      APPROVER_TOKEN
    );
    const posted = await postUiBatch(fyo, closed.batch.id, 'Dee');
    return {
      preview: [preview.section?.sales?.total, preview.section?.discounts],
      section: [
        closed.preview?.section?.sales?.total,
        closed.preview?.section?.discounts,
      ],
      complete: posted.result.complete as boolean,
      stoppedAt: posted.result.stoppedAt,
    };
  };

  return { setup, discounting, open, sell, close };
}

const fyo = getTestFyo({ postingGate: approvalsPostingGate });
const c = company(fyo);

/**
 * A refund sold and refunded with `soldOn`, rung up `afterTax`, then
 * discounting switched to `!soldOn`, read fresh.
 */
async function refundRead(
  line: { amount?: number; percent?: number },
  afterTax: boolean,
  soldOn: boolean,
  soldQty = 1,
  refundQty = 1
) {
  await c.discounting(soldOn);
  const first = await c.open();
  const sold = await c.sell(first, afterTax, [
    { item: 'Till Muffin', quantity: soldQty, ...line },
  ]);
  const day1 = await c.close(first, 100 + sold.grand);
  const second = await c.open(100 + sold.grand);
  const ret = (await recordReturn(fyo, second, {
    idempotencyKey: key('return'),
    draftedBy: 'Dee',
    returnAgainst: sold.name,
    lines: [{ item: 'Till Muffin', quantity: refundQty }],
  })) as Any;
  const refundName = ret.sale.invoice as string;
  const refundGrand = (
    (await fyo.db.getAllRaw('SalesInvoice', {
      fields: ['grandTotal'],
      filters: { name: refundName },
    })) as Any[]
  )[0].grandTotal;
  const day2 = await c.close(
    second,
    100 + sold.grand + fyo.pesa(refundGrand as string).float
  );
  await c.discounting(!soldOn);
  fyo.doc.removeFromCache('SalesInvoice', refundName);
  const refund = (await fyo.doc.getDoc('SalesInvoice', refundName)) as Invoice;
  // What its stored totals alone tell (task pd1: postedWithDiscounting
  // reads the value its submit stored first, which is always told).
  const told = await refund.postedWithDiscountingFromTotals();
  await refund.loadPostedDiscounting();
  return {
    sold: sold.grand,
    posted: day1.complete && day2.complete && !!refund.submitted,
    grand: refund.grandTotal!.float,
    told,
    on: refund.enableDiscounting,
    lineOff: refund.getDiscountAmount(refund.items![0] as never).abs().float,
  };
}

test('setup', async () => {
  await c.setup();
});

// 1 × 100.00 + 10.00 tax: 10.00 off the unit after tax, or 10% of 110.00.
for (const [label, line, off] of [
  ['an amount off each unit', { amount: 10 }, 10],
  ['a percentage', { percent: 10 }, 11],
] as const) {
  test(`1b, ${label}: a posted after-tax refund reads as posted after a switch-off`, async (t) => {
    const r = await refundRead(line, true, true);
    t.equal(r.sold, 110 - off, `sold for ${110 - off}`);
    t.ok(r.posted, 'the sale and the refund posted with their sessions');
    t.equal(r.grand, -(110 - off), `refund ${-(110 - off)}`);
    t.equal(
      r.told,
      true,
      'its stored totals tell it posted with discounting on'
    );
    t.equal(r.on, true, 'it reads as posted: discounting on (was off)');
    t.equal(r.lineOff, off, `its line discount: ${off}, as posted (was 0)`);
  });
}

test('1b (lead, for the sg receipt): a partial after-tax refund reads as posted too', async (t) => {
  // 2 × 100.00 + 10% tax, 10% off after tax: 198.00; 1 of 2 refunded.
  const r = await refundRead({ percent: 10 }, true, true, 2, 1);
  t.equal(r.sold, 198, 'sold for 198.00');
  t.ok(r.posted, 'the sale and the partial refund posted');
  t.equal(r.grand, -99, 'refund -99.00');
  t.equal(r.told, true, 'postedWithDiscounting(): true (was undefined)');
  t.equal(r.on, true, 'it reads as posted: discounting on');
  t.equal(r.lineOff, 11, 'its line discount: 11.00');
});

test('1b, the other way: refunded with discounting off, then switched on', async (t) => {
  // The line carries 10% that the setting (off) didn't take.
  const r = await refundRead({ percent: 10 }, true, false);
  t.equal(r.sold, 110, 'sold for 110.00, no discount taken');
  t.ok(r.posted, 'the sale and the refund posted');
  t.equal(r.grand, -110, 'refund -110.00');
  t.equal(
    r.told,
    false,
    'its stored totals tell it posted with discounting off'
  );
  t.equal(r.on, false, 'it reads as posted: discounting off');
  t.equal(r.lineOff, 0, 'no line discount, as posted');
});

test("issue 384: a till return's line has the sale's tax, not the item's", async (t) => {
  const item = await fyo.doc.getDoc('Item', 'Till Bagel');
  const session = await c.open();
  const sold = await c.sell(session, false, [
    { item: 'Till Bagel', quantity: 2 },
  ]);
  await c.close(session, 100 + 220);
  await item.setAndSync({ tax: null });
  const second = await c.open(320);
  const { sale } = (await recordReturn(fyo, second, {
    idempotencyKey: key('return'),
    draftedBy: 'Dee',
    returnAgainst: sold.name,
    lines: [{ item: 'Till Bagel', quantity: 1 }],
  })) as Any;
  const note = (await fyo.doc.getDoc('SalesInvoice', sale.invoice)) as Invoice;
  t.equal(note.items![0].tax, TAX);
  t.equal(note.grandTotal!.float, -110, 'with its tax');
  await item.setAndSync({ tax: TAX });
  const closed = await c.close(second, 320 - 110);
  t.ok(closed.complete, 'the session posts');
});

test('1b control: a before-tax refund already read as posted', async (t) => {
  const r = await refundRead({ percent: 10 }, false, true);
  t.equal(r.grand, -99, 'refund -99.00 (90.00 + 9.00 tax)');
  t.equal(r.told, true, 'its stored totals tell: on');
  t.equal(r.on, true, 'it reads as posted');
  t.equal(r.lineOff, 10, 'its line discount: 10.00');
});

test('1b: no discount on the lines: read as posted with discounting on', async (t) => {
  const r = await refundRead({ percent: 0 }, true, true);
  t.equal(r.grand, -110, 'refund -110.00');
  t.equal(r.told, undefined, 'nothing to tell: undefined');
  // #167 piece 2 (task tb1): a posted document whose totals can't tell reads
  // with discounting on, as the sg lane's asPosted does (no discount here, so
  // every figure is the same either way). Before: the setting (now off).
  t.equal(r.on, true, 'read with discounting on, as every posted document');
});

closeTestFyo(fyo, `${__filename}-refund-read`);

test('cleanup: the approver token', async () => {
  delete process.env.PACIOLI_APPROVER_TOKEN;
});
