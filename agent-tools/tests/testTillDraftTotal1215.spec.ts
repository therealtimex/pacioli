/**
 * Pacioli (task w1215 item 1c, #158's transition): a partial after-tax
 * refund drafted before #158 was saved at -219.00 and paid out 219.00. A
 * till session left open across the upgrade then closed it: the draft
 * works out at -199.00 now, so the close posted it at -199.00 and stopped
 * at its payment (PAYMENT_REFERENCE_EXCEEDS_OUTSTANDING), half done. The
 * close and its preview now refuse it before anything is counted or
 * posted, and say the way out: cancel the draft and record it again.
 * A normal session, and a sale rung up before a discounting switch-off
 * (#159), close as before. Synthetic US company, 10% tax; names made up.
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
  tillError,
} from '../till/tillWrites';

const APPROVER_TOKEN = 'test-approver-token-w1215c-0123456789';
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
let seq = 0;
const key = (what: string) => `w1215c-${what}-${++seq}-abcdefgh`;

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
      companyName: 'Draft Totals Co',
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

const closeBody = (cash: number) => ({
  idempotencyKey: key('close'),
  closingCount: [{ denomination: '1', count: cash }],
  cashOut: null,
  closedBy: 'Dee',
  expectedDifference: '0.00',
});

/** The refusal a call throws, as the till routes send it; null if none. */
async function refusal(call: () => Promise<unknown>) {
  try {
    await call();
    return null;
  } catch (e) {
    return tillError(e);
  }
}

/** A sale (an amount line and a % line, after tax), posted with its day. */
async function soldDay() {
  const first = await c.open();
  const sold = await c.sell(first, true, [
    { item: 'Till Muffin', amount: 10 },
    { item: 'Till Bagel', percent: 10 },
  ]);
  const day1 = await c.close(first, 100 + 398);
  return { sold, posted: day1.complete };
}

/** A draft refund of 1 of each line, in a new session, with its payout. */
async function refundDraft(soldName: string) {
  const second = await c.open(498);
  const ret = (await recordReturn(fyo, second, {
    idempotencyKey: key('return'),
    draftedBy: 'Dee',
    returnAgainst: soldName,
    lines: [
      { item: 'Till Muffin', quantity: 1 },
      { item: 'Till Bagel', quantity: 1 },
    ],
  })) as Any;
  return { session: second, refund: ret.sale.invoice as string };
}

/** The refund's draft and its payout as the code before #158 saved them. */
async function asBefore158(
  session: string,
  refund: string,
  total: number,
  paid = total
) {
  await fyo.db.update('SalesInvoice', {
    name: refund,
    grandTotal: fyo.pesa(-total),
    baseGrandTotal: fyo.pesa(-total),
    outstandingAmount: fyo.pesa(-total),
  });
  const pays = (await fyo.db.getAllRaw('Payment', {
    fields: ['name'],
    filters: { tillSession: session },
  })) as Any[];
  for (const p of pays) {
    const fors = (await fyo.db.getAllRaw('PaymentFor', {
      fields: ['name'],
      filters: { parent: p.name, referenceName: refund },
    })) as Any[];
    if (!fors.length) continue;
    await fyo.db.update('Payment', {
      name: p.name,
      amount: fyo.pesa(paid),
    });
    for (const f of fors)
      await fyo.db.update('PaymentFor', {
        name: f.name,
        amount: fyo.pesa(paid),
      });
  }
  fyo.doc.removeFromCache('SalesInvoice', refund);
}

const ledgerRows = async (name: string) =>
  (
    (await fyo.db.getAllRaw('AccountingLedgerEntry', {
      fields: ['name'],
      filters: { referenceName: name },
    })) as Any[]
  ).length;

const sessionOf = async (name: string) =>
  (
    (await fyo.db.getAllRaw('TillSession', {
      fields: ['status', 'closedAt', 'batch'],
      filters: { name },
    })) as Any[]
  )[0];

test('setup', async () => {
  await c.setup();
});

test('1c: a pre-#158 draft refund, saved and paid at another total (180.00 or 219.00), is refused at the close', async (t) => {
  const { sold, posted } = await soldDay();
  t.ok(posted, 'the sale posted with its day: 398.00');
  const { session, refund } = await refundDraft(sold.name);
  await asBefore158(session, refund, 180);
  const before = await sessionOf(session);

  const preview = await refusal(() =>
    previewClose(fyo, session, closeBody(498 - 180))
  );
  t.equal(preview?.code, 'DRAFT_TOTAL_CHANGED', 'the preview refuses it');
  t.equal(preview?.status, 409, '409');
  t.deepEqual(
    [
      preview?.details.document,
      preview?.details.isReturn,
      preview?.details.saved,
      preview?.details.now,
      preview?.details.paid,
    ],
    [refund, true, '-180.00', '-199.00', '180.00'],
    "it names the refund, its saved total, today's and the payout"
  );
  t.ok(
    /^Refund \S+ was saved at -180\.00 but works out at -199\.00 now, so the 180\.00 paid out no longer matches\. Cancel the draft and record it again, then close the session\. Recorded again, it gives back 199\.00: the customer already has the 180\.00, so hand over only 19\.00\. Nothing was posted\. Phiếu hoàn tiền /.test(
      preview?.message ?? ''
    ),
    `the words: ${preview?.message}`
  );

  const closed = await refusal(() =>
    closeSession(fyo, session, closeBody(498 - 180))
  );
  t.equal(closed?.code, 'DRAFT_TOTAL_CHANGED', 'the close refuses it');
  t.equal(await ledgerRows(refund), 0, 'nothing posted for the refund');
  t.deepEqual(
    await sessionOf(session),
    before,
    'the session is as it was: open, not counted, no batch'
  );

  // 219.00, 20.00 more than was paid for the goods: issue 192's refusal.
  await asBefore158(session, refund, 219);
  for (const [what, call] of [
    ['preview', previewClose],
    ['close', closeSession],
  ] as [string, (...args: Any[]) => Promise<unknown>][]) {
    const over = await refusal(() => call(fyo, session, closeBody(498 - 219)));
    t.deepEqual(
      [
        over?.code,
        over?.status,
        over?.details.document,
        over?.details.paidBack,
        over?.details.tooMuch,
      ],
      ['SESSION_HOLDS_POINTS_RETURN', 409, refund, '219.00', '20.00'],
      `the ${what}: 219.00 was paid back, 20.00 of it too much`
    );
    t.match(
      over?.message ?? '',
      /gave back more than was paid.* Discard \S+, then .*Nothing was posted/,
      `with the way out: ${over?.message}`
    );
  }
  t.equal(await ledgerRows(refund), 0, 'nothing posted for it either');
  t.deepEqual(await sessionOf(session), before, 'and the session as it was');

  // The way out: cancel the draft (and its payout), record it again.
  const pays = (await fyo.db.getAllRaw('PaymentFor', {
    fields: ['parent'],
    filters: { referenceName: refund },
  })) as Any[];
  for (const p of pays)
    await (await fyo.doc.getDoc('Payment', p.parent)).delete();
  await (await fyo.doc.getDoc('SalesInvoice', refund)).delete();
  const again = (await recordReturn(fyo, session, {
    idempotencyKey: key('return'),
    draftedBy: 'Dee',
    returnAgainst: sold.name,
    lines: [
      { item: 'Till Muffin', quantity: 1 },
      { item: 'Till Bagel', quantity: 1 },
    ],
  })) as Any;
  t.ok(again.sale.invoice, 'recorded again');
  const day2 = await c.close(session, 498 - 199);
  t.ok(
    day2.complete,
    `then the session closes and posts (${JSON.stringify(
      day2.stoppedAt ?? ''
    )})`
  );
});

test('1c: paid other than its saved total: left to the payment checks', async (t) => {
  const { sold } = await soldDay();
  const { session, refund } = await refundDraft(sold.name);
  await asBefore158(session, refund, 219, 100);
  const preview = await refusal(() =>
    previewClose(fyo, session, closeBody(498 - 100))
  );
  t.notEqual(
    preview?.code,
    'DRAFT_TOTAL_CHANGED',
    `not this refusal: only a payout at the saved total is (${
      preview?.code ?? 'none'
    })`
  );
  // Put it right so the next case's till is free.
  await asBefore158(session, refund, 199);
  t.ok((await c.close(session, 498 - 199)).complete, 'then it closes');
});

test("1c: a draft refund saved at today's figure closes as before", async (t) => {
  const { sold } = await soldDay();
  const { session } = await refundDraft(sold.name);
  const day2 = await c.close(session, 498 - 199);
  t.ok(day2.complete, 'the refund (-199.00) posted with its session');
});

for (const afterTax of [false, true]) {
  test(`1c, #159 ${
    afterTax ? 'after' : 'before'
  } tax: a sale rung up before a switch-off isn't refused`, async (t) => {
    await c.discounting(true);
    const session = await c.open();
    const sold = await c.sell(session, afterTax, [
      { item: 'Till Muffin', percent: 10 },
    ]);
    t.equal(sold.grand, 396, 'sold for 396.00 and paid');
    await c.discounting(false);
    const out = await c.close(session, 100 + 396);
    t.ok(
      out.complete,
      `the session posted (${JSON.stringify(out.stoppedAt ?? '')})`
    );
    t.deepEqual(
      out.preview,
      ['396.00', '40.00'],
      'previewed as sold: 396.00, discounts 40.00'
    );
    await c.discounting(true);
  });
}

closeTestFyo(fyo, `${__filename}-draft-total`);

test('cleanup: the approver token', async () => {
  delete process.env.PACIOLI_APPROVER_TOKEN;
});
