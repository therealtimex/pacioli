/**
 * #111 piece D (task vn11, lead LEAD-OK-D-rate.md): on books kept in USD, a
 * payment from a VND account at vndRate (đồng per USD, as the bank advice
 * prints it) drafts a foreign contractor's tax with the payment, as on VND
 * books: worked out on the đồng paid, the VND lines at 1 / vndRate, the tax
 * lines in USD. vndRate is kept on the entry as given and signed with it.
 * Both rates disagreeing, or neither: refused by name. A USD account is
 * drafted as before (FCT_NOT_VND_BOOKS; H-111-9).
 */
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { decideBatch } from '../batches';
import { AgentToolError } from '../errors';
import { fctGoodsNote } from '../fct/fctDraftNote';
import { serializeJournalEntry } from '../helpers';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { getAccountByCode } from 'models/baseModels/Account/accountCode';
import { postingContent } from 'models/posting/postingContent';
import { setupVnTestFyo } from './vnFixture';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const TOKEN = 'sample-fct-usd-books-111-approver-token';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026, currency: 'USD' });
const VND_PARTY = 'Sample contractor billing VND (synthetic)';
const BORNE = 'Sample contractor price excl. tax (synthetic)';
const USD_PARTY = 'Sample contractor billing USD (synthetic)';
const VND_BANK = '1121-09';
let seq = 0;
const names = new Map<string, string>();
/** The account's name, by its code. */
const acc = (code: string) => names.get(code) ?? code;
const read = async (name: string, args: Record<string, unknown>) =>
  (await invokeAgentTool(fyo, name, args)).result as Any;
const write = (name: string, args: Record<string, unknown>) =>
  read(name, {
    idempotencyKey: `fct-usd-111-${++seq}`,
    agentId: 'sample-agent',
    reason: 'Synthetic FCT on USD books',
    ...args,
  });
async function refused(name: string, args: Record<string, unknown>) {
  try {
    await write(name, args);
  } catch (e) {
    if (e instanceof AgentToolError) return e;
    throw e;
  }
  throw new Error(`${name} was not refused`);
}
async function post(documents: { schemaName: string; name: string }[]) {
  const r = await write('request_batch_approval', { documents });
  await decideBatch(
    fyo,
    r.batch.id,
    {
      decision: 'approve',
      approverId: 'sample-owner',
      approverKind: 'human',
      reason: 'Synthetic reviewed',
    },
    TOKEN
  );
  return write('submit_batch', { batchId: r.batch.id });
}
async function bill(party: string, rate: string, vndRate: string) {
  const pi = await write('create_draft_purchase_invoice', {
    party,
    date: '2026-08-04',
    payableAccount: acc('331'),
    vndRate,
    items: [{ item: 'Contract work', quantity: 1, rate, tax: null }],
  });
  await post([{ schemaName: 'PurchaseInvoice', name: pi.name }]);
  return pi.name as string;
}
const pay = (
  invoice: string,
  amount: string,
  rates: Record<string, string>,
  cash = ''
) =>
  write('create_draft_payment', {
    invoiceType: 'PurchaseInvoice',
    invoice,
    amount,
    ...rates,
    date: '2026-08-20',
    cashAccount: cash || acc(VND_BANK),
    paymentMethod: 'Cash',
  });
const AT = { vndRate: '25400' };
/** The entry as the page reads it, from the database. */
const doc_ = async (name: string) =>
  (await serializeJournalEntry(
    fyo,
    await fyo.doc.getDoc('JournalEntry', name)
  )) as Any;
const lines = (je: Any) =>
  (je.lines ?? je.accounts ?? []).map((l: Any) => [
    [...names].find(([, n]) => n === l.account)?.[0] ?? String(l.account),
    l.debit,
    l.credit,
    l.foreignDebit ?? null,
    l.foreignCredit ?? null,
  ]);

test('setup: a VND bank account and three contractors', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  await write('update_accounting_settings', { enablePartialPayment: true });
  for (const c of ['1121', '1121-02', '331', '5111', '64227', '515-05'])
    names.set(c, (await getAccountByCode(fyo, c))!.name);
  const a = await write('create_account', {
    name: 'Sample VND bank (synthetic)',
    parentAccount: acc('1121'),
    isGroup: false,
    accountNumber: VND_BANK,
    currency: 'VND',
  });
  t.equal(a.currency ?? a.account?.currency, 'VND');
  names.set(VND_BANK, a.name ?? a.account?.name);
  for (const [name, currency, includes] of [
    [VND_PARTY, 'VND', true],
    [BORNE, 'VND', false],
    [USD_PARTY, null, true],
  ] as const) {
    await write('create_party', {
      name,
      role: 'Supplier',
      ...(currency ? { currency } : {}),
    });
    await write('set_party_foreign_contractor', {
      party: name,
      foreignContractor: true,
      vatGroup: 'services',
      citLine: 'services',
      priceIncludesTax: includes,
      ...(includes ? {} : { borneTaxAccount: acc('64227') }),
    });
  }
  await write('create_item', {
    name: 'Contract work',
    for: 'Purchases',
    itemType: 'Service',
    incomeAccount: acc('5111'),
    expenseAccount: acc('64227'),
    tax: null,
  });
  t.end();
});

let voucher = '';
test('a VND invoice paid from a VND account at 25,400: the tax on the đồng paid', async (t) => {
  const inv = await bill(VND_PARTY, '100000000', '25000');
  const r = await pay(inv, '100000000', AT);
  const f = r.fct;
  t.deepEqual(
    [f.drafted, f.base, f.vat, f.cit, f.totalTax, f.paid, f.vndRate],
    [
      true,
      '100000000.00',
      '5000000.00',
      '5000000.00',
      '10000000.00',
      '90000000.00',
      '25400',
    ],
    'as on VND books, with the rate as given'
  );
  voucher = r.journalEntry.name;
  t.equal(r.vndRate, '25400');
  const je = await doc_(voucher);
  t.equal(je.vndRate, '25400', 'the entry says the rate as given');
  const l = lines(je);
  t.comment(JSON.stringify(l));
  const by = (code: string) => l.filter((x: Any) => x[0] === code);
  // 90,000,000 / 25,400 = 3,543.31; 5,000,000 / 25,400 = 196.85 each.
  t.deepEqual(by('1121-09')[0].slice(1), ['0.00', '3543.31', 0, 90000000]);
  t.deepEqual(
    by('331')[0].slice(3),
    [100000000, 0],
    'the payable in VND, the whole invoice'
  );
  t.ok(/25\.400/.test(je.userRemark), je.userRemark);
  t.deepEqual(
    by('515-05')[0].slice(1, 3),
    ['0.00', '62.99'],
    'an exchange gain: the invoice at 25,000, paid at 25,400'
  );
  await post([{ schemaName: 'JournalEntry', name: voucher }]);
  t.end();
});

test('the rate is kept on reload, and signed', async (t) => {
  const row = (await fyo.db.get('JournalEntry', voucher, ['vndRate'])) as Any;
  t.equal(row.vndRate, '25400', 'stored as typed');
  const doc = await fyo.doc.getDoc('JournalEntry', voucher);
  t.equal(postingContent(doc).vndRate, '25400', 'in what the approval signs');
  t.end();
});

test('the return reads the same đồng; its ledger check in USD ties', async (t) => {
  const r = await read('get_fct_return', {
    period: '2026-08',
    contractors: [
      {
        party: VND_PARTY,
        vatGroup: 'services',
        citLine: 'services',
        priceIncludesTax: true,
        treatyCitReliefPercent: 0,
      },
    ],
  });
  const c = r.contractors.find((x: Any) => x.party === VND_PARTY);
  t.deepEqual(
    [c.columns['5'], c.columns['7'], c.columns['9'], c.columns['13']],
    ['90000000.00', '100000000.00', '5000000.00', '5000000.00'],
    'the voucher’s đồng: paid, base, VAT, CIT'
  );
  t.equal(c.ledger.currency, 'USD');
  t.equal(r.ledger.ties, true, JSON.stringify(c.ledger));
  t.end();
});

test('a changed rate is a changed payment: the approval is stale', async (t) => {
  const inv = await bill(VND_PARTY, '20000000', '25000');
  const r = await pay(inv, '20000000', AT);
  const name = r.journalEntry.name as string;
  const req = await write('request_batch_approval', {
    documents: [{ schemaName: 'JournalEntry', name }],
  });
  await decideBatch(
    fyo,
    req.batch.id,
    {
      decision: 'approve',
      approverId: 'sample-owner',
      approverKind: 'human',
      reason: 'Synthetic reviewed',
    },
    TOKEN
  );
  const doc = await fyo.doc.getDoc('JournalEntry', name);
  await doc.setAndSync('vndRate', '25500');
  let out: Any = null;
  const e = await write('submit_batch', { batchId: req.batch.id }).then(
    (x) => ((out = x), null),
    (x) => x
  );
  t.equal(e, null);
  t.deepEqual(
    [out.posted, out.stoppedAt?.code],
    [0, 'APPROVAL_STALE'],
    'not posted: approve the new rate again'
  );
  t.end();
});

test('price excludes the taxes: grossed up, the borne tax in USD at the rate', async (t) => {
  const inv = await bill(BORNE, '45000000', '25000');
  const r = await pay(inv, '45000000', AT);
  t.deepEqual(
    [r.fct.drafted, r.fct.paid, r.fct.base],
    [true, '45000000.00', '50000000.00']
  );
  t.comment(JSON.stringify(lines(r.journalEntry)));
  t.end();
});

test('issue 276: billed and paid at 25,400: no exchange difference', async (t) => {
  const inv = await bill(VND_PARTY, '100000000', '25400');
  const r = await pay(inv, '100000000', AT);
  const l = lines(await doc_(r.journalEntry.name));
  const by = (code: string) => l.filter((x: Any) => x[0] === code);
  // 100,000,000 / 25,400 = 3,937.01 = 3,543.31 + 196.85 + 196.85.
  t.deepEqual(by('331')[0].slice(1, 3), ['3937.01', '0.00'], 'the payable');
  t.deepEqual(by('1121-09')[0].slice(1, 3), ['0.00', '3543.31'], 'the cash');
  t.equal(l.length, 4, 'and the two taxes, nothing else');
  t.end();
});

let usdBill = '';
test('a USD invoice paid from a VND account at 25,400: one entry, the tax on the đồng', async (t) => {
  const pi = await write('create_draft_purchase_invoice', {
    party: USD_PARTY,
    date: '2026-08-04',
    payableAccount: acc('331'),
    items: [{ item: 'Contract work', quantity: 1, rate: '4000', tax: null }],
  });
  await post([{ schemaName: 'PurchaseInvoice', name: pi.name }]);
  usdBill = pi.name;
  const r = await pay(pi.name, '2000', AT);
  // 2,000 × 25,400 = 50,800,000 đồng; 5% VAT and 5% CIT on them.
  t.deepEqual(
    [r.fct.drafted, r.fct.base, r.fct.vat, r.fct.cit, r.fct.paid, r.vndRate],
    [true, '50800000.00', '2540000.00', '2540000.00', '45720000.00', '25400']
  );
  t.equal(r.journalEntry.schemaName ?? 'JournalEntry', 'JournalEntry');
  const je = await doc_(r.journalEntry.name);
  const l = lines(je);
  t.comment(JSON.stringify(l));
  const by = (code: string) => l.find((x: Any) => x[0] === code);
  t.deepEqual(
    by('331').slice(1),
    ['2000.00', '0.00', null, null],
    'the payable in USD as entered'
  );
  t.deepEqual(
    by('1121-09').slice(2),
    ['1800.00', 0, 45720000],
    'the cash in đồng'
  );
  t.equal(je.vndRate, '25400');
  await post([{ schemaName: 'JournalEntry', name: r.journalEntry.name }]);
  const ret = await read('get_fct_return', {
    period: '2026-08',
    contractors: [
      {
        party: USD_PARTY,
        vatGroup: 'services',
        citLine: 'services',
        priceIncludesTax: true,
        treatyCitReliefPercent: 0,
      },
    ],
  });
  const c = ret.contractors.find((x: Any) => x.party === USD_PARTY);
  t.deepEqual(
    [c.columns['5'], c.columns['7'], c.columns['9'], c.columns['13']],
    ['45720000.00', '50800000.00', '2540000.00', '2540000.00'],
    'the return reads the same đồng'
  );
  t.equal(ret.ledger.ties, true, JSON.stringify(c.ledger));
  t.end();
});

test('refused by name: neither rate, both disagreeing, vndRate out of place', async (t) => {
  const neither = await refused('create_draft_payment', {
    invoiceType: 'PurchaseInvoice',
    invoice: usdBill,
    amount: '1',
    date: '2026-08-21',
    cashAccount: acc(VND_BANK),
    paymentMethod: 'Cash',
  });
  t.equal(
    neither.code,
    'BUSINESS_RULE_VIOLATION',
    'a USD invoice, no rate: as before'
  );
  t.ok(/give vndRate/.test(neither.message), neither.message);

  const inv = await bill(VND_PARTY, '10000000', '25000');
  const none = await refused('create_draft_payment', {
    invoiceType: 'PurchaseInvoice',
    invoice: inv,
    amount: '10000000',
    date: '2026-08-21',
    cashAccount: acc(VND_BANK),
    paymentMethod: 'Cash',
  });
  t.equal(none.code, 'VALIDATION_ERROR');
  t.ok(/^vndRate: .*give vndRate, the đồng/.test(none.message), none.message);
  // Issue 276: exchangeRate alone has too few decimals for a đồng.
  const alone = await refused('create_draft_payment', {
    invoiceType: 'PurchaseInvoice',
    invoice: inv,
    amount: '10000000',
    date: '2026-08-21',
    cashAccount: acc('1121-02'),
    paymentMethod: 'Cash',
    exchangeRate: '0.000039',
  });
  t.ok(
    /^exchangeRate: .*give vndRate.*leave exchangeRate out/.test(alone.message),
    alone.message
  );

  const both = await refused('create_draft_payment', {
    invoiceType: 'PurchaseInvoice',
    invoice: inv,
    amount: '10000000',
    date: '2026-08-21',
    cashAccount: acc(VND_BANK),
    paymentMethod: 'Cash',
    vndRate: '25400',
    exchangeRate: '0.00004',
  });
  t.equal(both.code, 'VALIDATION_ERROR');
  t.ok(/not the same rate/.test(both.message), both.message);

  const agree = await pay(inv, '10000000', {
    vndRate: '25400',
    exchangeRate: '0.000039',
  });
  t.equal(
    agree.vndRate,
    '25400',
    'both given and the same to 6 decimals: drafted'
  );

  const usdAccount = await refused('create_draft_payment', {
    invoiceType: 'PurchaseInvoice',
    invoice: usdBill,
    amount: '1',
    date: '2026-08-21',
    cashAccount: acc('1121-02'),
    paymentMethod: 'Cash',
    vndRate: '25400',
  });
  t.equal(usdAccount.code, 'VALIDATION_ERROR');
  t.ok(
    /only for a payment from a VND account/.test(usdAccount.message),
    usdAccount.message
  );
  t.end();
});

test('exchangeRate only: the return reads its line rate, to a VND rate’s 9 decimals', async (t) => {
  // Verifier v33 S3: 1 / 0.000039 = 25641.02564102564… has more decimals
  // than a VND rate (VND_RATE_PATTERN); get_fct_return threw on it. The
  // voucher as create_draft_payment made it until issue 276.
  const inv = await bill(VND_PARTY, '30000000', '25000');
  const rate = { exchangeRate: '0.000039' };
  const p = await write('create_draft_journal_entry', {
    date: '2026-08-20',
    lines: [
      {
        account: acc('331'),
        foreignDebit: '30000000',
        ...rate,
        party: VND_PARTY,
        against: { schemaName: 'PurchaseInvoice', name: inv },
      },
      { account: acc(VND_BANK), foreignCredit: '27000000', ...rate },
      { account: '33311', credit: '58.5' },
      { account: '3334', credit: '58.5' },
    ],
  });
  await post([{ schemaName: 'JournalEntry', name: p.name }]);
  const r = await read('get_fct_return', {
    period: '2026-08',
    contractors: [
      {
        party: VND_PARTY,
        vatGroup: 'services',
        citLine: 'services',
        priceIncludesTax: true,
        treatyCitReliefPercent: 0,
      },
    ],
  });
  const c = r.contractors.find((x: Any) => x.party === VND_PARTY);
  t.ok(c, 'read, not thrown');
  t.equal(c.ledger.currency, 'USD');
  t.end();
});

test('382: on dollar books too, a draft made before the owner’s answer is told apart', async (t) => {
  await write('create_item', {
    name: 'Contract goods',
    for: 'Purchases',
    itemType: 'Service',
    incomeAccount: acc('5111'),
    expenseAccount: acc('64227'),
    tax: null,
  });
  for (const [party, goods, services, rates, amount, before, now] of [
    [
      VND_PARTY,
      '75000000',
      '25000000',
      { vndRate: '25000' },
      '100000000',
      '393.70',
      '127.95',
    ],
    [USD_PARTY, '3000', '1000', {}, '4000', '400.00', '130.00'],
  ] as const) {
    const pi = await write('create_draft_purchase_invoice', {
      party,
      date: '2026-08-04',
      payableAccount: acc('331'),
      ...rates,
      items: [goods, services].map((rate, i) => ({
        item: i ? 'Contract work' : 'Contract goods',
        quantity: 1,
        rate,
        tax: null,
      })),
    });
    await post([{ schemaName: 'PurchaseInvoice', name: pi.name }]);
    const r = await pay(pi.name, amount, AT);
    const note = async () =>
      (await fctGoodsNote(
        await fyo.doc.getDoc('JournalEntry', r.drafts[0].name)
      )) as Any;
    t.equal(await note(), null, `${party}: no goods known, nothing said`);
    const doc = (await fyo.doc.getDoc('PurchaseInvoice', pi.name)) as Any;
    await fyo.doc
      .getNewDoc('FctReturnChoice', {
        choice: 'goodsPricedApart',
        year: '2026',
        value: JSON.stringify({
          party,
          bill: pi.name,
          apart: true,
          goods: [doc.items[0].name],
        }),
        approverId: 'sample-owner',
        reason: 'test',
        actionId: 'x',
      } as Any)
      .sync();
    const said = await note();
    t.deepEqual(
      [said?.kind, said?.drafted, said?.now],
      ['changed', before, now],
      `${party}: in dollars, before and now`
    );
    const again = await pay(pi.name, amount, AT);
    const right = await fctGoodsNote(
      await fyo.doc.getDoc('JournalEntry', again.drafts[0].name)
    );
    t.equal(right, null, `${party}: drafted after it, nothing`);
  }
  t.end();
});

test('unchanged: a USD invoice from a USD account drafts the payment alone', async (t) => {
  const pi = await write('create_draft_purchase_invoice', {
    party: USD_PARTY,
    date: '2026-08-04',
    payableAccount: acc('331'),
    items: [{ item: 'Contract work', quantity: 1, rate: '4000', tax: null }],
  });
  await post([{ schemaName: 'PurchaseInvoice', name: pi.name }]);
  const r = await write('create_draft_payment', {
    invoiceType: 'PurchaseInvoice',
    invoice: pi.name,
    amount: '4000',
    date: '2026-08-20',
    cashAccount: acc('1121-02'),
    paymentMethod: 'Cash',
  });
  t.deepEqual([r.fct.drafted, r.fct.reason], [false, 'FCT_NOT_VND_BOOKS']);
  t.ok(/paid from a VND account, at vndRate/.test(r.fct.message));
  t.notOk('vndRate' in r, 'no rate on it');
  t.end();
});

closeTestFyo(fyo, __filename);
