/**
 * The till receipt from a real till sale (#21, lead tools-task r10): the
 * invoice draft, its TillSession and its payments, through
 * print_till_receipt and GET /api/view/till-receipt/:invoice.
 *
 * Vietnam (VND): one sale with a pricing-rule discount, a coupon and
 * loyalty points, paid by split tender (cash, with change, and bank).
 * United States (USD): a sale split between card and cash.
 *
 * All names and figures are made up (shared rule 9).
 */
import fs from 'fs';
import { Fyo } from 'fyo';
import { Doc } from 'fyo/model/doc';
import { openTillSession } from 'models/inventory/Point of Sale/tillSessionCore';
import path from 'path';
import { PDFDocument } from 'pdf-lib';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { closeTestFyo, getTestFyo, withReturnReason } from 'tests/helpers';
import { postUiBatch } from '../approverPost';
import { decideBatch } from '../batches';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { RECEIPT_LABELS, RECEIPT_WIDTH } from '../print/receipt';
import { closeSession, previewClose, recordReturn } from '../till/tillWrites';
import { handleViewRequest } from '../viewHttp';
import { accountName, setupVnTestFyo } from './vnFixture';

const APPROVER_TOKEN = 'test-approver-token-receipt-0123456789';
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
let seq = 0;
const day = (d: string) => new Date(`${d}T00:00:00`);

function tools(fyo: Fyo) {
  const read = async (tool: string, input: Record<string, unknown>) =>
    (await invokeAgentTool(fyo, tool, input)).result as Any;
  const write = (tool: string, input: Record<string, unknown>) =>
    read(tool, {
      idempotencyKey: `receipt-${tool}-${++seq}`,
      agentId: 'receipt-agent',
      reason: 'receipt test',
      ...input,
    });
  const refusal = async (tool: string, input: Record<string, unknown>) => {
    try {
      await read(tool, input);
    } catch (e) {
      if (e instanceof AgentToolError) return e;
      throw e;
    }
    throw new Error(`${tool}: expected a refusal`);
  };
  const post = async (docs: Doc[]) => {
    const req = await write('request_batch_approval', {
      documents: docs.map((d) => ({ schemaName: d.schemaName, name: d.name })),
    });
    await decideBatch(
      fyo,
      req.batch.id,
      {
        decision: 'approve',
        approverId: 'human-1',
        approverKind: 'human',
        reason: 'checked',
      },
      APPROVER_TOKEN
    );
    const out = await write('submit_batch', { batchId: req.batch.id });
    if (!out.complete) throw new Error(JSON.stringify(out.stoppedAt));
  };
  return { read, write, refusal, post };
}

async function payment(
  fyo: Fyo,
  inv: Doc,
  input: {
    method: string;
    account: string;
    amount: number;
    session?: string;
    /** Stored on the payment (core d5c4621e), as the sale route does. */
    cashTendered?: number;
  }
) {
  const pay = fyo.doc.getNewDoc('Payment', {
    party: inv.party as string,
    date: inv.date as Date,
    paymentType: 'Receive',
    paymentMethod: input.method,
    account: inv.account as string,
    paymentAccount: input.account,
    amount: fyo.pesa(input.amount),
    ...(input.session ? { tillSession: input.session } : {}),
    ...(input.cashTendered !== undefined
      ? { cashTendered: fyo.pesa(input.cashTendered) }
      : {}),
    ...(input.method === 'Cash'
      ? {}
      : { referenceId: `CARD-${++seq}`, clearanceDate: inv.date as Date }),
  });
  await pay.append('for', {
    referenceType: 'SalesInvoice',
    referenceName: inv.name,
    amount: fyo.pesa(input.amount),
  });
  await pay.sync();
  return pay;
}

/** With PACIOLI_RECEIPT_OUT set, the PDFs are kept there (to read back). */
function keep(name: string, base64: string) {
  const dir = process.env.PACIOLI_RECEIPT_OUT;
  if (dir)
    fs.writeFileSync(path.join(dir, name), Buffer.from(base64, 'base64'));
}

const INVOICE_WORDS = /tax invoice|vat invoice|hóa đơn|faktur|e-invoice/i;
function claims(texts: string[], language: 'en' | 'vi' | 'pl') {
  const t = RECEIPT_LABELS[language];
  let rest = texts.join(' ');
  for (const allowed of [t.notInvoice, t.vatFollows])
    rest = rest.split(allowed).join(' ');
  return rest.match(new RegExp(INVOICE_WORDS.source, 'gi')) ?? [];
}

/** The strings a receipt PDF draws, by rendering its model again. */
async function drawn(fyo: Fyo, invoice: string, extra = {}) {
  const { renderReceipt } = await import('../print/receipt');
  const { tillReceiptModel } = await import('../print/tillReceiptModel');
  return (await renderReceipt(await tillReceiptModel(fyo, invoice, extra)))
    .texts;
}

/* ------------------------------------------------------------------ */
/* Vietnam                                                             */
/* ------------------------------------------------------------------ */
{
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  setupVnTestFyo(fyo, `${__filename}-VN`, { fiscalYear: 2026 });
  const { read, write, refusal, post } = tools(fyo);
  const n: Record<string, string> = {};
  const CUSTOMER = 'Khách Lẻ Thử';

  test('VN: a pricing rule, a coupon, loyalty points earned earlier', async (t) => {
    process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
    delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
    n.cash = accountName('1111');
    n.bank = accountName('1121-02');
    for (const [name, rate] of [
      ['Trà Thử', 30000],
      ['Bánh Thử', 20000],
    ] as const)
      await fyo.doc
        .getNewDoc('Item', {
          name,
          rate: fyo.pesa(rate),
          for: 'Both',
          incomeAccount: accountName('5111'),
        })
        .sync();
    await write('update_accounting_settings', {
      enablePricingRule: true,
      enableCouponCode: true,
      enableDiscounting: true,
      discountAccount: accountName('6421'),
    });
    await write('create_pricing_rule', {
      title: 'Trà 10% off',
      items: [{ item: 'Trà Thử' }],
      discount: { kind: 'percentage', value: '10' },
    });
    const coupon = await write('create_pricing_rule', {
      title: 'Bánh at 15,000 with a coupon',
      items: [{ item: 'Bánh Thử' }],
      discount: { kind: 'rate', value: '15000' },
      couponOnly: true,
    });
    await write('create_coupon_code', {
      code: 'BANH15',
      name: 'Bánh 15',
      pricingRule: coupon.name,
      validFrom: '2026-01-01',
      validTo: '2026-12-31',
      maximumUse: 5,
    });
    const lp = fyo.doc.getNewDoc('LoyaltyProgram', {
      name: 'Điểm Thử',
      isEnabled: true,
      fromDate: day('2026-01-01'),
      toDate: day('2026-12-31'),
      conversionFactor: 1,
      expenseAccount: accountName('6421'),
    });
    await lp.append('collectionRules', {
      tierName: 'Bạc',
      collectionFactor: 0.05,
      minimumTotalSpent: 1,
    });
    await lp.sync();
    await fyo.doc
      .getNewDoc('Party', {
        name: CUSTOMER,
        role: 'Customer',
        defaultAccount: accountName('131'),
      })
      .sync();
    await (
      await fyo.doc.getDoc('Party', CUSTOMER)
    ).setAndSync('loyaltyProgram', 'Điểm Thử');
    // An earlier sale, posted: 2 Trà, 54,000, 2,700 points.
    const e = fyo.doc.getNewDoc('SalesInvoice', {
      party: CUSTOMER,
      date: day('2026-11-02'),
    });
    await e.append('items', {
      item: 'Trà Thử',
      quantity: 2,
      rate: fyo.pesa(30000),
    });
    await e.sync();
    await post([e]);
    n.earlier = e.name!;
    await post([
      await payment(fyo, e, { method: 'Cash', account: n.cash, amount: 54000 }),
    ]);
    const opened = await openTillSession(fyo, {
      cashier: 'Lan',
      openingCount: [{ denomination: 500000, count: 1 }],
      at: new Date('2026-11-30T01:00:00Z'),
    });
    n.session = opened.session;
    t.ok(n.session, `session ${n.session} open`);
  });

  test('VN: a sale with a discount, a coupon, loyalty and split tender', async (t) => {
    const draft = await write('create_draft_sales_invoice', {
      party: CUSTOMER,
      date: '2026-11-30',
      items: [
        { item: 'Trà Thử', quantity: 3, rate: '30000', tax: null },
        { item: 'Bánh Thử', quantity: 1, rate: '20000', tax: null },
      ],
      coupons: ['BANH15'],
      redeemLoyaltyPoints: 1000,
    });
    const inv = await fyo.doc.getDoc('SalesInvoice', draft.name);
    await inv.set('tillSession', n.session);
    await inv.set('isPOS', true);
    await inv.sync();
    n.sale = inv.name!;
    const grand = (inv.grandTotal as Any).float as number;
    // Split tender: 50,000 in cash (100,000 handed over), the rest by bank.
    await payment(fyo, inv, {
      method: 'Cash',
      account: n.cash,
      amount: 50000,
      session: n.session,
      cashTendered: 100000,
    });
    await payment(fyo, inv, {
      method: 'Bank',
      account: n.bank,
      amount: grand - 50000,
      session: n.session,
    });

    // lead tools-task r16: the cash tendered is stored on the cash payment;
    // the receipt reads it, no parameter.
    const out = await read('print_till_receipt', { invoice: n.sale });
    keep('till-receipt-vn.pdf', out.pdfBase64);
    const r = out.receipt;
    t.equal(r.status, 'draft', 'a draft (the session posts it)');
    t.equal(r.number, n.sale, "the draft's own number");
    t.equal(r.session, n.session);
    t.equal(r.language, 'vi');
    t.equal(r.vatInvoiceFollows, true);
    t.notOk('sg' in r, 'no Singapore part (#120 SG6b-1)');
    t.equal(r.grandTotal, String(grand), 'the stored grand total');
    t.deepEqual(r.coupon, { code: 'BANH15' });
    t.deepEqual(r.loyaltyRedeemed, { points: '1000', amount: '1000' });
    t.deepEqual(
      r.lines.map((l: Any) => [l.itemName, l.quantity, l.rate]),
      [
        ['Trà Thử', '3', '30000'],
        ['Bánh Thử', '1', r.lines[1].rate],
      ],
      'the lines as the invoice holds them'
    );
    t.deepEqual(
      r.lines.map((l: Any) => [l.amount, l.discount]),
      [
        ['90000', '9000'],
        ['15000', '0'],
      ],
      "the pricing rule's 10% on its line (amount less discounted total)"
    );
    t.deepEqual(
      r.payments,
      [
        { method: 'Cash', amount: '100000' },
        { method: 'Bank', amount: String(grand - 50000) },
      ],
      'split tender: cash as tendered, then bank'
    );
    t.equal(r.change, '50000', 'change from cash only: 100,000 − 50,000');
    t.ok(out.bytes > 1000 && /^[0-9a-f]{64}$/.test(out.sha256));
    t.equal(out.fileName, `receipt-${n.sale}.pdf`);
    const pdf = await PDFDocument.load(Buffer.from(out.pdfBase64, 'base64'));
    t.ok(
      Math.abs(pdf.getPage(0).getSize().width - RECEIPT_WIDTH) < 0.01,
      '80 mm'
    );

    const texts = await drawn(fyo, n.sale);
    const all = texts.join(' ');
    t.ok(texts.includes(`Số ${n.sale}`), 'the number');
    t.ok(texts.includes(`ca ${n.session}`), 'the session (no named till)');
    t.ok(texts.includes('Mã giảm giá BANH15'), 'the coupon');
    t.ok(texts.includes('-9.000'), "the line's discount");
    t.ok(texts.includes('Điểm thưởng (1.000)') && texts.includes('-1.000'));
    t.ok(
      texts.includes('100.000') && texts.includes('50.000'),
      'tendered, change'
    );
    t.ok(all.includes(RECEIPT_LABELS.vi.vatFollows), 'the e-invoice line');
    t.deepEqual(claims(texts, 'vi'), [], 'no invoice claim');
    t.notOk(/draft|nháp/i.test(all), 'no DRAFT');

    const reprint = await read('print_till_receipt', { invoice: n.sale });
    t.deepEqual(
      [reprint.receipt.payments, reprint.receipt.change, reprint.receipt],
      [r.payments, '50000', r],
      'a reprint without the parameter: the same change, the same receipt'
    );
    const agreeing = await read('print_till_receipt', {
      invoice: n.sale,
      cashTendered: '100000.00',
    });
    t.deepEqual(
      [agreeing.receipt.change, agreeing.receipt],
      ['50000', r],
      'cashTendered still sent and agreeing with the stored value: the same receipt'
    );
  });

  test('VN: a refund in the session: its payment line', async (t) => {
    // lead tools-task r11: a return of the earlier posted sale, drafted in
    // the session, with its refund paid in cash, as core-dev-2's VN session
    // does it (the return synced into the session before the payment).
    const e = await fyo.doc.getDoc('SalesInvoice', n.earlier);
    const ret = withReturnReason(await (e as Any).getReturnDoc()) as Doc;
    await ret.set('date', day('2026-11-30'));
    await (ret.items as Doc[])[0].set('quantity', -1);
    await ret.set('tillSession', n.session);
    await ret.set('isPOS', true);
    await ret.sync();
    const refund = (ret.grandTotal as Any).float as number;
    const pay = fyo.doc.getNewDoc('Payment', {
      party: CUSTOMER,
      date: ret.date as Date,
      paymentType: 'Pay',
      paymentMethod: 'Cash',
      account: n.cash,
      paymentAccount: ret.account as string,
      amount: fyo.pesa(-refund),
      tillSession: n.session,
    });
    await pay.append('for', {
      referenceType: 'SalesInvoice',
      referenceName: ret.name,
      amount: fyo.pesa(-refund),
    });
    await pay.sync();
    const out = await read('print_till_receipt', { invoice: ret.name });
    keep('till-receipt-vn-refund.pdf', out.pdfBase64);
    const r = out.receipt;
    t.equal(r.isReturn, true, 'a refund');
    t.equal(r.grandTotal, String(refund), `the refund total ${refund}`);
    t.deepEqual(
      r.payments,
      [{ method: 'Cash', amount: String(refund) }],
      'the refund paid in cash, shown negative like the total'
    );
    t.equal(r.change, '0', 'no change on a refund');
    const texts = await drawn(fyo, ret.name!);
    t.ok(texts.includes('Biên nhận hoàn tiền'), 'titled a refund receipt');
    t.ok(
      texts.filter((x) => x === '-27.000').length >= 2,
      'the total and the cash line, both −27.000'
    );
    t.deepEqual(claims(texts, 'vi'), [], 'no invoice claim');
  });

  test('VN: refusals', async (t) => {
    const less = await refusal('print_till_receipt', {
      invoice: n.sale,
      cashTendered: '40000',
    });
    t.deepEqual(
      [
        less.code,
        (less.details as Any)?.field ??
          (less.details as Any)?.issues?.[0]?.field,
      ],
      ['VALIDATION_ERROR', 'cashTendered'],
      'a cashTendered that disagrees with the stored value'
    );
    t.ok(
      less.message.includes('100000') && /stored/.test(less.message),
      'naming the stored value'
    );
    const other = fyo.doc.getNewDoc('SalesInvoice', {
      party: CUSTOMER,
      date: day('2026-11-30'),
    });
    await other.append('items', {
      item: 'Bánh Thử',
      quantity: 1,
      rate: fyo.pesa(20000),
    });
    await other.sync();
    const notTill = await refusal('print_till_receipt', {
      invoice: other.name,
    });
    t.equal(notTill.details?.receiptCode, 'NOT_A_TILL_SALE');
    const missing = await refusal('print_till_receipt', {
      invoice: 'SINV-9999',
    });
    t.equal(missing.code, 'NOT_FOUND');
  });

  test('VN: GET /api/view/till-receipt/:invoice, approver token only', async (t) => {
    const view = (token: string | null, query = {}) =>
      handleViewRequest(
        {
          method: 'GET',
          route: 'till-receipt',
          params: { invoice: n.sale },
          query,
          headers: token ? { authorization: `Bearer ${token}` } : {},
        },
        { getFyo: () => fyo }
      ) as Promise<{ status: number; payload: Any }>;
    const ok = await view(APPROVER_TOKEN);
    t.equal(ok.status, 200);
    t.equal(ok.payload.receipt.receipt.number, n.sale);
    t.equal(ok.payload.receipt.receipt.change, '50000', 'the stored change');
    const same = await view(APPROVER_TOKEN, { cashTendered: '100000' });
    t.deepEqual(
      [same.status, same.payload.receipt?.receipt],
      [200, ok.payload.receipt.receipt],
      'the old link (?cashTendered agreeing): the same receipt'
    );
    const differs = await view(APPROVER_TOKEN, { cashTendered: '90000' });
    t.deepEqual(
      [
        differs.status,
        differs.payload.details?.field ??
          differs.payload.details?.issues?.[0]?.field,
      ],
      [400, 'cashTendered'],
      '?cashTendered disagreeing with the stored value: 400'
    );
    t.equal((await view(null)).status, 401, 'no token: 401');
    t.equal(
      (await view(APPROVER_TOKEN, { language: 'xx' })).status,
      400,
      'an unknown language: 400'
    );
  });

  closeTestFyo(fyo, `${__filename}-VN`);
}

/* ------------------------------------------------------------------ */
/* United States                                                       */
/* ------------------------------------------------------------------ */
{
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  const { read, refusal } = tools(fyo);
  const u: Record<string, string> = {};

  test('US: a sale split between card and cash', async (t) => {
    process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
    const options = await resolveSetupWizardOptions(fyo, {
      country: 'United States',
      companyName: 'Receipt Corner Co',
      fiscalYearStart: '2026-01-01',
    });
    await setupInstance(':memory:', options, fyo);
    const income = (
      (await fyo.db.getAllRaw('Account', {
        fields: ['name'],
        filters: { rootType: 'Income', isGroup: false },
      })) as Any[]
    )[0].name;
    await fyo.doc
      .getNewDoc('Item', {
        name: 'Corner Coffee',
        rate: fyo.pesa(1250),
        for: 'Both',
        incomeAccount: income,
      })
      .sync();
    await fyo.doc
      .getNewDoc('Party', {
        name: 'Walk-in Ada',
        role: 'Customer',
        defaultAccount: 'Debtors',
      })
      .sync();
    const bank = (
      (await fyo.db.getAllRaw('Account', {
        fields: ['name'],
        filters: { accountType: 'Bank', isGroup: false },
      })) as Any[]
    )[0].name;
    const opened = await openTillSession(fyo, {
      cashier: 'Ada',
      openingCount: [{ denomination: 50, count: 2 }],
    });
    u.session = opened.session;
    const inv = fyo.doc.getNewDoc('SalesInvoice', {
      party: 'Walk-in Ada',
      date: new Date(),
      tillSession: opened.session,
      isPOS: true,
    });
    await inv.append('items', {
      item: 'Corner Coffee',
      quantity: 2,
      rate: fyo.pesa(1250),
    });
    await inv.sync();
    await payment(fyo, inv, {
      method: 'Bank',
      account: bank,
      amount: 2000,
      session: opened.session,
    });
    await payment(fyo, inv, {
      method: 'Cash',
      account: 'Cash',
      amount: 500,
      session: opened.session,
      cashTendered: 520,
    });
    u.sale = inv.name!;
    const out = await read('print_till_receipt', { invoice: inv.name });
    keep('till-receipt-us.pdf', out.pdfBase64);
    const r = out.receipt;
    t.equal(r.language, 'en');
    t.equal(r.vatInvoiceFollows, false);
    t.notOk('sg' in r, 'no Singapore part (#120 SG6b-1)');
    t.equal(r.grandTotal, '2500.00');
    t.deepEqual(
      r.payments,
      [
        { method: 'Bank', amount: '2000.00' },
        { method: 'Cash', amount: '520.00' },
      ],
      'split tender, cash as tendered'
    );
    t.equal(r.change, '20.00');
    const texts = await drawn(fyo, inv.name!);
    t.ok(texts.includes('2,500.00') && texts.includes('20.00'), 'US grouping');
    t.ok(texts.join(' ').includes(RECEIPT_LABELS.en.notInvoice));
    t.notOk(
      texts.join(' ').includes(RECEIPT_LABELS.en.vatFollows),
      'no VAT invoice line'
    );
    t.deepEqual(claims(texts, 'en'), [], 'no invoice claim');
    t.notOk(/draft/i.test(texts.join(' ')), 'no DRAFT');
  });

  // 91b v3 (Product/UX S3): the tax id is labelled by the company's
  // country: a US company's is "EIN" in every language.
  test('91b v3/v4: a US receipt names the EIN in en, vi and pl', async (t) => {
    await fyo.singles.AccountingSettings?.setAndSync({ taxId: '12-3456789' });
    for (const language of ['en', 'vi', 'pl'] as const) {
      const texts = await drawn(fyo, u.sale, { language });
      // 91b v4: EIN alone in en; the word with (EIN) in vi and pl.
      const ein = `${
        {
          en: 'EIN',
          vi: 'Mã số thuế (EIN)',
          pl: 'Numer podatkowy (EIN)',
        }[language]
      }: 12-3456789`;
      t.ok(texts.includes(ein), `${language}: ${ein}`);
      t.notOk(
        texts.some((x) => /^(Tax ID|MST|NIP):/.test(x)),
        `${language}: no other label`
      );
    }
    await fyo.singles.AccountingSettings?.setAndSync({ taxId: null });
  });

  test('US: one cash payment for two sales; a payment outside the session', async (t) => {
    // verifier-2 r15: a basket rung up as two sales, paid with one cash
    // payment (3,000.00 handed over for 2,500.00).
    const sale = async () => {
      const inv = fyo.doc.getNewDoc('SalesInvoice', {
        party: 'Walk-in Ada',
        date: new Date(),
        tillSession: u.session,
        isPOS: true,
      });
      await inv.append('items', {
        item: 'Corner Coffee',
        quantity: 1,
        rate: fyo.pesa(1250),
      });
      await inv.sync();
      return inv;
    };
    const b = await sale();
    const c = await sale();
    const pay = fyo.doc.getNewDoc('Payment', {
      party: 'Walk-in Ada',
      date: b.date as Date,
      paymentType: 'Receive',
      paymentMethod: 'Cash',
      account: b.account as string,
      paymentAccount: 'Cash',
      amount: fyo.pesa(2500),
      tillSession: u.session,
    });
    for (const inv of [b, c])
      await pay.append('for', {
        referenceType: 'SalesInvoice',
        referenceName: inv.name,
        amount: fyo.pesa(1250),
      });
    await pay.sync();

    const own = await read('print_till_receipt', { invoice: b.name });
    t.deepEqual(
      [own.receipt.payments, own.receipt.change],
      [[{ method: 'Cash', amount: '1250.00' }], '0'],
      "without cashTendered: the sale's own share, no change"
    );
    const shared = await refusal('print_till_receipt', {
      invoice: b.name,
      cashTendered: '3000.00',
    });
    t.deepEqual(
      [
        shared.code,
        (shared.details as Any)?.field ??
          (shared.details as Any)?.issues?.[0]?.field,
        shared.details?.receiptCode,
        shared.details?.payment,
        shared.details?.alsoPays,
      ],
      [
        'VALIDATION_ERROR',
        'cashTendered',
        'PAYMENT_SHARED',
        pay.name,
        [c.name],
      ],
      'cashTendered refused: the payment also pays the other sale'
    );
    t.ok(
      shared.message.includes(pay.name!) && shared.message.includes(c.name!),
      'naming the payment and the other sale'
    );
    // A stored tendered amount on the shared cash payment shows on neither
    // receipt: each shows its own share, no change.
    await pay.setAndSync('cashTendered', fyo.pesa(3000));
    const ownStored = await read('print_till_receipt', { invoice: b.name });
    t.deepEqual(
      [ownStored.receipt.payments, ownStored.receipt.change],
      [[{ method: 'Cash', amount: '1250.00' }], '0'],
      'a shared cash payment storing 3,000.00: the own share, no change'
    );

    // verifier-2 r16 case E: a shared BANK payment does not block the
    // tender; only a shared cash payment does (the change is from cash).
    const e = await sale();
    await e.append('items', {
      item: 'Corner Coffee',
      quantity: 1,
      rate: fyo.pesa(1250),
    });
    await e.sync();
    const f = await sale();
    await payment(fyo, e, {
      method: 'Cash',
      account: 'Cash',
      amount: 500,
      session: u.session,
      cashTendered: 600,
    });
    const bank = fyo.doc.getNewDoc('Payment', {
      party: 'Walk-in Ada',
      date: e.date as Date,
      paymentType: 'Receive',
      paymentMethod: 'Bank',
      account: e.account as string,
      paymentAccount: 'Cash',
      amount: fyo.pesa(3250),
      referenceId: 'CARD-E',
      clearanceDate: e.date as Date,
      tillSession: u.session,
    });
    await bank.append('for', {
      referenceType: 'SalesInvoice',
      referenceName: e.name,
      amount: fyo.pesa(2000),
    });
    await bank.append('for', {
      referenceType: 'SalesInvoice',
      referenceName: f.name,
      amount: fyo.pesa(1250),
    });
    await bank.sync();
    const ofE = await read('print_till_receipt', { invoice: e.name });
    t.deepEqual(
      [ofE.receipt.payments, ofE.receipt.change],
      [
        [
          { method: 'Cash', amount: '600.00' },
          { method: 'Bank', amount: '2000.00' },
        ],
        '100.00',
      ],
      "case E: the bank payment is shared, the cash isn't: tender accepted, change 100.00"
    );

    // A payment against the sale made outside the session is not its
    // receipt's (verifier-2 r15's mutation).
    const d = await sale();
    await payment(fyo, d, {
      method: 'Cash',
      account: 'Cash',
      amount: 1000,
      session: u.session,
    });
    await payment(fyo, d, { method: 'Bank', account: 'Cash', amount: 250 });
    const outside = await read('print_till_receipt', { invoice: d.name });
    t.deepEqual(
      outside.receipt.payments,
      [{ method: 'Cash', amount: '1000.00' }],
      "only the session's payments: the one made outside it is left out"
    );
    t.equal(
      outside.receipt.change,
      '0',
      'nothing stored on the cash payment: cash as recorded and no change'
    );
    // Lead tools-task r31: the fallback that showed a given value with
    // nothing stored is gone (every till sale stores it since 8a48ff36).
    let unstored: AgentToolError | null = null;
    try {
      await read('print_till_receipt', {
        invoice: d.name,
        cashTendered: '1200.00',
      });
    } catch (e) {
      unstored = e as AgentToolError;
    }
    t.deepEqual(
      [
        unstored?.code,
        unstored?.details?.field,
        unstored?.details?.receiptCode,
      ],
      ['VALIDATION_ERROR', 'cashTendered', 'CASH_TENDERED_NOT_STORED'],
      'nothing stored: a given cashTendered is refused, not shown'
    );
    t.match(
      String(unstored?.message),
      /nothing is stored on PAY-\d+.*print without cashTendered/,
      'the refusal names the payment and what to do'
    );
  });

  // Print sweep 2 (D, the lead's L21): a line's discount on the receipt is
  // the invoice's own for that line, in every country.
  test('print sweep 2 (D): a US receipt’s line discount is the invoice’s own for that line: an amount (per unit, times the quantity) or a percentage, the discount before or after tax', async (t) => {
    const { write } = tools(fyo);
    const leaf = async (rootType: string) =>
      (
        (await fyo.db.getAllRaw('Account', {
          fields: ['name'],
          filters: { rootType, isGroup: false },
          orderBy: 'name',
          order: 'asc',
        })) as Any[]
      )[0].name as string;
    await write('update_accounting_settings', {
      enableDiscounting: true,
      discountAccount: await leaf('Expense'),
    });
    const tax = await write('create_tax_template', {
      name: 'Sample Sales Tax 10 (synthetic)',
      details: [{ account: await leaf('Liability'), rate: '10' }],
    });
    await fyo.doc
      .getNewDoc('Item', {
        name: 'Corner Muffin',
        rate: fyo.pesa(100),
        for: 'Both',
        incomeAccount: await leaf('Income'),
      })
      .sync();
    /** A till sale: 2 × 100.00 at 10% tax, with the line's discount. */
    const sold = async (line: Record<string, unknown>, afterTax: boolean) => {
      const inv = fyo.doc.getNewDoc('SalesInvoice', {
        party: 'Walk-in Ada',
        date: new Date(),
        tillSession: u.session,
        isPOS: true,
        discountAfterTax: afterTax,
      });
      await inv.append('items', {
        item: 'Corner Muffin',
        quantity: 2,
        rate: fyo.pesa(100),
        tax: tax.name ?? 'Sample Sales Tax 10 (synthetic)',
        ...line,
      });
      await inv.runFormulas();
      await inv.sync();
      return inv;
    };
    /** #145: a sale's stored grand total and tax rows, as saved. */
    const storedTotals = async (name: string) => {
      const [row] = (await fyo.db.getAllRaw('SalesInvoice', {
        fields: ['grandTotal'],
        filters: { name },
      })) as Any[];
      const taxes = (await fyo.db.getAllRaw('TaxSummary', {
        fields: ['amount'],
        filters: { parent: name },
        orderBy: 'idx',
        order: 'asc',
      })) as Any[];
      return [
        Number(row.grandTotal).toFixed(2),
        taxes.map((x) => Number(x.amount).toFixed(2)),
      ];
    };
    const amount = {
      setItemDiscountAmount: true,
      itemDiscountAmount: fyo.pesa(10),
    };
    const percent = { itemDiscountPercent: 10 };
    const cases: [string, Record<string, unknown>, boolean, string][] = [
      ['10.00 off each unit, before tax', amount, false, '20.00'],
      ['10% off, before tax', percent, false, '20.00'],
      ['10.00 off each unit, after tax', amount, true, '20.00'],
      ['10% off, after tax: of 220.00 with tax', percent, true, '22.00'],
    ];
    const firstSave: Any[] = [];
    for (const [what, line, afterTax, expected] of cases) {
      const inv = await sold(line, afterTax);
      firstSave.push([what, ...(await storedTotals(inv.name!))]);
      const r = (await read('print_till_receipt', { invoice: inv.name }))
        .receipt;
      t.deepEqual(
        [
          r.lines[0].amount,
          r.lines[0].discount,
          r.lines[0].discountIncludesTax,
        ],
        ['200.00', expected, afterTax],
        `${what}: the line’s discount ${expected}${
          afterTax ? ', including its tax' : ''
        }`
      );
      // The lead's S3-1 decision: after tax, the line's discount row says
      // "incl. tax"; before tax, "Discount" as before.
      const label = afterTax ? 'Discount incl. tax' : 'Discount';
      const texts = await drawn(fyo, inv.name!);
      const row = texts.findIndex((x) => /^2 \S+ × 100\.00$/.test(x));
      t.deepEqual(
        texts.slice(row + 1, row + 4),
        ['200.00', label, `-${expected}`],
        `${what}: drawn under the line as "${label}" -${expected}`
      );
      t.equal(
        Math.round(
          (Number(r.netTotal) -
            Number(r.discountTotal) +
            Number(r.taxTotal) -
            Number(r.grandTotal)) *
            100
        ),
        0,
        `${what}: net − the discount row + tax is the total, as before`
      );
    }
    // #145: one save stores the totals the sale posts with; 10% after tax
    // is 22.00 off 220.00, 2.00 of it tax (#122), so 198.00 and 18.00.
    t.deepEqual(
      firstSave,
      [
        ['10.00 off each unit, before tax', '198.00', ['18.00']],
        ['10% off, before tax', '198.00', ['18.00']],
        ['10.00 off each unit, after tax', '200.00', ['18.18']],
        ['10% off, after tax: of 220.00 with tax', '198.00', ['18.00']],
      ],
      'the first save stores the grand total and the tax row the sale posts with, 10% after tax too'
    );
  });

  closeTestFyo(fyo, `${__filename}-US`);
}

/* ------------------------------------------------------------------ */
/* Print sweep 2 (D, the verifier's S2-1): a till sale posted through   */
/* its session's close, reprinted after discounting is switched off     */
/* ------------------------------------------------------------------ */
{
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  const { read, write } = tools(fyo);

  test('print sweep 2 (D, S2-1): a discounted till sale posted through its session’s close keeps its line discounts when discounting is switched off and it is reprinted', async (t) => {
    process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
    const options = await resolveSetupWizardOptions(fyo, {
      country: 'United States',
      companyName: 'Receipt Close Co',
      fiscalYearStart: '2026-01-01',
    });
    await setupInstance(':memory:', options, fyo);
    const leaf = async (rootType: string) =>
      (
        (await fyo.db.getAllRaw('Account', {
          fields: ['name'],
          filters: { rootType, isGroup: false },
          orderBy: 'name',
          order: 'asc',
        })) as Any[]
      )[0].name as string;
    await write('update_accounting_settings', {
      enableDiscounting: true,
      discountAccount: await leaf('Expense'),
    });
    const tax = await write('create_tax_template', {
      name: 'Sample Sales Tax 10 (synthetic)',
      details: [{ account: await leaf('Liability'), rate: '10' }],
    });
    const income = await leaf('Income');
    for (const name of ['Close Bagel', 'Close Scone'])
      await fyo.doc
        .getNewDoc('Item', {
          name,
          rate: fyo.pesa(100),
          for: 'Both',
          incomeAccount: income,
        })
        .sync();
    await fyo.doc
      .getNewDoc('Party', {
        name: 'Walk-in Cy',
        role: 'Customer',
        defaultAccount: 'Debtors',
      })
      .sync();
    const opened = await openTillSession(fyo, {
      cashier: 'Cy',
      openingCount: [{ denomination: 50, count: 2 }],
    });
    const session = opened.session;
    /** #145: a sale's stored grand total and tax rows, as saved. */
    const storedTotals = async (name: string) => {
      const [row] = (await fyo.db.getAllRaw('SalesInvoice', {
        fields: ['grandTotal'],
        filters: { name },
      })) as Any[];
      const taxes = (await fyo.db.getAllRaw('TaxSummary', {
        fields: ['amount'],
        filters: { parent: name },
        orderBy: 'idx',
        order: 'asc',
      })) as Any[];
      return [
        Number(row.grandTotal).toFixed(2),
        taxes.map((x) => Number(x.amount).toFixed(2)),
      ];
    };
    const stored: Any[] = [];

    /**
     * A till sale in the session, paid in cash: 2 × 100.00 of each item at
     * 10% tax, the bagel 10.00 off each unit, the scone 10% off.
     */
    const sold = async (afterTax: boolean) => {
      const inv = fyo.doc.getNewDoc('SalesInvoice', {
        party: 'Walk-in Cy',
        date: new Date(),
        tillSession: session,
        isPOS: true,
        discountAfterTax: afterTax,
      });
      await inv.append('items', {
        item: 'Close Bagel',
        quantity: 2,
        rate: fyo.pesa(100),
        tax: tax.name,
        setItemDiscountAmount: true,
        itemDiscountAmount: fyo.pesa(10),
      });
      await inv.append('items', {
        item: 'Close Scone',
        quantity: 2,
        rate: fyo.pesa(100),
        tax: tax.name,
        itemDiscountPercent: 10,
      });
      await inv.runFormulas();
      await inv.sync();
      const grand = (inv.grandTotal as Any).float as number;
      stored.push(await storedTotals(inv.name!));
      await payment(fyo, inv, {
        method: 'Cash',
        account: 'Cash',
        amount: grand,
        session,
      });
      return { name: inv.name!, grand };
    };
    // After tax: the bagel 220.00 − 20.00, the scone 220.00 − 22.00 (10%
    // of the line with tax). Before tax: each 180.00 + 18.00 tax.
    const after = await sold(true);
    const before = await sold(false);
    t.deepEqual(
      [after.grand, before.grand],
      [398, 396],
      'the sales: 398.00 after tax, 396.00 before'
    );
    // #145: as stored by the one save, before the close posts them: after
    // tax the bagel's tax is 18.18 and the scone's 18.00 (#122).
    t.deepEqual(
      stored,
      [
        ['398.00', ['36.18']],
        ['396.00', ['36.00']],
      ],
      'the first save stores each sale’s grand total and tax row: 398.00 and 36.18 after tax, 396.00 and 36.00 before'
    );

    // The close: counted even (100.00 + 398.00 + 396.00 = 894.00); the
    // session's batch approved by a Human and posted.
    const closed = (await closeSession(fyo, session, {
      idempotencyKey: `receipt-close-${++seq}-abcdefgh`,
      closingCount: [
        { denomination: '50', count: 17 },
        { denomination: '10', count: 4 },
        { denomination: '1', count: 4 },
      ],
      cashOut: null,
      closedBy: 'Cy',
      expectedDifference: '0.00',
    })) as Any;
    const batch = closed.batch.id as string;
    await decideBatch(
      fyo,
      batch,
      {
        decision: 'approve',
        approverId: 'human-1',
        approverKind: 'human',
        reason: 'counted',
      },
      APPROVER_TOKEN
    );
    const posted = await postUiBatch(fyo, batch, 'Cy');
    t.ok(
      posted.result.complete,
      `the session posted (${posted.result.posted})`
    );
    t.deepEqual(
      await Promise.all(
        [after.name, before.name].map((name) =>
          fyo.getValue('SalesInvoice', name, 'submitted')
        )
      ),
      [true, true],
      'both sales posted with the session'
    );

    /**
     * Each line's discount, and the row drawn under it, as reprinted;
     * issue 120 (L43): the totals too, as the model gives them (before
     * tax, the Discount row, tax, total) and as drawn.
     */
    const reprint = async (name: string) => {
      const r = (await read('print_till_receipt', { invoice: name })).receipt;
      const texts = await drawn(fyo, name);
      const under = (item: string) => {
        const i = texts.indexOf(item);
        return texts.slice(i + 2, i + 5);
      };
      const from = texts.indexOf('Before tax');
      return {
        status: r.status,
        model: r.lines.map((l: Any) => [
          l.discount,
          Boolean(l.discountIncludesTax),
        ]),
        drawn: [under('Close Bagel'), under('Close Scone')],
        totals: [r.netTotal, r.discountTotal, r.taxTotal, r.grandTotal],
        drawnTotals: texts.slice(from, texts.indexOf('Total (USD)') + 2),
      };
    };
    const asPosted = {
      [after.name]: {
        status: 'submitted',
        model: [
          ['20.00', true],
          ['22.00', true],
        ],
        drawn: [
          ['200.00', 'Discount incl. tax', '-20.00'],
          ['200.00', 'Discount incl. tax', '-22.00'],
        ],
        // The Discount row: 42.00 less the 3.82 of tax it carries (#122).
        totals: ['400.00', '38.18', '36.18', '398.00'],
        drawnTotals: [
          'Before tax',
          '400.00',
          'Discount',
          '-38.18',
          'Tax',
          '36.18',
          'Total (USD)',
          '398.00',
        ],
      },
      [before.name]: {
        status: 'submitted',
        model: [
          ['20.00', false],
          ['20.00', false],
        ],
        drawn: [
          ['200.00', 'Discount', '-20.00'],
          ['200.00', 'Discount', '-20.00'],
        ],
        totals: ['400.00', '40.00', '36.00', '396.00'],
        drawnTotals: [
          'Before tax',
          '400.00',
          'Discount',
          '-40.00',
          'Tax',
          '36.00',
          'Total (USD)',
          '396.00',
        ],
      },
    };
    for (const name of [after.name, before.name])
      t.deepEqual(
        await reprint(name),
        asPosted[name],
        `${name} posted: each line’s discount as sold`
      );

    // The owner switches discounting off; the posted sales keep theirs.
    await write('update_accounting_settings', { enableDiscounting: false });
    t.equal(
      Boolean(fyo.singles.AccountingSettings?.enableDiscounting),
      false,
      'discounting is off'
    );
    for (const name of [after.name, before.name])
      t.deepEqual(
        await reprint(name),
        asPosted[name],
        `${name} reprinted with discounting off: each line’s discount and the Discount row as it posted, not today’s setting (none), so before tax − Discount + tax is the total`
      );
  });

  // Issue 120 (sweep 3): #161 at the receipt. A posted refund after tax
  // read its discounting from today's setting (its own stored totals
  // couldn't tell), so once discounting was off its reprint lost the
  // line's "Discount incl. tax" row (the L43 verifier's S3-1).
  test('the posted refund of a sale discounted after tax keeps its "Discount incl. tax" row on paper when reprinted after discounting is switched off (#161, L43 S3-1)', async (t) => {
    await write('update_accounting_settings', { enableDiscounting: true });
    /** The session's close, counted as expected, approved and posted. */
    const closed = async (session: string) => {
      const body = { cashOut: null, closedBy: 'Cy' };
      const { preview } = (await previewClose(fyo, session, {
        ...body,
        closingCount: [{ denomination: '1', count: 0 }],
      })) as Any;
      const cents = Math.round(
        Number(
          (preview.expected as Any[]).find((r) => r.type === 'Cash')?.expected
        ) * 100
      );
      const out = (await closeSession(fyo, session, {
        ...body,
        idempotencyKey: `receipt-close-${++seq}-abcdefgh`,
        closingCount: [
          { denomination: '1', count: Math.floor(cents / 100) },
          ...(cents % 100
            ? [{ denomination: '0.01', count: cents % 100 }]
            : []),
        ],
        expectedDifference: '0.00',
      })) as Any;
      await decideBatch(
        fyo,
        out.batch.id,
        {
          decision: 'approve',
          approverId: 'human-1',
          approverKind: 'human',
          reason: 'counted',
        },
        APPROVER_TOKEN
      );
      return (await postUiBatch(fyo, out.batch.id, 'Cy')).result
        .complete as boolean;
    };
    const open = async () =>
      (
        await openTillSession(fyo, {
          cashier: 'Cy',
          openingCount: [{ denomination: 50, count: 2 }],
        })
      ).session;

    // 1 × 100.00 at 10% tax, 10.00 off after tax: 110.00 − 10.00, paid.
    const first = await open();
    const sale = fyo.doc.getNewDoc('SalesInvoice', {
      party: 'Walk-in Cy',
      date: new Date(),
      tillSession: first,
      isPOS: true,
      discountAfterTax: true,
    });
    await sale.append('items', {
      item: 'Close Bagel',
      quantity: 1,
      rate: fyo.pesa(100),
      tax: 'Sample Sales Tax 10 (synthetic)',
      setItemDiscountAmount: true,
      itemDiscountAmount: fyo.pesa(10),
    });
    await sale.runFormulas();
    await sale.sync();
    await payment(fyo, sale, {
      method: 'Cash',
      account: 'Cash',
      amount: (sale.grandTotal as Any).float,
      session: first,
    });
    t.ok(await closed(first), 'the sale posted with its session');
    const second = await open();
    const refund = (
      (await recordReturn(fyo, second, {
        idempotencyKey: `receipt-refund-${++seq}`,
        draftedBy: 'Cy',
        returnAgainst: sale.name,
        lines: [{ item: 'Close Bagel', quantity: 1 }],
      })) as Any
    ).sale.invoice as string;
    t.ok(await closed(second), 'the refund posted with its session');

    /** The refund's status, and the line and its discount row as drawn. */
    const reprint = async () => {
      const r = (await read('print_till_receipt', { invoice: refund })).receipt;
      const texts = await drawn(fyo, refund);
      const i = texts.indexOf('Close Bagel');
      return [r.status, texts.slice(i + 2, i + 5)];
    };
    const asPosted = ['submitted', ['-100.00', 'Discount incl. tax', '10.00']];
    t.deepEqual(
      await reprint(),
      asPosted,
      'posted: the line -100.00, then "Discount incl. tax" 10.00 (a refund’s discount gives back, so no minus)'
    );
    await write('update_accounting_settings', { enableDiscounting: false });
    t.deepEqual(
      await reprint(),
      asPosted,
      'reprinted after discounting is switched off: the same row, as it posted'
    );
  });

  closeTestFyo(fyo, `${__filename}-US-posted`);
}

/* ------------------------------------------------------------------ */
/* Issue 120 (L43): refunds through the till's return, and a draft      */
/* till sale, read with the discounting the sale was made with          */
/* ------------------------------------------------------------------ */
{
  const fyo = getTestFyo();
  const { read, write } = tools(fyo);

  test('issue 120 (L43): a till refund’s discounts and a draft till sale’s follow what the sale was made with, before and after discounting is switched off; the parts add up as read', async (t) => {
    const options = await resolveSetupWizardOptions(fyo, {
      country: 'United States',
      companyName: 'Receipt Refund Co',
      fiscalYearStart: '2026-01-01',
    });
    await setupInstance(':memory:', options, fyo);
    const leaf = async (rootType: string) =>
      (
        (await fyo.db.getAllRaw('Account', {
          fields: ['name'],
          filters: { rootType, isGroup: false },
          orderBy: 'name',
          order: 'asc',
        })) as Any[]
      )[0].name as string;
    await write('update_accounting_settings', {
      enableDiscounting: true,
      discountAccount: await leaf('Expense'),
    });
    const tax = await write('create_tax_template', {
      name: 'Sample Sales Tax 10 (synthetic)',
      details: [{ account: await leaf('Liability'), rate: '10' }],
    });
    const income = await leaf('Income');
    for (const name of ['Refund Bagel', 'Refund Scone'])
      await fyo.doc
        .getNewDoc('Item', {
          name,
          rate: fyo.pesa(100),
          for: 'Both',
          incomeAccount: income,
        })
        .sync();
    await fyo.doc
      .getNewDoc('Party', {
        name: 'Walk-in Dee',
        role: 'Customer',
        defaultAccount: 'Debtors',
      })
      .sync();
    const { session } = await openTillSession(fyo, {
      cashier: 'Dee',
      openingCount: [{ denomination: 50, count: 2 }],
    });

    /**
     * 2 × 100.00 of each item at 10% tax, the bagel 10.00 off each unit,
     * the scone 10% off: a sale posted outside the till (to refund), or a
     * till sale left a draft in the session.
     */
    const lines = () => [
      {
        item: 'Refund Bagel',
        quantity: 2,
        rate: fyo.pesa(100),
        tax: tax.name,
        setItemDiscountAmount: true,
        itemDiscountAmount: fyo.pesa(10),
      },
      {
        item: 'Refund Scone',
        quantity: 2,
        rate: fyo.pesa(100),
        tax: tax.name,
        itemDiscountPercent: 10,
      },
    ];
    const posted = async (afterTax: boolean) => {
      const sale = fyo.doc.getNewDoc('SalesInvoice', {
        party: 'Walk-in Dee',
        date: new Date(),
        discountAfterTax: afterTax,
      });
      for (const l of lines()) await sale.append('items', l);
      await sale.runFormulas();
      await sale.sync();
      await sale.submit();
      return sale.name!;
    };
    /** The till's refund of `quantity` of each line (both in full: 2). */
    const refunded = async (sale: string, quantity = 2) =>
      (
        (await recordReturn(fyo, session, {
          idempotencyKey: `receipt-refund-${++seq}`,
          draftedBy: 'Dee',
          returnAgainst: sale,
          lines: [
            { item: 'Refund Bagel', quantity },
            { item: 'Refund Scone', quantity },
          ],
        })) as Any
      ).sale.invoice as string;
    /**
     * The receipt's lines (discount, incl. tax) and totals (before tax,
     * the Discount row, tax, total), and whether they add up as read: a
     * sale's discounts come off, a refund's give back.
     */
    const receipt = async (name: string) => {
      const r = (await read('print_till_receipt', { invoice: name })).receipt;
      const cents = (v: string) => Math.round(Number(v) * 100);
      const off = r.isReturn ? 1 : -1;
      return {
        status: r.status,
        isReturn: r.isReturn,
        lines: r.lines.map((l: Any) => [
          l.amount,
          l.discount,
          Boolean(l.discountIncludesTax),
        ]),
        totals: [r.netTotal, r.discountTotal, r.taxTotal, r.grandTotal],
        addsUp:
          cents(r.netTotal) +
            off * cents(r.discountTotal) +
            cents(r.taxTotal) ===
          cents(r.grandTotal),
      };
    };

    const beforeTax = await refunded(await posted(false));
    const afterTax = await refunded(await posted(true));
    const offLater = await posted(false);
    // A till sale paid and left a draft in the open session: 396.00.
    const draft = fyo.doc.getNewDoc('SalesInvoice', {
      party: 'Walk-in Dee',
      date: new Date(),
      tillSession: session,
      isPOS: true,
      discountAfterTax: false,
    });
    for (const l of lines()) await draft.append('items', l);
    await draft.runFormulas();
    await draft.sync();
    await payment(fyo, draft, {
      method: 'Cash',
      account: 'Cash',
      amount: (draft.grandTotal as Any).float,
      session,
    });

    const refundBefore = {
      status: 'draft',
      isReturn: true,
      lines: [
        ['-200.00', '20.00', false],
        ['-200.00', '20.00', false],
      ],
      totals: ['-400.00', '40.00', '-36.00', '-396.00'],
      addsUp: true,
    };
    // After tax, refunded in full: the bagel 20.00, the scone 22.00 (10% of
    // 220.00 with tax); the Discount row 42.00 less its 3.82 of tax, what
    // the refund's stored totals leave (-400.00 − 36.18 + 398.00).
    const refundAfter = {
      status: 'draft',
      isReturn: true,
      lines: [
        ['-200.00', '20.00', true],
        ['-200.00', '22.00', true],
      ],
      totals: ['-400.00', '38.18', '-36.18', '-398.00'],
      addsUp: true,
    };
    const draftSale = {
      status: 'draft',
      isReturn: false,
      lines: [
        ['200.00', '20.00', false],
        ['200.00', '20.00', false],
      ],
      totals: ['400.00', '40.00', '36.00', '396.00'],
      addsUp: true,
    };
    t.deepEqual(
      [
        await receipt(beforeTax),
        await receipt(afterTax),
        await receipt(draft.name!),
      ],
      [refundBefore, refundAfter, draftSale],
      'discounting on: a refund before tax gives back 20.00 and 20.00, 40.00 in all; after tax 20.00 and 22.00 incl. tax, 38.18 in all; the draft sale 20.00 and 20.00, 40.00 in all'
    );
    // A partial refund after tax, 1 of each 2: each line's discount as the
    // sale's, for one unit, 10.00 and 11.00 incl. tax; the Discount row is
    // what the refund's stored totals leave, 21.00 less its 1.91 of tax
    // (-200.00 − 18.09 + 199.00), as #158 refunds it.
    const partialName = await refunded(await posted(true), 1);
    const partial = await receipt(partialName);
    t.deepEqual(
      partial,
      {
        status: 'draft',
        isReturn: true,
        lines: [
          ['-100.00', '10.00', true],
          ['-100.00', '11.00', true],
        ],
        totals: ['-200.00', '19.09', '-18.09', '-199.00'],
        addsUp: true,
      },
      'a partial refund after tax: 10.00 and 11.00 incl. tax, the Discount row 19.09, total -199.00; before tax + Discount + tax is the total'
    );
    // Before #158 such a refund stored -219.00: its two discounts netted, so
    // it over-credited. Its receipt shows what it stored, and its Discount
    // row keeps the sign those totals give (-0.91: -200.00 − 18.09 +
    // 219.00), so it still adds up as read (not 0.91).
    await fyo.db.update('SalesInvoice', {
      name: partialName,
      grandTotal: fyo.pesa(-219),
    });
    const storedBefore158 = await receipt(partialName);
    t.deepEqual(
      [storedBefore158.totals, storedBefore158.addsUp],
      [['-200.00', '-0.91', '-18.09', '-219.00'], true],
      'a partial refund after tax stored before #158 at -219.00: the Discount row -0.91, so before tax + Discount + tax is still its total'
    );
    // Issue 120 (sweep 3, S4-1): and the paper draws that row with its
    // minus (a refund's Discount row is otherwise drawn without one).
    const paper158 = await drawn(fyo, partialName);
    const totals158 = paper158.indexOf('Before tax');
    t.deepEqual(
      paper158.slice(totals158, totals158 + 4),
      ['Before tax', '-200.00', 'Discount', '-0.91'],
      'on paper the Discount row reads -0.91 under before tax -200.00'
    );

    // The owner switches discounting off. A refund drafted now follows its
    // invoice as posted (#125); the draft sale and the refunds drafted
    // before read as they were made: what was sold, not today's setting.
    await write('update_accounting_settings', { enableDiscounting: false });
    t.equal(
      Boolean(fyo.singles.AccountingSettings?.enableDiscounting),
      false,
      'discounting is off'
    );
    const draftedOff = await refunded(offLater);
    t.deepEqual(
      [
        await receipt(draftedOff),
        await receipt(beforeTax),
        await receipt(afterTax),
        await receipt(draft.name!),
      ],
      [refundBefore, refundBefore, refundAfter, draftSale],
      'discounting off: a refund drafted now gives back 20.00 and 20.00, 40.00 in all, as its invoice posted; the earlier refunds and the draft sale as they were made'
    );
  });

  closeTestFyo(fyo, `${__filename}-US-refunds`);
}
