/** Issue128 piece4: synthetic USD books, document-specific VND FCT. */
import test from 'tape';
import { createSubAccount } from 'models/baseModels/Account/accountCode';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { decideBatch } from '../batches';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { accountName, setupVnTestFyo } from './vnFixture';
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026, currency: 'USD' });
const TOKEN = 'sample-usd-fct-128-approver-token';
const PARTY = 'Sample contractor128';
const contractor = {
  party: PARTY,
  vatGroup: 'services',
  citLine: 'services',
  priceIncludesTax: true,
  treatyCitReliefPercent: 0,
};
let seq = 0;
const read = async (name: string, args: Record<string, unknown>) =>
  (await invokeAgentTool(fyo, name, args)).result as Any;
const write = (name: string, args: Record<string, unknown>) =>
  read(name, {
    idempotencyKey: `fct128-${++seq}`,
    agentId: 'sample-agent',
    reason: 'Synthetic FCT preview',
    ...args,
  });
async function post(names: string[], schemaName = 'JournalEntry') {
  const r = await write('request_batch_approval', {
    documents: names.map((name) => ({ schemaName, name })),
  });
  await decideBatch(
    fyo,
    r.batch.id,
    {
      decision: 'approve',
      approverId: 'sample-owner',
      approverKind: 'human',
      reason: 'Synthetic reviewed vouchers',
    },
    TOKEN
  );
  return write('submit_batch', { batchId: r.batch.id });
}
async function payment(date: string) {
  const r = await write('create_draft_journal_entry', {
    date,
    lines: [
      { account: '331', party: PARTY, debit: '1000' },
      { account: '1121-02', credit: '900' },
      { account: '33311', credit: '50' },
      { account: '3334', credit: '50' },
    ],
  });
  return r.name as string;
}
async function missing(args: Record<string, unknown>) {
  try {
    await read('get_fct_return', args);
  } catch (e) {
    if (e instanceof AgentToolError) return e;
    throw e;
  }
  throw new Error('Expected complete missing-rate refusal');
}
const names: string[] = [];
const missingDocs: string[] = [];
let invoiceToPay = '';
test('USD FCT setup: two approved settlements with distinct document rates', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  await write('create_party', { name: PARTY, role: 'Supplier' });
  names.push(await payment('2026-08-10'), await payment('2026-08-20'));
  t.equal((await post(names)).posted, 2);
  await write('set_vnd_rates', {
    rates: names.map((referenceName, i) => ({
      referenceType: 'JournalEntry',
      referenceName,
      rate: i ? '26000' : '25000',
      source: `Sample bank quote ${i + 1}`,
    })),
  });
});
test('USD FCT form reads each settlement in VND and keeps its ledger comparison in USD', async (t) => {
  const r = await read('get_fct_return', {
    period: '2026-08',
    contractors: [contractor],
  });
  t.equal(r.currency, 'VND');
  t.equal(r.contractors[0].columns['5'], '45900000.00');
  t.equal(r.contractors[0].columns['7'], '51000000.00');
  t.equal(r.contractors[0].columns['9'], '2550000.00');
  t.equal(r.contractors[0].columns['13'], '2550000.00');
  t.equal(r.contractors[0].ledger.currency, 'USD');
  t.equal(r.contractors[0].ledger.vat, '100.00');
  t.equal(r.contractors[0].ledger.expectedVat, '100.00');
  t.equal(r.ledger.ties, true);
  t.deepEqual(
    r.vndFrom.documents.map((d: Any) => [d.referenceName, d.rate]),
    [
      [names[0], '25000'],
      [names[1], '26000'],
    ]
  );
});
test('USD FCT collects every missing settlement rate before giving any form', async (t) => {
  const refs = [await payment('2026-09-10'), await payment('2026-09-20')];
  await post(refs);
  missingDocs.push(...refs);
  const e = await missing({ period: '2026-09', contractors: [contractor] });
  t.equal(e.code, 'VALIDATION_ERROR');
  t.equal(e.details?.reason, 'VND_RATE_MISSING');
  t.deepEqual(
    (e.details?.documents as Any[]).map((d) => d.referenceName),
    refs
  );
});
test('USD FCT changed rates name history and do not change posted USD credits', async (t) => {
  await write('set_vnd_rates', {
    rates: [
      {
        referenceType: 'JournalEntry',
        referenceName: names[0],
        rate: '24000',
        source: 'Sample corrected bank quote',
      },
    ],
  });
  const r = await read('get_fct_return', {
    period: '2026-08',
    contractors: [contractor],
  });
  t.equal(r.contractors[0].columns['9'], '2500000.00');
  t.equal(r.contractors[0].ledger.vat, '100.00');
  t.equal(r.vndFrom.documents[0].history.length, 2);
  t.ok(
    r.issues.some(
      (i: Any) =>
        i.code === 'VND_RATE_CHANGED' &&
        i.message.includes('25000') &&
        i.message.includes('24000')
    )
  );
});
test('USD VAT takes optional contractor input in VND and compares the books in USD', async (t) => {
  const r = await read('get_vat_return', {
    period: '2026-08',
    fctContractors: [contractor],
  });
  const indicators = Object.fromEntries(
    r.indicators.map((i: Any) => [i.id, i.value])
  );
  t.equal(
    indicators['21'],
    false,
    'contractor purchases are activity even without invoices'
  );
  t.equal(indicators['23'], '50000000.00');
  t.equal(indicators['24'], '2500000.00');
  t.equal(r.ledger.currency, 'USD');
  t.notOk(
    r.notFilled.some((n: Any) => n.ids.join(',') === '23,24'),
    'no false omission after contractor figures are included'
  );
  t.equal(
    r.vndFrom.documents.length,
    2,
    'contractor payment sources accompany the invoice sources'
  );
  const warning = r.issues.find((i: Any) => i.code === 'FCT_VAT_NOT_ON_1331');
  t.equal(warning.inReturn, '2500000.00');
  t.equal(warning.on1331, '0.00');
  t.deepEqual(
    [r.ledger.ties, r.ledger.inputVat.ledger, r.ledger.inputVat.declared24],
    [false, '0.00', '100.00'],
    'issue 111: the tie names the same gap, as on VND books (it said it ties)'
  );
  t.ok(r.issues.some((i: Any) => i.code === 'LEDGER_DIFFERS'));
});
test('USD VAT gathers both invoice sides and all contractor months in one rate refusal', async (t) => {
  await write('create_party', {
    name: 'Sample FCT invoice buyer',
    role: 'Customer',
  });
  await write('create_item', {
    name: 'Sample FCT service',
    tax: null,
    for: 'Both',
    itemType: 'Service',
    incomeAccount: accountName('5113-05'),
    expenseAccount: accountName('64227'),
  });
  const sale = await write('create_draft_sales_invoice', {
    party: 'Sample FCT invoice buyer',
    date: '2026-07-10',
    items: [
      {
        item: 'Sample FCT service',
        quantity: 1,
        rate: '100',
        tax: 'VAT-10-OUT',
      },
    ],
  });
  const purchase = await write('create_draft_purchase_invoice', {
    party: PARTY,
    date: '2026-07-11',
    items: [
      { item: 'Sample FCT service', quantity: 1, rate: '50', tax: 'VAT-10-IN' },
    ],
  });
  await post([sale.name], 'SalesInvoice');
  await post([purchase.name], 'PurchaseInvoice');
  invoiceToPay = purchase.name;
  let e: AgentToolError | undefined;
  try {
    await read('get_vat_return', {
      period: '2026-Q3',
      fctContractors: [contractor],
    });
  } catch (err) {
    if (err instanceof AgentToolError) e = err;
    else throw err;
  }
  t.equal(e?.details?.reason, 'VND_RATE_MISSING');
  t.deepEqual(
    (e?.details?.documents as Any[]).map((d) => d.referenceName).sort(),
    [sale.name, purchase.name, ...missingDocs].sort(),
    'one correction covers sales, purchases and both contractor payments'
  );
});
test('USD FCT uses a VND bank line as entered without requiring a separate rate record', async (t) => {
  const bank = await createSubAccount(fyo, {
    parent: '1121',
    code: '1121-128',
    name: 'Sample VND contractor bank',
    currency: 'VND',
  });
  const r = await write('create_draft_journal_entry', {
    date: '2026-10-10',
    lines: [
      { account: '331', party: PARTY, debit: '1000' },
      {
        account: bank.name,
        foreignCredit: '22500000',
        exchangeRate: '0.00004',
      },
      { account: '33311', credit: '50' },
      { account: '3334', credit: '50' },
    ],
  });
  await post([r.name]);
  const out = await read('get_fct_return', {
    period: '2026-10',
    contractors: [contractor],
  });
  t.equal(out.contractors[0].columns['5'], '22500000.00');
  t.equal(out.contractors[0].columns['7'], '25000000.00');
  t.equal(out.vndFrom.documents[0].basis, 'lineRate');
  t.equal(out.ledger.ties, true);
});
test('USD FCT preserves two contractors sharing the same payable account', async (t) => {
  const second = 'Sample second contractor128';
  await write('create_party', { name: second, role: 'Supplier' });
  const r = await write('create_draft_journal_entry', {
    date: '2026-11-10',
    lines: [
      { account: '331', party: PARTY, debit: '1000' },
      { account: '331', party: second, debit: '2000' },
      { account: '1121-02', credit: '2700' },
      { account: '33311', credit: '150' },
      { account: '3334', credit: '150' },
    ],
  });
  await post([r.name]);
  await write('set_vnd_rates', {
    rates: [
      {
        referenceType: 'JournalEntry',
        referenceName: r.name,
        rate: '25000',
        source: 'Sample shared payment quote',
      },
    ],
  });
  const out = await read('get_fct_return', {
    period: '2026-11',
    contractors: [contractor, { ...contractor, party: second }],
  });
  const by = Object.fromEntries(out.contractors.map((c: Any) => [c.party, c]));
  t.deepEqual(
    [by[PARTY].columns['7'], by[second].columns['7']],
    ['25000000.00', '50000000.00']
  );
  t.deepEqual(
    [by[PARTY].ledger.vat, by[second].ledger.vat],
    ['50.00', '100.00']
  );
  t.equal(out.ledger.ties, true);
  t.equal(out.ledger.sharedEntries.length, 1);
});
test('USD FCT settlement base follows payment and taxes, without double counting historical-book exchange loss', async (t) => {
  const fx = String(fyo.singles.AccountingSettings?.exchangeLossAccount);
  const r = await write('create_draft_journal_entry', {
    date: '2026-12-10',
    lines: [
      { account: '331', party: PARTY, debit: '1000' },
      { account: fx, debit: '40' },
      { account: '1121-02', credit: '936' },
      { account: '33311', credit: '52' },
      { account: '3334', credit: '52' },
    ],
  });
  await post([r.name]);
  await write('set_vnd_rates', {
    rates: [
      {
        referenceType: 'JournalEntry',
        referenceName: r.name,
        rate: '25000',
        source: 'Sample payment-date quote',
      },
    ],
  });
  const out = await read('get_fct_return', {
    period: '2026-12',
    contractors: [contractor],
  });
  t.equal(out.contractors[0].columns['7'], '26000000.00');
  t.equal(out.contractors[0].columns['9'], '1300000.00');
  t.equal(out.contractors[0].ledger.vat, '52.00');
  t.equal(out.ledger.ties, true);
  t.equal(out.vndFrom.documents[0].exchange[fx], '1000000');
});
test('USD FCT also reads a normal Payment at its own recorded rate', async (t) => {
  const r = await write('create_draft_payment', {
    invoiceType: 'PurchaseInvoice',
    invoice: invoiceToPay,
    amount: '55',
    date: '2026-10-20',
    cashAccount: accountName('1121-02'),
    paymentMethod: 'Bank',
    referenceId: 'SAMPLE-PAY128',
    clearanceDate: '2026-10-20',
  });
  const name = r.payment?.name ?? r.name;
  await post([name], 'Payment');
  await write('set_vnd_rates', {
    rates: [
      {
        referenceType: 'Payment',
        referenceName: name,
        rate: '26000',
        source: 'Sample bank payment quote',
      },
    ],
  });
  const out = await read('get_fct_return', {
    period: '2026-10',
    contractors: [contractor],
  });
  const row = out.contractors[0].payments.find((d: Any) => d.name === name);
  t.equal(row.paid, '1430000.00');
  t.equal(
    out.vndFrom.documents.find((d: Any) => d.referenceName === name)
      .referenceType,
    'Payment'
  );
  t.equal(out.contractors[0].ledger.vat, '50.00');
  t.equal(out.contractors[0].ledger.expectedVat, '52.75');
  t.equal(
    out.ledger.ties,
    false,
    'a plain payment without withholding is a difference, never guessed as posted tax'
  );
});
test('USD FCT net price and treaty relief keep VND tax and USD differences separate', async (t) => {
  const second = 'Sample second contractor128';
  const out = await read('get_fct_return', {
    period: '2026-11',
    contractors: [
      contractor,
      {
        ...contractor,
        party: second,
        priceIncludesTax: false,
        treatyCitReliefPercent: 50,
      },
    ],
  });
  const row = out.contractors.find((c: Any) => c.party === second);
  t.equal(row.columns['7'], '50000000.00');
  t.equal(row.columns['13'], '1250000.00');
  t.equal(row.ledger.cit, '100.00');
  t.equal(row.ledger.expectedCit, '50.00');
  t.equal(
    row.ledger.ties,
    false,
    'relief does not rewrite what was already withheld'
  );
});

test('USD VAT also excludes the withholding of contractors supplied by stored defaults', async (t) => {
  const second = 'Sample second contractor128';
  await write('set_party_foreign_contractor', {
    ...contractor,
    party: second,
    foreignContractor: true,
  });
  const r = await write('create_draft_journal_entry', {
    date: '2026-11-30',
    lines: [
      { account: '331', party: second, debit: '1000' },
      { account: '1121-02', credit: '900' },
      { account: '33311', credit: '50' },
      { account: '3334', credit: '50' },
    ],
  });
  await post([r.name]);
  await write('set_vnd_rates', {
    rates: [
      {
        referenceType: 'JournalEntry',
        referenceName: r.name,
        rate: '25000',
        source: 'Sample stored-contractor payment quote',
      },
    ],
  });
  const out = await read('get_vat_return', {
    period: '2026-11',
    fctContractors: [contractor],
  });
  t.equal(out.indicators.find((i: Any) => i.id === '24').value, '5000000.00');
  t.equal(
    out.ledger.outputVat.ledger,
    '0.00',
    'stored-default contractor withholding stays out of sales VAT'
  );
  t.equal(out.ledger.outputVat.difference, '0.00');
});

test('USD FCT reconciles the rounded monthly form tax, not separately rounded document taxes', async (t) => {
  const refs: string[] = [];
  for (const date of ['2026-07-20', '2026-07-21']) {
    const r = await write('create_draft_journal_entry', {
      date,
      lines: [
        { account: '331', party: PARTY, debit: '10' },
        { account: '1121-02', credit: '9' },
        { account: '33311', credit: '0.50' },
        { account: '3334', credit: '0.50' },
      ],
    });
    refs.push(r.name);
  }
  await post(refs);
  await write('set_vnd_rates', {
    rates: refs.map((referenceName) => ({
      referenceType: 'JournalEntry',
      referenceName,
      rate: '1',
      source: 'Synthetic unit-rate rounding boundary',
    })),
  });
  const out = await read('get_fct_return', {
    period: '2026-07',
    contractors: [contractor],
  });
  const c = out.contractors.find((c: Any) => c.party === PARTY);
  t.equal(c.columns['9'], '1.00', 'the monthly whole-VND form amount');
  t.equal(c.ledger.vat, '1.00');
  t.equal(
    c.ledger.expectedVat,
    '1.00',
    'allocation reconciles exactly the form amount before conversion'
  );
  t.equal(c.ledger.ties, true);
});

test('issue 109: one payment on USD books: its own tax, to the rounding of a cent, beside one with none', async (t) => {
  // 5% of 9.95 is 0.4975: the books hold 0.50, at a rate that isn't round.
  const own = await write('create_draft_journal_entry', {
    date: '2026-07-27',
    lines: [
      { account: '331', party: PARTY, debit: '9.95' },
      { account: '1121-02', credit: '8.95' },
      { account: '33311', credit: '0.50' },
      { account: '3334', credit: '0.50' },
    ],
  });
  const bare = await write('create_draft_journal_entry', {
    date: '2026-07-28',
    lines: [
      { account: '331', party: PARTY, debit: '9' },
      { account: '1121-02', credit: '9' },
    ],
  });
  await post([own.name, bare.name]);
  await write('set_vnd_rates', {
    rates: [own.name, bare.name].map((referenceName) => ({
      referenceType: 'JournalEntry',
      referenceName,
      rate: '25417',
      source: 'Synthetic odd rate',
    })),
  });
  const one = (name: string) =>
    read('get_fct_return', {
      period: '2026-07',
      contractors: [contractor],
      payment: { schemaName: 'JournalEntry', name },
    });
  const r = await one(own.name);
  t.deepEqual(r.unlinked, [], 'a cent over isn’t another payment’s tax');
  const c = r.contractors[0];
  t.equal(Number(c.columns['9']), Math.round(Number(c.columns['7']) * 0.05));
  t.deepEqual(
    c.withholdings.map((d: Any) => d.name),
    [own.name]
  );
  t.equal((await one(bare.name)).unlinked[0].reason, 'TAX_NOT_RECORDED');
});

test('USD VAT contractor deduction excludes an unnamed supplier document on1331', async (t) => {
  const party = 'Sample unnamed USD supplier128';
  await write('create_party', { name: party, role: 'Supplier' });
  const r = await write('create_draft_journal_entry', {
    date: '2026-08-30',
    lines: [
      { account: '331', party, debit: '1000' },
      { account: '1331', debit: '100' },
      { account: '1121-02', credit: '1100' },
    ],
  });
  await post([r.name]);
  await write('set_vnd_rates', {
    rates: [
      {
        referenceType: 'JournalEntry',
        referenceName: r.name,
        rate: '25000',
        source: 'Sample unrelated supplier quote',
      },
    ],
  });
  const out = await read('get_vat_return', {
    period: '2026-08',
    fctContractors: [contractor],
  });
  const warning = out.issues.find((i: Any) => i.code === 'FCT_VAT_NOT_ON_1331');
  t.ok(
    warning,
    'unrelated input VAT cannot hide the missing contractor deduction'
  );
  t.equal(
    warning?.on1331,
    '0.00',
    'only named/stored contractors contribute to FCT input'
  );
});

test('task fc1: the owner’s saved contractors give the argument’s VND figures on USD books', async (t) => {
  const asked = await read('get_vat_return', {
    period: '2026-11',
    fctContractors: [{ party: PARTY }],
  });
  const none = await read('get_vat_return', { period: '2026-11' });
  t.ok(
    none.notFilled.some((n: Any) => n.ids.join(',') === '23,24'),
    'nothing saved: the omission'
  );
  // Saved as the owner's route saves it (agent-tools/fctChoices.ts).
  await fyo.doc
    .getNewDoc('FctReturnChoice', {
      choice: 'fctContractors',
      year: '2026',
      value: JSON.stringify([PARTY]),
      approverId: 'sample-owner',
      reason: 'Synthetic saved list',
    })
    .sync();
  const saved = await read('get_vat_return', { period: '2026-11' });
  const { choices: a, ...fromCall } = asked;
  const { choices: b, ...fromSaved } = saved;
  t.deepEqual(fromSaved, fromCall, 'the same VND form and USD ledger');
  t.deepEqual(
    [a.fctContractors.from, b.fctContractors.from],
    ['argument', 'saved']
  );
  t.notOk(
    saved.notFilled.some((n: Any) => n.ids.join(',') === '23,24'),
    'the omission gone'
  );
});

test('task w1215b (fc1 FU 7): a CIT payment saved by the owner on USD books is read as saved, through the save’s own check', async (t) => {
  // The contractor's CIT paid to the state: 3334 debited against the bank.
  const r = await write('create_draft_journal_entry', {
    date: '2026-12-05',
    lines: [
      { account: '3334', debit: '50' },
      { account: '1121-02', credit: '50' },
    ],
  });
  t.equal((await post([r.name])).posted, 1, 'posted');
  await write('set_vnd_rates', {
    rates: [
      {
        referenceType: 'JournalEntry',
        referenceName: r.name,
        rate: '25000',
        source: 'Sample bank quote w1215b',
      },
    ],
  });
  // Saved as the owner's route saves it, its names checked against the
  // books' candidates (agent-tools/fctChoices.ts).
  const { setFctChoices } = await import('../fctChoices');
  const saved = await setFctChoices(fyo, {
    year: '2026',
    fctPayments: [r.name],
    approverId: 'sample-owner',
    approverKind: 'human',
    reason: 'Synthetic saved payment',
  });
  t.deepEqual(
    [saved.changed, saved.saved.fctPayments],
    [true, [r.name]],
    'the save takes it: it is one of the books’ candidates'
  );
  // Earlier tests leave documents of the year without a rate: give each
  // the CIT read names one (synthetic), so the read answers.
  try {
    await read('get_cit_quarters', { year: 2026 });
  } catch (e) {
    if (!(e instanceof AgentToolError)) throw e;
    const missing = [...new Set(String(e.message).match(/JV-\d+/g) ?? [])];
    t.ok(missing.length, `rates first for ${missing.join(', ')}`);
    await write('set_vnd_rates', {
      rates: missing.map((referenceName) => ({
        referenceType: 'JournalEntry',
        referenceName,
        rate: '25000',
        source: 'Sample bank quote w1215b',
      })),
    });
  }
  const q = await read('get_cit_quarters', { year: 2026 });
  t.deepEqual(
    [q.choices.fctPayments.from, q.choices.fctPayments.value],
    ['saved', [r.name]],
    'read as the owner’s saved list'
  );
  t.ok(
    q.ledger.fct.payments.some((p: Any) => p.name === r.name) &&
      q.ledger.fct.candidates.some(
        (c: Any) => c.name === r.name && c.named === true
      ),
    'a payment of the contractor’s CIT, named, not the company’s own'
  );
  t.notOk(
    q.ledger.payments.some((p: Any) => p.name === r.name),
    'left out of the company’s own payments'
  );
  t.notOk(
    (q.choices.fctPayments.gone ?? []).length,
    'nothing gone: the save’s check and the foreign-books read agree'
  );
});

test('issue 111: on USD books the tie to 1331 expects the contractors’ VAT, until it is booked', async (t) => {
  const rate = (documents: string[]) =>
    write('set_vnd_rates', {
      rates: documents.map((referenceName) => ({
        referenceType: 'JournalEntry',
        referenceName,
        rate: '25000',
        source: 'Sample bank quote',
      })),
    });
  await rate(missingDocs);
  const tie = async () => {
    const r = await read('get_vat_return', {
      period: '2026-09',
      fctContractors: [contractor],
    });
    const v = r.ledger.inputVat;
    return [r.ledger.ties, v.ledger, v.declared24, v.difference];
  };
  t.deepEqual(await tie(), [false, '0.00', '100.00', '-100.00'], 'not booked');
  const entry = await write('create_draft_journal_entry', {
    date: '2026-09-25',
    lines: [
      { account: '1331', debit: '100' },
      { account: '331', credit: '100', party: PARTY },
      { account: '331', debit: '100', party: PARTY },
      { account: '64227', credit: '100' },
    ],
  });
  t.equal((await post([entry.name])).posted, 1);
  await rate([entry.name]);
  t.deepEqual(await tie(), [true, '100.00', '100.00', '0.00'], 'booked');
  const undecided = await read('get_vat_return', {
    period: '2026-09',
    fctContractors: [{ ...contractor, vatGroup: undefined }],
  });
  t.deepEqual(
    [
      undecided.issues.some((i: Any) => i.code === 'FCT_UNDECIDED'),
      undecided.indicators.find((i: Any) => i.id === '24').value,
      undecided.ledger.inputVat.declared24,
    ],
    [true, '0.00', '0.00'],
    'not decided yet: not in [24], so not expected on 1331'
  );
});

closeTestFyo(fyo, __filename);
