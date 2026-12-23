/**
 * Issue 317 (finance-architect): a Vietnamese company's foreign contractor
 * pays back a debit note. It gives back what it received, 90,000,000 of
 * 100,000,000: the rest may be the tax withheld and paid to the State, so
 * the agent and the approver are told not to ask for it or write it off.
 * Synthetic (rule 9).
 */
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { closeTestFyo } from 'tests/helpers';
import { VN_CHART } from 'tests/vietnam';
import { Any, codes, je, pay, refundRig } from './refunds317';

const rig = refundRig();
const { fyo, run, ask, detail, post, view } = rig;
const code = new Map<string, string>();
const acc = (c: string) => code.get(c)!;
const ALPHA = 'Alpha Consulting Pte (synthetic)';

test('a foreign contractor’s debit note, got back in part', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = 'test-approver-token-refunds-0123456789';
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  await setupInstance(
    ':memory:',
    await resolveSetupWizardOptions(fyo, {
      country: 'Vietnam',
      companyName: 'Công ty TNHH Hoàn Tiền Thử',
      currency: 'VND',
      chartOfAccounts: VN_CHART,
      fiscalYearStart: '2026-01-01',
    }),
    fyo
  );
  for (const r of (await fyo.db.getAllRaw('Account', {
    fields: ['name', 'accountNumber'],
  })) as Any[])
    if (r.accountNumber) code.set(r.accountNumber, r.name);
  await run('update_accounting_settings', { enablePartialPayment: true });
  await run('create_party', { name: ALPHA, role: 'Supplier' });
  await run('set_party_foreign_contractor', {
    party: ALPHA,
    foreignContractor: true,
    vatGroup: 'services',
    citLine: 'services',
    priceIncludesTax: true,
  });
  await run('create_item', {
    name: 'Contract work',
    for: 'Purchases',
    itemType: 'Service',
    incomeAccount: acc('5113'),
    expenseAccount: acc('6422'),
    tax: null,
  });

  const bill = await run('create_draft_purchase_invoice', {
    party: ALPHA,
    date: '2026-06-01',
    payableAccount: acc('331'),
    items: [
      { item: 'Contract work', quantity: 1, rate: '100000000', tax: null },
    ],
  });
  const ref = { schemaName: 'PurchaseInvoice', name: bill.name as string };
  await post(ref);
  const cash = { cashAccount: acc('1111'), paymentMethod: 'Cash' };
  const paid = await run('create_draft_payment', {
    invoiceType: ref.schemaName,
    invoice: ref.name,
    amount: '100000000',
    date: '2026-06-02',
    ...cash,
  });
  t.ok(paid.fct?.drafted, 'the bill is paid with its tax withheld');
  await post(je(paid.journalEntry));
  const n = await rig.draftReturn(ref);
  await post(n);

  const d = await run('create_draft_payment', {
    invoiceType: n.schemaName,
    invoice: n.name,
    amount: '90000000',
    date: '2026-06-12',
    ...cash,
  });
  t.ok(d.payment, 'the money back is a payment, no withholding voucher');
  t.notOk(d.fct?.drafted, 'and withholds nothing');
  t.ok(codes(d).includes('REST_MAY_BE_WITHHELD_TAX'), codes(d).join(', '));
  const page = await detail(await ask(pay(d)));
  t.equal(
    page.refundChecks[0].restMayBeTax,
    '10000000.00',
    'the approver: what is left'
  );
  t.equal(page.refundChecks[0].toCheck, false, 'a fact, not a warning');
  await post(pay(d));
  t.equal((await view(n)).status, 'RefundDue', 'the rest stays on the note');
});

closeTestFyo(fyo, __filename);
