/**
 * Foreign-currency invoices (issue #5), through the agent tools and approved
 * batches, on two synthetic companies:
 * - Vietnam (TT133, VND): a USD customer and a USD supplier; receipts into a
 *   VND bank and into a USD bank, a part payment, a purchase with a credit
 *   note at the original rate, two part settlements in one batch;
 * - the United States (USD): a EUR supplier paid at another rate, a EUR
 *   customer paid in two parts at two rates.
 *
 * Checked against figures computed here with exact integer arithmetic:
 * - every ledger row of a foreign invoice is round(amount × rate) in the
 *   company currency; the receivable (payable) is their sum = baseGrandTotal;
 *   no round-off row;
 * - a settlement posts the invoice side at its book value, the cash side at
 *   the payment's rate (a foreign bank: at its own rate rules), and the
 *   difference to the exchange gain or loss account;
 * - after the last settlement, the invoice's outstanding is zero in both
 *   currencies, and so is the party's;
 * - the rate is required and never picked; a Payment cannot settle a
 *   foreign invoice; a credit note is at the invoice's rate and only before
 *   any settlement; the currency and the rate are part of what an approval
 *   signs (a changed rate makes it stale).
 *
 * All names and figures are made up (shared rule 9).
 */
import { Fyo } from 'fyo';
import { createSubAccount } from 'models/baseModels/Account/accountCode';
import { setPeriodLock } from 'models/closing/periodLock';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { VN_CHART } from 'tests/vietnam';
import { decideApproval } from '../approvals';
import { decideBatch } from '../batches';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { moneyToString } from '../money';
import { approvalsPostingGate } from '../postingGate';
import { handleViewRequest } from '../viewHttp';

const APPROVER_TOKEN = 'test-approver-token-foreign-0123456789';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

/* ------------------------------------------------------------------ */
/* Exact decimal arithmetic for the expected figures                    */
/* ------------------------------------------------------------------ */

const SCALE = 12n;
const TEN = 10n;
function toUnits(v: string): bigint {
  const neg = v.startsWith('-');
  const [i, f = ''] = (neg ? v.slice(1) : v).split('.');
  const u =
    BigInt(i) * TEN ** SCALE + BigInt((f + '0'.repeat(12)).slice(0, 12));
  return neg ? -u : u;
}
function fromUnits(u: bigint, decimals: number): string {
  const neg = u < 0n;
  const a = neg ? -u : u;
  const unit = TEN ** SCALE;
  const int = a / unit;
  const frac = (a % unit).toString().padStart(12, '0').slice(0, decimals);
  const s = decimals ? `${int}.${frac}` : `${int}`;
  return neg && a !== 0n ? `-${s}` : s;
}
/** round(a × b) half away from zero to `decimals`, as a decimal string. */
function mulRound(a: string, b: string, decimals: number): string {
  const p = toUnits(a) * toUnits(b); // scale 24
  const neg = p < 0n;
  const abs = neg ? -p : p;
  const q = TEN ** (2n * SCALE - BigInt(decimals));
  let r = abs / q;
  if ((abs % q) * 2n >= q) r += 1n;
  const out = (neg ? -r : r) * TEN ** (SCALE - BigInt(decimals));
  return fromUnits(out, decimals);
}
/** round(a × b ÷ c) half away from zero to `decimals`. */
function mulDivRound(
  a: string,
  b: string,
  c: string,
  decimals: number
): string {
  const num = toUnits(a) * toUnits(b) * TEN ** BigInt(decimals); // scale 24
  const den = toUnits(c) * TEN ** SCALE; // scale 24
  let r = num / den;
  if ((num % den) * 2n >= den) r += 1n;
  return fromUnits(r * TEN ** (SCALE - BigInt(decimals)), decimals);
}
const add = (a: string, b: string, d: number) =>
  fromUnits(toUnits(a) + toUnits(b), d);
const sub = (a: string, b: string, d: number) =>
  fromUnits(toUnits(a) - toUnits(b), d);
/** The money strings the tools return have at least two decimals. */
const money = (v: string) => (v.includes('.') ? v : `${v}.00`);

/* ------------------------------------------------------------------ */

function harness(fyo: Fyo, prefix: string) {
  const who = { agentId: 'fx-agent', reason: 'foreign invoice test' };
  let seq = 0;
  const read = async (tool: string, input: Record<string, unknown>) => {
    try {
      return (await invokeAgentTool(fyo, tool, input)).result as Any;
    } catch (err) {
      if (err instanceof AgentToolError)
        err.message = `${tool}: ${err.message}`;
      throw err;
    }
  };
  const write = (tool: string, input: Record<string, unknown>) =>
    read(tool, {
      idempotencyKey: `${prefix}-${tool}-${++seq}`,
      ...who,
      ...input,
    });
  const refused = async (tool: string, input: Record<string, unknown>) => {
    try {
      await write(tool, input);
    } catch (err) {
      return err as AgentToolError;
    }
    throw new Error(`${tool} was not refused`);
  };
  const post = async (documents: { schemaName: string; name: string }[]) => {
    const req = await write('request_batch_approval', { documents });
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
    if (out.posted !== documents.length) {
      throw new Error(
        `posted ${String(out.posted)} of ${documents.length}: ${JSON.stringify(
          out
        ).slice(0, 800)}`
      );
    }
    return out;
  };
  /** Live ledger rows of a document, per account: debit − credit. */
  const rowsOf = async (referenceType: string, referenceName: string) => {
    const rows = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
      fields: ['account', 'debit', 'credit'],
      filters: { referenceType, referenceName, reverted: false },
    })) as Any[];
    const out: Record<string, string> = {};
    for (const r of rows) {
      const net = fyo.pesa(String(r.debit)).sub(fyo.pesa(String(r.credit)));
      out[r.account] = moneyToString(
        out[r.account] ? fyo.pesa(out[r.account]).add(net) : net
      );
    }
    return out;
  };
  const outstanding = async (schemaName: string, name: string) => {
    const tool =
      schemaName === 'SalesInvoice'
        ? 'list_outstanding_invoices'
        : 'list_outstanding_purchase_invoices';
    const list = await read(tool, {});
    const row = (list.invoices as Any[]).find((r) => r.name === name);
    const stored = moneyToString(
      await fyo.getValue(schemaName, name, 'outstandingAmount')
    );
    return {
      base: stored,
      foreign: row?.foreign?.outstanding ?? '0.00',
      listed: Boolean(row),
      list,
    };
  };
  /** Request, approve and carry out the cancellation of a posted document. */
  const cancel = async (schemaName: string, name: string) => {
    const req = await write('request_approval', {
      schemaName,
      name,
      action: 'cancel',
    });
    await decideApproval(
      fyo,
      req.approval.id,
      {
        decision: 'approve',
        approverId: 'human-1',
        approverKind: 'human',
        reason: 'cancel checked',
      },
      APPROVER_TOKEN
    );
    return write('cancel_document', { schemaName, name });
  };
  return { read, write, refused, post, cancel, rowsOf, outstanding };
}

/* ================================================================== */
/* Vietnam: USD invoices in a VND company                              */
/* ================================================================== */

{
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  const h = harness(fyo, 'fx-vn');
  const { read, write, refused, post, rowsOf, outstanding } = h;
  const code = new Map<string, string>();
  const acc = (c: string) => code.get(c)!;
  const docs: Record<string, string> = {};
  const SI_RATE = '25432.5';
  const SI_LINE = mulRound('3', '1234.57', 2); // 3703.71 USD

  test('Vietnam: setup', async (t) => {
    process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
    delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
    const options = await resolveSetupWizardOptions(fyo, {
      country: 'Vietnam',
      companyName: 'Công ty TNHH Ngoại Tệ Thử',
      currency: 'VND',
      chartOfAccounts: VN_CHART,
      fiscalYearStart: '2026-01-01',
    });
    await setupInstance(':memory:', options, fyo);
    for (const r of (await fyo.db.getAllRaw('Account', {
      fields: ['name', 'accountNumber'],
    })) as Any[]) {
      if (r.accountNumber) code.set(r.accountNumber, r.name);
    }
    for (const [c, parent, name, currency] of [
      ['1121-02', '1121', 'Ngân hàng B (VND)', null],
      ['1122-03', '1122', 'Ngân hàng B (USD)', 'USD'],
      ['515-05', '515', 'Lãi tỷ giá (thử nghiệm)', null],
      ['635-05', '635', 'Lỗ tỷ giá (thử nghiệm)', null],
    ] as const) {
      const out = await createSubAccount(fyo, {
        parent,
        code: c,
        name,
        ...(currency ? { currency } : {}),
      });
      code.set(c, out.name);
    }
    await write('update_accounting_settings', {
      exchangeGainAccount: acc('515-05'),
      exchangeLossAccount: acc('635-05'),
      enablePartialPayment: true,
    });
    const harbor = await write('create_party', {
      name: 'Harbor Imports LLC',
      role: 'Customer',
      currency: 'USD',
    });
    t.equal(harbor.currency, 'USD', 'a USD customer');
    await write('create_party', {
      name: 'Pacific Parts Inc',
      role: 'Supplier',
      currency: 'usd',
    });
    await write('create_party', { name: 'Lotus Local', role: 'Customer' });
    await write('create_item', {
      name: 'Export Service',
      for: 'Both',
      itemType: 'Service',
      incomeAccount: acc('5113'),
      expenseAccount: acc('632'),
      tax: null,
    });
  });

  test('Vietnam: the rate is the caller’s', async (t) => {
    const base = {
      party: 'Harbor Imports LLC',
      date: '2026-03-02',
      receivableAccount: acc('131'),
      items: [
        { item: 'Export Service', quantity: 3, rate: '1234.57', tax: null },
      ],
    };
    const noRate = await refused('create_draft_sales_invoice', base);
    t.deepEqual(
      [noRate.code, noRate.details?.field],
      ['VALIDATION_ERROR', 'exchangeRate'],
      `no exchangeRate: refused, naming the field (${noRate.message.slice(
        0,
        90
      )}…)`
    );
    const local = await refused('create_draft_sales_invoice', {
      ...base,
      party: 'Lotus Local',
      exchangeRate: '25000',
    });
    t.deepEqual(
      [local.code, local.details?.field],
      ['VALIDATION_ERROR', 'exchangeRate'],
      'a rate on a company-currency invoice: refused'
    );

    const si = await write('create_draft_sales_invoice', {
      ...base,
      exchangeRate: SI_RATE,
    });
    docs.si = si.name;
    const expectedBase = mulRound(SI_LINE, SI_RATE, 0);
    t.deepEqual(
      [
        si.currency,
        si.exchangeRate,
        si.grandTotal,
        si.baseGrandTotal,
        si.companyCurrency,
      ],
      ['USD', SI_RATE, money(SI_LINE), money(expectedBase), 'VND'],
      `the draft: USD ${SI_LINE} at ${SI_RATE} = VND ${expectedBase}`
    );
  });

  test('Vietnam: the rate and currency are in what an approval signs', async (t) => {
    const draft = await write('create_draft_sales_invoice', {
      party: 'Harbor Imports LLC',
      date: '2026-03-03',
      receivableAccount: acc('131'),
      exchangeRate: '25400',
      items: [
        { item: 'Export Service', quantity: 1, rate: '10.00', tax: null },
      ],
    });
    const approval = await write('request_approval', {
      schemaName: 'SalesInvoice',
      name: draft.name,
    });
    await decideApproval(
      fyo,
      approval.approval.id,
      {
        decision: 'approve',
        approverId: 'human-1',
        approverKind: 'human',
        reason: 'ok',
      },
      APPROVER_TOKEN
    );
    const changed = await write('update_draft_invoice', {
      schemaName: 'SalesInvoice',
      name: draft.name,
      party: 'Harbor Imports LLC',
      date: '2026-03-03',
      account: acc('131'),
      exchangeRate: '25500',
      items: [
        { item: 'Export Service', quantity: 1, rate: '10.00', tax: null },
      ],
    });
    t.notEqual(
      changed.contentHash,
      draft.contentHash,
      'only the rate changed: the content hash changes'
    );
    const stale = await refused('submit_document', {
      schemaName: 'SalesInvoice',
      name: draft.name,
    });
    t.equal(
      stale.code,
      'APPROVAL_STALE',
      'the approval for the old rate is stale'
    );
  });

  test('Vietnam: post the USD sales invoice', async (t) => {
    await post([{ schemaName: 'SalesInvoice', name: docs.si }]);
    const rows = await rowsOf('SalesInvoice', docs.si);
    const b = mulRound(SI_LINE, SI_RATE, 0);
    t.deepEqual(
      rows,
      { [acc('131')]: money(b), [acc('5113')]: money(`-${b}`) },
      `receivable VND ${b} = income; no round-off row`
    );
    const o = await outstanding('SalesInvoice', docs.si);
    t.deepEqual(
      [o.base, o.foreign],
      [money(b), money(SI_LINE)],
      'outstanding in both currencies'
    );
  });

  test('Vietnam: a Payment cannot settle it', async (t) => {
    const doc = fyo.doc.getNewDoc('Payment', {
      party: 'Harbor Imports LLC',
      paymentType: 'Receive',
      date: '2026-03-10',
      account: acc('131'),
      paymentAccount: acc('1121-02'),
      paymentMethod: 'Cash',
      amount: fyo.pesa(100),
      for: [
        {
          referenceType: 'SalesInvoice',
          referenceName: docs.si,
          amount: fyo.pesa(100),
        },
      ],
    });
    try {
      await doc.sync();
      t.fail('saved');
    } catch (err) {
      t.equal(
        (err as { code?: string }).code,
        'FOREIGN_INVOICE_PAYMENT',
        'refused: FOREIGN_INVOICE_PAYMENT'
      );
    }
  });

  test('Vietnam: a part payment into a VND bank at a higher rate', async (t) => {
    const noRate = await refused('create_draft_payment', {
      invoiceType: 'SalesInvoice',
      invoice: docs.si,
      amount: '1000.00',
      date: '2026-03-20',
      cashAccount: acc('1121-02'),
      paymentMethod: 'Cash',
    });
    t.deepEqual(
      [noRate.code, noRate.details?.field],
      ['VALIDATION_ERROR', 'exchangeRate'],
      'no rate: refused'
    );
    const tooMuch = await refused('create_draft_payment', {
      invoiceType: 'SalesInvoice',
      invoice: docs.si,
      amount: '9999.00',
      exchangeRate: '25600',
      date: '2026-03-20',
      cashAccount: acc('1121-02'),
      paymentMethod: 'Cash',
    });
    t.deepEqual(
      [tooMuch.code, tooMuch.details?.field],
      ['VALIDATION_ERROR', 'amount'],
      'more than the USD outstanding: refused'
    );

    const pay = await write('create_draft_payment', {
      invoiceType: 'SalesInvoice',
      invoice: docs.si,
      amount: '1000.00',
      exchangeRate: '25600',
      date: '2026-03-20',
      cashAccount: acc('1121-02'),
      paymentMethod: 'Cash',
    });
    t.equal(pay.payment, null, 'no Payment document');
    docs.pay1 = pay.journalEntry.name;
    await post([{ schemaName: 'JournalEntry', name: docs.pay1 }]);

    const b = mulRound(SI_LINE, SI_RATE, 0);
    // The book value of 1000 of 3703.71: round(base × 1000 / 3703.71).
    const book = mulDivRound(b, '1000', SI_LINE, 0);
    const cash = mulRound('1000', '25600', 0);
    const gain = sub(cash, book, 0);
    const rows = await rowsOf('JournalEntry', docs.pay1);
    t.deepEqual(
      rows,
      {
        [acc('1121-02')]: money(cash),
        [acc('131')]: money(`-${book}`),
        [acc('515-05')]: money(`-${gain}`),
      },
      `bank VND ${cash}, receivable at book ${book}, gain ${gain}`
    );
    const o = await outstanding('SalesInvoice', docs.si);
    t.deepEqual(
      [o.base, o.foreign],
      [money(sub(b, book, 0)), money(sub(SI_LINE, '1000', 2))],
      'outstanding: both currencies lowered'
    );
  });

  test('Vietnam: the rest into a USD bank at a lower rate: zero in both currencies', async (t) => {
    const rest = sub(SI_LINE, '1000', 2);
    const pay = await write('create_draft_payment', {
      invoiceType: 'SalesInvoice',
      invoice: docs.si,
      amount: rest,
      exchangeRate: '25300',
      date: '2026-03-25',
      cashAccount: acc('1122-03'),
      paymentMethod: 'Cash',
    });
    docs.pay2 = pay.journalEntry.name;
    await post([{ schemaName: 'JournalEntry', name: docs.pay2 }]);
    const before = await rowsOf('JournalEntry', docs.pay1);
    const remaining = add(mulRound(SI_LINE, SI_RATE, 0), before[acc('131')], 0);
    const cash = mulRound(rest, '25300', 0);
    const rows = await rowsOf('JournalEntry', docs.pay2);
    t.deepEqual(
      rows,
      {
        [acc('1122-03')]: money(cash),
        [acc('131')]: money(`-${remaining}`),
        [acc('635-05')]: money(sub(remaining, cash, 0)),
      },
      `USD bank VND ${cash}, receivable the remaining ${remaining} exactly, the loss`
    );
    const usd = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
      fields: ['foreignDebit', 'currency'],
      filters: {
        referenceName: docs.pay2,
        account: acc('1122-03'),
        reverted: false,
      },
    })) as Any[];
    t.deepEqual(
      [usd[0].currency, Number(usd[0].foreignDebit)],
      ['USD', Number(rest)],
      'the USD bank takes the USD amount'
    );
    const o = await outstanding('SalesInvoice', docs.si);
    t.deepEqual(
      [o.base, o.foreign, o.listed],
      ['0.00', '0.00', false],
      'the invoice: zero in VND and in USD'
    );
    const party = await fyo.getValue(
      'Party',
      'Harbor Imports LLC',
      'outstandingAmount'
    );
    t.equal(moneyToString(party), '0.00', 'the party: zero in VND');
    t.deepEqual(o.list.foreignOutstanding, {}, 'and nothing in USD');
    t.equal(
      await fyo
        .getValue('SalesInvoice', docs.si, 'outstandingAmount')
        .then(moneyToString),
      '0.00',
      'stored outstanding zero'
    );
  });

  test('Vietnam: a USD purchase, a credit note at its rate, then paid', async (t) => {
    const pi = await write('create_draft_purchase_invoice', {
      party: 'Pacific Parts Inc',
      date: '2026-04-01',
      payableAccount: acc('331'),
      exchangeRate: '25400',
      items: [
        { item: 'Export Service', quantity: 2, rate: '500.00', tax: null },
      ],
    });
    docs.pi = pi.name;
    await post([{ schemaName: 'PurchaseInvoice', name: docs.pi }]);
    t.deepEqual(
      await rowsOf('PurchaseInvoice', docs.pi),
      { [acc('331')]: '-25400000.00', [acc('632')]: '25400000.00' },
      'payable and expense at the rate'
    );
    const note = await write('create_draft_credit_note', {
      invoiceType: 'PurchaseInvoice',
      invoice: docs.pi,
      date: '2026-04-05',
      lines: [{ item: 'Export Service', quantity: 1 }],
    });
    const cn = note;
    t.deepEqual(
      [cn.currency, cn.exchangeRate],
      ['USD', '25400'],
      'the credit note is in USD at the invoice’s rate'
    );
    await post([{ schemaName: 'PurchaseInvoice', name: cn.name }]);
    let o = await outstanding('PurchaseInvoice', docs.pi);
    t.deepEqual(
      [o.base, o.foreign],
      ['12700000.00', '500.00'],
      'half returned: both currencies halved'
    );

    const pay = await write('create_draft_payment', {
      invoiceType: 'PurchaseInvoice',
      invoice: docs.pi,
      amount: '500.00',
      exchangeRate: '25500',
      date: '2026-04-10',
      cashAccount: acc('1121-02'),
      paymentMethod: 'Cash',
    });
    await post([{ schemaName: 'JournalEntry', name: pay.journalEntry.name }]);
    t.deepEqual(
      await rowsOf('JournalEntry', pay.journalEntry.name),
      {
        [acc('331')]: '12700000.00',
        [acc('1121-02')]: '-12750000.00',
        [acc('635-05')]: '50000.00',
      },
      'paid at a higher rate: payable at book, the loss'
    );
    o = await outstanding('PurchaseInvoice', docs.pi);
    t.deepEqual(
      [o.base, o.foreign, o.listed],
      ['0.00', '0.00', false],
      'zero in both currencies'
    );
    t.equal(
      moneyToString(
        await fyo.getValue('Party', 'Pacific Parts Inc', 'outstandingAmount')
      ),
      '0.00',
      'the supplier: zero'
    );
  });

  test('Vietnam: no credit note after a settlement', async (t) => {
    const si = await write('create_draft_sales_invoice', {
      party: 'Harbor Imports LLC',
      date: '2026-05-02',
      receivableAccount: acc('131'),
      exchangeRate: '25450',
      items: [
        { item: 'Export Service', quantity: 1, rate: '100.00', tax: null },
      ],
    });
    await post([{ schemaName: 'SalesInvoice', name: si.name }]);
    const pay = await write('create_draft_payment', {
      invoiceType: 'SalesInvoice',
      invoice: si.name,
      amount: '40.00',
      exchangeRate: '25500',
      date: '2026-05-05',
      cashAccount: acc('1121-02'),
      paymentMethod: 'Cash',
    });
    await post([{ schemaName: 'JournalEntry', name: pay.journalEntry.name }]);
    const err = await refused('create_draft_credit_note', {
      invoiceType: 'SalesInvoice',
      invoice: si.name,
      date: '2026-05-06',
      lines: [{ item: 'Export Service', quantity: 1 }],
    });
    t.equal(
      err.details?.coreCode,
      'FOREIGN_RETURN_AFTER_SETTLEMENT',
      `refused (${err.code})`
    );
    docs.siOpen = si.name;
  });

  test('Vietnam: two part settlements in one batch', async (t) => {
    const si = await write('create_draft_sales_invoice', {
      party: 'Harbor Imports LLC',
      date: '2026-06-01',
      receivableAccount: acc('131'),
      exchangeRate: '25437.7',
      items: [
        { item: 'Export Service', quantity: 3, rate: '333.33', tax: null },
      ],
    });
    await post([{ schemaName: 'SalesInvoice', name: si.name }]);
    const total = mulRound('3', '333.33', 2); // 999.99
    const a = await write('create_draft_payment', {
      invoiceType: 'SalesInvoice',
      invoice: si.name,
      amount: '333.33',
      exchangeRate: '25500',
      date: '2026-06-10',
      cashAccount: acc('1121-02'),
      paymentMethod: 'Cash',
    });
    const b = await write('create_draft_payment', {
      invoiceType: 'SalesInvoice',
      invoice: si.name,
      amount: sub(total, '333.33', 2),
      exchangeRate: '25350',
      date: '2026-06-12',
      cashAccount: acc('1121-02'),
      paymentMethod: 'Cash',
    });
    await post([
      { schemaName: 'JournalEntry', name: a.journalEntry.name },
      { schemaName: 'JournalEntry', name: b.journalEntry.name },
    ]);
    const o = await outstanding('SalesInvoice', si.name);
    t.deepEqual(
      [o.base, o.foreign],
      ['0.00', '0.00'],
      'both post; the second takes exactly what the first left'
    );
    const ra = await rowsOf('JournalEntry', a.journalEntry.name);
    const rb = await rowsOf('JournalEntry', b.journalEntry.name);
    t.equal(
      money(add(ra[acc('131')], rb[acc('131')], 0)),
      money(`-${mulRound(total, '25437.7', 0)}`),
      'the receivable is cleared at the invoice’s book value'
    );
  });

  test('Vietnam: the view shows both currencies', async (t) => {
    const view = await handleViewRequest(
      {
        method: 'GET',
        route: 'document',
        params: { schemaName: 'SalesInvoice', name: docs.siOpen },
        query: {},
        headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
      },
      { getFyo: () => fyo }
    );
    const d = (view.payload as Any).document;
    t.deepEqual(
      [
        d.currency,
        d.exchangeRate,
        d.grandTotal,
        d.baseGrandTotal,
        d.outstandingAmount,
        d.foreignOutstanding,
      ],
      ['USD', '25450', '100.00', '2545000.00', '1527000.00', '60.00'],
      'currency, rate, USD and VND totals, outstanding in both'
    );
  });

  test('cleanup: Vietnam', async () => {
    await fyo.close();
  });
}

/* ================================================================== */
/* United States: EUR invoices in a USD company                        */
/* ================================================================== */

{
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  const h = harness(fyo, 'fx-us');
  const { write, refused, post, cancel, rowsOf, outstanding } = h;

  test('United States: setup', async () => {
    process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
    const options = await resolveSetupWizardOptions(fyo, {
      country: 'United States',
      companyName: 'Fernwood Trading Co',
      fiscalYearStart: '2026-01-01',
    });
    await setupInstance(':memory:', options, fyo);
    for (const [name, parent] of [
      ['Exchange Gain', 'Indirect Income'],
      ['Exchange Loss', 'Indirect Expenses'],
    ]) {
      const rootType = await fyo.getValue('Account', parent, 'rootType');
      await fyo.doc
        .getNewDoc('Account', {
          name,
          parentAccount: parent,
          rootType,
          isGroup: false,
        })
        .sync();
    }
    await write('update_accounting_settings', {
      exchangeGainAccount: 'Exchange Gain',
      exchangeLossAccount: 'Exchange Loss',
      enablePartialPayment: true,
    });
    await write('create_party', {
      name: 'Rhein Werkzeug GmbH',
      role: 'Supplier',
      currency: 'EUR',
    });
    await write('create_party', {
      name: 'Loire Atelier SARL',
      role: 'Customer',
      currency: 'EUR',
    });
    await write('create_item', {
      name: 'Precision Tool',
      for: 'Both',
      itemType: 'Product',
      incomeAccount: 'Sales',
      expenseAccount: 'Cost of Goods Sold',
      tax: null,
    });
  });

  test('United States: a EUR bill paid at another rate', async (t) => {
    const pi = await write('create_draft_purchase_invoice', {
      party: 'Rhein Werkzeug GmbH',
      date: '2026-02-03',
      payableAccount: 'Creditors',
      exchangeRate: '1.0875',
      items: [
        { item: 'Precision Tool', quantity: 4, rate: '500.00', tax: null },
      ],
    });
    t.deepEqual(
      [pi.currency, pi.grandTotal, pi.baseGrandTotal],
      ['EUR', '2000.00', '2175.00'],
      'EUR 2000 at 1.0875 = USD 2175'
    );
    await post([{ schemaName: 'PurchaseInvoice', name: pi.name }]);
    const pay = await write('create_draft_payment', {
      invoiceType: 'PurchaseInvoice',
      invoice: pi.name,
      amount: '2000.00',
      exchangeRate: '1.10',
      date: '2026-03-03',
      cashAccount: 'Cash',
      paymentMethod: 'Cash',
    });
    await post([{ schemaName: 'JournalEntry', name: pay.journalEntry.name }]);
    t.deepEqual(
      await rowsOf('JournalEntry', pay.journalEntry.name),
      { Creditors: '2175.00', Cash: '-2200.00', 'Exchange Loss': '25.00' },
      'payable at book 2175, cash 2200, loss 25'
    );
    const o = await outstanding('PurchaseInvoice', pi.name);
    t.deepEqual(
      [o.base, o.foreign, o.listed],
      ['0.00', '0.00', false],
      'zero in USD and in EUR'
    );
  });

  test('United States: a EUR invoice paid in two parts at two rates', async (t) => {
    const si = await write('create_draft_sales_invoice', {
      party: 'Loire Atelier SARL',
      date: '2026-04-01',
      receivableAccount: 'Debtors',
      exchangeRate: '1.0812',
      items: [
        { item: 'Precision Tool', quantity: 2, rate: '617.28', tax: null },
      ],
    });
    const eur = mulRound('2', '617.28', 2);
    const usd = mulRound(eur, '1.0812', 2);
    t.deepEqual(
      [si.grandTotal, si.baseGrandTotal],
      [money(eur), money(usd)],
      `EUR ${eur} = USD ${usd}`
    );
    await post([{ schemaName: 'SalesInvoice', name: si.name }]);
    const first = await write('create_draft_payment', {
      invoiceType: 'SalesInvoice',
      invoice: si.name,
      amount: '500.00',
      exchangeRate: '1.09',
      date: '2026-04-15',
      cashAccount: 'Cash',
      paymentMethod: 'Cash',
    });
    await post([{ schemaName: 'JournalEntry', name: first.journalEntry.name }]);
    let o = await outstanding('SalesInvoice', si.name);
    t.equal(
      o.foreign,
      money(sub(eur, '500', 2)),
      'EUR outstanding after the first part'
    );
    const second = await write('create_draft_payment', {
      invoiceType: 'SalesInvoice',
      invoice: si.name,
      amount: sub(eur, '500', 2),
      exchangeRate: '1.07',
      date: '2026-05-15',
      cashAccount: 'Cash',
      paymentMethod: 'Cash',
    });
    await post([
      { schemaName: 'JournalEntry', name: second.journalEntry.name },
    ]);
    o = await outstanding('SalesInvoice', si.name);
    t.deepEqual(
      [o.base, o.foreign, o.listed],
      ['0.00', '0.00', false],
      'zero in both currencies'
    );
    const r1 = await rowsOf('JournalEntry', first.journalEntry.name);
    const r2 = await rowsOf('JournalEntry', second.journalEntry.name);
    t.equal(
      add(r1.Debtors, r2.Debtors, 2),
      money(`-${usd}`),
      'the receivable cleared at book'
    );
    t.equal(
      add(r1.Cash, r2.Cash, 2),
      money(
        add(
          mulRound('500', '1.09', 2),
          mulRound(sub(eur, '500', 2), '1.07', 2),
          2
        )
      ),
      'cash at each payment’s rate'
    );
    const fx = add(
      add(r1['Exchange Gain'] ?? '0', r1['Exchange Loss'] ?? '0', 2),
      add(r2['Exchange Gain'] ?? '0', r2['Exchange Loss'] ?? '0', 2),
      2
    );
    t.equal(
      fx,
      money(
        sub(
          usd,
          add(
            mulRound('500', '1.09', 2),
            mulRound(sub(eur, '500', 2), '1.07', 2),
            2
          ),
          2
        )
      ),
      'the net exchange difference = book − cash'
    );
    t.equal(
      moneyToString(
        await fyo.getValue('Party', 'Loire Atelier SARL', 'outstandingAmount')
      ),
      '0.00',
      'the customer: zero'
    );
  });

  test('United States: a taxed EUR invoice: each row rounded on its own', async (t) => {
    await fyo.doc
      .getNewDoc('Tax', {
        name: 'Sales Tax 8',
        details: [{ account: 'Duties and Taxes', rate: 8 }],
      })
      .sync()
      .catch(async () => {
        // A chart where Duties and Taxes is a group: a leaf under it.
        const rootType = await fyo.getValue(
          'Account',
          'Duties and Taxes',
          'rootType'
        );
        await fyo.doc
          .getNewDoc('Account', {
            name: 'Sales Tax Payable',
            parentAccount: 'Duties and Taxes',
            rootType,
            accountType: 'Tax',
            isGroup: false,
          })
          .sync();
        await fyo.doc
          .getNewDoc('Tax', {
            name: 'Sales Tax 8',
            details: [{ account: 'Sales Tax Payable', rate: 8 }],
          })
          .sync();
      });
    const taxAccount = (await fyo.db.getAllRaw('TaxDetail', {
      fields: ['account'],
      filters: { parent: 'Sales Tax 8' },
    })) as Any[];
    const si = await write('create_draft_sales_invoice', {
      party: 'Loire Atelier SARL',
      date: '2026-06-01',
      receivableAccount: 'Debtors',
      exchangeRate: '1.0812',
      items: [
        {
          item: 'Precision Tool',
          quantity: 1,
          rate: '123.45',
          tax: 'Sales Tax 8',
        },
      ],
    });
    const tax = mulRound('123.45', '0.08', 2); // 9.88
    const line = mulRound('123.45', '1.0812', 2);
    const taxUsd = mulRound(tax, '1.0812', 2);
    t.deepEqual(
      [si.taxes[0].amount, si.grandTotal, si.baseGrandTotal],
      [money(tax), money(add('123.45', tax, 2)), money(add(line, taxUsd, 2))],
      `EUR tax ${tax}; USD ${line} + ${taxUsd}`
    );
    await post([{ schemaName: 'SalesInvoice', name: si.name }]);
    t.deepEqual(
      await rowsOf('SalesInvoice', si.name),
      {
        Debtors: money(add(line, taxUsd, 2)),
        Sales: money(`-${line}`),
        [taxAccount[0].account]: money(`-${taxUsd}`),
      },
      'receivable = line + tax, each at round(amount × rate); no round-off row'
    );
  });

  test('United States: a foreign settlement can be cancelled, then the invoice', async (t) => {
    const partyOutstanding = async () =>
      moneyToString(
        await fyo.getValue('Party', 'Loire Atelier SARL', 'outstandingAmount')
      );
    const before = await partyOutstanding();
    const si = await write('create_draft_sales_invoice', {
      party: 'Loire Atelier SARL',
      date: '2026-07-01',
      receivableAccount: 'Debtors',
      exchangeRate: '1.1',
      items: [
        { item: 'Precision Tool', quantity: 1, rate: '250.00', tax: null },
      ],
    });
    t.deepEqual(
      [si.grandTotal, si.baseGrandTotal],
      ['250.00', '275.00'],
      'EUR 250 at 1.1 = USD 275'
    );
    await post([{ schemaName: 'SalesInvoice', name: si.name }]);
    const part = await write('create_draft_payment', {
      invoiceType: 'SalesInvoice',
      invoice: si.name,
      amount: '100.00',
      exchangeRate: '1.2',
      date: '2026-07-10',
      cashAccount: 'Cash',
      paymentMethod: 'Cash',
    });
    await post([{ schemaName: 'JournalEntry', name: part.journalEntry.name }]);
    const rest = await write('create_draft_payment', {
      invoiceType: 'SalesInvoice',
      invoice: si.name,
      amount: '150.00',
      exchangeRate: '1.15',
      date: '2026-07-20',
      cashAccount: 'Cash',
      paymentMethod: 'Cash',
    });
    await post([{ schemaName: 'JournalEntry', name: rest.journalEntry.name }]);
    let o = await outstanding('SalesInvoice', si.name);
    t.deepEqual([o.base, o.foreign], ['0.00', '0.00'], 'settled in full');

    // The full settlement (the rest) first: back to the part's position.
    const c1 = await cancel('JournalEntry', rest.journalEntry.name);
    t.equal(c1.status, 'Cancelled', 'the settlement of the rest is cancelled');
    t.deepEqual(
      await rowsOf('JournalEntry', rest.journalEntry.name),
      {},
      'its rows are reverted'
    );
    o = await outstanding('SalesInvoice', si.name);
    t.deepEqual(
      [o.base, o.foreign, o.listed],
      ['165.00', '150.00', true],
      'EUR 150 still owed, USD 165 at book'
    );

    // Then the part settlement: back to the whole invoice.
    const c2 = await cancel('JournalEntry', part.journalEntry.name);
    t.equal(c2.status, 'Cancelled', 'the part settlement is cancelled');
    o = await outstanding('SalesInvoice', si.name);
    t.deepEqual(
      [o.base, o.foreign],
      ['275.00', '250.00'],
      'the whole invoice is owed again in both currencies'
    );

    // Settled again in two parts; the earlier part cancelled while the later
    // one is live: the later one keeps the rest of the book value.
    const p2 = await write('create_draft_payment', {
      invoiceType: 'SalesInvoice',
      invoice: si.name,
      amount: '100.00',
      exchangeRate: '1.3',
      date: '2026-07-25',
      cashAccount: 'Cash',
      paymentMethod: 'Cash',
    });
    await post([{ schemaName: 'JournalEntry', name: p2.journalEntry.name }]);
    const r2 = await write('create_draft_payment', {
      invoiceType: 'SalesInvoice',
      invoice: si.name,
      amount: '150.00',
      exchangeRate: '1.05',
      date: '2026-07-28',
      cashAccount: 'Cash',
      paymentMethod: 'Cash',
    });
    await post([{ schemaName: 'JournalEntry', name: r2.journalEntry.name }]);
    t.deepEqual(
      await rowsOf('JournalEntry', r2.journalEntry.name),
      { Debtors: '-165.00', Cash: '157.50', 'Exchange Loss': '7.50' },
      'the rest takes the rest of the book value, 275 − 110'
    );
    await cancel('JournalEntry', p2.journalEntry.name);
    o = await outstanding('SalesInvoice', si.name);
    t.deepEqual(
      [o.base, o.foreign],
      ['110.00', '100.00'],
      'the earlier part cancelled: EUR 100 owed, USD 110 at book'
    );
    await cancel('JournalEntry', r2.journalEntry.name);
    o = await outstanding('SalesInvoice', si.name);
    t.deepEqual(
      [o.base, o.foreign],
      ['275.00', '250.00'],
      'and the later one: the whole invoice again'
    );

    // With no live settlement, the invoice itself can be cancelled.
    const c3 = await cancel('SalesInvoice', si.name);
    t.equal(c3.status, 'Cancelled', 'the invoice is cancelled');
    t.deepEqual(
      await rowsOf('SalesInvoice', si.name),
      {},
      'its rows are reverted'
    );
    t.equal(
      await partyOutstanding(),
      before,
      'the customer owes what it owed before this invoice'
    );
  });

  test('United States: a price list is refused on a EUR invoice; a converted unit posts round(amount × rate)', async (t) => {
    // #14: a price list has rates in the company currency.
    await write('create_price_list', {
      name: 'US Retail',
      for: 'Sales',
      prices: [{ item: 'Precision Tool', rate: '600.00' }],
    });
    const listed = await refused('create_draft_sales_invoice', {
      party: 'Loire Atelier SARL',
      date: '2026-06-10',
      receivableAccount: 'Debtors',
      exchangeRate: '1.0812',
      priceList: 'US Retail',
      items: [{ item: 'Precision Tool', quantity: 1, rate: '500.00', tax: null }],
    });
    t.deepEqual(
      [listed.code, JSON.stringify(listed.details).includes("\"priceList\"")],
      ['VALIDATION_ERROR', true],
      'the tool refuses a price list on a EUR invoice (its rates are in USD)'
    );
    // The core refuses it too, for a draft made through the models.
    const doc = fyo.doc.getNewDoc('SalesInvoice', { date: '2026-06-10' });
    await doc.set('party', 'Loire Atelier SARL');
    await doc.set('account', 'Debtors');
    await doc.set('exchangeRate', 1.0812);
    await doc.set('priceList', 'US Retail');
    await doc.append('items', { item: 'Precision Tool', quantity: 1, rate: fyo.pesa(500) });
    let core = 'saved';
    try {
      await doc.sync();
    } catch (e) {
      core = (e as { code?: string }).code ?? String(e);
    }
    t.equal(core, 'FOREIGN_PRICE_LIST', 'the core refuses it: FOREIGN_PRICE_LIST');

    // #17: 2 Box (12 each) at EUR 123.45 a box, rate 1.0812.
    await write('create_unit', { name: 'Box', whole: true });
    await write('set_item_units', {
      item: 'Precision Tool',
      conversions: [{ unit: 'Box', factor: 12 }],
    });
    const si = await write('create_draft_sales_invoice', {
      party: 'Loire Atelier SARL',
      date: '2026-06-12',
      receivableAccount: 'Debtors',
      exchangeRate: '1.0812',
      items: [{ item: 'Precision Tool', quantity: 2, unit: 'Box', rate: '123.45', tax: null }],
    });
    const eur = mulRound('2', '123.45', 2); // 246.90
    const usd = mulRound(eur, '1.0812', 2); // 266.95
    t.deepEqual(
      [si.currency, si.grandTotal, si.baseGrandTotal],
      ['EUR', money(eur), money(usd)],
      `EUR ${eur} (2 Box = 24 in the stock unit) = USD ${usd}`
    );
    await post([{ schemaName: 'SalesInvoice', name: si.name }]);
    t.deepEqual(
      await rowsOf('SalesInvoice', si.name),
      { Debtors: money(usd), Sales: money(`-${usd}`) },
      'posted at round(amount × rate): the unit changes quantity and rate, not the amount'
    );
    const stored = await fyo.doc.getDoc('SalesInvoice', si.name, { skipDocumentCache: true });
    const line = (stored.items as Any[])[0];
    t.deepEqual(
      [line.quantity, line.transferUnit, line.transferQuantity],
      [24, 'Box', 2],
      'stored in the stock unit, as entered in Box'
    );
  });

  test('United States: a quote for a EUR customer is refused plainly (#12)', async (t) => {
    const quote = await refused('create_draft_quote', {
      party: 'Loire Atelier SARL',
      date: '2026-06-15',
      items: [{ item: 'Precision Tool', quantity: 1, rate: '500.00', tax: null }],
    });
    t.deepEqual(
      [quote.code, quote.message.includes('not supported yet'), quote.message.includes('give exchangeRate')],
      ['VALIDATION_ERROR', true, false],
      `refused on party, saying quotes in another currency are not supported yet: ${quote.message.slice(0, 90)}…`
    );
  });

  test('United States: a closed period refuses a foreign invoice (#35)', async (t) => {
    const item = { item: 'Precision Tool', quantity: 1, tax: null };
    const draft = (date: string, rate: string) =>
      write('create_draft_sales_invoice', {
        party: 'Loire Atelier SARL',
        date,
        receivableAccount: 'Debtors',
        exchangeRate: '1.1',
        items: [{ ...item, rate }],
      });
    // Before the lock: one invoice posted, one approved but not posted.
    const posted = await draft('2026-07-10', '100.00');
    await post([{ schemaName: 'SalesInvoice', name: posted.name }]);
    const approved = await draft('2026-07-15', '80.00');
    const req = await write('request_approval', {
      schemaName: 'SalesInvoice',
      name: approved.name,
    });
    await decideApproval(
      fyo,
      req.approval.id,
      {
        decision: 'approve',
        approverId: 'human-1',
        approverKind: 'human',
        reason: 'ok',
      },
      APPROVER_TOKEN
    );

    await setPeriodLock(fyo, {
      lockDate: '2026-07-31',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'July reported',
    });

    const stale = await refused('submit_document', {
      schemaName: 'SalesInvoice',
      name: approved.name,
    });
    t.equal(
      stale.code,
      'PERIOD_LOCKED',
      'a EUR invoice dated in July, approved before the lock: refused'
    );
    t.equal(
      await fyo.getValue('SalesInvoice', approved.name, 'submitted'),
      false,
      'it stays a draft'
    );
    const late = await draft('2026-07-20', '50.00');
    t.equal(
      (
        await refused('request_approval', {
          schemaName: 'SalesInvoice',
          name: late.name,
        })
      ).code,
      'PERIOD_LOCKED',
      'a new EUR invoice dated in July: no approval'
    );
    const julyPay = await write('create_draft_payment', {
      invoiceType: 'SalesInvoice',
      invoice: posted.name,
      amount: '100.00',
      exchangeRate: '1.2',
      date: '2026-07-30',
      cashAccount: 'Cash',
      paymentMethod: 'Cash',
    });
    t.equal(
      (
        await refused('request_approval', {
          schemaName: 'JournalEntry',
          name: julyPay.journalEntry.name,
        })
      ).code,
      'PERIOD_LOCKED',
      'a settlement dated in July: no approval'
    );
    await write('discard_draft', {
      schemaName: 'JournalEntry',
      name: julyPay.journalEntry.name,
    });

    // The July invoice is settled in August, an open period.
    const augPay = await write('create_draft_payment', {
      invoiceType: 'SalesInvoice',
      invoice: posted.name,
      amount: '100.00',
      exchangeRate: '1.2',
      date: '2026-08-05',
      cashAccount: 'Cash',
      paymentMethod: 'Cash',
    });
    await post([{ schemaName: 'JournalEntry', name: augPay.journalEntry.name }]);
    t.deepEqual(
      await rowsOf('JournalEntry', augPay.journalEntry.name),
      { Debtors: '-110.00', Cash: '120.00', 'Exchange Gain': '-10.00' },
      'settled in August at book 110, cash 120, gain 10'
    );
    const o = await outstanding('SalesInvoice', posted.name);
    t.deepEqual([o.base, o.foreign], ['0.00', '0.00'], 'zero in both currencies');
  });

  test('cleanup: United States', async () => {
    await fyo.close();
  });
}
