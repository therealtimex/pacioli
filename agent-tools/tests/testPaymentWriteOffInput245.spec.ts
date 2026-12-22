/**
 * Issue 245 (task dw1), commit B: a payment's write-off through
 * create_draft_payment, and the write-off account through
 * update_accounting_settings.
 *
 * - `writeoff` is part of `amount`: the invoice is settled by `amount`, the
 *   money moved is `amount − writeoff` (the answer's `amountPaid`), and the
 *   rest posts to the write-off account: Dr on money received, Cr on money
 *   paid to a supplier. As approved, as posted; cancel undoes it.
 * - Refusals by code, nothing saved: the whole amount (WRITE_OFF_WHOLE, with
 *   the journal-entry way out), no usable write-off account
 *   (WRITE_OFF_ACCOUNT_MISSING), and a payment drafted as a journal entry
 *   (WRITE_OFF_NOT_HERE: exchangeRate, vndRate, a foreign contractor).
 * - writeOffAccount: leaf, enabled, Expense or Income, company currency,
 *   never cleared, audited; changed after an approval, the payment no longer
 *   posts what was approved (APPROVAL_STALE).
 * - A payment without a write-off hashes exactly as at base 51fbfec2.
 * - A US nonprofit's gift paid 971 with 29 written off: the letter is held
 *   until the owner says what it was; the bank line of 971 reconciles.
 *
 * Companies, names and figures are made up (shared rule 9).
 */
import { createSubAccount } from 'models/baseModels/Account/accountCode';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { VN_CHART } from 'tests/vietnam';
import { decideApproval, documentHash } from '../approvals';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { setDonorSettlementPurpose } from '../tools/donors';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const TOKEN = 'test-approver-token-payment-writeoff-245';
const GIFT = 'Sample Gift (synthetic)';
const GOODS = 'Sample Goods (synthetic)';
const DONOR = 'Sample Donor (synthetic)';
const SUPPLIER = 'Sample Supplier (synthetic)';
const WRITE_OFF = 'Sample Write Off (synthetic)';
const WRITE_OFF_2 = 'Sample Write Off Two (synthetic)';

/**
 * The content hash of the plain payment below (PAY-1001) at base 51fbfec2,
 * before issue 245: a payment without a write-off hashes exactly as before.
 */
const BASE_PLAIN_HASH =
  '6366bba896167aa74173457a4390577ee5d2765d72b7ce4bd6f6fc3678b277fd';

const OPEN: ReturnType<typeof getTestFyo>[] = [];

function tools(fyo: ReturnType<typeof getTestFyo>, key: string) {
  let seq = 0;
  const read = async (name: string, input: Record<string, unknown>) =>
    (await invokeAgentTool(fyo, name, input)).result as Any;
  const tool = (name: string, input: Record<string, unknown>) =>
    read(name, {
      idempotencyKey: `dw1b-${key}-${name}-${++seq}-abcdefgh`,
      agentId: 'dw1-agent',
      reason: 'issue 245 test (synthetic)',
      ...input,
    });
  const refused = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
    } catch (err) {
      if (err instanceof AgentToolError) return err;
      throw err;
    }
    throw new Error('not refused');
  };
  const codeOf = (err: AgentToolError) =>
    ((err.details?.issues as Any[]) ?? [])[0]?.code ?? null;
  const approve = async (
    schemaName: string,
    name: string,
    action?: 'cancel'
  ) => {
    const { approval } = await tool('request_approval', {
      schemaName,
      name,
      ...(action ? { action } : {}),
    });
    await decideApproval(
      fyo,
      approval.id,
      {
        decision: 'approve',
        approverId: 'human-1',
        approverKind: 'human',
        reason: 'checked',
      },
      TOKEN
    );
    return approval as Any;
  };
  const count = async (schema: string) =>
    (await fyo.db.getAllRaw(schema, { fields: ['name'] })).length;
  /** Live ledger rows of a document: account → debit − credit. */
  const ledger = async (name: string) => {
    const rows = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
      fields: ['account', 'debit', 'credit'],
      filters: { referenceName: name, reverted: false },
    })) as Any[];
    return net(rows);
  };
  const net = (rows: Any[]) => {
    const by: Record<string, number> = {};
    for (const r of rows)
      by[r.account] =
        Math.round(
          ((by[r.account] ?? 0) + Number(r.debit) - Number(r.credit)) * 100
        ) / 100;
    return Object.fromEntries(
      Object.entries(by)
        .filter(([, v]) => v !== 0)
        .sort(([a], [b]) => (a < b ? -1 : 1))
    );
  };
  return { read, tool, refused, codeOf, approve, count, ledger, net };
}

/* ------------------------------------------------------------------ */
/* A US nonprofit                                                      */
/* ------------------------------------------------------------------ */

{
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  OPEN.push(fyo);
  const { read, tool, refused, codeOf, approve, count, ledger, net } = tools(
    fyo,
    'us'
  );
  let cash = '';
  let bank = '';
  let receivable = '';
  let payable = '';
  let expenseGroup = '';

  const leaf = async (filters: Record<string, unknown>) =>
    (
      (await fyo.db.getAllRaw('Account', {
        fields: ['name'],
        filters: { ...filters, isGroup: false },
        orderBy: 'name',
        order: 'asc',
      })) as { name: string }[]
    )[0]?.name;
  const group = async (rootType: string) =>
    (
      (await fyo.db.getAllRaw('Account', {
        fields: ['name'],
        filters: { rootType, isGroup: true },
        orderBy: 'lft',
        order: 'asc',
      })) as { name: string }[]
    )[0].name;
  const invoice = async (party: string, date: string, rate: string) => {
    const r = await tool('create_draft_sales_invoice', {
      party,
      date,
      items: [{ item: GIFT, quantity: 1, rate, tax: null }],
    });
    await approve('SalesInvoice', r.name);
    await tool('submit_document', { schemaName: 'SalesInvoice', name: r.name });
    return r.name as string;
  };
  const receipt = (
    name: string,
    date: string,
    more: Record<string, unknown> = {}
  ) =>
    tool('create_draft_payment', {
      invoiceType: 'SalesInvoice',
      invoice: name,
      date,
      amount: '1000.00',
      cashAccount: cash,
      paymentMethod: 'Cash',
      ...more,
    });

  test('US nonprofit: setup', async (t) => {
    process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
    delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
    await setupInstance(
      ':memory:',
      await resolveSetupWizardOptions(fyo, {
        country: 'United States',
        companyName: 'Sample Community Fund (synthetic)',
        bankName: 'Sample Bank',
        fiscalYearStart: '2026-01-01',
      }),
      fyo
    );
    cash = (await leaf({ accountType: 'Cash' }))!;
    bank = (await leaf({ accountType: 'Bank' }))!;
    receivable = (await leaf({ accountType: 'Receivable' }))!;
    payable = (await leaf({ accountType: 'Payable' }))!;
    expenseGroup = await group('Expense');
    await tool('create_account', {
      name: 'Donations (synthetic)',
      parentAccount: await group('Income'),
      isGroup: true,
    });
    await tool('create_account', {
      name: 'Gifts (synthetic)',
      parentAccount: 'Donations (synthetic)',
      isGroup: false,
    });
    await tool('set_account_contribution', {
      account: 'Donations (synthetic)',
      contribution: 'Cash',
    });
    for (const name of [WRITE_OFF, WRITE_OFF_2])
      await tool('create_account', {
        name,
        parentAccount: expenseGroup,
        isGroup: false,
      });
    await tool('create_party', { name: DONOR, role: 'Customer' });
    await tool('create_party', { name: SUPPLIER, role: 'Supplier' });
    await tool('create_item', {
      name: GIFT,
      for: 'Sales',
      itemType: 'Service',
      incomeAccount: 'Gifts (synthetic)',
      expenseAccount: await leaf({ rootType: 'Expense' }),
      tax: null,
    });
    await tool('create_item', {
      name: GOODS,
      for: 'Purchases',
      itemType: 'Service',
      incomeAccount: 'Gifts (synthetic)',
      expenseAccount: await leaf({ rootType: 'Expense' }),
      tax: null,
    });
    t.ok(
      cash && bank && receivable && payable,
      'cash, bank and party accounts'
    );
  });

  let plainInvoice = '';
  test('a payment without a write-off: no writeoff in the answer, the hash it had before issue 245', async (t) => {
    plainInvoice = await invoice(DONOR, '2026-03-02', '1000');
    const r = await receipt(plainInvoice, '2026-03-03');
    t.equal(r.payment.name, 'PAY-1001');
    t.notOk('writeoff' in r.payment, 'no writeoff');
    t.notOk('amountPaid' in r.payment, 'no amountPaid');
    t.equal(
      r.payment.contentHash,
      BASE_PLAIN_HASH,
      'the content hash taken at base'
    );
    const doc = await fyo.doc.getDoc('Payment', r.payment.name);
    t.ok((doc.writeoff as Any).isZero(), 'nothing written off');
  });

  test('the write-off account: refused while unusable, then set through update_accounting_settings with its audit record', async (t) => {
    const settings = await fyo.doc.getDoc('AccountingSettings');
    // A null isn't stored, and any reload brings the old account back.
    await settings.setAndSync({ writeOffAccount: null } as Any);
    await fyo.db.deleteAll('SingleValue', {
      parent: 'AccountingSettings',
      fieldname: 'writeOffAccount',
    });
    const inv = await invoice(DONOR, '2026-03-04', '1000');
    const before = await count('Payment');
    const none = await refused(() =>
      receipt(inv, '2026-03-05', { writeoff: '29.00' })
    );
    t.deepEqual(
      [none.code, none.details?.field, codeOf(none)],
      ['VALIDATION_ERROR', 'writeoff', 'WRITE_OFF_ACCOUNT_MISSING']
    );
    t.match(
      none.message,
      /there is no write-off account to post the 29\.00 to.*update_accounting_settings \{ writeOffAccount \}.*Nothing was saved/
    );
    await settings.setAndSync({ writeOffAccount: expenseGroup } as Any);
    t.equal(
      codeOf(
        await refused(() => receipt(inv, '2026-03-05', { writeoff: '29.00' }))
      ),
      'WRITE_OFF_ACCOUNT_MISSING',
      'a group'
    );
    await settings.setAndSync({ writeOffAccount: WRITE_OFF_2 } as Any);
    await (
      await fyo.doc.getDoc('Account', WRITE_OFF_2)
    ).setAndSync({
      disabled: true,
    } as Any);
    const disabled = await refused(() =>
      receipt(inv, '2026-03-05', { writeoff: '29.00' })
    );
    t.deepEqual(
      [codeOf(disabled), /is disabled/.test(disabled.message)],
      ['WRITE_OFF_ACCOUNT_MISSING', true],
      'a disabled account'
    );
    await (
      await fyo.doc.getDoc('Account', WRITE_OFF_2)
    ).setAndSync({
      disabled: false,
    } as Any);
    await settings.setAndSync({ writeOffAccount: 'No Such Account' } as Any);
    t.match(
      (await refused(() => receipt(inv, '2026-03-05', { writeoff: '29.00' })))
        .message,
      /"No Such Account" does not exist/,
      'an account that does not exist'
    );
    t.equal(await count('Payment'), before, 'nothing saved');

    // The setting: leaf, Expense or Income, in the company currency, never
    // a party account; audited.
    await fyo.doc
      .getNewDoc('Account', {
        name: 'Sample Euro Costs (synthetic)',
        rootType: 'Expense',
        parentAccount: expenseGroup,
        isGroup: false,
        currency: 'EUR',
      })
      .sync();
    const bad: [string, RegExp][] = [
      [expenseGroup, /is a group/],
      [
        bank,
        /has root type Asset; writeOffAccount must be Expense or Income \(e\.g\. 811/,
      ],
      [receivable, /root type Asset|party account/],
      [payable, /root type Liability|party account/],
      [
        'Sample Euro Costs (synthetic)',
        /is in EUR; writeOffAccount must be in USD/,
      ],
    ];
    for (const [account, words] of bad) {
      const err = await refused(() =>
        tool('update_accounting_settings', { writeOffAccount: account })
      );
      t.deepEqual(
        [err.code, err.details?.field, words.test(err.message)],
        ['VALIDATION_ERROR', 'writeOffAccount', true],
        `${account} refused`
      );
    }
    const cleared = await refused(() =>
      tool('update_accounting_settings', { writeOffAccount: null })
    );
    t.equal(cleared.code, 'VALIDATION_ERROR', 'it is never cleared');
    const set = await tool('update_accounting_settings', {
      writeOffAccount: WRITE_OFF,
    });
    t.deepEqual(
      [set.before.writeOffAccount, set.after.writeOffAccount],
      ['No Such Account', WRITE_OFF]
    );
    const audit = (await fyo.db.getAllRaw('AuditRecord', {
      fields: ['kind'],
      filters: { name: set.auditRecord },
    })) as Any[];
    t.equal(audit[0]?.kind, 'SettingChanged', 'with its audit record');
    t.equal(fyo.singles.AccountingSettings!.writeOffAccount, WRITE_OFF);
  });

  test('refusals of the write-off itself: by code, nothing saved', async (t) => {
    const inv = await invoice(DONOR, '2026-03-06', '1000');
    const before = await count('Payment');
    const whole = await refused(() =>
      receipt(inv, '2026-03-07', { writeoff: '1000.00' })
    );
    t.deepEqual(
      [whole.details?.field, codeOf(whole)],
      ['writeoff', 'WRITE_OFF_WHOLE']
    );
    t.match(
      whole.message,
      /the whole payment of 1000\.00, so no money would move.*part of amount, not added to it.*journal entry against the invoice/
    );
    const more = await refused(() =>
      receipt(inv, '2026-03-07', { writeoff: '1000.01' })
    );
    t.deepEqual(
      [codeOf(more), /more than the payment/.test(more.message)],
      ['WRITE_OFF_WHOLE', true]
    );
    const rate = await refused(() =>
      receipt(inv, '2026-03-07', { writeoff: '29.00', exchangeRate: '1.1' })
    );
    t.equal(codeOf(rate), 'WRITE_OFF_NOT_HERE', 'with exchangeRate');
    const vnd = await refused(() =>
      receipt(inv, '2026-03-07', { writeoff: '29.00', vndRate: '25400' })
    );
    t.equal(codeOf(vnd), 'WRITE_OFF_NOT_HERE', 'with vndRate');
    const zero = await refused(() =>
      receipt(inv, '2026-03-07', { writeoff: '0' })
    );
    t.equal(
      zero.code,
      'VALIDATION_ERROR',
      'zero is no write-off (the input rule)'
    );
    t.equal(await count('Payment'), before, 'nothing saved');
  });

  let gift = '';
  let paid = '';
  test('a gift paid 971.00 with 29.00 written off: as approved, as posted, settled in full', async (t) => {
    gift = await invoice(DONOR, '2026-04-01', '1000');
    const r = await receipt(gift, '2026-04-03', {
      writeoff: '29.00',
      cashAccount: bank,
      paymentMethod: 'Bank',
      referenceId: 'SYN-971',
      clearanceDate: '2026-04-03',
    });
    paid = r.payment.name;
    t.deepEqual(
      [r.payment.amount, r.payment.writeoff, r.payment.amountPaid],
      ['1000.00', '29.00', '971.00'],
      'amount is what is settled; the money is amount less the write-off'
    );
    const doc = await fyo.doc.getDoc('Payment', paid);
    t.equal(String((doc.writeoff as Any).float), '29', 'stored on the draft');
    const approval = await approve('Payment', paid);
    t.deepEqual(
      net(approval.posting),
      { [bank]: 971, [receivable]: -1000, [WRITE_OFF]: 29 },
      'the approval: Dr bank 971.00, Dr write-off 29.00, Cr receivable 1000.00'
    );
    const posted = await tool('submit_document', {
      schemaName: 'Payment',
      name: paid,
    });
    t.deepEqual(
      await ledger(paid),
      net(approval.posting),
      'posted as approved'
    );
    t.deepEqual(
      [posted.invoice.outstandingAfter, posted.invoice.status],
      ['0.00', 'Paid'],
      'the gift is settled in full'
    );
  });

  test('the donor letter is held until the owner says what the 29.00 was', async (t) => {
    const contribution = async () =>
      (
        await read('get_donor_contributions', { year: 2026, party: DONOR })
      ).donors[0].contributions.find((c: Any) => c.name === gift);
    const c = await contribution();
    t.deepEqual(
      [c.amount, c.writtenOff, c.unresolved],
      ['971.00', '29.00', '29.00'],
      'unclassified: not presented as given'
    );
    const held = await refused(() =>
      tool('print_donor_letter', { party: DONOR, year: 2026 })
    );
    t.ok(held, 'the letter is held');
    const review = c.settlementReviews[0];
    await setDonorSettlementPurpose(
      fyo,
      {
        invoice: gift,
        sourceType: review.sourceType,
        sourceName: review.sourceName,
        sourceRow: review.sourceRow,
        purpose: 'processor_fee',
        evidence: 'Synthetic processor record: gross 1000, fee 29',
      },
      { by: 'test-owner', reason: 'reviewed', key: 'dw1b-fee-1', tool: 'test' }
    );
    const after = await contribution();
    t.deepEqual(
      [after.amount, after.unresolved],
      ['1000.00', '0.00'],
      'a fee: the donor gave 1000.00'
    );
    await setDonorSettlementPurpose(
      fyo,
      {
        invoice: gift,
        sourceType: review.sourceType,
        sourceName: review.sourceName,
        sourceRow: review.sourceRow,
        purpose: 'forgiven',
        evidence: 'Synthetic bank record: only 971 was paid',
      },
      { by: 'test-owner', reason: 'corrected', key: 'dw1b-fee-2', tool: 'test' }
    );
    const forgiven = await contribution();
    t.deepEqual(
      [forgiven.amount, forgiven.unresolved],
      ['971.00', '0.00'],
      'forgiven: the donor gave 971.00'
    );
  });

  test('the bank line of 971.00 reconciles to it', async (t) => {
    const csv = [
      'Date,Description,Reference,Amount',
      '2026-04-03,Gift from Sample Donor,SYN-971,971.00',
    ].join('\r\n');
    const imported = await tool('import_bank_statement', {
      account: bank,
      content: csv,
      mapping: {
        date: 'Date',
        description: 'Description',
        reference: 'Reference',
        amount: 'Amount',
      },
    });
    const [line] = (
      await read('list_unreconciled_bank_lines', {
        statement: imported.statement,
      })
    ).lines as Any[];
    const s = await read('suggest_matches', { line: line.name });
    t.deepEqual(
      s.candidates.map((c: Any) => c.name),
      [paid],
      'the payment is the candidate: it moved 971.00 through the bank'
    );
    const r = await tool('reconcile_bank_line', {
      line: line.name,
      payment: paid,
    });
    t.equal(r.line.status, 'Reconciled');
  });

  test('a supplier paid 480.00 with 20.00 let go: Cr the write-off account', async (t) => {
    const bill = await tool('create_draft_purchase_invoice', {
      party: SUPPLIER,
      date: '2026-04-05',
      items: [{ item: GOODS, quantity: 1, rate: '500', tax: null }],
    });
    await approve('PurchaseInvoice', bill.name);
    await tool('submit_document', {
      schemaName: 'PurchaseInvoice',
      name: bill.name,
    });
    const r = await tool('create_draft_payment', {
      invoiceType: 'PurchaseInvoice',
      invoice: bill.name,
      date: '2026-04-06',
      amount: '500.00',
      writeoff: '20.00',
      cashAccount: cash,
      paymentMethod: 'Cash',
    });
    t.deepEqual(
      [r.payment.amount, r.payment.writeoff, r.payment.amountPaid],
      ['500.00', '20.00', '480.00']
    );
    const approval = await approve('Payment', r.payment.name);
    t.deepEqual(
      net(approval.posting),
      { [cash]: -480, [payable]: 500, [WRITE_OFF]: -20 },
      'Dr payable 500.00, Cr cash 480.00, Cr write-off 20.00'
    );
    const posted = await tool('submit_document', {
      schemaName: 'Payment',
      name: r.payment.name,
    });
    t.deepEqual(await ledger(r.payment.name), net(approval.posting));
    t.equal(posted.invoice.outstandingAfter, '0.00');
  });

  let stalePaid = '';
  let staleInv = '';
  test('the approval signs it: the write-off account changed after it is stale; the write-off itself is in the content hash', async (t) => {
    const inv = await invoice(DONOR, '2026-05-01', '1000');
    staleInv = inv;
    const r = await receipt(inv, '2026-05-02', { writeoff: '29.00' });
    const other = await receipt(inv, '2026-05-02', { writeoff: '30.00' });
    t.notEqual(
      r.payment.contentHash,
      other.payment.contentHash,
      'another write-off, another content hash'
    );
    // The write-off changed on the draft after its approval: stale.
    await approve('Payment', other.payment.name);
    const changed = await fyo.doc.getDoc('Payment', other.payment.name);
    await changed.set('writeoff', fyo.pesa('31'));
    await changed.sync();
    t.equal(
      (
        await refused(() =>
          tool('submit_document', {
            schemaName: 'Payment',
            name: other.payment.name,
          })
        )
      ).code,
      'APPROVAL_STALE',
      'another write-off after it'
    );
    await approve('Payment', r.payment.name);
    await tool('update_accounting_settings', { writeOffAccount: WRITE_OFF_2 });
    const stale = await refused(() =>
      tool('submit_document', { schemaName: 'Payment', name: r.payment.name })
    );
    t.equal(stale.code, 'APPROVAL_STALE', 'another write-off account after it');
    await tool('update_accounting_settings', { writeOffAccount: WRITE_OFF });
    const posted = await tool('submit_document', {
      schemaName: 'Payment',
      name: r.payment.name,
    });
    t.equal(
      posted.payment.status,
      'Submitted',
      'back to the approved account, it posts'
    );
    stalePaid = r.payment.name;
    t.equal(
      documentHash(await fyo.doc.getDoc('Payment', r.payment.name)),
      r.payment.contentHash
    );
  });

  test('cancelling it undoes the write-off and reopens the invoice', async (t) => {
    const owed = async () =>
      String(
        (
          (await fyo.getValue(
            'SalesInvoice',
            staleInv,
            'outstandingAmount'
          )) as Any
        ).float
      );
    t.equal(await owed(), '0', 'settled by 1000.00 (971.00 and 29.00)');
    await approve('Payment', stalePaid, 'cancel');
    const out = await tool('cancel_document', {
      schemaName: 'Payment',
      name: stalePaid,
    });
    t.equal(out.payment.status, 'Cancelled');
    t.deepEqual(await ledger(stalePaid), {}, 'nothing left on any account');
    t.equal(await owed(), '1000', 'the gift is owed again in full');
  });
}

/* ------------------------------------------------------------------ */
/* Vietnam: a foreign contractor's payment is a journal entry          */
/* ------------------------------------------------------------------ */

{
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  OPEN.push(fyo);
  const { tool, refused, codeOf, approve, count } = tools(fyo, 'vn');
  const CONTRACTOR = 'Sample Contractor Pte (synthetic)';
  const code = new Map<string, string>();

  test('Vietnam: a foreign contractor', async () => {
    process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
    await setupInstance(
      ':memory:',
      await resolveSetupWizardOptions(fyo, {
        country: 'Vietnam',
        companyName: 'Công ty TNHH Mẫu Xóa Nợ',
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
    const out = await createSubAccount(fyo, {
      parent: '6422',
      code: '64227',
      name: 'Dịch vụ mua ngoài',
    });
    code.set('64227', out.name);
    await tool('create_party', { name: CONTRACTOR, role: 'Supplier' });
    await tool('set_party_foreign_contractor', {
      party: CONTRACTOR,
      foreignContractor: true,
      vatGroup: 'services',
      citLine: 'services',
      priceIncludesTax: true,
    });
    await tool('create_item', {
      name: 'Contract work',
      for: 'Purchases',
      itemType: 'Service',
      incomeAccount: code.get('5113'),
      expenseAccount: code.get('64227'),
      tax: null,
    });
  });

  test('a write-off on a payment drafted as the FCT voucher: WRITE_OFF_NOT_HERE, nothing saved', async (t) => {
    const bill = await tool('create_draft_purchase_invoice', {
      party: CONTRACTOR,
      date: '2026-03-10',
      payableAccount: code.get('331'),
      items: [
        { item: 'Contract work', quantity: 1, rate: '10000000', tax: null },
      ],
    });
    await approve('PurchaseInvoice', bill.name);
    await tool('submit_document', {
      schemaName: 'PurchaseInvoice',
      name: bill.name,
    });
    const [payments, entries] = [
      await count('Payment'),
      await count('JournalEntry'),
    ];
    const err = await refused(() =>
      tool('create_draft_payment', {
        invoiceType: 'PurchaseInvoice',
        invoice: bill.name,
        date: '2026-03-20',
        amount: '10000000',
        writeoff: '1000',
        cashAccount: code.get('1111'),
        paymentMethod: 'Cash',
      })
    );
    t.deepEqual(
      [err.details?.field, codeOf(err), /foreign contractor/.test(err.message)],
      ['writeoff', 'WRITE_OFF_NOT_HERE', true]
    );
    t.deepEqual(
      [await count('Payment'), await count('JournalEntry')],
      [payments, entries],
      'nothing saved'
    );
  });
}

test('teardown', (t) => {
  delete process.env.PACIOLI_APPROVER_TOKEN;
  t.end();
});
for (const fyo of OPEN) closeTestFyo(fyo, __filename);
