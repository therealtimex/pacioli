/**
 * Pacioli (#159, #158): discounts at the till.
 *
 * #159: discounting switched off in Settings while a till session is open,
 * with paid sales already rung up at a discount. The close posted each paid
 * draft with today's setting (no discount): 440.00 where 396.00 was paid,
 * so the batch stopped at the payment (PAYMENT_REFERENCE_PARTIAL) and the
 * close preview showed sales 440.00 and discounts 0.00. A till sale now
 * posts as it was sold: the discounting its saved totals were made with,
 * before and after tax, either way the setting moved. A sale rung up after
 * the switch is sold with the setting.
 *
 * #158: a till's partial refund of a sale after tax with an amount line
 * and a % line refunded 219.00 for a return worth 199.00.
 *
 * Synthetic US companies, 10% tax, items at 100.00; all names made up.
 */
import { Fyo } from 'fyo';
import { openTillSession } from 'models/inventory/Point of Sale/tillSessionCore';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { postUiBatch } from '../approverPost';
import { decideBatch } from '../batches';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import {
  closeSession,
  previewClose,
  recordReturn,
  recordSale,
} from '../till/tillWrites';

const APPROVER_TOKEN = 'test-approver-token-fx2-0123456789';
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
let seq = 0;
const key = (what: string) => `fx2-${what}-${++seq}-abcdefgh`;

const TAX = 'Sales Tax 10 (synthetic)';
const A = {
  income: 'Sales Income (synthetic)',
  tax: 'Sales Tax Payable (synthetic)',
  discount: 'Discounts Given (synthetic)',
};
const CUSTOMER = 'Walk-in Dee';

/** Net debit (+) or credit (−) per account of one document's live rows. */
async function ledger(fyo: Fyo, name: string): Promise<Record<string, number>> {
  const rows = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: ['account', 'debit', 'credit'],
    filters: { referenceName: name, reverted: false },
  })) as { account: string; debit: unknown; credit: unknown }[];
  const out: Record<string, number> = {};
  for (const r of rows) {
    const net = fyo.pesa(r.debit as string).sub(fyo.pesa(r.credit as string));
    out[r.account] = (out[r.account] ?? 0) + net.float;
  }
  for (const k of Object.keys(out)) {
    out[k] = Math.round(out[k] * 100) / 100;
    if (out[k] === 0) delete out[k];
  }
  return out;
}

/** A sale's stored grand total, what it owes, and whether it is posted. */
/** Task pd1: the discounting its submit stored (Invoice.postedDiscounting). */
async function postedDiscounting(fyo: Fyo, name: string) {
  const [row] = (await fyo.db.getAllRaw('SalesInvoice', {
    fields: ['postedDiscounting'],
    filters: { name },
  })) as Any[];
  return row.postedDiscounting as unknown;
}

async function stored(fyo: Fyo, name: string) {
  const [row] = (await fyo.db.getAllRaw('SalesInvoice', {
    fields: ['grandTotal', 'outstandingAmount', 'submitted'],
    filters: { name },
  })) as Any[];
  return [
    Number(row.grandTotal),
    Number(row.outstandingAmount),
    Boolean(row.submitted),
  ];
}

function company(fyo: Fyo) {
  const write = async (tool: string, input: Record<string, unknown>) =>
    (
      await invokeAgentTool(fyo, tool, {
        idempotencyKey: key(tool),
        agentId: 'fx2-agent',
        reason: 'fx2 test',
        ...input,
      })
    ).result as Any;
  const discounting = (on: boolean) =>
    write('update_accounting_settings', { enableDiscounting: on });

  const setup = async () => {
    process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
    const options = await resolveSetupWizardOptions(fyo, {
      country: 'United States',
      companyName: 'Till Discounts Co',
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
    lines: { item: string; amount?: number; percent?: number }[]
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
        quantity: lines.length === 1 ? 4 : 2,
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

  /** The till's own sale route (recordSale), paid in cash. */
  const ring = async (
    session: string,
    quantity: number,
    percent: number,
    paid: string
  ) =>
    (
      (await recordSale(fyo, session, {
        idempotencyKey: key('sale'),
        draftedBy: 'Dee',
        customer: CUSTOMER,
        lines: [{ item: 'Till Muffin', quantity, discountPercent: percent }],
        payments: [{ method: 'Cash', amount: paid }],
      })) as Any
    ).sale;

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

  return { setup, discounting, open, sell, ring, close };
}

/* #159: switched off with a session open, before and after tax. */
for (const afterTax of [false, true]) {
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  const c = company(fyo);
  const label = afterTax ? 'after tax' : 'before tax';

  test(`#159 ${label}: a paid sale, discounting switched off before the close`, async (t) => {
    await c.setup();
    const session = await c.open();
    // 4 × 100.00 at 10% tax, 10% off: before tax 360.00 + 36.00 tax; after
    // tax 10% of 440.00 = 44.00 off (4.00 of it tax, #122). Both 396.00.
    const sold = await c.sell(session, afterTax, [
      { item: 'Till Muffin', percent: 10 },
    ]);
    t.equal(sold.grand, 396, 'sold for 396.00 and paid');
    // A draft outside the till, saved with the same discount.
    const desk = fyo.doc.getNewDoc('SalesInvoice', {
      party: CUSTOMER,
      date: new Date(),
      discountAfterTax: afterTax,
      items: [
        {
          item: 'Till Muffin',
          quantity: 4,
          rate: fyo.pesa(100),
          tax: TAX,
          itemDiscountPercent: 10,
        },
      ],
    });
    await desk.runFormulas();
    await desk.sync();

    await c.discounting(false);
    fyo.doc.removeFromCache('SalesInvoice', desk.name!);
    const deskNow = await fyo.doc.getDoc('SalesInvoice', desk.name!);
    await deskNow.runFormulas();
    t.equal(
      (deskNow.grandTotal as Any).float,
      440,
      'a draft outside the till follows the setting, as before: 440.00'
    );
    // Rung up after the switch, through the till's sale route: the
    // setting (off) is how it is sold, its 10% not taken.
    const later = await c.ring(session, 4, 10, '440.00');
    t.equal(
      (await stored(fyo, later.invoice))[0],
      440,
      'a sale rung up after the switch: 440.00, sold with the setting'
    );

    const out = await c.close(session, 100 + 396 + 440);
    t.deepEqual(
      out.preview,
      ['836.00', '40.00'],
      'the close preview: sales 836.00 (396.00 + 440.00), discounts 40.00, as sold (was 880.00 and 0.00)'
    );
    t.deepEqual(
      out.section,
      out.preview,
      'the close shows the preview’s figures'
    );
    t.ok(
      out.complete,
      `the session posted, payments included (${JSON.stringify(
        out.stoppedAt ?? ''
      )})`
    );
    t.deepEqual(
      await stored(fyo, sold.name),
      [396, 0, true],
      'the discounted sale posted at 396.00, paid, nothing outstanding (was 440.00 owing 44.00)'
    );
    t.deepEqual(
      await stored(fyo, later.invoice),
      [440, 0, true],
      'the later sale posted at 440.00, paid'
    );
    t.deepEqual(
      await ledger(fyo, sold.name),
      { Debtors: 396, [A.income]: -400, [A.tax]: -36, [A.discount]: 40 },
      'its ledger: as sold'
    );
    t.equal(
      await postedDiscounting(fyo, sold.name),
      'On',
      'task pd1: it keeps the discounting it was sold with: On'
    );
    t.equal(
      await postedDiscounting(fyo, later.invoice),
      'Off',
      'and the sale rung up after the switch: Off'
    );
    t.deepEqual(
      await ledger(fyo, sold.pay),
      { Cash: 396, Debtors: -396 },
      'its payment posted: 396.00'
    );
  });

  closeTestFyo(fyo, `${__filename}-off-${afterTax ? 'after' : 'before'}`);
}

/* #159: the other way: switched on before the close. */
{
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  const c = company(fyo);

  test('#159: a sale sold with discounting off, switched on before the close, posts undiscounted', async (t) => {
    await c.setup();
    await c.discounting(false);
    const session = await c.open();
    // Its line carries a 10% the setting (off) didn't take.
    const sold = await c.sell(session, false, [
      { item: 'Till Muffin', percent: 10 },
    ]);
    t.equal(sold.grand, 440, 'sold for 440.00 (discounting off) and paid');

    await c.discounting(true);
    const out = await c.close(session, 100 + 440);
    t.deepEqual(
      out.preview,
      ['440.00', '0.00'],
      'the close preview: 440.00, no discount'
    );
    t.ok(
      out.complete,
      `the session posted (${JSON.stringify(out.stoppedAt ?? '')})`
    );
    t.deepEqual(
      await stored(fyo, sold.name),
      [440, 0, true],
      'posted at 440.00, as sold, paid'
    );
    t.deepEqual(
      await ledger(fyo, sold.name),
      { Debtors: 440, [A.income]: -400, [A.tax]: -40 },
      'its ledger: no discount row'
    );
    t.equal(
      await postedDiscounting(fyo, sold.name),
      'Off',
      'task pd1: it keeps the discounting it was sold with: Off'
    );
  });

  closeTestFyo(fyo, `${__filename}-on`);
}

/* #158: a till's partial refund, after tax, an amount line and a % line. */
{
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  const c = company(fyo);

  test('#158: the till refunds 1 of 2 of each line at 199.00, not 219.00', async (t) => {
    await c.setup();
    const first = await c.open();
    // After tax: 220.00 − 20.00 (10.00 off each unit) + 220.00 − 22.00 (10%).
    const sold = await c.sell(first, true, [
      { item: 'Till Muffin', amount: 10 },
      { item: 'Till Bagel', percent: 10 },
    ]);
    t.equal(sold.grand, 398, 'sold for 398.00 and paid');
    const day1 = await c.close(first, 100 + 398);
    t.ok(day1.complete, 'the sale posted with its session');

    const second = await c.open(498);
    const ret = (await recordReturn(fyo, second, {
      idempotencyKey: key('return'),
      draftedBy: 'Dee',
      returnAgainst: sold.name,
      lines: [
        { item: 'Till Muffin', quantity: 1 },
        { item: 'Till Bagel', quantity: 1 },
      ],
    })) as Any;
    const refund = ret.sale.invoice as string;
    t.equal(
      (await stored(fyo, refund))[0],
      -199,
      'the refund: -199.00 (was -219.00)'
    );
    const day2 = await c.close(second, 498 - 199);
    t.ok(
      day2.complete,
      `the refund posted (${JSON.stringify(day2.stoppedAt ?? '')})`
    );
    const half = Object.fromEntries(
      Object.entries(await ledger(fyo, sold.name)).map(([k, v]) => [
        k,
        Math.round(-v * 50) / 100,
      ])
    );
    const mine = await ledger(fyo, refund);
    t.notOk('Round Off' in mine, 'no Round Off row (was 1.82)');
    t.deepEqual(mine, half, 'the refund reverses exactly half of the sale');
    t.deepEqual(
      await stored(fyo, sold.name),
      [398, 0, true],
      'the sale: paid, half of it refunded in cash'
    );
  });

  closeTestFyo(fyo, `${__filename}-refund`);
}

test('cleanup: the approver token', async () => {
  delete process.env.PACIOLI_APPROVER_TOKEN;
});
