/**
 * Issue 254 (task da1): a discounted draft in a company with no discount
 * account never reaches an approval that says it will post.
 *
 * Before, request_approval signed the discount on the Round Off account
 * (buildPosting left the discount row out and the round-off row took the
 * difference), the page said "The draft still posts exactly this.", and
 * posting then refused it.
 *
 * - request_approval, request_batch_approval, and the decision to approve
 *   either, refuse such a draft with the reason posting gives, from the same
 *   check (Invoice.discountAccountMissing). Rejecting still works.
 * - An approval or batch already waiting, or approved, says so (`cantPost`,
 *   code DISCOUNT_ACCOUNT_MISSING), and never that it still posts the same.
 * - No draft's preview puts a discount on the round-off account.
 * - Unchanged: a draft's signed rows with the account set, one without a
 *   discount, Vietnam (its discount is in the lines), and a posted invoice
 *   (paid and cancelled without the account: issue 249's own spec).
 *
 * Companies, names and figures are made up (shared rule 9).
 */
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import { Invoice } from 'models/baseModels/Invoice/Invoice';
import test from 'tape';
import { closeTestFyo, getTestFyo, withReturnReason } from 'tests/helpers';
import { VN_CHART } from 'tests/vietnam';
import { parseCalendarDate } from 'utils/dates';
import { signedPostingState } from '../../ui/src/lib/view';
import {
  approvalContent,
  contentHashOf,
  decideApproval,
  describeApproval,
  getApproval,
  loadProjected,
} from '../approvals';
import {
  batchHashOf,
  decideBatch,
  describeBatch,
  getBatch,
  getBatchItems,
} from '../batches';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { handleApprovalsRequest } from '../approverHttp';
import { invoiceRefusal } from '../invoicePostable';
import { approvalsPostingGate } from '../postingGate';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
type Side = 'SalesInvoice' | 'PurchaseInvoice';
const TOKEN = 'test-approver-token-discount-account-254';
const SI = 'SalesInvoice' as const;
const PI = 'PurchaseInvoice' as const;
const CODE = 'DISCOUNT_ACCOUNT_MISSING';
const HUMAN = {
  approverId: 'human-1',
  approverKind: 'human' as const,
  reason: 'checked',
};
const REASON =
  /Discount Account is not set: (\S+) takes a discount of \$ ?50\.00, and it has no account to post to\./;

process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
delete process.env.PACIOLI_AGENT_TOOL_TOKEN;

function books(key: string) {
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  let seq = 0;
  const read = async (name: string, input: Record<string, unknown>) =>
    (await invokeAgentTool(fyo, name, input)).result as Any;
  const tool = (name: string, input: Record<string, unknown>) =>
    read(name, {
      idempotencyKey: `da1-${key}-${++seq}-abcdefgh`,
      agentId: 'da1-agent',
      reason: 'issue 254 test (synthetic)',
      ...input,
    });
  const refused = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
    } catch (err) {
      return err as AgentToolError & { details?: Any };
    }
    return { code: 'NOT REFUSED', message: '', details: {} as Any };
  };
  const leaf = async (filters: Record<string, unknown>, skip = 0) =>
    (
      (await fyo.db.getAllRaw('Account', {
        fields: ['name'],
        filters: { ...filters, isGroup: false },
        orderBy: 'name',
        order: 'asc',
      })) as { name: string }[]
    )[skip].name;
  const count = async (schema: string) =>
    (await fyo.db.getAllRaw(schema, { fields: ['name'] })).length;
  const settings = async (values: Record<string, unknown>) => {
    const doc = await fyo.doc.getDoc('AccountingSettings');
    await doc.setAndSync(values as Any);
  };
  /** As an older or imported file: its stored row removed too (pd2). */
  const clearAccount = async () => {
    await settings({ discountAccount: null });
    const rows = (await fyo.db.getAllRaw('SingleValue', {
      fields: ['name'],
      filters: { parent: 'AccountingSettings', fieldname: 'discountAccount' },
    })) as { name: string }[];
    for (const { name } of rows) await fyo.db.delete('SingleValue', name);
  };
  const c = {
    discount: '',
    roundOff: '',
    receivable: '',
    income: '',
    cash: '',
    customer: 'Sample Customer (synthetic)',
    supplier: 'Sample Supplier (synthetic)',
    item: 'Sample Service (synthetic)',
  };
  const setAccount = (account = c.discount) =>
    settings({ discountAccount: account });
  const setup = async (options: Record<string, unknown>) => {
    await setupInstance(
      ':memory:',
      await resolveSetupWizardOptions(fyo, {
        fiscalYearStart: '2026-01-01',
        ...options,
      } as Any),
      fyo
    );
    // Not the discount account itself, which the US chart has under income.
    c.income = await leaf({
      rootType: 'Income',
      name: ['!=', fyo.singles.AccountingSettings!.discountAccount ?? ''],
    });
    const expense = await leaf({ rootType: 'Expense' });
    await tool('create_party', { name: c.customer, role: 'Customer' });
    await tool('create_party', { name: c.supplier, role: 'Supplier' });
    await tool('create_item', {
      name: c.item,
      for: 'Both',
      itemType: 'Service',
      incomeAccount: c.income,
      expenseAccount: expense,
      tax: null,
    });
    await settings({ enableDiscounting: true });
    c.discount =
      (fyo.singles.AccountingSettings!.discountAccount as string) ||
      (await leaf({ rootType: 'Expense' }, 1));
    c.roundOff = fyo.singles.AccountingSettings!.roundOffAccount as string;
    c.receivable = await leaf({ accountType: 'Receivable' });
    c.cash = await leaf({ accountType: 'Cash' });
    await setAccount();
  };
  /** A sale of 1,000, less `discountAmount`, through the agent. */
  const sale = async (discountAmount?: string, rate = '1000') =>
    (
      await tool('create_draft_sales_invoice', {
        party: c.customer,
        date: '2026-03-01',
        items: [{ item: c.item, quantity: 1, rate, tax: null }],
        ...(discountAmount ? { discountAmount } : {}),
      })
    ).name as string;
  /** One made by the model: a 5% line discount, before or after tax. */
  const lineDiscounted = async (side: Side, discountAfterTax = false) => {
    const doc = fyo.doc.getNewDoc(side, {
      party: side === SI ? c.customer : c.supplier,
      date: parseCalendarDate('2026-03-01'),
      discountAfterTax,
      items: [
        {
          item: c.item,
          rate: fyo.pesa(1000),
          quantity: 1,
          itemDiscountPercent: 5,
        },
      ],
    } as Any);
    await doc.runFormulas();
    await doc.sync();
    return doc.name as string;
  };
  const request = async (name: string, schemaName: Side = SI) =>
    (await tool('request_approval', { schemaName, name })).approval
      .id as string;
  const requestBatch = async (...names: string[]) =>
    (
      await tool('request_batch_approval', {
        documents: names.map((name) => ({ schemaName: SI, name })),
      })
    ).batch.id as string;
  const decide = (id: string, decision: 'approve' | 'reject' = 'approve') =>
    decideApproval(fyo, id, { decision, ...HUMAN }, TOKEN);
  const decideB = (id: string, decision: 'approve' | 'reject' = 'approve') =>
    decideBatch(fyo, id, { decision, ...HUMAN }, TOKEN);
  const submit = (name: string, schemaName: Side = SI) =>
    tool('submit_document', { schemaName, name });
  const shown = async (id: string) =>
    (await describeApproval(fyo, (await getApproval(fyo, id))!)) as Any;
  const shownBatch = async (id: string, options: Any = {}) =>
    (await describeBatch(fyo, (await getBatch(fyo, id))!, {
      items: true,
      checkCurrent: true,
      ...options,
    })) as Any;
  const ledger = async (name: string) =>
    (
      (await fyo.db.getAllRaw('AccountingLedgerEntry', {
        fields: ['account', 'debit', 'credit'],
        filters: { referenceName: name },
        orderBy: 'account',
        order: 'asc',
      })) as Any[]
    ).map((r) => [r.account, Number(r.debit), Number(r.credit)]);
  /**
   * What `name` signs in a file from before this fix: its content with no
   * discount account, and the discount on Round Off.
   */
  const beforeFix = async (name: string) => {
    const doc = await loadProjected(fyo, SI, name);
    const content = approvalContent(doc, 'submit');
    const posting = [
      {
        account: c.receivable,
        party: c.customer,
        debit: '950.00',
        credit: '0.00',
      },
      {
        account: c.income,
        party: c.customer,
        debit: '0.00',
        credit: '1000.00',
      },
      {
        account: c.roundOff,
        party: c.customer,
        debit: '50.00',
        credit: '0.00',
      },
    ].sort((a, b) => a.account.localeCompare(b.account));
    return { content, contentHash: contentHashOf(content), posting };
  };
  /** Turns a waiting approval into one v0.4.38 asked for with no account. */
  const asBefore = async (id: string, name: string) => {
    const { content, contentHash, posting } = await beforeFix(name);
    await fyo.db.update('AgentApproval', {
      name: id,
      contentHash,
      snapshot: JSON.stringify(content),
      posting: JSON.stringify(posting),
    } as Any);
  };
  const batchAsBefore = async (id: string, name: string) => {
    const { content, contentHash, posting } = await beforeFix(name);
    const item = (await getBatchItems(fyo, id)).find((i) => i.name === name)!;
    await fyo.db.update('AgentApprovalBatchItem', {
      name: item.id,
      contentHash,
      snapshot: JSON.stringify(content),
      posting: JSON.stringify(posting),
    } as Any);
    await fyo.db.update('AgentApprovalBatch', {
      name: id,
      batchHash: batchHashOf((await getBatchItems(fyo, id)) as Any),
    } as Any);
  };
  /** The approver's page of an approval or batch, or a list (no id). */
  const page = async (id?: string) =>
    (await handleApprovalsRequest(
      {
        method: 'GET',
        ...(id ? { id } : {}),
        query: id ? { items: '1', snapshots: '1' } : { kind: 'all' },
        headers: { authorization: `Bearer ${TOKEN}` },
      } as Any,
      { getFyo: () => fyo }
    )) as { status: number; payload: Any };
  return {
    fyo,
    page,
    c,
    tool,
    read,
    refused,
    count,
    settings,
    clearAccount,
    setAccount,
    setup,
    sale,
    lineDiscounted,
    request,
    requestBatch,
    decide,
    decideB,
    submit,
    shown,
    shownBatch,
    ledger,
    asBefore,
    batchAsBefore,
  };
}

/* ------------------------------------------------------------------ */
/* United States: the discount posts to its own account                */
/* ------------------------------------------------------------------ */

const us = books('us');
{
  const b = us;
  const { fyo, c } = b;

  /** A discounted draft made while the account was set, then cleared. */
  const stranded = async () => {
    await b.setAccount();
    const name = await b.sale('50');
    await b.clearAccount();
    return name;
  };
  const cantPost = (view: Any) =>
    ((view.cantPost ?? []) as Any[]).map((x) => [x.name, x.code]);

  test('US: setup', async (t) => {
    await b.setup({
      country: 'United States',
      companyName: 'Synthetic Discount Co',
    });
    t.ok(c.discount && c.roundOff && c.discount !== c.roundOff, 'accounts');
  });

  test('US: request_approval refuses it with the reason posting gives, and the way out', async (t) => {
    const name = await stranded();
    const before = await b.count('AgentApproval');
    const asked = await b.refused(() => b.request(name));
    t.equal(asked.code, 'BUSINESS_RULE_VIOLATION', asked.message);
    t.match(asked.message, REASON, 'posting’s own reason');
    t.equal(REASON.exec(asked.message)?.[1], name, 'naming the invoice');
    t.equal(asked.details?.coreCode, CODE);
    t.match(asked.message, /update_accounting_settings/, 'how to set one');
    t.doesNotMatch(asked.message, /in Settings/, 'not a page that can’t');
    t.match(asked.message, /No approval was requested\.$/);
    t.equal(await b.count('AgentApproval'), before, 'nothing requested');

    const doc = (await fyo.doc.getDoc(SI, name, {
      skipDocumentCache: true,
    })) as Invoice;
    const posting = await b.refused(() => doc.submit());
    t.match(posting.message, REASON, 'posting refuses it with the same words');
    t.ok(
      asked.message.includes(posting.message),
      `the request says what posting says: ${posting.message}`
    );
    await b.setAccount();
    const id = await b.request(name);
    await b.decide(id);
    await b.submit(name);
    t.deepEqual(
      await b.ledger(name),
      [
        [c.discount, 50, 0],
        [c.income, 0, 1000],
        [c.receivable, 950, 0],
      ].sort((x, y) => String(x[0]).localeCompare(String(y[0]))),
      'with the account set it is asked for, approved and posted'
    );
  });

  test('US: a batch refuses it, naming it, and requests none', async (t) => {
    const name = await stranded();
    const plain = await b.sale();
    const before = await b.count('AgentApprovalBatch');
    const asked = await b.refused(() => b.requestBatch(plain, name));
    t.equal(asked.code, 'BUSINESS_RULE_VIOLATION', asked.message);
    t.match(asked.message, REASON);
    t.match(asked.message, /1 of 2 can't post/);
    t.deepEqual(
      (asked.details?.issues as Any[])?.map((i) => [i.field, i.coreCode]),
      [['documents[1].name', CODE]]
    );
    t.equal(await b.count('AgentApprovalBatch'), before, 'none requested');
    const id = await b.requestBatch(plain);
    t.ok(id, 'the one without a discount goes through alone');
  });

  test('US: one already waiting (asked for before this fix) says why, never "still posts exactly this"; it can only be rejected', async (t) => {
    await b.setAccount();
    const name = await b.sale('50');
    const id = await b.request(name);
    await b.clearAccount();
    await b.asBefore(id, name);

    const view = await b.shown(id);
    t.equal(view.current, true, 'its content is as it was asked for');
    t.deepEqual(cantPost(view), [[name, CODE]], 'it says it can’t post');
    t.match(String(view.cantPost?.[0]?.message), REASON);
    t.match(String(view.cantPost?.[0]?.discount), /50\.00$/);
    t.notEqual(signedPostingState(view), 'same');

    const no = await b.refused(() => b.decide(id));
    t.equal(no.code, 'BUSINESS_RULE_VIOLATION', no.message);
    t.match(no.message, REASON);
    t.match(no.message, /Nothing was approved/);
    t.equal((await getApproval(fyo, id))!.status, 'pending');
    await b.decide(id, 'reject');
    t.equal((await getApproval(fyo, id))!.status, 'rejected');
  });

  test('US: the account removed between the request and the approval', async (t) => {
    await b.setAccount();
    const name = await b.sale('50');
    const id = await b.request(name);
    t.equal((await b.shown(id)).cantPost, undefined, 'it can post');
    t.equal(signedPostingState(await b.shown(id)), 'same');
    await b.clearAccount();

    const view = await b.shown(id);
    t.deepEqual(cantPost(view), [[name, CODE]]);
    t.notEqual(signedPostingState(view), 'same');
    const no = await b.refused(() => b.decide(id));
    t.equal(no.code, 'BUSINESS_RULE_VIOLATION', no.message);
    t.match(no.message, REASON);

    await b.setAccount();
    t.equal((await b.shown(id)).cantPost, undefined, 'gone once it is set');
    await b.decide(id);
    await b.clearAccount();
    t.deepEqual(
      cantPost(await b.shown(id)),
      [[name, CODE]],
      'approved, not posted yet, removed again: said before Post'
    );
    const refusal = await b.refused(() => b.submit(name));
    t.equal(refusal.code, 'BUSINESS_RULE_VIOLATION', refusal.message);
    t.match(refusal.message, REASON, 'posting refuses it');
    t.match(refusal.message, /update_accounting_settings/, 'the agent’s step');
    t.deepEqual(await b.ledger(name), [], 'nothing posted');
    await b.setAccount();
    await b.submit(name);
    t.equal((await b.ledger(name)).length, 3, 'posts under its approval');
  });

  test('US: a batch waiting, asked for before this fix, and one whose account was removed', async (t) => {
    for (const older of [true, false]) {
      const label = older ? 'before the fix' : 'account removed';
      await b.setAccount();
      const name = await b.sale('50');
      const plain = await b.sale();
      const id = await b.requestBatch(plain, name);
      await b.clearAccount();
      if (older) await b.batchAsBefore(id, name);
      const view = await b.shownBatch(id);
      t.equal(view.integrity.ok, true, `${label}: intact`);
      t.deepEqual(cantPost(view), [[name, CODE]], `${label}: it says which`);
      const no = await b.refused(() => b.decideB(id));
      t.equal(no.code, 'BUSINESS_RULE_VIOLATION', no.message);
      t.match(no.message, REASON, label);
      t.match(no.message, /reject the batch/, label);
      t.equal((await getBatch(fyo, id))!.status, 'pending', label);
      if (older) {
        await b.decideB(id, 'reject');
        continue;
      }
      await b.setAccount();
      await b.decideB(id);
      await b.clearAccount();
      t.deepEqual(
        cantPost(
          await b.shownBatch(id, { checkCurrent: false, checkDisabled: true })
        ),
        [[name, CODE]],
        'approved: the page says so before Post'
      );
    }
  });

  test('US: no draft’s preview puts a discount on Round Off: sales, bills, before and after tax, a credit note', async (t) => {
    const drafts: [string, Side, string][] = [];
    await b.setAccount();
    for (const side of [SI, PI] as const)
      for (const after of [false, true])
        drafts.push([
          `${side}, a line discount ${after ? 'after' : 'before'} tax`,
          side,
          await b.lineDiscounted(side, after),
        ]);
    const sold = await b.sale('50');
    await b.decide(await b.request(sold));
    await b.submit(sold);
    const original = (await fyo.doc.getDoc(SI, sold)) as Invoice;
    const note = withReturnReason((await original.getReturnDoc()) as Any);
    note.date = parseCalendarDate('2026-03-02');
    await note.sync();
    drafts.push(['a credit note', SI, note.name as string]);

    for (const [label, side, name] of drafts) {
      await b.setAccount();
      const withIt = (await (
        (await loadProjected(fyo, side, name)) as Invoice
      ).getPosting())!;
      t.notOk(
        withIt.entries.some((e) => e.account === c.roundOff),
        `${label}: with the account, no Round Off row`
      );
      await b.clearAccount();
      const doc = (await loadProjected(fyo, side, name)) as Invoice;
      const none = await b.refused(() => doc.getPosting());
      t.match(none.message, /^Discount Account is not set: /, label);
      const asked = await b.refused(() => b.request(name, side));
      t.equal(asked.details?.coreCode, CODE, `${label}: not requested`);
    }
    const posted = (await fyo.doc.getDoc(SI, sold, {
      skipDocumentCache: true,
    })) as Invoice;
    t.ok(await posted.getPosting(), 'a posted invoice still reads');
  });

  test('US: a draft that can post signs the rows it did', async (t) => {
    await b.setAccount();
    const name = await b.sale('50');
    const view = await b.shown(await b.request(name));
    const row = (account: string, debit: string, credit: string) => ({
      account,
      party: c.customer,
      debit,
      credit,
    });
    t.deepEqual(
      view.posting,
      [
        row(c.discount, '50.00', '0.00'),
        row(c.income, '0.00', '1000.00'),
        row(c.receivable, '950.00', '0.00'),
      ].sort((x, y) => x.account.localeCompare(y.account)),
      'the discount on its account'
    );
    await b.clearAccount();
    const plain = await b.sale();
    const plainView = await b.shown(await b.request(plain));
    t.equal(plainView.posting.length, 2, 'no discount: no account needed');
    t.equal(signedPostingState(plainView), 'same');
    t.equal(plainView.cantPost, undefined);
    await b.setAccount();
  });

  test('US: a batch of three with two that can’t post names both, wherever they stand', async (t) => {
    await b.setAccount();
    const one = await b.sale('50');
    const two = await b.sale('50');
    await b.clearAccount();
    const asked = await b.refused(async () =>
      b.requestBatch(one, await b.sale(), two)
    );
    t.deepEqual(
      (asked.details?.issues as Any[])?.map((i) => [i.field, i.coreCode]),
      [
        ['documents[0].name', CODE],
        ['documents[2].name', CODE],
      ],
      asked.message
    );
  });

  test('US: one waiting or approved still opens, shows the rows that were signed, stays on the lists, and can be rejected', async (t) => {
    const signed = [
      [c.receivable, '950.00', '0.00'],
      [c.roundOff, '50.00', '0.00'],
      [c.income, '0.00', '1000.00'],
    ];
    const rows = (posting: Any[]) =>
      signed.filter(([account, debit, credit]) =>
        posting.some(
          (r) =>
            r.account === account && r.debit === debit && r.credit === credit
        )
      ).length;
    for (const status of ['pending', 'approved'] as const) {
      await b.setAccount();
      const alone = await b.sale('50');
      const inBatch = await b.sale('50');
      const id = await b.request(alone);
      const batch = await b.requestBatch(inBatch, await b.sale());
      await b.clearAccount();
      await b.asBefore(id, alone);
      await b.batchAsBefore(batch, inBatch);
      // As v0.4.38 approved it: this version no longer does.
      if (status === 'approved')
        for (const [schema, name] of [
          ['AgentApproval', id],
          ['AgentApprovalBatch', batch],
        ])
          await fyo.db.update(schema, { name, status } as Any);

      const one = await b.page(id);
      t.equal(one.status, 200, `${status}: the approval opens`);
      t.equal(rows(one.payload.approval.posting), 3, 'the rows it signed');
      t.deepEqual(cantPost(one.payload.approval), [[alone, CODE]], 'and why');
      const many = await b.page(batch);
      t.equal(many.status, 200, `${status}: the batch opens`);
      t.ok(
        many.payload.batch.items.some((i: Any) => i.name === inBatch) &&
          many.payload.batch.summary,
        'its documents and the summary that was signed'
      );
      t.deepEqual(cantPost(many.payload.batch), [[inBatch, CODE]], 'and why');

      const list = await b.page();
      t.equal(list.status, 200, `${status}: the approver’s list loads`);
      const text = JSON.stringify(list.payload);
      t.ok(text.includes(id) && text.includes(batch), 'with both');
      for (const [name, wanted] of [
        ['list_approvals', id],
        ['list_batch_approvals', batch],
        ['get_approval', id],
        ['get_batch_approval', batch],
      ])
        t.ok(
          JSON.stringify(
            await b.read(
              name,
              name.startsWith('get')
                ? {
                    id: wanted,
                    ...(name === 'get_batch_approval'
                      ? { checkCurrent: true }
                      : {}),
                  }
                : {}
            )
          ).includes(wanted),
          `${status}: ${name}`
        );
      if (status === 'approved') continue;
      await b.decide(id, 'reject');
      await b.decideB(batch, 'reject');
      t.deepEqual(
        [
          (await getApproval(fyo, id))!.status,
          (await getBatch(fyo, batch))!.status,
        ],
        ['rejected', 'rejected']
      );
    }
  });

  test('US: the account set after a request made before this fix: it reads as changed, and never posts on the old signature', async (t) => {
    await b.setAccount();
    const name = await b.sale('50');
    const other = await b.sale('50');
    const id = await b.request(name);
    const batch = await b.requestBatch(other);
    await b.clearAccount();
    await b.asBefore(id, name);
    await b.batchAsBefore(batch, other);
    await b.setAccount();

    const view = await b.shown(id);
    t.equal(view.effectiveStatus, 'stale', 'changed');
    t.equal(view.cantPost, undefined, 'it can post, but not as signed');
    t.notEqual(signedPostingState(view), 'same');
    t.equal((await b.shownBatch(batch)).effectiveStatus, 'stale');
    t.equal((await b.refused(() => b.decide(id))).code, 'APPROVAL_STALE');
    t.equal((await b.refused(() => b.decideB(batch))).code, 'APPROVAL_STALE');
    t.equal((await getApproval(fyo, id))!.status, 'pending');
    const posting = await b.refused(() => b.submit(name));
    t.notEqual(posting.code, 'NOT REFUSED', posting.message);
    t.deepEqual(await b.ledger(name), [], 'nothing posted');

    const again = await b.request(name);
    t.notEqual(again, id, 'asked again: a new approval');
    await b.decide(again);
    await b.submit(name);
    t.equal((await b.ledger(name)).length, 3, 'and that one posts');
  });

  test('US: rounding that belongs on Round Off stays there beside a discount with its account', async (t) => {
    await b.setAccount();
    const name = await b.sale('50', '1000.4');
    const doc = (await fyo.doc.getDoc(SI, name)) as Any;
    // A receivable at the whole dollar, as a rounded total has it.
    doc.baseGrandTotal = fyo.pesa(950);
    const rows = async () =>
      ((await doc.getPosting()) as Any).entries.map((e: Any) => [
        e.account,
        e.debit.round(2),
        e.credit.round(2),
      ]);
    const withIt = await rows();
    t.deepEqual(
      withIt,
      [
        [c.receivable, '950.00', '0.00'],
        [c.income, '0.00', '1000.40'],
        [c.discount, '50.00', '0.00'],
        [c.roundOff, '0.40', '0.00'],
      ],
      'the 40 cents are rounding, the 50 a discount'
    );
    fyo.doc.removeFromCache(SI, name);
  });

  /* L-1: two other checks posting makes */

  const RETURN = 'RETURN_PAST_INVOICE';
  const SOURCE = 'INVOICE_SOURCE_GONE';
  const post = async (name: string, schemaName: Any = SI) => {
    const id = await b.request(name, schemaName);
    await b.decide(id);
    await b.submit(name, schemaName);
  };
  const creditNote = async (sold: string) => {
    const original = (await fyo.doc.getDoc(SI, sold)) as Invoice;
    const note = withReturnReason((await original.getReturnDoc()) as Any);
    note.date = parseCalendarDate('2026-03-02');
    await note.sync();
    return note.name as string;
  };

  test('US: a credit note for goods already returned', async (t) => {
    await b.setAccount();
    const sold = await b.sale();
    await post(sold);
    const [first, second, third] = [
      await creditNote(sold),
      await creditNote(sold),
      await creditNote(sold),
    ];
    // Each fits alone; the two together don't: posting would stop at the
    // second, so the batch isn't asked for (issue 288).
    const both = await b.refused(() => b.requestBatch(first, second));
    t.equal(both.details?.issues?.[0]?.coreCode, RETURN, both.message);
    t.ok(
      both.message.includes(`This batch posts ${first} first`),
      'it names the one that posts first'
    );

    const waiting = await b.request(second);
    const batch = await b.requestBatch(third, await b.sale());
    await post(first);
    const asked = await b.refused(() => b.request(third));
    t.equal(asked.code, 'BUSINESS_RULE_VIOLATION', asked.message);
    t.equal(asked.details?.coreCode, RETURN);
    t.match(asked.message, /returns more than is still unreturned on /);
    const doc = (await fyo.doc.getDoc(SI, third, {
      skipDocumentCache: true,
    })) as Invoice;
    const posting = await b.refused(() => doc.submit());
    t.ok(
      asked.message.includes(posting.message),
      `posting’s own words: ${posting.message}`
    );
    t.equal(
      (await b.refused(async () => b.requestBatch(await b.sale(), third)))
        .details?.issues?.[0]?.coreCode,
      RETURN,
      'nor in a batch'
    );
    const view = await b.shown(waiting);
    t.deepEqual(cantPost(view), [[second, RETURN]], 'one waiting says so');
    t.notEqual(signedPostingState(view), 'same');
    t.deepEqual(cantPost(await b.shownBatch(batch)), [[third, RETURN]]);
    t.equal(
      (await b.refused(() => b.decide(waiting))).details?.coreCode,
      RETURN
    );
    t.equal(
      (await b.refused(() => b.decideB(batch))).details?.coreCode,
      RETURN
    );
    await b.decide(waiting, 'reject');
    await b.decideB(batch, 'reject');

    // A till session is asked for as today: its sales post before a return.
    const till = await loadProjected(fyo, SI, third);
    t.equal((await invoiceRefusal(till))?.code, RETURN);
    (till as Any).tillSession = 'TILL-S-1';
    t.equal(await invoiceRefusal(till), null, 'a till’s return isn’t asked');
  });

  test('US: an invoice whose receipt is cancelled, or posts before it in the same batch', async (t) => {
    await b.settings({ enableInventory: true });
    await b.tool('create_item', {
      name: 'Sample Goods (synthetic)',
      for: 'Both',
      itemType: 'Product',
      trackItem: true,
      incomeAccount: c.income,
      tax: null,
    });
    await b.tool('create_location', { name: 'Sample Shelf (synthetic)' });
    const receive = async () =>
      (
        await b.tool('create_draft_purchase_receipt', {
          party: c.supplier,
          date: '2026-03-01',
          items: [
            {
              item: 'Sample Goods (synthetic)',
              quantity: 2,
              location: 'Sample Shelf (synthetic)',
              rate: '10.00',
            },
          ],
        })
      ).name as string;
    const PR = 'PurchaseReceipt';
    const gone = await receive();
    await post(gone, PR);
    const bill = (await b.tool('draft_invoice_from_receipt', { receipt: gone }))
      .name as string;
    const waiting = await b.request(bill, PI);
    const cancel = (
      await b.tool('request_approval', {
        schemaName: PR,
        name: gone,
        action: 'cancel',
      })
    ).approval.id as string;
    await b.decide(cancel);
    await b.tool('cancel_document', { schemaName: PR, name: gone });

    const asked = await b.refused(() => b.request(bill, PI));
    t.equal(asked.details?.coreCode, SOURCE, asked.message);
    t.match(asked.message, /which is cancelled: it would bill goods sent back/);
    t.deepEqual(cantPost(await b.shown(waiting)), [[bill, SOURCE]]);
    t.equal(
      (await b.refused(() => b.decide(waiting))).details?.coreCode,
      SOURCE
    );
    await b.decide(waiting, 'reject');

    // The receipt and its bill in one batch: the receipt posts first.
    const receipt = await receive();
    const own = fyo.doc.getNewDoc(PI, {
      party: c.supplier,
      date: parseCalendarDate('2026-03-01'),
      items: [
        {
          item: 'Sample Goods (synthetic)',
          quantity: 2,
          rate: fyo.pesa(10),
        },
      ],
    } as Any);
    await own.sync();
    await fyo.db.update(PI, { name: own.name, backReference: receipt } as Any);
    fyo.doc.removeFromCache(PI, own.name as string);
    const documents = [
      { schemaName: PR, name: receipt },
      { schemaName: PI, name: own.name },
    ];
    const wrong = await b.refused(() =>
      b.tool('request_batch_approval', { documents: [...documents].reverse() })
    );
    t.equal(
      wrong.details?.issues?.[0]?.coreCode,
      SOURCE,
      'the bill first: it would post before its receipt'
    );
    const { batch } = await b.tool('request_batch_approval', { documents });
    t.equal(
      (await b.shownBatch(batch.id)).cantPost,
      undefined,
      'waiting: nothing stops it'
    );
    await b.decideB(batch.id);
    const out = await b.tool('submit_batch', { batchId: batch.id });
    t.ok(out.complete, `it posts: ${JSON.stringify(out.stoppedAt)}`);
  });
}

/* ------------------------------------------------------------------ */
/* Vietnam: the discount is in the lines, and needs no account         */
/* ------------------------------------------------------------------ */

const vn = books('vn');
{
  const b = vn;
  test('Vietnam: a discount before tax needs no account: asked for, approved and posted as before', async (t) => {
    await b.setup({
      country: 'Vietnam',
      companyName: 'Công ty TNHH Mẫu Chiết Khấu',
      currency: 'VND',
      chartOfAccounts: VN_CHART,
    });
    await b.clearAccount();
    const name = await b.sale('50000', '1000000');
    const id = await b.request(name);
    const view = await b.shown(id);
    t.deepEqual(
      view.posting.map((r: Any) => [
        r.account,
        Number(r.debit),
        Number(r.credit),
      ]),
      [
        [b.c.receivable, 950000, 0],
        [b.c.income, 0, 950000],
      ].sort((x, y) => String(x[0]).localeCompare(String(y[0]))),
      'net of the discount'
    );
    t.equal(view.cantPost, undefined);
    t.equal(signedPostingState(view), 'same');
    await b.decide(id);
    await b.submit(name);
    const other = await b.sale('50000', '1000000');
    const batch = await b.requestBatch(other);
    await b.decideB(batch);
    t.equal((await getBatch(b.fyo, batch))!.status, 'approved');
  });

  test('Vietnam: one after tax does: refused, as posting refuses it', async (t) => {
    await b.setAccount();
    const name = await b.lineDiscounted(SI, true);
    await b.clearAccount();
    const asked = await b.refused(() => b.request(name));
    t.equal(asked.details?.coreCode, CODE, asked.message);
  });
}

for (const [i, b] of [us, vn].entries())
  closeTestFyo(b.fyo, `${__filename}-${i}`);
