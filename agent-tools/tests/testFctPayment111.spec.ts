/**
 * #111 P4 (task p111): foreign contractor tax drafted with the payment, on
 * a synthetic VND company (TT133; rule 9: every name and amount is made up).
 * team/task/p111/plan.md §3 has the worked examples.
 *
 * - Alpha (VND invoice; services: VAT 5%, CIT 5%; price includes the taxes):
 *   100,000,000 settled → VAT 5,000,000, CIT 5,000,000, paid 90,000,000.
 * - Beta (USD invoice 2,000.00 booked at 25,000; VAT services 5%, CIT
 *   machinery lease 5%; price excludes the taxes; treaty relief 50%; the tax
 *   it bears on 64227), paid at 25,400 from a VND account: 50,800,000 paid;
 *   base 50,800,000 / 0.90 = 56,444,444; VAT 2,822,222; CIT 2,822,222 less
 *   1,411,111 = 1,411,111; the payable at book 50,000,000, a loss 800,000.
 * - Delta (USD invoice 1,000.00 booked at 25,000; services; includes), paid
 *   at 25,400: base 25,400,000; VAT 1,270,000; CIT 1,270,000; paid
 *   22,860,000; the payable at book 25,000,000, a loss 400,000. The month's
 *   return takes the base at the payment's rate (the exchange difference
 *   added back), so it ties.
 * - Gamma (no CIT line): the payment alone, and why.
 * - Local (not a foreign contractor): as before, no `fct`.
 */
import { Fyo } from 'fyo';
import { createSubAccount } from 'models/baseModels/Account/accountCode';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { VN_CHART } from 'tests/vietnam';
import { decideBatch } from '../batches';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { moneyToString } from '../money';
import { approvalsPostingGate } from '../postingGate';
import { fctPlanFor } from '../fct/fctVoucher';
import { parseUnits } from '../decimal';
import { FCT_VAT_CUT_NOTE } from '../tools/fctReturn';
import { DateTime } from 'luxon';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const APPROVER_TOKEN = 'test-approver-token-fct-payment-111-0123';
const fyo: Fyo = getTestFyo({ postingGate: approvalsPostingGate });
const who = { agentId: 'fct-agent', reason: 'FCT payment test' };
let seq = 0;

async function read(tool: string, input: Record<string, unknown>) {
  return (await invokeAgentTool(fyo, tool, input)).result as Any;
}
const write = (tool: string, input: Record<string, unknown>) =>
  read(tool, { idempotencyKey: `fct111-${tool}-${++seq}`, ...who, ...input });
async function refused(tool: string, input: Record<string, unknown>) {
  try {
    await write(tool, input);
  } catch (e) {
    return e as AgentToolError;
  }
  throw new Error(`${tool} was not refused`);
}
async function post(documents: { schemaName: string; name: string }[]) {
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
  if (out.posted !== documents.length)
    throw new Error(`posted ${String(out.posted)} of ${documents.length}`);
  return req.batch;
}
/** Live ledger rows of a document, per account: debit − credit. */
async function rowsOf(referenceType: string, referenceName: string) {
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
}
const outstanding = async (name: string) =>
  moneyToString(
    await fyo.getValue('PurchaseInvoice', name, 'outstandingAmount')
  );

const code = new Map<string, string>();
const acc = (c: string) => code.get(c)!;
const ALPHA = 'Alpha Consulting Pte (synthetic)';
const BETA = 'Beta Leasing Ltd (synthetic)';
const DELTA = 'Delta Services Inc (synthetic)';
const GAMMA = 'Gamma Software GmbH (synthetic)';
const LOCAL = 'Công ty Nội Địa (mẫu)';
const docs: Record<string, string> = {};

async function bill(
  party: string,
  date: string,
  rate: string,
  exchangeRate?: string
) {
  const pi = await write('create_draft_purchase_invoice', {
    party,
    date,
    payableAccount: acc('331'),
    ...(exchangeRate ? { exchangeRate } : {}),
    items: [{ item: 'Contract work', quantity: 1, rate, tax: null }],
  });
  await post([{ schemaName: 'PurchaseInvoice', name: pi.name }]);
  return pi.name as string;
}

test('setup: a VND company, foreign contractors and their defaults', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'Vietnam',
    companyName: 'Công ty TNHH Nhà Thầu Thử',
    currency: 'VND',
    chartOfAccounts: VN_CHART,
    fiscalYearStart: '2026-01-01',
  });
  await setupInstance(':memory:', options, fyo);
  for (const r of (await fyo.db.getAllRaw('Account', {
    fields: ['name', 'accountNumber'],
  })) as Any[])
    if (r.accountNumber) code.set(r.accountNumber, r.name);
  for (const [c, parent, name, currency] of [
    ['1121-02', '1121', 'Ngân hàng B (VND)', null],
    ['1122-03', '1122', 'Ngân hàng B (USD)', 'USD'],
    ['515-05', '515', 'Lãi tỷ giá (thử nghiệm)', null],
    ['635-05', '635', 'Lỗ tỷ giá (thử nghiệm)', null],
    ['64227', '6422', 'Dịch vụ mua ngoài', null],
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
  for (const [name, currency] of [
    [ALPHA, null],
    [BETA, 'USD'],
    [DELTA, 'USD'],
    [GAMMA, null],
    [LOCAL, null],
  ])
    await write('create_party', {
      name,
      role: 'Supplier',
      ...(currency ? { currency } : {}),
    });
  await write('create_item', {
    name: 'Contract work',
    for: 'Purchases',
    itemType: 'Service',
    incomeAccount: acc('5113'),
    expenseAccount: acc('64227'),
    tax: null,
  });
  t.ok(acc('33311') && acc('3334'), 'the chart has 33311 and 3334');
});

test('set_party_foreign_contractor: the defaults, with an audit record; refusals in words', async (t) => {
  const a = await write('set_party_foreign_contractor', {
    party: ALPHA,
    foreignContractor: true,
    vatGroup: 'services',
    citLine: 'services',
    priceIncludesTax: true,
  });
  t.deepEqual(
    [a.changed, a.before.foreignContractor, a.after],
    [
      true,
      false,
      {
        foreignContractor: true,
        vatGroup: 'services',
        citLine: 'services',
        securitiesKind: null,
        priceIncludesTax: true,
        treatyCitReliefPercent: 0,
        borneTaxAccount: null,
      },
    ],
    'Alpha: set; relief 0 by default'
  );
  const audit = (await fyo.db.getAllRaw('AuditRecord', {
    fields: ['name', 'kind'],
    filters: { name: a.auditRecord },
  })) as Any[];
  t.equal(audit[0]?.kind, 'PartyFctChanged', 'an AuditRecord PartyFctChanged');

  const same = await write('set_party_foreign_contractor', {
    party: ALPHA,
    vatGroup: 'services',
  });
  t.deepEqual(
    [same.changed, same.auditRecord],
    [false, null],
    'no change: no record'
  );

  const b = await write('set_party_foreign_contractor', {
    party: BETA,
    foreignContractor: true,
    vatGroup: 'services',
    citLine: 'machineryLease',
    securitiesKind: null,
    priceIncludesTax: false,
    treatyCitReliefPercent: 50,
    borneTaxAccount: acc('64227'),
  });
  t.equal(b.after.borneTaxAccount, acc('64227'), 'Beta: borne on 64227');
  await write('set_party_foreign_contractor', {
    party: DELTA,
    foreignContractor: true,
    vatGroup: 'services',
    citLine: 'services',
    priceIncludesTax: true,
  });
  await write('set_party_foreign_contractor', {
    party: GAMMA,
    foreignContractor: true,
    vatGroup: 'services',
    priceIncludesTax: true,
  });

  const payable = await refused('set_party_foreign_contractor', {
    party: BETA,
    borneTaxAccount: acc('331'),
  });
  t.deepEqual(
    [payable.code, (payable.details as Any)?.field, payable.message],
    [
      'VALIDATION_ERROR',
      'borneTaxAccount',
      `borneTaxAccount: The tax this company bears can't be recorded on ${acc(
        '331'
      )}: it's a payable account. Choose the account your accountant names, usually an expense account. Nothing was saved.`,
    ],
    'a payable account for the borne tax: refused in words'
  );
  t.equal(
    (await fyo.getValue('Party', BETA, 'fctBorneTaxAccount')) as string,
    acc('64227'),
    'and nothing changed'
  );
  const none = await refused('set_party_foreign_contractor', { party: BETA });
  t.equal(none.code, 'VALIDATION_ERROR', 'nothing given: refused');
});

test('Alpha (VND, price includes the taxes): one voucher holds the payment and the tax; posts only through approval', async (t) => {
  docs.alpha = await bill(ALPHA, '2026-08-05', '100000000');
  const pay = await write('create_draft_payment', {
    invoiceType: 'PurchaseInvoice',
    invoice: docs.alpha,
    amount: '100000000',
    date: '2026-08-20',
    cashAccount: acc('1121-02'),
    paymentMethod: 'Cash',
  });
  t.equal(pay.payment, null, 'no Payment document');
  t.deepEqual(
    pay.drafts,
    [{ schemaName: 'JournalEntry', name: pay.journalEntry.name }],
    'one draft: the voucher'
  );
  const f = pay.fct;
  t.deepEqual(
    [
      f.drafted,
      f.base,
      f.vat,
      f.citBeforeRelief,
      f.relief,
      f.cit,
      f.totalTax,
      f.paid,
      f.grossUp,
    ],
    [
      true,
      '100000000.00',
      '5000000.00',
      '5000000.00',
      '0.00',
      '5000000.00',
      '10000000.00',
      '90000000.00',
      null,
    ],
    'base, taxes and the money paid'
  );
  t.deepEqual(
    f.summary,
    [
      'Drafted one entry holding the payment and the foreign contractor tax: once approved, both are recorded together.',
      'Contract price includes the taxes, so the base is the amount settled: 100,000,000.',
      'VAT 5% (services): 5,000,000. CIT 5% (services): 5,000,000.',
      "Paid to the contractor: 90,000,000 (100,000,000 less the tax withheld, 10,000,000). The tax stays owed on 33311 and 3334 until it's paid to the State.",
      'A preview: ask your accountant to check the rates and accounts.',
    ],
    'the summary, in Product/UX words'
  );
  t.equal(
    pay.journalEntry.userRemark,
    // Task lr1: in vi, PRODUCTUX-1 R2's words.
    `Thanh toán ${docs.alpha} cho ${ALPHA}: 100.000.000 trừ thuế nhà thầu khấu trừ (GTGT 5.000.000, TNDN 5.000.000), thực trả 90.000.000 (bản xem trước).`,
    'the remark'
  );

  const direct = await refused('submit_document', {
    schemaName: 'JournalEntry',
    name: pay.journalEntry.name,
  });
  t.ok(direct.code, `submitted without approval: refused (${direct.code})`);
  t.equal(await outstanding(docs.alpha), '100000000.00', 'nothing settled yet');

  await post([{ schemaName: 'JournalEntry', name: pay.journalEntry.name }]);
  t.deepEqual(
    await rowsOf('JournalEntry', pay.journalEntry.name),
    {
      [acc('331')]: '100000000.00',
      [acc('1121-02')]: '-90000000.00',
      [acc('33311')]: '-5000000.00',
      [acc('3334')]: '-5000000.00',
    },
    'Dr 331 100,000,000 / Cr bank 90,000,000, 33311 5,000,000, 3334 5,000,000'
  );
  t.equal(await outstanding(docs.alpha), '0.00', 'the invoice settled');
});

test('Beta (USD, price excludes the taxes, relief 50%): grossed up, in VND at the payment’s rate', async (t) => {
  docs.beta = await bill(BETA, '2026-08-04', '2000', '25000');
  const pay = await write('create_draft_payment', {
    invoiceType: 'PurchaseInvoice',
    invoice: docs.beta,
    amount: '2000.00',
    exchangeRate: '25400',
    date: '2026-08-25',
    cashAccount: acc('1121-02'),
    paymentMethod: 'Cash',
  });
  const f = pay.fct;
  t.deepEqual(
    [
      f.drafted,
      f.exchangeRate,
      f.base,
      f.vat,
      f.citBeforeRelief,
      f.relief,
      f.cit,
      f.totalTax,
      f.paid,
      f.borneTaxAccount,
    ],
    [
      true,
      '25400',
      '56444444.00',
      '2822222.00',
      '2822222.00',
      '1411111.00',
      '1411111.00',
      '4233333.00',
      '50800000.00',
      acc('64227'),
    ],
    'worked example B'
  );
  t.equal(
    pay.journalEntry.userRemark,
    // Task lr1: in vi, PRODUCTUX-1 R2 and PRODUCTUX-2 S3-1/S4-1's words.
    `Thanh toán ${
      docs.beta
    } cho ${BETA}: 2.000,00 USD theo tỷ giá 25.400, trả đủ 50.800.000. Theo tỷ giá trên hóa đơn 25.000 thì số này là 50.000.000, nên chênh lệch 800.000 là lỗ tỷ giá, ghi vào ${acc(
      '635-05'
    )}. Thuế nhà thầu công ty này chịu, ghi vào ${acc(
      '64227'
    )}: GTGT 2.822.222 và TNDN 1.411.111, tổng cộng 4.233.333 (bản xem trước).`,
    'the remark, as Product/UX W2'
  );
  t.deepEqual(
    f.summary.slice(1, 5),
    [
      "The price excludes the taxes, so they're worked out on the price grossed up to include them: 50,800,000 / (1 − 5% − 5%) = 56,444,444.",
      'VAT 5% (services): 2,822,222. CIT 5% (machinery lease): 2,822,222, less 50% treaty relief (1,411,111), so 1,411,111.',
      `Paid to the contractor: 50,800,000. Tax this company bears, on ${acc(
        '64227'
      )}: 4,233,333. The tax stays owed on 33311 and 3334 until it's paid to the State.`,
      `The rate moved since the invoice, from 25,000 to 25,400: an exchange loss of 800,000 on ${acc(
        '635-05'
      )}.`,
    ],
    'the summary lines, with the exchange line'
  );
  await post([{ schemaName: 'JournalEntry', name: pay.journalEntry.name }]);
  t.deepEqual(
    await rowsOf('JournalEntry', pay.journalEntry.name),
    {
      [acc('331')]: '50000000.00',
      [acc('635-05')]: '800000.00',
      [acc('64227')]: '4233333.00',
      [acc('1121-02')]: '-50800000.00',
      [acc('33311')]: '-2822222.00',
      [acc('3334')]: '-1411111.00',
    },
    'the payable at book, the loss, the borne tax, the bank and the two taxes'
  );
  t.equal(await outstanding(docs.beta), '0.00', 'the invoice settled');
});

test('Delta (USD, price includes the taxes): the base at the payment’s rate', async (t) => {
  docs.delta = await bill(DELTA, '2026-08-06', '1000', '25000');
  const pay = await write('create_draft_payment', {
    invoiceType: 'PurchaseInvoice',
    invoice: docs.delta,
    amount: '1000.00',
    exchangeRate: '25400',
    date: '2026-08-26',
    cashAccount: acc('1121-02'),
    paymentMethod: 'Cash',
  });
  t.deepEqual(
    [pay.fct.base, pay.fct.vat, pay.fct.cit, pay.fct.paid],
    ['25400000.00', '1270000.00', '1270000.00', '22860000.00'],
    'base 25,400,000; paid 22,860,000'
  );
  t.equal(
    pay.journalEntry.userRemark,
    `Thanh toán ${
      docs.delta
    } cho ${DELTA}: 1.000,00 USD theo tỷ giá 25.400, 25.400.000 trừ thuế nhà thầu khấu trừ (GTGT 1.270.000, TNDN 1.270.000), thực trả 22.860.000. Theo tỷ giá trên hóa đơn 25.000 thì số này là 25.000.000, nên chênh lệch 400.000 là lỗ tỷ giá, ghi vào ${acc(
      '635-05'
    )} (bản xem trước).`,
    'Delta: the remark explains the exchange line (Product/UX PRODUCTUX-2 S3-1)'
  );
  await post([{ schemaName: 'JournalEntry', name: pay.journalEntry.name }]);
  t.deepEqual(
    await rowsOf('JournalEntry', pay.journalEntry.name),
    {
      [acc('331')]: '25000000.00',
      [acc('635-05')]: '400000.00',
      [acc('1121-02')]: '-22860000.00',
      [acc('33311')]: '-1270000.00',
      [acc('3334')]: '-1270000.00',
    },
    'balanced at the rate, the payable at book'
  );
});

test('when the tax isn’t drafted: the payment alone, and why', async (t) => {
  docs.gamma = await bill(GAMMA, '2026-08-07', '10000000');
  const g = await write('create_draft_payment', {
    invoiceType: 'PurchaseInvoice',
    invoice: docs.gamma,
    amount: '10000000',
    date: '2026-08-21',
    cashAccount: acc('1121-02'),
    paymentMethod: 'Cash',
  });
  t.ok(g.payment?.name, 'a Payment drafted');
  t.deepEqual(
    [g.fct.drafted, g.fct.reason, g.fct.missing, g.fct.message],
    [
      false,
      'FCT_DEFAULTS_MISSING',
      ['citLine'],
      `Drafted the payment without foreign contractor tax: ${GAMMA} has no CIT rate set. Ask your accountant for it and set it on the party, then discard this draft and draft the payment again.`,
    ],
    'Gamma: no CIT line'
  );

  docs.beta2 = await bill(BETA, '2026-08-08', '100', '25000');
  const usd = await write('create_draft_payment', {
    invoiceType: 'PurchaseInvoice',
    invoice: docs.beta2,
    amount: '100.00',
    exchangeRate: '25400',
    date: '2026-08-22',
    cashAccount: acc('1122-03'),
    paymentMethod: 'Cash',
  });
  t.deepEqual(
    [usd.fct.drafted, usd.fct.reason, usd.fct.message],
    [
      false,
      'FCT_FOREIGN_CASH_ACCOUNT',
      `Drafted the payment without foreign contractor tax: it's paid from ${acc(
        '1122-03'
      )}, a foreign-currency account (USD), and Pacioli can't yet take the tax out of a payment in a foreign currency. To withhold it, discard this draft and pay from a VND account, or ask your accountant how to record the tax on this payment.`,
    ],
    'from a USD account: the settlement alone'
  );
  const lines = (await fyo.db.getAllRaw('JournalEntryAccount', {
    fields: ['account'],
    filters: { parent: usd.journalEntry.name },
  })) as Any[];
  t.notOk(
    lines.some((l) => [acc('33311'), acc('3334')].includes(l.account)),
    'no tax line on it'
  );

  await write('set_party_foreign_contractor', {
    party: BETA,
    borneTaxAccount: null,
  });
  const noAccount = await write('create_draft_payment', {
    invoiceType: 'PurchaseInvoice',
    invoice: docs.beta2,
    amount: '100.00',
    exchangeRate: '25400',
    date: '2026-08-22',
    cashAccount: acc('1121-02'),
    paymentMethod: 'Cash',
  });
  t.deepEqual(
    [noAccount.fct.reason, noAccount.fct.missing],
    ['FCT_DEFAULTS_MISSING', ['borneTaxAccount']],
    'price excludes the taxes, no borne-tax account: not drafted'
  );
  await write('set_party_foreign_contractor', {
    party: BETA,
    borneTaxAccount: acc('64227'),
  });

  const early = await fctPlanFor(fyo, {
    party: ALPHA,
    date: '2025-06-15',
    settled: parseUnits('1000000')!,
    pays: { bill: docs.alpha ?? '', amount: parseUnits('1000000')! },
    cashAccount: acc('1121-02'),
    cashCurrency: null,
  });
  const fmt = (iso: string) =>
    DateTime.fromISO(iso).toFormat(
      (fyo.singles.SystemSettings?.dateFormat as string) || 'yyyy-MM-dd'
    );
  t.deepEqual(
    [early?.drafted, (early as Any)?.reason, (early as Any)?.message],
    [
      false,
      'FCT_RATE_NOT_IN_FORCE',
      `Drafted the payment without foreign contractor tax: it's dated ${fmt(
        '2025-06-15'
      )}, and Pacioli has the rates from ${fmt(
        '2025-07-01'
      )} only. Ask your accountant for the tax under the rules on that date before this is approved.`,
    ],
    'before the rates: the way out, dates in the app’s format'
  );

  docs.local = await bill(LOCAL, '2026-08-09', '5000000');
  const local = await write('create_draft_payment', {
    invoiceType: 'PurchaseInvoice',
    invoice: docs.local,
    amount: '5000000',
    date: '2026-08-23',
    cashAccount: acc('1121-02'),
    paymentMethod: 'Cash',
  });
  t.ok(
    local.payment?.name,
    'a supplier that isn’t a foreign contractor: a Payment'
  );
  t.notOk('fct' in local, 'and no fct in the answer');
});

test('get_fct_return 2026-08 with no contractors named: the stored defaults; it ties', async (t) => {
  const r = await read('get_fct_return', { period: '2026-08' });
  const by = Object.fromEntries(r.contractors.map((c: Any) => [c.party, c]));
  t.deepEqual(
    Object.keys(by).sort(),
    [ALPHA, BETA, DELTA].sort(),
    'the three decided'
  );
  t.deepEqual(
    r.undecided.map((u: Any) => [u.party, u.missing, u.defaultsFrom]),
    [[GAMMA, ['citLine'], 'party']],
    'Gamma undecided, from its defaults'
  );
  t.equal(r.vatCut, FCT_VAT_CUT_NOTE, 'the 2026 VAT cut is not settled');
  t.notOk(
    'vatCut' in (await read('get_fct_return', { period: '2027-01' })),
    'said for periods in 2026 only'
  );
  t.deepEqual(
    [
      by[ALPHA].defaultsFrom,
      by[ALPHA].columns['7'],
      by[ALPHA].columns['9'],
      by[ALPHA].columns['13'],
    ],
    ['party', '100000000.00', '5000000.00', '5000000.00'],
    'Alpha'
  );
  t.equal(by[ALPHA].defaultsNote, 'Set on the party.', 'its note');
  t.equal(r.undecided[0].defaultsNote, 'Set on the party.', 'Gamma’s note');
  t.deepEqual(
    [
      by[BETA].columns['5'],
      by[BETA].columns['7'],
      by[BETA].columns['9'],
      by[BETA].columns['12'],
      by[BETA].columns['13'],
    ],
    ['50800000.00', '56444444.00', '2822222.00', '1411111.00', '1411111.00'],
    'Beta, as drafted'
  );
  t.deepEqual(
    [
      by[DELTA].columns['7'],
      by[DELTA].columns['9'],
      by[DELTA].columns['13'],
      by[DELTA].ledger.ties,
    ],
    ['25400000.00', '1270000.00', '1270000.00', true],
    'Delta: the base at the payment’s rate (book 25,000,000 + the loss 400,000); ties'
  );
  t.ok(
    [ALPHA, BETA, DELTA].every((p) => by[p].ledger.ties),
    'each ties to 3331 and 3334'
  );
  t.notOk(
    r.issues.some((i: Any) => i.code === 'LEDGER_DIFFERS'),
    'no LEDGER_DIFFERS'
  );

  // Verifier v1 S3-1: one account for exchange gains and losses.
  const settings = await fyo.doc.getDoc('AccountingSettings');
  await settings.setAndSync('exchangeGainAccount', acc('635-05'));
  t.equal(
    fyo.singles.AccountingSettings?.exchangeGainAccount,
    acc('635-05'),
    'the settings record holds one account for both'
  );
  const one = await read('get_fct_return', { period: '2026-08' });
  const delta = one.contractors.find((c: Any) => c.party === DELTA);
  t.deepEqual(
    [delta.columns['7'], delta.ledger.ties],
    ['25400000.00', true],
    'one exchange account: the loss added back once, not twice'
  );
  await settings.setAndSync('exchangeGainAccount', acc('515-05'));
});

test('get_fct_return: a value in the call wins over the stored one', async (t) => {
  const r = await read('get_fct_return', {
    period: '2026-08',
    contractors: [{ party: ALPHA, citLine: 'royalties' }],
  });
  const alpha = r.contractors.find((c: Any) => c.party === ALPHA);
  t.deepEqual(
    [alpha.defaultsFrom, alpha.citLine, alpha.columns['11'], alpha.vatGroup],
    ['both', 'royalties', 10, 'services'],
    'Alpha: CIT line from the call, the rest from the party'
  );
  t.equal(
    alpha.defaultsNote,
    'Set on the party; CIT rate as given in this request.',
    'the note names the field the request gave'
  );
  t.ok(
    r.issues.some((i: Any) => i.code === 'LEDGER_DIFFERS'),
    'withheld at 5%, asked at 10%: the ledger differs'
  );
  t.equal(
    r.contractors.length,
    3,
    'the parties not named still come from their defaults'
  );
});

closeTestFyo(fyo, __filename);
