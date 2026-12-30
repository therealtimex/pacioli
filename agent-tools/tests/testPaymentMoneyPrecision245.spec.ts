/**
 * Issue 245 round 3 (task dw3): a payment's amount and write-off are exact in
 * the company currency.
 *
 * The approval signs the posting at the currency's minor unit
 * (postingPreview.ts postingOf), while the ledger posts the stored values as
 * they are. Before this round, a VND write-off of 29000.5 was drafted
 * (answer 29000.50, amountPaid 970999.50), signed as 29,000 and posted as
 * 29,000.5; an amount of 999999.5 was signed as 1,000,000, posted as
 * 999,999.5 and left the invoice owing half a đồng.
 *
 * - create_draft_payment refuses a value finer than the company currency
 *   (WRITE_OFF_TOO_PRECISE, AMOUNT_TOO_PRECISE), naming the two nearest
 *   exact values; nothing is saved. Receipts and supplier payments; VND (no
 *   decimals), USD (2) and KWD (3).
 * - An exact value: the answer, the stored payment, the content hash, the
 *   signed posting and the ledger read the same amounts.
 * - The core refuses to post a payment holding a finer value made another
 *   way (the model, a bank line, an older file), at submit only: such a
 *   draft can still be saved, corrected (the approval goes stale) and
 *   discarded, and a posted one can still be cancelled.
 * - Unchanged: WRITE_OFF_NOT_HERE (exchangeRate, vndRate, a foreign
 *   contractor's voucher), a US nonprofit's held letter.
 *
 * Companies, names and figures are made up (shared rule 9).
 */
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { postingWriteOffsTheOldWay } from 'tests/oldWriteOff';
import { VN_CHART } from 'tests/vietnam';
import { decideApproval, documentHash, getApproval } from '../approvals';
import { decideBatch } from '../batches';
import { formatUnits, parseUnits } from '../decimal';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { runLedgerMigration } from 'models/posting/ledgerGuard';
import { createDraftPayment } from '../tools/payments';
import { readFileSync } from 'fs';
import { join } from 'path';
import {
  inexactAt,
  settlesLegacyOutstanding,
} from 'models/baseModels/Payment/moneyPrecision';
import { approvedEarlier } from './approvedEarlier';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
type Fyo = ReturnType<typeof getTestFyo>;

const TOKEN = 'test-approver-token-payment-precision-245';
const OPEN: Fyo[] = [];

/** "29000.50000000000" and "29000.5" read the same. */
const exact = (v: unknown) => formatUnits(parseUnits(String(v ?? '0')) ?? 0n);

function tools(fyo: Fyo, key: string) {
  let seq = 0;
  const read = async (name: string, input: Record<string, unknown>) =>
    (await invokeAgentTool(fyo, name, input)).result as Any;
  const tool = (name: string, input: Record<string, unknown>) =>
    read(name, {
      idempotencyKey: `dw3-${key}-${name}-${++seq}-abcdefgh`,
      agentId: 'dw3-agent',
      reason: 'issue 245 round 3 test (synthetic)',
      ...input,
    });
  const refused = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
    } catch (err) {
      return err as AgentToolError;
    }
    throw new Error('not refused');
  };
  const issueOf = (err: AgentToolError) =>
    ((err.details?.issues as Any[]) ?? [])[0] ?? {};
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
  /** account → exact debit − credit, zero accounts left out. */
  const net = (rows: Any[]) => {
    const by: Record<string, bigint> = {};
    for (const r of rows)
      by[r.account] =
        (by[r.account] ?? 0n) +
        (parseUnits(String(r.debit)) ?? 0n) -
        (parseUnits(String(r.credit)) ?? 0n);
    return Object.fromEntries(
      Object.entries(by)
        .filter(([, v]) => v !== 0n)
        .sort(([a], [b]) => (a < b ? -1 : 1))
        .map(([k, v]) => [k, formatUnits(v)])
    );
  };
  const ledger = async (name: string) =>
    net(
      (await fyo.db.getAllRaw('AccountingLedgerEntry', {
        fields: ['account', 'debit', 'credit'],
        filters: { referenceName: name, reverted: false },
      })) as Any[]
    );
  const allLedger = async (name: string) =>
    net(
      (await fyo.db.getAllRaw('AccountingLedgerEntry', {
        fields: ['account', 'debit', 'credit'],
        filters: { referenceName: name },
      })) as Any[]
    );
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
  const posted = async (
    schemaName: 'SalesInvoice' | 'PurchaseInvoice',
    party: string,
    item: string,
    rate: string,
    date: string
  ) => {
    const r = await tool(
      schemaName === 'SalesInvoice'
        ? 'create_draft_sales_invoice'
        : 'create_draft_purchase_invoice',
      { party, date, items: [{ item, quantity: 1, rate, tax: null }] }
    );
    await approve(schemaName, r.name);
    await tool('submit_document', { schemaName, name: r.name });
    return r.name as string;
  };
  return {
    read,
    tool,
    refused,
    issueOf,
    approve,
    count,
    net,
    ledger,
    allLedger,
    leaf,
    group,
    posted,
  };
}

/** A company with a write-off account, partial payments on, a customer and a supplier. */
async function company(
  fyo: Fyo,
  t: ReturnType<typeof tools>,
  options: Record<string, unknown>
) {
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  await setupInstance(
    ':memory:',
    await resolveSetupWizardOptions(fyo, {
      fiscalYearStart: '2026-01-01',
      ...options,
    } as Any),
    fyo
  );
  const writeOff = 'Sample Write Off (synthetic)';
  await t.tool('create_account', {
    name: writeOff,
    parentAccount: await t.group('Expense'),
    isGroup: false,
  });
  await t.tool('update_accounting_settings', {
    writeOffAccount: writeOff,
    enablePartialPayment: true,
  });
  const customer = 'Sample Customer (synthetic)';
  const supplier = 'Sample Supplier (synthetic)';
  await t.tool('create_party', { name: customer, role: 'Customer' });
  await t.tool('create_party', { name: supplier, role: 'Supplier' });
  const income = (await t.leaf({ rootType: 'Income' }))!;
  const expense = (await t.leaf({ rootType: 'Expense' }))!;
  await t.tool('create_item', {
    name: 'Sample Service (synthetic)',
    for: 'Both',
    itemType: 'Service',
    incomeAccount: income,
    expenseAccount: expense,
    tax: null,
  });
  return {
    writeOff,
    customer,
    supplier,
    item: 'Sample Service (synthetic)',
    cash: (await t.leaf({ accountType: 'Cash' }))!,
    receivable: (await t.leaf({ accountType: 'Receivable' }))!,
    payable: (await t.leaf({ accountType: 'Payable' }))!,
  };
}

/* ------------------------------------------------------------------ */
/* Vietnam, VND: no decimals                                           */
/* ------------------------------------------------------------------ */

{
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  OPEN.push(fyo);
  const T = tools(fyo, 'vn');
  const { tool, refused, issueOf, approve, count, ledger, allLedger } = T;
  let c: Awaited<ReturnType<typeof company>>;
  const pay = (
    invoiceType: 'SalesInvoice' | 'PurchaseInvoice',
    invoice: string,
    more: Record<string, unknown>
  ) =>
    tool('create_draft_payment', {
      invoiceType,
      invoice,
      date: '2026-03-02',
      amount: '1000000',
      cashAccount: c.cash,
      paymentMethod: 'Cash',
      ...more,
    });
  const sale = () =>
    T.posted('SalesInvoice', c.customer, c.item, '1000000', '2026-03-01');
  const bill = () =>
    T.posted('PurchaseInvoice', c.supplier, c.item, '1000000', '2026-03-01');
  const nothingSaved = async () => ({
    payments: await count('Payment'),
    entries: await count('JournalEntry'),
  });

  test('Vietnam (VND): setup', async (t) => {
    c = await company(fyo, T, {
      country: 'Vietnam',
      companyName: 'Công ty TNHH Mẫu Làm Tròn',
      currency: 'VND',
      chartOfAccounts: VN_CHART,
    });
    t.ok(c.cash && c.receivable && c.payable, 'accounts');
  });

  test('VND: a write-off of 29000.5 is refused (WRITE_OFF_TOO_PRECISE), receipt and supplier payment, nothing saved', async (t) => {
    for (const [type, invoice] of [
      ['SalesInvoice', await sale()],
      ['PurchaseInvoice', await bill()],
    ] as const) {
      const before = await nothingSaved();
      const err = await refused(() =>
        pay(type, invoice, { writeoff: '29000.5' })
      );
      const issue = issueOf(err);
      t.deepEqual(
        [err.code, issue.field, issue.code],
        ['VALIDATION_ERROR', 'writeoff', 'WRITE_OFF_TOO_PRECISE'],
        `${type}: refused by code`
      );
      t.equal(
        issue.message,
        "a write-off of 29000.5 has more decimals than VND has (0), so it can't post exactly as given. Give it as 29000 or 29001. Nothing was saved.",
        `${type}: the words`
      );
      t.deepEqual(
        issue.params,
        {
          writeoff: '29000.5',
          currency: 'VND',
          decimals: 0,
          nearestBelow: '29000',
          nearestAbove: '29001',
        },
        `${type}: the params`
      );
      t.deepEqual(await nothingSaved(), before, `${type}: nothing saved`);
    }
  });

  test('VND: an amount of 999999.5 is refused (AMOUNT_TOO_PRECISE), receipt and supplier payment, nothing saved', async (t) => {
    for (const [type, invoice] of [
      ['SalesInvoice', await sale()],
      ['PurchaseInvoice', await bill()],
    ] as const) {
      const before = await nothingSaved();
      for (const more of [{}, { writeoff: '29000' }]) {
        const err = await refused(() =>
          pay(type, invoice, { amount: '999999.5', ...more })
        );
        const issue = issueOf(err);
        t.deepEqual(
          [err.code, issue.field, issue.code],
          ['VALIDATION_ERROR', 'amount', 'AMOUNT_TOO_PRECISE'],
          `${type} ${JSON.stringify(more)}: refused by code`
        );
        t.equal(
          issue.message,
          "an amount of 999999.5 has more decimals than VND has (0), so it can't post exactly as given. Give it as 999999 or 1000000. Nothing was saved.",
          `${type}: the words`
        );
        t.deepEqual(issue.params, {
          amount: '999999.5',
          currency: 'VND',
          decimals: 0,
          nearestBelow: '999999',
          nearestAbove: '1000000',
        });
      }
      t.deepEqual(await nothingSaved(), before, `${type}: nothing saved`);
    }
  });

  test('VND: below one đồng, only 1 is named (a positive amount is never zero)', async (t) => {
    const invoice = await sale();
    const w = issueOf(
      await refused(() => pay('SalesInvoice', invoice, { writeoff: '0.5' }))
    );
    t.deepEqual(
      [w.code, w.params?.nearestBelow, w.params?.nearestAbove],
      ['WRITE_OFF_TOO_PRECISE', null, '1']
    );
    t.equal(
      w.message,
      "a write-off of 0.5 has more decimals than VND has (0), so it can't post exactly as given. Give it as 1, the smallest VND amount. Nothing was saved."
    );
    const a = issueOf(
      await refused(() => pay('SalesInvoice', invoice, { amount: '0.5' }))
    );
    t.deepEqual(
      [a.code, a.params?.nearestBelow, a.params?.nearestAbove],
      ['AMOUNT_TOO_PRECISE', null, '1']
    );
    t.notOk(/\b0 or\b|as 0\b/.test(a.message + w.message), 'zero never named');
  });

  test('VND: a finer write-off is named as such, not by its size or the missing account', async (t) => {
    const invoice = await sale();
    t.equal(
      issueOf(
        await refused(() =>
          pay('SalesInvoice', invoice, { writeoff: '1000000.5' })
        )
      ).code,
      'WRITE_OFF_TOO_PRECISE',
      'not WRITE_OFF_WHOLE'
    );
    t.deepEqual(
      (
        (
          await refused(() =>
            pay('SalesInvoice', invoice, { amount: '1000000.5' })
          )
        ).details?.issues as Any[]
      ).map((i: Any) => [i.field, i.code ?? null]),
      [['amount', 'AMOUNT_TOO_PRECISE']],
      'not "exceeds the outstanding"'
    );
  });

  test('VND: a whole write-off (29000, and 29000.0) reads the same in the answer, the payment, the hash, the signed posting and the ledger', async (t) => {
    for (const writeoff of ['29000', '29000.0']) {
      const invoice = await sale();
      const r = await pay('SalesInvoice', invoice, { writeoff });
      t.deepEqual(
        [r.payment.amount, r.payment.writeoff, r.payment.amountPaid],
        ['1000000.00', '29000.00', '971000.00'],
        `${writeoff}: the answer`
      );
      const doc = await fyo.doc.getDoc('Payment', r.payment.name);
      t.deepEqual(
        [exact((doc.writeoff as Any).store), exact((doc.amount as Any).store)],
        ['29000.00', '1000000.00'],
        'stored exactly'
      );
      t.equal(documentHash(doc), r.payment.contentHash, 'the content hash');
      const approval = await approve('Payment', r.payment.name);
      const signed = T.net(approval.posting);
      t.deepEqual(
        signed,
        {
          [c.cash]: '971000.00',
          [c.receivable]: '-1000000.00',
          [c.writeOff]: '29000.00',
        },
        'signed: Dr cash 971,000 net, Dr write-off 29,000, Cr receivable 1,000,000'
      );
      const out = await tool('submit_document', {
        schemaName: 'Payment',
        name: r.payment.name,
      });
      t.deepEqual(await ledger(r.payment.name), signed, 'posted as signed');
      t.deepEqual(
        [out.invoice.outstandingAfter, out.invoice.status],
        ['0.00', 'Paid']
      );
    }
  });

  test('VND: a supplier paid with a whole write-off: as signed, as posted', async (t) => {
    const invoice = await bill();
    const r = await pay('PurchaseInvoice', invoice, { writeoff: '20000' });
    t.deepEqual(
      [r.payment.writeoff, r.payment.amountPaid],
      ['20000.00', '980000.00']
    );
    const approval = await approve('Payment', r.payment.name);
    t.deepEqual(T.net(approval.posting), {
      [c.cash]: '-980000.00',
      [c.payable]: '1000000.00',
      [c.writeOff]: '-20000.00',
    });
    await tool('submit_document', {
      schemaName: 'Payment',
      name: r.payment.name,
    });
    t.deepEqual(await ledger(r.payment.name), T.net(approval.posting));
  });

  test('VND: no write-off, a whole amount: drafted, signed and posted as before', async (t) => {
    const invoice = await sale();
    const r = await pay('SalesInvoice', invoice, { amount: '400000' });
    t.notOk('writeoff' in r.payment, 'no writeoff in the answer');
    const approval = await approve('Payment', r.payment.name);
    await tool('submit_document', {
      schemaName: 'Payment',
      name: r.payment.name,
    });
    t.deepEqual(await ledger(r.payment.name), T.net(approval.posting));
    t.deepEqual(await ledger(r.payment.name), {
      [c.cash]: '400000.00',
      [c.receivable]: '-400000.00',
    });
  });

  test('VND: WRITE_OFF_NOT_HERE still comes first for exchangeRate and vndRate', async (t) => {
    const invoice = await sale();
    for (const more of [{ exchangeRate: '1.1' }, { vndRate: '25400' }])
      t.equal(
        issueOf(
          await refused(() =>
            pay('SalesInvoice', invoice, { writeoff: '1000.5', ...more })
          )
        ).code,
        'WRITE_OFF_NOT_HERE',
        JSON.stringify(more)
      );
    // Issue 276: without a write-off, vndRate is said by the books' currency.
    const alone = await refused(() =>
      pay('SalesInvoice', invoice, { vndRate: '25400' })
    );
    t.ok(
      alone.message.includes(
        'vndRate: is only for books kept in another currency; this company keeps its books in VND'
      ),
      alone.message
    );
  });

  /* A payment made another way: the model, a bank line, an older file. */

  /** A draft receipt made through the model, as a bank line or an older file would hold it. */
  const modelDraft = async (
    invoice: string,
    amount: string,
    writeoff: string,
    row?: string
  ) => {
    const p = fyo.doc.getNewDoc('Payment', {}, false);
    await p.set('party', c.customer);
    await p.set('paymentType', 'Receive');
    await p.set('date', '2026-03-02');
    await p.set('paymentMethod', 'Cash');
    await p.set('account', c.receivable);
    await p.set('paymentAccount', c.cash);
    await p.set('for', [
      {
        referenceType: 'SalesInvoice',
        referenceName: invoice,
        amount: fyo.pesa(amount),
      },
    ]);
    await p.set('amount', fyo.pesa(amount));
    if (writeoff !== '0') await p.set('writeoff', fyo.pesa(writeoff));
    // A row allocated differently from the amount, as a file may hold it.
    if (row) (p.for as Any[])[0].amount = fyo.pesa(row);
    await p.sync();
    return p.name as string;
  };
  const owed = async (invoice: string) =>
    exact(
      (
        (await fyo.getValue(
          'SalesInvoice',
          invoice,
          'outstandingAmount'
        )) as Any
      ).store
    );
  const approvals = async () => ({
    single: await count('AgentApproval'),
    batch: await count('AgentApprovalBatch'),
  });
  /**
   * A request made before this round: the check didn't exist, so the
   * company's currency is hidden from it while the request is made (in
   * memory only; nothing is saved).
   */
  const beforeThisRound = async <R>(fn: () => Promise<R>): Promise<R> => {
    const settings = fyo.singles.SystemSettings as Any;
    const currency = settings.currency;
    settings.currency = 'ZZZ';
    try {
      return await approvedEarlier(fn);
    } finally {
      settings.currency = currency;
    }
  };
  const decide = (id: string) =>
    decideApproval(
      fyo,
      id,
      {
        decision: 'approve',
        approverId: 'human-1',
        approverKind: 'human',
        reason: 'checked',
      },
      TOKEN
    );
  const decideB = (id: string) =>
    decideBatch(
      fyo,
      id,
      {
        decision: 'approve',
        approverId: 'human-1',
        approverKind: 'human',
        reason: 'checked',
      },
      TOKEN
    );

  test('a draft holding a write-off of 29000.5: saved, opened and edited; request_approval and request_batch_approval refuse it, nothing is requested', async (t) => {
    const invoice = await sale();
    const name = await modelDraft(invoice, '1000000', '29000.5');
    const before = await approvals();
    const one = await refused(() =>
      tool('request_approval', { schemaName: 'Payment', name })
    );
    t.deepEqual(
      [one.code, one.details?.field, one.details?.coreCode],
      ['BUSINESS_RULE_VIOLATION', 'name', 'WRITE_OFF_TOO_PRECISE']
    );
    t.equal(
      one.message,
      `name: Payment ${name} can't post as it stands: The write-off 29000.5 has more decimals than VND has (0), so this payment can't post exactly. Discard it (discard_draft) and draft it again with 29000 or 29001. No approval was requested.`
    );
    const batch = await refused(() =>
      tool('request_batch_approval', {
        documents: [{ schemaName: 'Payment', name }],
      })
    );
    const issue = (batch.details?.issues as Any[])[0];
    t.deepEqual(
      [batch.code, issue.field, issue.coreCode],
      ['BUSINESS_RULE_VIOLATION', 'documents[0].name', 'WRITE_OFF_TOO_PRECISE']
    );
    t.deepEqual(await approvals(), before, 'no approval, no batch');
    // Still a draft like any other: opened and edited.
    const doc = await fyo.doc.getDoc('Payment', name);
    t.equal(exact((doc.writeoff as Any).store), '29000.50', 'opened as stored');
    await doc.set('referenceId', 'SYN-EDIT');
    await doc.sync();
    t.equal(
      exact((await fyo.doc.getDoc('Payment', name)).writeoff as Any),
      exact((doc.writeoff as Any).store),
      'saved with another edit, the write-off as it was (never rounded)'
    );
  });

  test('a row allocated 999999.5 against an exact amount: request refused, named by the invoice', async (t) => {
    const invoice = await sale();
    const name = await modelDraft(invoice, '1000000', '0', '999999.5');
    const err = await refused(() =>
      tool('request_approval', { schemaName: 'Payment', name })
    );
    t.deepEqual(
      [err.details?.coreCode, err.details?.paymentField, err.details?.row],
      ['AMOUNT_TOO_PRECISE', 'for', 0]
    );
    t.match(
      err.message,
      new RegExp(
        `The amount 999999\\.5 allocated to ${invoice} has more decimals than VND has \\(0\\), so this payment can't post exactly\\. Discard it \\(discard_draft\\) and draft it again with 999999 or 1000000\\.`
      )
    );
  });

  test("an approval asked for before this round (single or batch) can't be approved; it stays pending, nothing signed", async (t) => {
    const invoice = await sale();
    const name = await modelDraft(invoice, '1000000', '29000.5');
    const { approval } = await beforeThisRound(() =>
      tool('request_approval', { schemaName: 'Payment', name })
    );
    const err = await refused(() => decide(approval.id));
    t.deepEqual(
      [err.code, err.details?.reason, err.details?.field],
      ['BUSINESS_RULE_VIOLATION', 'WRITE_OFF_TOO_PRECISE', 'id']
    );
    t.equal(
      err.message,
      `Approval ${approval.id} can't be approved: Payment ${name} can't post as it stands: The write-off 29000.5 has more decimals than VND has (0), so this payment can't post exactly. Nothing was approved; reject it. Then it is drafted again with 29000 or 29001.`
    );
    t.equal(
      (await getApproval(fyo, approval.id))?.status,
      'pending',
      'still pending'
    );

    const other = await sale();
    const second = await modelDraft(other, '999999.5', '0');
    const b = await beforeThisRound(() =>
      tool('request_batch_approval', {
        documents: [{ schemaName: 'Payment', name: second }],
      })
    );
    const berr = await refused(() => decideB(b.batch.id));
    t.deepEqual(
      [berr.details?.reason, berr.details?.paymentField],
      ['AMOUNT_TOO_PRECISE', 'amount']
    );
    t.match(
      berr.message,
      /^Approval batch \S+ can't be approved: Payment \S+ can't post as it stands: The amount 999999\.5 has more decimals than VND has \(0\), so this payment can't post exactly\. Nothing was approved; reject the batch\. Then it is drafted again with 999999 or 1000000\.$/
    );
    t.equal(
      ((await fyo.db.get('AgentApprovalBatch', b.batch.id)) as Any).status,
      'pending',
      'the batch stays pending'
    );
    t.deepEqual(await allLedger(name), {});
    t.deepEqual(await allLedger(second), {});
  });

  test('core: one approved before this round is refused at submit; corrected, it goes stale; approved again, it posts exactly', async (t) => {
    const invoice = await sale();
    const name = await modelDraft(invoice, '1000000', '29000.5');
    await beforeThisRound(() => approve('Payment', name));
    const err = await refused(() =>
      tool('submit_document', { schemaName: 'Payment', name })
    );
    t.equal(err.details?.coreCode, 'WRITE_OFF_TOO_PRECISE', 'the core code');
    t.match(
      err.message,
      /The write-off 29000\.5 has more decimals than VND has \(0\), so this payment can't post exactly\. Change it to 29000 or 29001, then ask for approval again\. Nothing was posted\./,
      'the core words'
    );
    t.deepEqual(await allLedger(name), {}, 'no ledger rows');
    t.equal(await owed(invoice), '1000000.00', 'still owed in full');
    const doc = await fyo.doc.getDoc('Payment', name);
    t.notOk(doc.submitted, 'still a draft');

    await doc.set('writeoff', fyo.pesa('29000'));
    await doc.sync();
    t.equal(
      (
        await refused(() =>
          tool('submit_document', { schemaName: 'Payment', name })
        )
      ).code,
      'APPROVAL_STALE',
      'the correction makes the approval stale'
    );
    const approval = await approve('Payment', name);
    await tool('submit_document', { schemaName: 'Payment', name });
    t.deepEqual(
      await ledger(name),
      T.net(approval.posting),
      'posted as signed'
    );
    t.equal(await owed(invoice), '0.00');
  });

  test('core: an amount of 999999.5, or a row of 999999.5, approved before this round: refused at submit (before the outstanding); discarded', async (t) => {
    for (const [amount, row, field] of [
      ['999999.5', undefined, /The amount 999999\.5 has/],
      ['1000000', '999999.5', /The amount 999999\.5 allocated to SINV-\d+ has/],
    ] as const) {
      const invoice = await sale();
      const name = await modelDraft(invoice, amount, '0', row);
      await beforeThisRound(() => approve('Payment', name));
      const err = await refused(() =>
        tool('submit_document', { schemaName: 'Payment', name })
      );
      t.equal(err.details?.coreCode, 'AMOUNT_TOO_PRECISE');
      t.match(err.message, field);
      t.match(
        err.message,
        /Change it to 999999 or 1000000, then ask for approval again\. Nothing was posted\./
      );
      t.deepEqual(await allLedger(name), {}, 'no ledger rows');
      t.equal(await owed(invoice), '1000000.00', 'still owed in full');
      await tool('discard_draft', { schemaName: 'Payment', name });
      t.notOk(await fyo.db.exists('Payment', name), 'discarded');
    }
  });

  test('core: both too precise and more than is now owed: the precision is named', async (t) => {
    const invoice = await sale();
    const name = await modelDraft(invoice, '999999.5', '0');
    await beforeThisRound(() => approve('Payment', name));
    // Another payment of 1 posts first: 999,999 is left, below 999,999.5.
    const first = await pay('SalesInvoice', invoice, { amount: '1' });
    await approve('Payment', first.payment.name);
    await tool('submit_document', {
      schemaName: 'Payment',
      name: first.payment.name,
    });
    const err = await refused(() =>
      tool('submit_document', { schemaName: 'Payment', name })
    );
    t.equal(err.details?.coreCode, 'AMOUNT_TOO_PRECISE', 'not the outstanding');
    t.deepEqual(await allLedger(name), {});
  });

  test('core: a posted payment already holding 29000.5 (an older file) is cancelled as it stands', async (t) => {
    const invoice = await sale();
    const r = await pay('SalesInvoice', invoice, { writeoff: '29000' });
    await postingWriteOffsTheOldWay(async () => {
      await approve('Payment', r.payment.name);
      await tool('submit_document', {
        schemaName: 'Payment',
        name: r.payment.name,
      });
    });
    // As an older file holds it: the payment and its rows at 29000.5.
    await fyo.db.update('Payment', {
      name: r.payment.name,
      writeoff: '29000.5',
    } as Any);
    const rows = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
      fields: ['name', 'account', 'debit', 'credit'],
      filters: { referenceName: r.payment.name },
    })) as Any[];
    await runLedgerMigration(
      fyo,
      {
        name: 'dw3-older-file',
        reason: 'test: a posting as an older file holds it (synthetic)',
        by: 'test',
      },
      async (writer) => {
        for (const row of rows) {
          if (row.account === c.writeOff)
            await writer.update({ name: row.name, debit: '29000.5' } as Any);
          if (row.account === c.cash && Number(row.credit) > 0)
            await writer.update({ name: row.name, credit: '29000.5' } as Any);
        }
      }
    );
    t.deepEqual(
      await ledger(r.payment.name),
      {
        [c.cash]: '970999.50',
        [c.receivable]: '-1000000.00',
        [c.writeOff]: '29000.50',
      },
      'the older posting'
    );
    await approve('Payment', r.payment.name, 'cancel');
    const out = await tool('cancel_document', {
      schemaName: 'Payment',
      name: r.payment.name,
    });
    t.equal(out.payment.status, 'Cancelled', 'not refused');
    t.deepEqual(
      await allLedger(r.payment.name),
      {},
      'every account nets to zero'
    );
  });
}

/* ------------------------------------------------------------------ */
/* Vietnam: a foreign contractor's voucher                             */
/* ------------------------------------------------------------------ */

{
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  OPEN.push(fyo);
  const T = tools(fyo, 'fct');
  const { tool, refused, issueOf, approve, count } = T;
  const CONTRACTOR = 'Sample Contractor Pte (synthetic)';
  let bill = '';
  let cash = '';

  test('Vietnam: a foreign contractor (FCT)', async (t) => {
    const c = await company(fyo, T, {
      country: 'Vietnam',
      companyName: 'Công ty TNHH Mẫu Nhà Thầu',
      currency: 'VND',
      chartOfAccounts: VN_CHART,
    });
    cash = c.cash;
    await tool('create_party', { name: CONTRACTOR, role: 'Supplier' });
    await tool('set_party_foreign_contractor', {
      party: CONTRACTOR,
      foreignContractor: true,
      vatGroup: 'services',
      citLine: 'services',
      priceIncludesTax: true,
    });
    const r = await tool('create_draft_purchase_invoice', {
      party: CONTRACTOR,
      date: '2026-03-10',
      items: [{ item: c.item, quantity: 1, rate: '10000000', tax: null }],
    });
    await approve('PurchaseInvoice', r.name);
    await tool('submit_document', {
      schemaName: 'PurchaseInvoice',
      name: r.name,
    });
    bill = r.name;
    t.ok(bill);
  });

  const voucher = (more: Record<string, unknown>) =>
    tool('create_draft_payment', {
      invoiceType: 'PurchaseInvoice',
      invoice: bill,
      date: '2026-03-20',
      amount: '10000000',
      cashAccount: cash,
      paymentMethod: 'Cash',
      ...more,
    });

  test('FCT: a write-off, whole or finer, is still WRITE_OFF_NOT_HERE (a voucher takes none); a finer amount AMOUNT_TOO_PRECISE; nothing saved', async (t) => {
    const before = [await count('Payment'), await count('JournalEntry')];
    t.equal(
      issueOf(await refused(() => voucher({ writeoff: '1000' }))).code,
      'WRITE_OFF_NOT_HERE',
      'a whole write-off'
    );
    t.equal(
      issueOf(await refused(() => voucher({ writeoff: '1000.5' }))).code,
      'WRITE_OFF_NOT_HERE',
      'a finer write-off: the voucher refusal, not the precision'
    );
    t.equal(
      issueOf(await refused(() => voucher({ amount: '5000000.5' }))).code,
      'AMOUNT_TOO_PRECISE',
      'a finer amount'
    );
    t.deepEqual(
      [await count('Payment'), await count('JournalEntry')],
      before,
      'nothing saved'
    );
  });
}

/* ------------------------------------------------------------------ */
/* A US nonprofit, USD: 2 decimals                                     */
/* ------------------------------------------------------------------ */

{
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  OPEN.push(fyo);
  const T = tools(fyo, 'us');
  const { read, tool, refused, issueOf, approve, count, ledger } = T;
  let c: Awaited<ReturnType<typeof company>>;
  const GIFT = 'Sample Gift (synthetic)';
  const DONOR = 'Sample Donor (synthetic)';
  const gift = async (date: string) => {
    const r = await tool('create_draft_sales_invoice', {
      party: DONOR,
      date,
      items: [{ item: GIFT, quantity: 1, rate: '1000', tax: null }],
    });
    await approve('SalesInvoice', r.name);
    await tool('submit_document', { schemaName: 'SalesInvoice', name: r.name });
    return r.name as string;
  };
  const receipt = (invoice: string, more: Record<string, unknown>) =>
    tool('create_draft_payment', {
      invoiceType: 'SalesInvoice',
      invoice,
      date: '2026-04-03',
      amount: '1000.00',
      cashAccount: c.cash,
      paymentMethod: 'Cash',
      ...more,
    });

  test('US nonprofit (USD): setup', async (t) => {
    c = await company(fyo, T, {
      country: 'United States',
      companyName: 'Sample Community Fund (synthetic)',
      bankName: 'Sample Bank',
    });
    await tool('create_account', {
      name: 'Donations (synthetic)',
      parentAccount: await T.group('Income'),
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
    await tool('create_party', { name: DONOR, role: 'Customer' });
    await tool('create_item', {
      name: GIFT,
      for: 'Sales',
      itemType: 'Service',
      incomeAccount: 'Gifts (synthetic)',
      expenseAccount: (await T.leaf({ rootType: 'Expense' }))!,
      tax: null,
    });
    t.ok(c.cash);
  });

  const contributions = async () =>
    (await read('get_donor_contributions', { year: 2026, party: DONOR }))
      .donors;

  test("USD: 29.005 and an amount of 999.995 are refused; the donor's contributions and held letters do not change", async (t) => {
    const invoice = await gift('2026-04-01');
    const before = [await count('Payment'), await contributions()];
    const w = issueOf(
      await refused(() => receipt(invoice, { writeoff: '29.0050' }))
    );
    t.deepEqual([w.field, w.code], ['writeoff', 'WRITE_OFF_TOO_PRECISE']);
    t.equal(
      w.message,
      "a write-off of 29.005 has more decimals than USD has (2), so it can't post exactly as given. Give it as 29.00 or 29.01. Nothing was saved."
    );
    t.deepEqual(
      [w.params?.nearestBelow, w.params?.nearestAbove],
      ['29.00', '29.01']
    );
    const a = issueOf(
      await refused(() => receipt(invoice, { amount: '999.9950' }))
    );
    t.deepEqual([a.field, a.code], ['amount', 'AMOUNT_TOO_PRECISE']);
    t.equal(
      a.message,
      "an amount of 999.995 has more decimals than USD has (2), so it can't post exactly as given. Give it as 999.99 or 1000.00. Nothing was saved."
    );
    t.deepEqual(
      [await count('Payment'), await contributions()],
      before,
      'nothing saved, nothing held'
    );
  });

  test('USD: 29.5 written off: 29.50 everywhere, the letter held for 29.50', async (t) => {
    const invoice = await gift('2026-04-02');
    const r = await receipt(invoice, { writeoff: '29.5' });
    t.deepEqual(
      [r.payment.amount, r.payment.writeoff, r.payment.amountPaid],
      ['1000.00', '29.50', '970.50']
    );
    const approval = await approve('Payment', r.payment.name);
    t.deepEqual(T.net(approval.posting), {
      [c.cash]: '970.50',
      [c.receivable]: '-1000.00',
      [c.writeOff]: '29.50',
    });
    await tool('submit_document', {
      schemaName: 'Payment',
      name: r.payment.name,
    });
    t.deepEqual(await ledger(r.payment.name), T.net(approval.posting));
    const held = (await contributions())[0].contributions.find(
      (x: Any) => x.name === invoice
    );
    t.deepEqual(
      [held.writtenOff, held.unresolved],
      ['29.50', '29.50'],
      'held until the owner says what it was'
    );
  });

  test('USD: a supplier paid 479.50 with 20.50 let go', async (t) => {
    const name = await T.posted(
      'PurchaseInvoice',
      c.supplier,
      c.item,
      '500',
      '2026-04-05'
    );
    const r = await tool('create_draft_payment', {
      invoiceType: 'PurchaseInvoice',
      invoice: name,
      date: '2026-04-06',
      amount: '500.00',
      writeoff: '20.5',
      cashAccount: c.cash,
      paymentMethod: 'Cash',
    });
    t.deepEqual(
      [r.payment.writeoff, r.payment.amountPaid],
      ['20.50', '479.50']
    );
    const approval = await approve('Payment', r.payment.name);
    await tool('submit_document', {
      schemaName: 'Payment',
      name: r.payment.name,
    });
    t.deepEqual(await ledger(r.payment.name), T.net(approval.posting));
    t.deepEqual(await ledger(r.payment.name), {
      [c.cash]: '-479.50',
      [c.payable]: '500.00',
      [c.writeOff]: '-20.50',
    });
  });

  test('USD: a cent payment with no write-off posts as before', async (t) => {
    const invoice = await gift('2026-04-07');
    const r = await receipt(invoice, { amount: '0.01' });
    const approval = await approve('Payment', r.payment.name);
    await tool('submit_document', {
      schemaName: 'Payment',
      name: r.payment.name,
    });
    t.deepEqual(await ledger(r.payment.name), {
      [c.cash]: '0.01',
      [c.receivable]: '-0.01',
    });
    t.deepEqual(await ledger(r.payment.name), T.net(approval.posting));
  });
}

/* ------------------------------------------------------------------ */
/* Kuwait, KWD: 3 decimals                                             */
/* ------------------------------------------------------------------ */

{
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  OPEN.push(fyo);
  const T = tools(fyo, 'kw');
  const { tool, refused, issueOf, approve, ledger } = T;
  let c: Awaited<ReturnType<typeof company>>;

  test('Kuwait (KWD): setup', async (t) => {
    c = await company(fyo, T, {
      country: 'Kuwait',
      companyName: 'Sample Trading (synthetic)',
      currency: 'KWD',
    });
    t.ok(c.cash);
  });

  test('KWD: 1.2345 is refused, 1.234 posts exactly', async (t) => {
    const invoice = await T.posted(
      'SalesInvoice',
      c.customer,
      c.item,
      '100',
      '2026-03-01'
    );
    const receipt = (writeoff: string) =>
      tool('create_draft_payment', {
        invoiceType: 'SalesInvoice',
        invoice,
        date: '2026-03-02',
        amount: '100.000',
        writeoff,
        cashAccount: c.cash,
        paymentMethod: 'Cash',
      });
    const w = issueOf(await refused(() => receipt('1.2345')));
    t.deepEqual(
      [
        w.code,
        w.params?.decimals,
        w.params?.nearestBelow,
        w.params?.nearestAbove,
      ],
      ['WRITE_OFF_TOO_PRECISE', 3, '1.234', '1.235']
    );
    t.equal(
      w.message,
      "a write-off of 1.2345 has more decimals than KWD has (3), so it can't post exactly as given. Give it as 1.234 or 1.235. Nothing was saved."
    );
    const r = await receipt('1.234');
    t.deepEqual(
      [r.payment.writeoff, r.payment.amountPaid],
      ['1.234', '98.766']
    );
    const approval = await approve('Payment', r.payment.name);
    await tool('submit_document', {
      schemaName: 'Payment',
      name: r.payment.name,
    });
    t.deepEqual(await ledger(r.payment.name), T.net(approval.posting));
    t.deepEqual(await ledger(r.payment.name), {
      [c.cash]: '98.766',
      [c.receivable]: '-100.00',
      [c.writeOff]: '1.234',
    });
  });
}

/* ------------------------------------------------------------------ */
/* An invoice from before WP1.1's rounding (lead's BLOCKED-1, option A) */
/* ------------------------------------------------------------------ */

test('settlesLegacyOutstanding and inexactAt: by value, by magnitude, only a finer outstanding', (t) => {
  const fyo = OPEN[0];
  const p = (v: string) => fyo.pesa(v);
  t.ok(settlesLegacyOutstanding(p('10.7755'), p('10.7755'), 2), 'equal');
  t.ok(
    settlesLegacyOutstanding(p('10.775500'), p('10.77550000000'), 2),
    'trailing zeros'
  );
  t.ok(
    settlesLegacyOutstanding(p('10.7755'), p('-10.7755'), 2),
    "a return's outstanding is negative: by magnitude"
  );
  t.notOk(settlesLegacyOutstanding(p('10.7745'), p('10.7755'), 2), 'not equal');
  t.notOk(
    settlesLegacyOutstanding(p('10.78'), p('10.78'), 2),
    'an exact outstanding needs no exception'
  );
  t.notOk(settlesLegacyOutstanding(p('10.7755'), null, 2), 'no invoice');
  t.deepEqual(inexactAt('29000.0', 0), null, 'exact by value');
  t.deepEqual(inexactAt('29.50', 2), null);
  t.deepEqual(inexactAt('0.005', 2), {
    value: '0.005',
    decimals: 2,
    nearest: ['0.01'],
  });
  t.end();
});

function legacyBlock(
  label: string,
  options: Record<string, unknown>,
  f: {
    rate: string;
    grand: string;
    /** Issue 420: the whole amounts that pay it in full, the best first. */
    whole: string[];
    /** What the round-off account gets then (debit above zero). */
    rounding: string;
    part: string;
    rest: string;
    other: string;
    writeoffFiner: string;
    /** An exact write-off; for VND odd, against half a đồng (D-1). */
    writeoffExact: string;
    shown: string;
    /** The signed cash row with the write-off, and how far apart the rows. */
    shownMoved: string;
    signedApart: string;
    currency: string;
    decimals: number;
    /** The exact parts named for `rest` and `other` (below what is owed). */
    restParts: string[];
    otherParts: string[];
    /** Finer and above what is owed: no part named. */
    above: string;
    /** Two rows, the first all that is owed, adding up to an exact amount. */
    twoRows: [string, string];
    twoAmount: string;
  }
) {
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  OPEN.push(fyo);
  const T = tools(fyo, `legacy-${label}`);
  const roundOff = () =>
    String(fyo.singles.AccountingSettings!.roundOffAccount);
  const cents = (amount: string) =>
    amount.includes('.') ? amount : `${amount}.00`;
  /** What the words name first: the whole amount that pays it in full. */
  const inFull = (name: string) =>
    `${f.whole.join(' or ')}, which pays ${name} in full (${
      f.grand
    } is open, and the rest is a rounding difference)`;
  const { tool, refused, issueOf, approve, count, ledger, allLedger } = T;
  let c: Awaited<ReturnType<typeof company>>;

  /**
   * A posted sale or return, then stored as a file from before the rounding
   * holds it: totals, lines, outstanding and ledger rows at `f.grand`
   * (negative on a return).
   */
  const stampLegacy = async (name: string, sign: '' | '-') => {
    const value = fyo.pesa(`${sign}${f.grand}`);
    await fyo.db.update('SalesInvoice', {
      name,
      netTotal: value,
      grandTotal: value,
      baseGrandTotal: value,
      outstandingAmount: value,
    } as Any);
    for (const row of (await fyo.db.getAllRaw('SalesInvoiceItem', {
      fields: ['name'],
      filters: { parent: name },
    })) as Any[])
      await fyo.db.update('SalesInvoiceItem', {
        name: row.name,
        amount: value,
      } as Any);
    const rows = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
      fields: ['name', 'debit'],
      filters: { referenceName: name },
    })) as Any[];
    await runLedgerMigration(
      fyo,
      {
        name: 'dw3-legacy-invoice',
        reason: 'test: a pre-rounding invoice (synthetic)',
        by: 'test',
      },
      async (writer) => {
        for (const r of rows) {
          const debit = Number(r.debit) > 0;
          await writer.update({
            name: r.name,
            debit: debit ? fyo.pesa(f.grand) : fyo.pesa(0),
            credit: debit ? fyo.pesa(0) : fyo.pesa(f.grand),
          } as Any);
        }
      }
    );
    fyo.doc.removeFromCache('SalesInvoice', name);
  };
  /** A posted sale, then stored as a file from before the rounding holds it. */
  const legacy = async () => {
    const name = await T.posted(
      'SalesInvoice',
      c.customer,
      c.item,
      f.rate,
      '2026-03-01'
    );
    await stampLegacy(name, '');
    return name;
  };
  /** The invoice's stored rows but its outstanding, as raw strings. */
  const stored = async (name: string) =>
    JSON.stringify({
      row: await fyo.db.getAllRaw('SalesInvoice', {
        fields: ['netTotal', 'grandTotal', 'baseGrandTotal', 'discountAmount'],
        filters: { name },
      }),
      lines: await fyo.db.getAllRaw('SalesInvoiceItem', {
        fields: ['amount'],
        filters: { parent: name },
      }),
      ledger: await fyo.db.getAllRaw('AccountingLedgerEntry', {
        fields: ['account', 'debit', 'credit'],
        filters: { referenceName: name, reverted: false },
        orderBy: 'account',
      }),
    });
  const owed = async (name: string) =>
    exact(
      (
        (await fyo.db.getAllRaw('SalesInvoice', {
          fields: ['outstandingAmount'],
          filters: { name },
        })) as Any[]
      )[0].outstandingAmount
    );
  /** The core's own "pay this invoice": the stored outstanding, one row. */
  const corePayment = async (name: string) => {
    const invoice = await fyo.doc.getDoc('SalesInvoice', name, {
      skipDocumentCache: true,
    });
    const p = (invoice as Any).getPayment();
    await p.set('paymentAccount', c.cash);
    await p.set('paymentMethod', 'Cash');
    await p.set('date', '2026-03-05');
    await p.sync();
    return p.name as string;
  };
  /** A draft through the model with the rows given. */
  const draft = async (
    name: string,
    amount: string,
    rows: string[],
    writeoff?: string
  ) => {
    const p = fyo.doc.getNewDoc('Payment', {}, false);
    await p.set('party', c.customer);
    await p.set('paymentType', 'Receive');
    await p.set('date', '2026-03-05');
    await p.set('paymentMethod', 'Cash');
    await p.set('account', c.receivable);
    await p.set('paymentAccount', c.cash);
    await p.set(
      'for',
      rows.map((r) => ({
        referenceType: 'SalesInvoice',
        referenceName: name,
        amount: fyo.pesa(r),
      }))
    );
    await p.set('amount', fyo.pesa(amount));
    for (const [i, r] of rows.entries())
      (p.for as Any[])[i].amount = fyo.pesa(r);
    if (writeoff) await p.set('writeoff', fyo.pesa(writeoff));
    await p.sync();
    return p.name as string;
  };
  const receipt = (name: string, more: Record<string, unknown>) =>
    tool('create_draft_payment', {
      invoiceType: 'SalesInvoice',
      invoice: name,
      date: '2026-03-05',
      cashAccount: c.cash,
      paymentMethod: 'Cash',
      ...more,
    });
  const beforeThisRound = async <R>(fn: () => Promise<R>): Promise<R> => {
    const settings = fyo.singles.SystemSettings as Any;
    const currency = settings.currency;
    settings.currency = 'ZZZ';
    try {
      return await approvedEarlier(fn);
    } finally {
      settings.currency = currency;
    }
  };

  test(`legacy ${label}: setup`, async (t) => {
    c = await company(fyo, T, options);
    t.ok(c.cash);
  });

  test(`legacy ${label}: the core's getPayment settles ${f.grand} in full, approved and posted; the invoice's rows unchanged; cancelled, ${f.grand} is owed again`, async (t) => {
    const name = await legacy();
    const before = await stored(name);
    t.equal(await owed(name), exact(f.grand), 'owes the finer amount');
    const pay = await corePayment(name);
    const doc = await fyo.doc.getDoc('Payment', pay);
    t.equal(
      exact((doc.amount as Any).store),
      exact(f.whole[0]),
      'pays it in full by a whole amount'
    );
    const approval = await approve('Payment', pay);
    t.equal(
      approval.contentHash,
      documentHash(doc),
      'signed content: the payment as stored'
    );
    t.deepEqual(
      T.net(approval.posting),
      { [c.cash]: cents(f.whole[0]), [c.receivable]: `-${f.shown}` },
      'signed: the bank by what it moves, the invoice rounded'
    );
    const side = (k: 'debit' | 'credit') =>
      (approval.posting as Any[]).reduce(
        (sum: bigint, l: Any) => sum + (parseUnits(String(l[k])) ?? 0n),
        0n
      );
    // At exactly half a unit the two round to neighbours: said beside it.
    const apart = side('debit') - side('credit');
    t.equal(
      apart,
      parseUnits(f.whole[0])! - parseUnits(f.shown)!,
      'the signed rows: apart by no more than that'
    );
    const read = await T.read('get_approval', { id: approval.id });
    t.equal(
      Number((read.approval ?? read).roundedApart?.difference ?? 0),
      Number(f.whole[0]) - Number(f.shown),
      'and the approval says that it is rounding'
    );
    await tool('submit_document', { schemaName: 'Payment', name: pay });
    t.deepEqual(
      await ledger(pay),
      {
        [c.cash]: exact(f.whole[0]),
        [c.receivable]: `-${exact(f.grand)}`,
        [roundOff()]: f.rounding,
      },
      'the invoice by exactly what it owed, the bank by what it moved'
    );
    t.equal(await owed(name), exact('0'), 'settled to exactly zero');
    t.equal(await stored(name), before, 'lines, totals and ledger unchanged');

    await approve('Payment', pay, 'cancel');
    const out = await tool('cancel_document', {
      schemaName: 'Payment',
      name: pay,
    });
    t.equal(out.payment.status, 'Cancelled');
    t.equal(await owed(name), exact(f.grand), 'owed again, exactly');
    t.deepEqual(await allLedger(pay), {}, 'every account nets to zero');
    t.equal(await stored(name), before, 'still unchanged');
  });

  test(`legacy ${label}: create_draft_payment takes amount ${f.grand} (trailing zeros too); a partial or other finer amount is refused`, async (t) => {
    const name = await legacy();
    for (const amount of [f.grand, `${f.grand}00`]) {
      const r = await receipt(name, { amount });
      t.equal(
        exact((await fyo.doc.getDoc('Payment', r.payment.name)).amount as Any),
        exact(f.grand),
        `${amount}: drafted exactly`
      );
      await tool('discard_draft', {
        schemaName: 'Payment',
        name: r.payment.name,
      });
    }
    const full = inFull(name);
    const parts = (p: string[]) =>
      p.length
        ? `${full}, or an exact part of it, such as ${p.join(
            ' or '
          )}, which leaves the rest outstanding`
        : full;
    // Test values only: a Number is exact enough to order them.
    const sides = (p: string[], given: string) => ({
      nearestBelow: p.find((x) => Number(x) < Number(given)) ?? null,
      nearestAbove: p.find((x) => Number(x) > Number(given)) ?? null,
    });
    for (const [amount, named, params] of [
      [f.rest, f.restParts, sides(f.restParts, f.rest)],
      [f.other, f.otherParts, sides(f.otherParts, f.other)],
      [f.above, [], { nearestBelow: null, nearestAbove: null }],
    ] as const) {
      const issue = issueOf(await refused(() => receipt(name, { amount })));
      t.equal(issue.code, 'AMOUNT_TOO_PRECISE', `${amount}: not what is owed`);
      t.equal(
        issue.message,
        `an amount of ${amount} has more decimals than ${f.currency} has (${
          f.decimals
        }), so it can't post exactly as given. Give it as ${parts(
          named as string[]
        )}. Nothing was saved.`,
        `${amount}: the words name the full settlement first, then only exact parts below what is owed`
      );
      t.deepEqual(
        issue.params,
        {
          amount,
          currency: f.currency,
          decimals: f.decimals,
          ...params,
          invoice: name,
          outstanding: f.grand,
        },
        `${amount}: params`
      );
    }
    // With part payments off, only the full settlement is named.
    const settings = fyo.singles.AccountingSettings as Any;
    settings.enablePartialPayment = false;
    try {
      const issue = issueOf(
        await refused(() => receipt(name, { amount: f.rest }))
      );
      t.equal(
        issue.message,
        `an amount of ${f.rest} has more decimals than ${f.currency} has (${f.decimals}), so it can't post exactly as given. Give it as ${full}. Nothing was saved.`,
        'part payments off: no part named'
      );
    } finally {
      settings.enablePartialPayment = true;
    }
  });

  test(`legacy ${label}: a write-off finer than the currency is refused; an exact one (${f.writeoffExact}) on the full settlement is taken: the signed rows at most one unit apart, the ledger exact`, async (t) => {
    const name = await legacy();
    t.equal(
      issueOf(
        await refused(() =>
          receipt(name, { amount: f.grand, writeoff: f.writeoffFiner })
        )
      ).code,
      'WRITE_OFF_TOO_PRECISE',
      'a finer write-off: never exempt'
    );
    const r = await receipt(name, {
      amount: f.grand,
      writeoff: f.writeoffExact,
    });
    const approval = await approve('Payment', r.payment.name);
    // Issue 263: the cash row is the money that moved, no longer the whole
    // amount with the write-off on its other side. Each signed row is still
    // rounded on its own (half to even), so for VND half a đồng with an odd
    // write-off reads Dr 1,000,000 and Dr 1 against Cr 1,000,000: 1 đồng
    // apart. A known exception, the lead's answer A of 2026-12-22 (it
    // replaces addendum 1 to reading decision 1): only an older file holds
    // such an amount (testFinerThanCurrency263), and the ledger below is
    // exact and balanced.
    const rows = approval.posting as Any[];
    const side = (k: 'debit' | 'credit') =>
      rows.reduce(
        (sum: bigint, l: Any) => sum + (parseUnits(String(l[k])) ?? 0n),
        0n
      );
    t.equal(
      formatUnits(side('debit') - side('credit')),
      exact(f.signedApart),
      `the signed rows: ${f.signedApart} apart`
    );
    const signedCash = rows.find((l: Any) => l.account === c.cash);
    t.deepEqual(
      [exact(signedCash.debit), exact(signedCash.credit)],
      [exact(f.shownMoved), exact('0')],
      `signed cash row: Dr ${f.shownMoved}, the money that moved, rounded`
    );
    await tool('submit_document', {
      schemaName: 'Payment',
      name: r.payment.name,
    });
    const moved = formatUnits(
      parseUnits(f.grand)! - parseUnits(f.writeoffExact)!
    );
    t.deepEqual(
      await ledger(r.payment.name),
      {
        [c.cash]: moved,
        [c.receivable]: `-${exact(f.grand)}`,
        [c.writeOff]: exact(f.writeoffExact),
      },
      'the ledger: exactly, the money moved being the finer rest'
    );
    t.equal(await owed(name), exact('0'), 'settled');
  });

  test(`legacy ${label}: with an exact write-off, nothing refuses it: alone and in a batch, asked for, approved and posted`, async (t) => {
    const make = async () => {
      const name = await legacy();
      const r = await receipt(name, {
        amount: f.grand,
        writeoff: f.writeoffExact,
      });
      return { name, pay: r.payment.name as string };
    };
    const human = {
      decision: 'approve' as const,
      approverId: 'human-1',
      approverKind: 'human' as const,
      reason: 'checked',
    };
    const posted = async (p: { name: string; pay: string }, how: string) => {
      const rows = await ledger(p.pay);
      t.equal(
        formatUnits(
          Object.values(rows).reduce((a, v) => a + (parseUnits(v) ?? 0n), 0n)
        ),
        exact('0'),
        `${how}: the ledger balances exactly`
      );
      t.equal(await owed(p.name), exact('0'), `${how}: settled`);
    };

    const one = await make();
    const { approval } = await tool('request_approval', {
      schemaName: 'Payment',
      name: one.pay,
    });
    const shown = async () => {
      const got = await T.read('get_approval', { id: approval.id });
      const a = got.approval ?? got;
      return [a.status, a.postsDifferently ?? null, a.cantPost ?? null];
    };
    t.deepEqual(await shown(), ['pending', null, null], 'alone: asked for');
    await decideApproval(fyo, approval.id, human, TOKEN);
    t.deepEqual(await shown(), ['approved', null, null], 'alone: approved');
    await tool('submit_document', { schemaName: 'Payment', name: one.pay });
    await posted(one, 'alone');

    const two = await make();
    const { batch } = await tool('request_batch_approval', {
      documents: [{ schemaName: 'Payment', name: two.pay }],
    });
    const batchShown = async () => {
      const b = (await T.read('get_batch_approval', { id: batch.id })) as Any;
      const x = b.batch ?? b;
      return {
        status: x.effectiveStatus,
        cantPost: x.cantPost ?? null,
        notCurrent: x.notCurrent ?? [],
        balanced: x.summary.balanced,
        unbalanced: x.summary.unbalanced,
        rounded: x.roundedApart?.difference ?? null,
      };
    };
    const asked = await batchShown();
    const none = f.signedApart === '0';
    t.deepEqual(
      asked,
      {
        status: 'pending',
        cantPost: null,
        notCurrent: [],
        balanced: none,
        unbalanced: [],
        rounded: none ? null : `${f.signedApart}.00`,
      },
      'batch: asked for; the totals apart are proved to be rounding'
    );
    await decideBatch(fyo, batch.id, human, TOKEN);
    t.equal((await batchShown()).status, 'approved', 'batch: approved');
    const out = await tool('submit_batch', { batchId: batch.id });
    t.ok(out.complete, 'batch: posted');
    await posted(two, 'batch');
  });

  test(`legacy ${label}: a partial draft is refused at request and decision naming the full settlement`, async (t) => {
    const name = await legacy();
    const partial = await draft(name, f.rest, [f.rest]);
    const full = `${inFull(
      name
    )}, or an exact part of it, such as ${f.restParts.join(
      ' or '
    )}, which leaves the rest outstanding`;
    const one = await refused(() =>
      tool('request_approval', { schemaName: 'Payment', name: partial })
    );
    t.equal(
      one.message,
      `name: Payment ${partial} can't post as it stands: The amount ${f.rest} has more decimals than ${f.currency} has (${f.decimals}), so this payment can't post exactly. Discard it (discard_draft) and draft it again with ${full}. No approval was requested.`,
      'request: the words'
    );
    t.deepEqual(
      [
        one.details?.paymentField,
        one.details?.invoice,
        one.details?.outstanding,
        one.details?.nearestBelow,
        one.details?.nearestAbove,
      ],
      ['amount', name, f.grand, f.restParts[0], f.restParts[1]],
      'request: details, the amount refused naming its invoice'
    );
    const { approval } = await beforeThisRound(() =>
      tool('request_approval', { schemaName: 'Payment', name: partial })
    );
    const err = await refused(() =>
      decideApproval(
        fyo,
        approval.id,
        {
          decision: 'approve',
          approverId: 'human-1',
          approverKind: 'human',
          reason: 'checked',
        },
        TOKEN
      )
    );
    t.ok(
      err.message.endsWith(`Then it is drafted again with ${full}.`),
      'decision: the full settlement named'
    );
  });

  test(`legacy ${label}: a refund against an older return names its balance as a positive amount; refunding it in full is the way out`, async (t) => {
    const sale = await T.posted(
      'SalesInvoice',
      c.customer,
      c.item,
      f.rate,
      '2026-03-01'
    );
    const paid = await receipt(sale, { amount: await owed(sale) });
    await approve('Payment', paid.payment.name);
    await tool('submit_document', {
      schemaName: 'Payment',
      name: paid.payment.name,
    });
    const note = await tool('create_draft_credit_note', {
      returnReason: 'Returned in full (synthetic)',
      invoiceType: 'SalesInvoice',
      invoice: sale,
      date: '2026-03-02',
    });
    await approve('SalesInvoice', note.name);
    await tool('submit_document', {
      schemaName: 'SalesInvoice',
      name: note.name,
    });
    // As a file from before the rounding holds it: the refund still owed
    // is finer, stored negative as a return's outstanding is.
    await stampLegacy(note.name, '-');
    t.equal(
      await owed(note.name),
      `-${exact(f.grand)}`,
      'a finer balance owed to the customer'
    );
    /** The core's own refund of the return: Pay, from cash, the magnitude. */
    const refund = async (amount?: string) => {
      const ret = await fyo.doc.getDoc('SalesInvoice', note.name, {
        skipDocumentCache: true,
      });
      const p = (ret as Any).getPayment();
      await p.set('account', c.cash);
      await p.set('paymentMethod', 'Cash');
      await p.set('date', '2026-03-05');
      if (amount) {
        await p.set('amount', fyo.pesa(amount));
        (p.for as Any[])[0].amount = fyo.pesa(amount);
      }
      await p.sync();
      return p.name as string;
    };
    const part = await refund(f.rest);
    const one = await refused(() =>
      tool('request_approval', { schemaName: 'Payment', name: part })
    );
    t.equal(
      one.details?.coreCode,
      'AMOUNT_TOO_PRECISE',
      'a finer part: refused'
    );
    t.equal(
      one.message,
      `name: Payment ${part} can't post as it stands: The amount ${
        f.rest
      } has more decimals than ${f.currency} has (${
        f.decimals
      }), so this payment can't post exactly. Discard it (discard_draft) and draft it again with ${inFull(
        note.name
      )}, or an exact part of it, such as ${f.restParts.join(
        ' or '
      )}, which leaves the rest outstanding. No approval was requested.`,
      'the words name the balance as a positive amount, the full settlement first'
    );
    t.notOk(
      one.message.includes(`-${f.grand}`),
      'no minus sign given as input'
    );
    t.deepEqual(
      [one.details?.invoice, one.details?.outstanding],
      [note.name, f.grand],
      'details: the return and its magnitude'
    );
    await tool('discard_draft', { schemaName: 'Payment', name: part });
    const full = await refund();
    t.equal(
      exact(((await fyo.doc.getDoc('Payment', full)) as Any).amount),
      exact(f.whole[0]),
      'the refund in full: a whole amount'
    );
    await approve('Payment', full);
    await tool('submit_document', { schemaName: 'Payment', name: full });
    t.deepEqual(
      await ledger(full),
      {
        [c.cash]: `-${exact(f.whole[0])}`,
        [c.receivable]: exact(f.grand),
        [roundOff()]: f.rounding.slice(1),
      },
      'refunded in full'
    );
    t.equal(
      await owed(note.name),
      exact('0'),
      'the return settled to exactly zero'
    );
  });

  test(`legacy ${label}: the amount help and the README name exact parts only with part payments on`, async (t) => {
    const help = JSON.stringify(
      (createDraftPayment.input as Any).properties?.amount ??
        createDraftPayment.input
    );
    t.ok(
      help.includes(
        'only when partial payments are enabled, exact parts of it below the outstanding'
      ),
      'the amount help'
    );
    const readme = readFileSync(join(__dirname, '..', 'README.md'), 'utf8');
    t.ok(
      readme.includes(
        'only where part payments are on, exact parts below what is owed'
      ),
      'the README'
    );
  });

  test(`legacy ${label}: partial, other-value and two-row drafts can't be requested (single, batch) nor approved when asked before this round`, async (t) => {
    const name = await legacy();
    const partial = await draft(name, f.rest, [f.rest]);
    const other = await draft(name, f.other, [f.other]);
    const tworows = await draft(name, f.grand, [f.rest, f.part]);
    for (const [pay, what] of [
      [partial, 'partial'],
      [other, 'another value'],
      [tworows, 'two rows for the invoice'],
    ]) {
      const one = await refused(() =>
        tool('request_approval', { schemaName: 'Payment', name: pay })
      );
      t.equal(one.details?.coreCode, 'AMOUNT_TOO_PRECISE', `${what}: single`);
      const b = await refused(() =>
        tool('request_batch_approval', {
          documents: [{ schemaName: 'Payment', name: pay }],
        })
      );
      t.equal(
        (b.details?.issues as Any[])[0].coreCode,
        'AMOUNT_TOO_PRECISE',
        `${what}: batch`
      );
    }
    const { approval } = await beforeThisRound(() =>
      tool('request_approval', { schemaName: 'Payment', name: tworows })
    );
    const err = await refused(() =>
      decideApproval(
        fyo,
        approval.id,
        {
          decision: 'approve',
          approverId: 'human-1',
          approverKind: 'human',
          reason: 'checked',
        },
        TOKEN
      )
    );
    t.equal(err.details?.reason, 'AMOUNT_TOO_PRECISE', 'pending: not approved');
    const b = await beforeThisRound(() =>
      tool('request_batch_approval', {
        documents: [{ schemaName: 'Payment', name: other }],
      })
    );
    const berr = await refused(() =>
      decideBatch(
        fyo,
        b.batch.id,
        {
          decision: 'approve',
          approverId: 'human-1',
          approverKind: 'human',
          reason: 'checked',
        },
        TOKEN
      )
    );
    t.equal(
      berr.details?.reason,
      'AMOUNT_TOO_PRECISE',
      'pending batch: not approved'
    );
  });

  test(`legacy ${label}: the core never exempts a finer write-off, nor a row that isn't the invoice's only one`, async (t) => {
    const name = await legacy();
    const withWriteOff = await draft(name, f.grand, [f.grand], f.writeoffFiner);
    const w = await refused(() =>
      tool('request_approval', { schemaName: 'Payment', name: withWriteOff })
    );
    t.deepEqual(
      [w.details?.coreCode, w.details?.paymentField],
      ['WRITE_OFF_TOO_PRECISE', 'writeoff'],
      'the amount is exempt, the write-off is not'
    );
    // The first row is all that is owed, but it is not the invoice's only
    // row: refused on it, not passed over.
    const two = await draft(name, f.twoAmount, f.twoRows);
    const r = await refused(() =>
      tool('request_approval', { schemaName: 'Payment', name: two })
    );
    t.deepEqual(
      [r.details?.coreCode, r.details?.paymentField, r.details?.row],
      ['AMOUNT_TOO_PRECISE', 'for', 0],
      'two rows for one invoice: the first row is refused'
    );
    t.equal(r.details?.outstanding, f.grand, 'the row names what is owed');
    t.ok(
      r.message.includes(
        `The amount ${f.grand} allocated to ${name} has more decimals than ${
          f.currency
        } has (${
          f.decimals
        }), so this payment can't post exactly. Discard it (discard_draft) and draft it again with ${inFull(
          name
        )}`
      ),
      'the row: the full settlement named'
    );
  });

  test(`legacy ${label}: the amount is exempt only for a payment of one invoice (a second invoice's row, even of nothing, ends it)`, async (t) => {
    const name = await legacy();
    const second = await T.posted(
      'SalesInvoice',
      c.customer,
      c.item,
      f.rate,
      '2026-03-01'
    );
    const p = fyo.doc.getNewDoc('Payment', {}, false);
    await p.set('party', c.customer);
    await p.set('paymentType', 'Receive');
    await p.set('date', '2026-03-05');
    await p.set('paymentMethod', 'Cash');
    await p.set('account', c.receivable);
    await p.set('paymentAccount', c.cash);
    await p.set('for', [
      {
        referenceType: 'SalesInvoice',
        referenceName: name,
        amount: fyo.pesa(f.grand),
      },
      {
        referenceType: 'SalesInvoice',
        referenceName: second,
        amount: fyo.pesa(0),
      },
    ]);
    await p.set('amount', fyo.pesa(f.grand));
    await p.sync();
    const r = await refused(() =>
      tool('request_approval', { schemaName: 'Payment', name: p.name })
    );
    t.deepEqual(
      [r.details?.coreCode, r.details?.paymentField],
      ['AMOUNT_TOO_PRECISE', 'amount'],
      'two invoices: the finer amount is refused'
    );
  });

  test(`legacy ${label}: the full settlement in a batch, and one asked for before this round, are approved`, async (t) => {
    const name = await legacy();
    const pay = await draft(name, f.grand, [f.grand]);
    const b = await tool('request_batch_approval', {
      documents: [{ schemaName: 'Payment', name: pay }],
    });
    const decided = await decideBatch(
      fyo,
      b.batch.id,
      {
        decision: 'approve',
        approverId: 'human-1',
        approverKind: 'human',
        reason: 'checked',
      },
      TOKEN
    );
    t.equal(decided.batch.status, 'approved', 'the batch');
    const posted = await tool('submit_batch', { batchId: b.batch.id });
    t.ok(posted, 'posted');
    t.equal(await owed(name), exact('0'), 'settled');

    const second = await legacy();
    const pending = await draft(second, f.grand, [f.grand]);
    // Asked for and left pending (a qualifying draft passes the request
    // check, so a request from before this round is the same), then decided.
    const { approval } = await tool('request_approval', {
      schemaName: 'Payment',
      name: pending,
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
    await tool('submit_document', { schemaName: 'Payment', name: pending });
    t.equal(
      await owed(second),
      exact('0'),
      'asked before: approved and posted'
    );
  });

  test(`legacy ${label}: an exemption never outlives the outstanding it matched`, async (t) => {
    const name = await legacy();
    const pay = await draft(name, f.grand, [f.grand]);
    await approve('Payment', pay);
    // Part is settled another way first: what is owed is now the rest.
    const first = await receipt(name, { amount: f.part });
    await approve('Payment', first.payment.name);
    await tool('submit_document', {
      schemaName: 'Payment',
      name: first.payment.name,
    });
    t.equal(await owed(name), exact(f.rest));
    const err = await refused(() =>
      tool('submit_document', { schemaName: 'Payment', name: pay })
    );
    t.equal(err.details?.coreCode, 'AMOUNT_TOO_PRECISE', 'refused at submit');
    t.deepEqual(await allLedger(pay), {}, 'nothing posted');
    t.equal(await owed(name), exact(f.rest), 'the rest still owed');
    // The rest itself, in full, is the exception again.
    const rest = await receipt(name, { amount: f.rest });
    await approve('Payment', rest.payment.name);
    await tool('submit_document', {
      schemaName: 'Payment',
      name: rest.payment.name,
    });
    t.equal(await owed(name), exact('0'), 'the rest settled in full');
  });
}

legacyBlock(
  'USD',
  {
    country: 'United States',
    companyName: 'Sample Older Books (synthetic)',
    bankName: 'Sample Bank',
  },
  {
    rate: '10.78',
    grand: '10.7755',
    whole: ['10.78'],
    rounding: '-0.0045',
    part: '5.00',
    rest: '5.7755',
    other: '10.7745',
    writeoffFiner: '0.005',
    writeoffExact: '0.77',
    shown: '10.78',
    shownMoved: '10.01',
    signedApart: '0',
    currency: 'USD',
    decimals: 2,
    restParts: ['5.77', '5.78'],
    // 10.78 is above what is owed: not named.
    otherParts: ['10.77'],
    above: '10.7865',
    twoRows: ['10.7755', '0.2245'],
    twoAmount: '11.00',
  }
);

legacyBlock(
  'VND',
  {
    country: 'Vietnam',
    companyName: 'Công ty TNHH Mẫu Sổ Cũ',
    currency: 'VND',
    chartOfAccounts: VN_CHART,
  },
  {
    rate: '1000001',
    grand: '1000000.5',
    whole: ['1000001', '1000000'],
    rounding: '-0.50',
    part: '400000',
    rest: '600000.5',
    other: '999999.5',
    writeoffFiner: '0.5',
    // Odd, against half a đồng: D-1's case.
    writeoffExact: '1',
    currency: 'VND',
    decimals: 0,
    restParts: ['600000', '600001'],
    otherParts: ['999999'],
    above: '1000001.5',
    twoRows: ['1000000.5', '0.5'],
    twoAmount: '1000001',
    // postingOf rounds with pesa's round: half to even.
    shown: '1000000.00',
    shownMoved: '1000000',
    signedApart: '1',
  }
);

test('teardown', (t) => {
  delete process.env.PACIOLI_APPROVER_TOKEN;
  t.end();
});
for (const fyo of OPEN) closeTestFyo(fyo, __filename);
