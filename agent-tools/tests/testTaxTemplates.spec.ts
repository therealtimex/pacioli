/**
 * Tax templates (#8) on a synthetic Indian company: create and change a
 * template, refusals naming the field, drafts using it on lines, a used
 * template frozen, and the tax on posted invoices equal to the tax accounts'
 * movement. Every change is a recorded configuration change (AuditRecord
 * TaxTemplateAdded / TaxTemplateChanged).
 */
import test from 'tape';
import { closeTestFyo, getTestFyo, setupTestFyo } from 'tests/helpers';
import { configAuditName } from '../auditLog';
import { handleApprovalsRequest } from '../approverHttp';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { AGENT_TOOLS } from '../registry';
import { handleViewRequest } from '../viewHttp';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';

const APPROVER_TOKEN = 'test-approver-token-taxtemplates-0123';

const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupTestFyo(fyo, __filename);

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const who = { agentId: 'tax-agent', reason: 'tax template test' };
let seq = 0;
const k = (label: string) => `taxtpl-${label}-${++seq}`;

async function run(tool: string, input: Record<string, unknown>): Promise<Any> {
  return (await invokeAgentTool(fyo, tool, input)).result;
}
async function fails(
  tool: string,
  input: Record<string, unknown>
): Promise<AgentToolError> {
  try {
    await invokeAgentTool(fyo, tool, input);
  } catch (err) {
    if (err instanceof AgentToolError) return err;
    throw err;
  }
  throw new Error(`${tool} unexpectedly succeeded`);
}
const fieldOf = (err: AgentToolError) =>
  (err.details?.field as string | undefined) ??
  (err.details?.issues as { field: string }[] | undefined)?.[0]?.field;

async function audits(targetName: string) {
  return (await fyo.db.getAllRaw('AuditRecord', {
    fields: ['name', 'source', 'kind', 'before', 'after', 'note'],
    filters: { targetType: 'Tax', targetName },
    orderBy: 'created',
    order: 'asc',
  })) as Record<string, string>[];
}

async function decide(id: string) {
  const out = await handleApprovalsRequest(
    {
      method: 'POST',
      id,
      action: 'decide',
      body: {
        decision: 'approve',
        approverId: 'human-1',
        approverKind: 'human',
        reason: 'checked',
      },
      headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
    },
    { getFyo: () => fyo }
  );
  if (out.status !== 200) throw new Error(JSON.stringify(out.payload));
}

async function post(schemaName: string, name: string) {
  const req = await run('request_approval', {
    idempotencyKey: k('r'),
    ...who,
    schemaName,
    name,
  });
  await decide(req.approval.id);
  return run('submit_document', {
    idempotencyKey: k('s'),
    ...who,
    schemaName,
    name,
  });
}

const view = async (query: Record<string, string>) =>
  (await handleViewRequest(
    {
      method: 'GET',
      route: 'tax-templates',
      query,
      headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
    },
    { getFyo: () => fyo }
  )) as Any;

const rows = (t: Any) =>
  (t.details as Any[]).map((d) => [d.account, d.rate, d.paymentAccount]);

test('setup: parties, items, extra tax accounts', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  for (const [name, role] of [
    ['Tax Customer', 'Customer'],
    ['Tax Supplier', 'Supplier'],
  ]) {
    await run('create_party', { idempotencyKey: k('p'), ...who, name, role });
  }
  for (const name of ['Tax Widget', 'Tax Gadget']) {
    await run('create_item', {
      idempotencyKey: k('i'),
      ...who,
      name,
      for: 'Both',
      itemType: 'Service',
      incomeAccount: 'Sales',
      expenseAccount: 'Cost of Goods Sold',
      tax: null,
      rate: '100',
    });
  }
  await run('create_account', {
    idempotencyKey: k('a'),
    ...who,
    name: 'Test Tax Off',
    parentAccount: 'Duties and Taxes',
    isGroup: false,
  });
  await run('set_account_disabled', {
    idempotencyKey: k('a'),
    ...who,
    account: 'Test Tax Off',
    disabled: true,
  });
  await run('create_account', {
    idempotencyKey: k('a'),
    ...who,
    name: 'Test Tax USD',
    parentAccount: 'Duties and Taxes',
    isGroup: false,
    currency: 'USD',
  });
  await run('create_account', {
    idempotencyKey: k('a'),
    ...who,
    name: 'Test Tax Withheld',
    parentAccount: 'Duties and Taxes',
    isGroup: false,
  });
  t.pass('ready');
});

test('get_tax_templates: the seeded templates, their rows and use', async (t) => {
  const all = await run('get_tax_templates', {});
  const names = (all.templates as Any[]).map((x) => x.name);
  t.ok(names.includes('GST-18') && names.includes('IGST-5'), 'GST templates');
  const [gst] = (await run('get_tax_templates', { name: 'gst-18' })).templates;
  t.equal(gst.name, 'GST-18', 'found without regard to case');
  t.deepEqual(
    rows(gst),
    [
      ['CGST', 9, null],
      ['SGST', 9, null],
    ],
    'rows'
  );
  t.equal(gst.totalRate, 18, 'total rate');
  t.deepEqual(
    [gst.frozen, gst.lineCount, gst.usedBy, gst.reserved],
    [false, 0, [], false],
    'unused'
  );
  const missing = await fails('get_tax_templates', { name: 'No Such Tax' });
  t.deepEqual([missing.code, fieldOf(missing)], ['NOT_FOUND', 'name']);
  t.end();
});

test('create_tax_template: refusals name the field', async (t) => {
  const make = (input: Record<string, unknown>) =>
    fails('create_tax_template', {
      idempotencyKey: k('bad'),
      ...who,
      name: 'Test Bad',
      details: [{ account: 'CGST', rate: '5' }],
      ...input,
    });
  const cases: [string, Record<string, unknown>, string, string][] = [
    ['a taken name, other case', { name: 'gst-18' }, 'name', 'CONFLICT'],
    ['a Vietnam VAT name', { name: 'VAT-10-OUT' }, 'name', 'VALIDATION_ERROR'],
    [
      'a Vietnam VAT name, lower case',
      { name: 'vat-kct-in' },
      'name',
      'VALIDATION_ERROR',
    ],
    ['no rows', { details: [] }, 'details', 'VALIDATION_ERROR'],
    [
      'rate over 100',
      { details: [{ account: 'CGST', rate: '101' }] },
      'details[0].rate',
      'VALIDATION_ERROR',
    ],
    [
      'rate not a number',
      { details: [{ account: 'CGST', rate: 'ten' }] },
      'details[0].rate',
      'VALIDATION_ERROR',
    ],
    [
      'rate as a JSON number',
      { details: [{ account: 'CGST', rate: 5 }] },
      'details[0].rate',
      'VALIDATION_ERROR',
    ],
    [
      'negative rate',
      { details: [{ account: 'CGST', rate: '-5' }] },
      'details[0].rate',
      'VALIDATION_ERROR',
    ],
    // #120 SG9b (the verifier's S3-1): a rate below 0 passes only in a
    // Singapore company's TXCA and TXRC-TS; in this Indian company, never.
    [
      'negative rate under TXCA, outside Singapore',
      { name: 'TXCA', details: [{ account: 'CGST', rate: '-5' }] },
      'details[0].rate',
      'VALIDATION_ERROR',
    ],
    [
      'negative rate under txrc-ts, outside Singapore',
      { name: 'txrc-ts', details: [{ account: 'CGST', rate: '-5' }] },
      'details[0].rate',
      'VALIDATION_ERROR',
    ],
    [
      'unknown account',
      { details: [{ account: 'No Such Account', rate: '5' }] },
      'details[0].account',
      'NOT_FOUND',
    ],
    [
      'a group',
      { details: [{ account: 'Duties and Taxes', rate: '5' }] },
      'details[0].account',
      'VALIDATION_ERROR',
    ],
    [
      'an income account',
      { details: [{ account: 'Sales', rate: '5' }] },
      'details[0].account',
      'VALIDATION_ERROR',
    ],
    [
      'a receivable',
      { details: [{ account: 'Debtors', rate: '5' }] },
      'details[0].account',
      'VALIDATION_ERROR',
    ],
    [
      'cash',
      { details: [{ account: 'Cash', rate: '5' }] },
      'details[0].account',
      'VALIDATION_ERROR',
    ],
    [
      'disabled',
      { details: [{ account: 'Test Tax Off', rate: '5' }] },
      'details[0].account',
      'VALIDATION_ERROR',
    ],
    [
      'another currency',
      { details: [{ account: 'Test Tax USD', rate: '5' }] },
      'details[0].account',
      'VALIDATION_ERROR',
    ],
    [
      'one account twice',
      {
        details: [
          { account: 'CGST', rate: '5' },
          { account: 'CGST', rate: '2' },
        ],
      },
      'details[1].account',
      'VALIDATION_ERROR',
    ],
    [
      'payment account = account',
      { details: [{ account: 'CGST', rate: '5', paymentAccount: 'CGST' }] },
      'details[0].paymentAccount',
      'VALIDATION_ERROR',
    ],
    [
      'a payable as the payment account',
      {
        details: [
          { account: 'CGST', rate: '5' },
          { account: 'SGST', rate: '5', paymentAccount: 'Creditors' },
        ],
      },
      'details[1].paymentAccount',
      'VALIDATION_ERROR',
    ],
    [
      'an unknown row key',
      { details: [{ account: 'CGST', rate: '5', payment_account: 'SGST' }] },
      'details[0].payment_account',
      'VALIDATION_ERROR',
    ],
  ];
  for (const [label, input, field, code] of cases) {
    const err = await make(input);
    t.deepEqual([fieldOf(err), err.code], [field, code], label);
  }
  const taken = await make({ name: 'gst-18' });
  t.ok(/letter case/.test(taken.message), 'says the case differs');
  t.equal(taken.details?.taxCode, 'TAX_TEMPLATE_EXISTS');
  t.equal(
    (taken.details?.existing as Any).name,
    'GST-18',
    'names the existing one'
  );
  const vat = await make({ name: 'VAT-10-OUT' });
  t.equal(vat.details?.taxCode, 'RESERVED_NAME');
  t.notOk(await fyo.db.exists('Tax', 'Test Bad'), 'nothing created');
  t.end();
});

test('create_tax_template: two rows, recorded, idempotent', async (t) => {
  const input = {
    idempotencyKey: k('create'),
    ...who,
    name: 'Test Split 7',
    details: [
      { account: 'CGST', rate: '4' },
      { account: 'SGST', rate: '3' },
    ],
  };
  const made = await run('create_tax_template', input);
  t.deepEqual(
    rows(made),
    [
      ['CGST', 4, null],
      ['SGST', 3, null],
    ],
    'rows'
  );
  t.deepEqual(
    [made.totalRate, made.changed, made.frozen],
    [7, true, false],
    'total, changed, not frozen'
  );
  const [rec] = await audits('Test Split 7');
  t.equal(rec.name, made.auditRecord, 'the audit record');
  t.deepEqual(
    [rec.kind, rec.source],
    ['TaxTemplateAdded', 'create_tax_template']
  );
  t.equal(rec.note, 'create_tax_template by tax-agent: tax template test');
  t.equal(JSON.parse(rec.before), null, 'before: none');
  t.deepEqual(
    JSON.parse(rec.after).details.map((d: Any) => [d.account, d.rate]),
    [
      ['CGST', 4],
      ['SGST', 3],
    ],
    'after: the rows'
  );
  const again = await run('create_tax_template', input);
  t.deepEqual(again, made, 'the same key: the same result');
  t.equal((await audits('Test Split 7')).length, 1, 'one record');

  // A payment account (open again since core-dev's rounding fix, a5ad6ee4).
  const withheld = await run('create_tax_template', {
    idempotencyKey: k('create'),
    ...who,
    name: 'Test Withholding 2',
    details: [
      { account: 'IGST', rate: '2', paymentAccount: 'Test Tax Withheld' },
    ],
  });
  t.deepEqual(
    rows(withheld),
    [['IGST', 2, 'Test Tax Withheld']],
    'payment account kept'
  );
  const plain = await run('create_tax_template', {
    idempotencyKey: k('create'),
    ...who,
    name: 'Test Withholding 3',
    details: [{ account: 'IGST', rate: '2', paymentAccount: null }],
  });
  t.deepEqual(rows(plain), [['IGST', 2, null]], 'paymentAccount null: none');
  t.end();
});

test('update_tax_template: an unused template changes, drafts see the new rows', async (t) => {
  // Load it into the document cache, as an invoice does (Invoice.getTax).
  await fyo.doc.getDoc('Tax', 'Test Split 7');
  const out = await run('update_tax_template', {
    idempotencyKey: k('upd'),
    ...who,
    template: 'test split 7',
    details: [
      { account: 'CGST', rate: '3.5' },
      { account: 'SGST', rate: '3.5' },
    ],
  });
  t.deepEqual(
    rows(out),
    [
      ['CGST', 3.5, null],
      ['SGST', 3.5, null],
    ],
    'rows replaced'
  );
  t.equal(out.changed, true);
  const recs = await audits('Test Split 7');
  t.equal(recs.length, 2, 'a second record');
  t.deepEqual(
    [recs[1].kind, recs[1].name],
    ['TaxTemplateChanged', out.auditRecord]
  );
  t.deepEqual(
    JSON.parse(recs[1].before).details.map((d: Any) => d.rate),
    [4, 3],
    'before'
  );
  t.deepEqual(
    JSON.parse(recs[1].after).details.map((d: Any) => d.rate),
    [3.5, 3.5],
    'after'
  );

  const same = await run('update_tax_template', {
    idempotencyKey: k('upd'),
    ...who,
    template: 'Test Split 7',
    details: [
      { account: 'CGST', rate: '3.50' },
      { account: 'SGST', rate: '3.5' },
    ],
  });
  t.deepEqual(
    [same.changed, same.auditRecord],
    [false, null],
    'the same rows: no change'
  );
  t.equal((await audits('Test Split 7')).length, 2, 'no record');

  const draft = await run('create_draft_sales_invoice', {
    idempotencyKey: k('si'),
    ...who,
    party: 'Tax Customer',
    date: '2026-06-01',
    items: [
      { item: 'Tax Widget', quantity: 2, rate: '100', tax: 'Test Split 7' },
    ],
  });
  t.deepEqual(
    (draft.taxes as Any[]).map((x) => [x.account, x.amount]),
    [
      ['CGST', '7.00'],
      ['SGST', '7.00'],
    ],
    'a draft computes with the new rows'
  );
  t.equal(draft.grandTotal, '214.00');
  t.end();
});

test('a failure part-way leaves the template and its rows as they were', async (t) => {
  await run('create_tax_template', {
    idempotencyKey: k('create'),
    ...who,
    name: 'Test Rollback',
    details: [{ account: 'IGST', rate: '5' }],
  });
  await fyo.doc.getDoc('Tax', 'Test Rollback');
  const key = k('upd-fail');
  // An AuditRecord already holding the name the update would write.
  await fyo.doc
    .getNewDoc('AuditRecord', {
      name: configAuditName(key, 'Test Rollback'),
      run: 'test',
      source: 'test',
      kind: 'SettingChanged',
      targetType: 'Test',
      targetName: 'Test',
    })
    .sync();
  let failed = false;
  try {
    await invokeAgentTool(fyo, 'update_tax_template', {
      idempotencyKey: key,
      ...who,
      template: 'Test Rollback',
      details: [{ account: 'IGST', rate: '12' }],
    });
  } catch {
    failed = true;
  }
  t.ok(failed, 'the update failed');
  const [now] = (await run('get_tax_templates', { name: 'Test Rollback' }))
    .templates;
  t.deepEqual(rows(now), [['IGST', 5, null]], 'rows as before');
  const cached = await fyo.doc.getDoc('Tax', 'Test Rollback');
  t.deepEqual(
    (cached.details as Any[]).map((d) => d.rate),
    [5],
    'the cached template as before'
  );
  t.equal((await audits('Test Rollback')).length, 1, 'only the create record');

  const createKey = k('create-fail');
  await fyo.doc
    .getNewDoc('AuditRecord', {
      name: configAuditName(createKey, 'Test Never'),
      run: 'test',
      source: 'test',
      kind: 'SettingChanged',
      targetType: 'Test',
      targetName: 'Test',
    })
    .sync();
  const err = await invokeAgentTool(fyo, 'create_tax_template', {
    idempotencyKey: createKey,
    ...who,
    name: 'Test Never',
    details: [{ account: 'IGST', rate: '5' }],
  }).catch((e: unknown) => e);
  t.ok(err instanceof Error, 'the create failed');
  t.notOk(await fyo.db.exists('Tax', 'Test Never'), 'no template');
  t.equal(
    (
      (await fyo.db.getAllRaw('TaxDetail', {
        fields: ['name'],
        filters: { parent: 'Test Never' },
      })) as unknown[]
    ).length,
    0,
    'no rows'
  );
  t.end();
});

test('a used template is frozen; posted tax equals the tax accounts’ movement', async (t) => {
  const tpl = (name: string) =>
    run('get_tax_templates', { name }).then((r) => r.templates[0]);
  const draftUsed = await tpl('Test Split 7');
  t.equal(draftUsed.frozen, true, 'a draft line freezes it');
  t.equal(draftUsed.usedBy[0].status, 'draft');

  const refused = await fails('update_tax_template', {
    idempotencyKey: k('upd'),
    ...who,
    template: 'Test Split 7',
    details: [{ account: 'CGST', rate: '7' }],
  });
  t.deepEqual(
    [refused.code, fieldOf(refused), refused.details?.taxCode],
    ['CONFLICT', 'template', 'TAX_TEMPLATE_IN_USE'],
    'refused while a draft uses it'
  );
  t.ok(/1 draft/.test(refused.message), 'says a draft uses it');

  // Post the draft of the last test, and two more invoices.
  const sales = (
    (await fyo.db.getAllRaw('SalesInvoiceItem', {
      fields: ['parent'],
      filters: { tax: 'Test Split 7' },
    })) as { parent: string }[]
  ).map((r) => r.parent);
  const posted: { schemaName: string; name: string; sign: number }[] = [];
  for (const name of sales) {
    await post('SalesInvoice', name);
    posted.push({ schemaName: 'SalesInvoice', name, sign: 1 });
  }
  const s2 = await run('create_draft_sales_invoice', {
    idempotencyKey: k('si'),
    ...who,
    party: 'Tax Customer',
    date: '2026-06-03',
    items: [
      { item: 'Tax Widget', quantity: 3, rate: '33.33', tax: 'Test Split 7' },
      { item: 'Tax Gadget', quantity: 1, rate: '19.99', tax: 'GST-18' },
    ],
  });
  await post('SalesInvoice', s2.name);
  posted.push({ schemaName: 'SalesInvoice', name: s2.name, sign: 1 });
  const p1 = await run('create_draft_purchase_invoice', {
    idempotencyKey: k('pi'),
    ...who,
    party: 'Tax Supplier',
    date: '2026-06-04',
    items: [
      { item: 'Tax Widget', quantity: 5, rate: '41.17', tax: 'Test Split 7' },
    ],
  });
  await post('PurchaseInvoice', p1.name);
  posted.push({ schemaName: 'PurchaseInvoice', name: p1.name, sign: -1 });

  // Each posted invoice: its tax rows, by account, equal what its ledger
  // rows moved on that account (credit for a sale, debit for a purchase).
  const totals = new Map<string, number>();
  for (const { schemaName, name, sign } of posted) {
    const doc = await fyo.doc.getDoc(schemaName, name);
    const byAccount = new Map<string, number>();
    for (const row of doc.taxes as Any[]) {
      const amount = Number((row.amount as Any).float);
      byAccount.set(row.account, (byAccount.get(row.account) ?? 0) + amount);
      totals.set(row.account, (totals.get(row.account) ?? 0) + sign * amount);
    }
    for (const [account, amount] of byAccount) {
      const ale = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
        fields: ['debit', 'credit'],
        filters: { referenceName: name, account, reverted: false },
      })) as { debit: string; credit: string }[];
      const moved =
        sign *
        ale.reduce((sum, r) => sum + Number(r.credit) - Number(r.debit), 0);
      t.equal(moved.toFixed(2), amount.toFixed(2), `${name}: ${account}`);
    }
  }
  // And over the books: each tax account's movement is the invoices' tax.
  for (const [account, total] of totals) {
    const ale = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
      fields: ['debit', 'credit'],
      filters: { account, reverted: false },
    })) as { debit: string; credit: string }[];
    const moved = ale.reduce(
      (sum, r) => sum + Number(r.credit) - Number(r.debit),
      0
    );
    t.equal(moved.toFixed(2), total.toFixed(2), `${account}: whole movement`);
  }

  const postedUse = await tpl('Test Split 7');
  t.deepEqual(
    postedUse.usedBy.map((u: Any) => u.status),
    ['posted', 'posted', 'posted'],
    'used by three posted invoices'
  );
  t.equal(postedUse.lineCount, 3, 'three lines');
  const still = await fails('update_tax_template', {
    idempotencyKey: k('upd'),
    ...who,
    template: 'Test Split 7',
    details: [{ account: 'CGST', rate: '7' }],
  });
  t.ok(/3 posted/.test(still.message), 'says posted documents use it');
  t.deepEqual(
    rows(await tpl('Test Split 7')),
    [
      ['CGST', 3.5, null],
      ['SGST', 3.5, null],
    ],
    'rows unchanged'
  );
  t.end();
});

test('a payment-account tax: two partial payments leave the tax accounts exact; no journal entry', async (t) => {
  // Lead tools-task r7 add: core-dev rounds the transfer (a5ad6ee4). r4's
  // case: 3 × 33.33 at 12% had moved 11.9988 and left 0.0012.
  await run('update_accounting_settings', {
    idempotencyKey: k('s'),
    ...who,
    enablePartialPayment: true,
  });
  await run('create_account', {
    idempotencyKey: k('a'),
    ...who,
    name: 'Test Tax Out',
    parentAccount: 'Duties and Taxes',
    isGroup: false,
  });
  await run('create_tax_template', {
    idempotencyKey: k('create'),
    ...who,
    name: 'Test Withheld 12',
    details: [
      {
        account: 'Test Tax Out',
        rate: '12',
        paymentAccount: 'Test Tax Withheld',
      },
    ],
  });
  const d = await run('create_draft_sales_invoice', {
    idempotencyKey: k('si'),
    ...who,
    party: 'Tax Customer',
    date: '2026-06-10',
    items: [
      {
        item: 'Tax Widget',
        quantity: 3,
        rate: '33.33',
        tax: 'Test Withheld 12',
      },
    ],
  });
  await post('SalesInvoice', d.name);
  const inv = await fyo.doc.getDoc('SalesInvoice', d.name);
  const tax = (inv.taxes as Any[])[0];
  const taxAmount = Number((tax.amount as Any).float).toFixed(2);
  const grand = Number((inv.grandTotal as Any).float);

  // Issue 229: a journal entry settles it too, and moves its part of the
  // tax by generated lines (refused before: JOURNAL_REFERENCE_PAYMENT_ACCOUNT_TAX).
  const je = await run('create_draft_journal_entry', {
    idempotencyKey: k('je'),
    ...who,
    date: '2026-06-11',
    userRemark: 'settle by journal',
    lines: [
      { account: 'Cash', debit: '50' },
      {
        account: 'Debtors',
        credit: '50',
        party: 'Tax Customer',
        against: { schemaName: 'SalesInvoice', name: d.name },
      },
    ],
  });
  const drafted = await fyo.doc.getDoc('JournalEntry', je.name);
  t.deepEqual(
    ((drafted.accounts as Any[]) ?? [])
      .filter((l) => l.heldTaxOf)
      .map((l) => [l.heldTaxOf, l.heldTaxFrom]),
    [
      [d.name, tax.account],
      [d.name, tax.account],
    ],
    'a journal entry: drafted, with the two lines moving its part of the tax'
  );
  await drafted.delete();

  // Two partial payments.
  const pays: string[] = [];
  for (const amount of ['50.00', (grand - 50).toFixed(2)]) {
    const p = await run('create_draft_payment', {
      idempotencyKey: k('pay'),
      ...who,
      invoiceType: 'SalesInvoice',
      invoice: d.name,
      amount,
      date: '2026-06-12',
      cashAccount: 'Cash',
      paymentMethod: 'Cash',
    });
    await post('Payment', p.payment.name);
    pays.push(p.payment.name);
  }
  const rows = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: ['account', 'debit', 'credit', 'referenceName'],
    filters: { reverted: false },
  })) as {
    account: string;
    debit: string;
    credit: string;
    referenceName: string;
  }[];
  const mine = rows.filter((r) => [d.name, ...pays].includes(r.referenceName));
  t.ok(
    mine.every(
      (r) =>
        /^-?\d+(\.\d{1,2}0*)?$/.test(String(r.debit)) &&
        /^-?\d+(\.\d{1,2}0*)?$/.test(String(r.credit))
    ),
    'no ledger row below the minor unit'
  );
  const net = (account: string) =>
    rows
      .filter((r) => r.account === account)
      .reduce((sum, r) => sum + Number(r.credit) - Number(r.debit), 0)
      .toFixed(2);
  t.equal(net('Test Tax Out'), '0.00', 'the tax account is cleared exactly');
  t.equal(
    net('Test Tax Withheld'),
    taxAmount,
    `the payment account holds the tax (${taxAmount})`
  );
  t.end();
});

test('an item default shows; a Vietnam VAT template is not changed here', async (t) => {
  await run('create_item', {
    idempotencyKey: k('i'),
    ...who,
    name: 'Tax Default Widget',
    for: 'Sales',
    itemType: 'Service',
    incomeAccount: 'Sales',
    expenseAccount: 'Cost of Goods Sold',
    tax: 'Test Rollback',
    rate: '10',
  });
  const [tpl] = (await run('get_tax_templates', { name: 'Test Rollback' }))
    .templates;
  t.deepEqual(tpl.defaultFor, [
    { schemaName: 'Item', name: 'Tax Default Widget' },
  ]);
  t.equal(tpl.frozen, false, 'a default alone does not freeze it');

  // As the Vietnam pack makes it (any company could hold one by import).
  await fyo.doc
    .getNewDoc('Tax', {
      name: 'VAT-5-OUT',
      details: [{ account: 'IGST', rate: 5 }],
    })
    .sync();
  const err = await fails('update_tax_template', {
    idempotencyKey: k('upd'),
    ...who,
    template: 'VAT-5-OUT',
    details: [{ account: 'IGST', rate: '8' }],
  });
  t.deepEqual(
    [fieldOf(err), err.details?.taxCode],
    ['template', 'RESERVED_NAME']
  );
  const unknown = await fails('update_tax_template', {
    idempotencyKey: k('upd'),
    ...who,
    template: 'No Such Tax',
    details: [{ account: 'IGST', rate: '8' }],
  });
  t.deepEqual([unknown.code, fieldOf(unknown)], ['NOT_FOUND', 'template']);
  t.end();
});

test('a quote line freezes a template too (#12)', async (t) => {
  await run('create_tax_template', {
    idempotencyKey: k('create'),
    ...who,
    name: 'Test Quote Tax',
    details: [{ account: 'IGST', rate: '6' }],
  });
  const q = await run('create_draft_quote', {
    idempotencyKey: k('q'),
    ...who,
    party: 'Tax Customer',
    date: '2026-06-05',
    items: [
      { item: 'Tax Widget', quantity: 1, rate: '50', tax: 'Test Quote Tax' },
    ],
  });
  const [tpl] = (await run('get_tax_templates', { name: 'Test Quote Tax' }))
    .templates;
  t.deepEqual(
    [tpl.frozen, tpl.lineCount, tpl.usedBy],
    [true, 1, [{ schemaName: 'SalesQuote', name: q.name, status: 'draft' }]],
    'used by the quote'
  );
  const err = await fails('update_tax_template', {
    idempotencyKey: k('upd'),
    ...who,
    template: 'Test Quote Tax',
    details: [{ account: 'IGST', rate: '7' }],
  });
  t.deepEqual(
    [err.code, err.details?.taxCode],
    ['CONFLICT', 'TAX_TEMPLATE_IN_USE'],
    'a change refused: an invoice made from the quote would take new rates'
  );
  t.end();
});

test('the view: tax-templates, with history', async (t) => {
  const all = await view({});
  t.equal(all.status, 200);
  t.ok(
    (all.payload.taxTemplates.templates as Any[]).some(
      (x) => x.name === 'Test Split 7'
    )
  );
  t.equal(all.payload.history, null, 'no history without a name');
  const one = await view({ name: 'Test Split 7' });
  t.equal(one.payload.taxTemplates.templates.length, 1);
  t.deepEqual(
    (one.payload.history as Any[]).map((h) => h.kind),
    ['TaxTemplateAdded', 'TaxTemplateChanged'],
    'history'
  );
  t.equal((await view({ name: 'No Such Tax' })).status, 404);
  t.equal((await view({ template: 'x' })).status, 400, 'unknown query key');
  t.end();
});

test('#30: a jurisdiction on a row is for US companies only', async (t) => {
  const err = await fails('create_tax_template', {
    idempotencyKey: k('j'),
    ...who,
    name: 'India Jurisdiction',
    details: [
      { account: 'Test Tax Off', rate: '5', jurisdiction: 'Karnataka' },
    ],
  });
  t.deepEqual(
    [err.code, fieldOf(err)],
    ['VALIDATION_ERROR', 'details[0].jurisdiction'],
    'India: refused on the row'
  );
  const all = (await run('get_tax_templates', {})).templates as Any[];
  t.ok(
    all.every((tpl) =>
      tpl.details.every(
        (r: Any) => !('jurisdiction' in r) && !('jurisdictionType' in r)
      )
    ),
    'India: the rows read as before, without the fields'
  );
});

test('#30: a US company names jurisdictions; history, early check and freeze compare them', async (t) => {
  const us = getTestFyo({ postingGate: approvalsPostingGate });
  await setupInstance(
    ':memory:',
    await resolveSetupWizardOptions(us, {
      country: 'United States',
      companyName: 'Taxtpl Synthetic Inc',
      fiscalYearStart: '2026-01-01',
    }),
    us
  );
  try {
    let n = 0;
    const usRun = async (tool: string, input: Record<string, unknown>) =>
      (
        await invokeAgentTool(us, tool, {
          idempotencyKey: `taxtpl-us-${++n}`,
          ...who,
          ...input,
        })
      ).result as Any;
    const usFails = async (tool: string, input: Record<string, unknown>) => {
      try {
        await usRun(tool, input);
      } catch (e) {
        return e as AgentToolError;
      }
      throw new Error(`${tool} unexpectedly succeeded`);
    };
    await usRun('create_account', {
      name: 'State Tax Payable',
      parentAccount: 'Duties and Taxes',
      isGroup: false,
    });
    const made = await usRun('create_tax_template', {
      name: 'State 6',
      details: [
        {
          account: 'State Tax Payable',
          rate: '6',
          jurisdiction: 'California',
          jurisdictionType: 'State',
        },
      ],
    });
    const row = (tpl: Any) =>
      tpl.details.map((r: Any) => [
        r.account,
        r.rate,
        r.jurisdiction,
        r.jurisdictionType,
      ]);
    t.deepEqual(
      row(made),
      [['State Tax Payable', 6, 'California', 'State']],
      'create_tax_template takes them'
    );
    t.deepEqual(
      row(
        (
          (await invokeAgentTool(us, 'get_tax_templates', { name: 'State 6' }))
            .result as Any
        ).templates[0]
      ),
      [['State Tax Payable', 6, 'California', 'State']],
      'get_tax_templates returns them'
    );
    t.equal(
      (
        await usFails('create_tax_template', {
          name: 'Typeless',
          details: [
            {
              account: 'State Tax Payable',
              rate: '1',
              jurisdictionType: 'City',
            },
          ],
        })
      ).code,
      'VALIDATION_ERROR',
      'a type without a jurisdiction: refused'
    );
    const sameRows = await usRun('update_tax_template', {
      template: 'State 6',
      details: [
        {
          account: 'State Tax Payable',
          rate: '6',
          jurisdiction: 'California',
          jurisdictionType: 'State',
        },
      ],
    });
    t.equal(
      sameRows.changed,
      false,
      'the same rows, jurisdiction included: no change'
    );
    const moved = await usRun('update_tax_template', {
      template: 'State 6',
      details: [
        {
          account: 'State Tax Payable',
          rate: '6',
          jurisdiction: 'Nevada',
          jurisdictionType: 'State',
        },
      ],
    });
    const history = (await us.db.getAllRaw('AuditRecord', {
      fields: ['kind', 'before', 'after'],
      filters: { targetType: 'Tax', targetName: 'State 6' },
      orderBy: 'created',
      order: 'asc',
    })) as Record<string, string>[];
    t.deepEqual(
      [
        moved.changed,
        history.map((h) => h.kind),
        JSON.parse(history[1].before).details[0].jurisdiction,
        JSON.parse(history[1].after).details[0].jurisdiction,
      ],
      [
        true,
        ['TaxTemplateAdded', 'TaxTemplateChanged'],
        'California',
        'Nevada',
      ],
      'only the jurisdiction changed (unused): a change, in the TaxTemplateChanged history'
    );

    // A draft names it: used, by tools-dev's rule (drafts count).
    await usRun('create_party', { name: 'Taxtpl Customer', role: 'Customer' });
    const income = (
      (await us.db.getAllRaw('Account', {
        fields: ['name'],
        filters: { isGroup: false, rootType: 'Income' },
        orderBy: 'name',
      })) as Any[]
    )[0].name;
    const expense = (
      (await us.db.getAllRaw('Account', {
        fields: ['name'],
        filters: { isGroup: false, rootType: 'Expense' },
        orderBy: 'name',
      })) as Any[]
    )[0].name;
    await usRun('create_item', {
      name: 'Taxtpl Widget',
      for: 'Both',
      itemType: 'Service',
      incomeAccount: income,
      expenseAccount: expense,
      tax: null,
    });
    await usRun('create_draft_sales_invoice', {
      party: 'Taxtpl Customer',
      date: '2026-07-01',
      items: [
        { item: 'Taxtpl Widget', quantity: 1, rate: '10.00', tax: 'State 6' },
      ],
    });
    const early = await usFails('update_tax_template', {
      template: 'State 6',
      details: [
        {
          account: 'State Tax Payable',
          rate: '6',
          jurisdiction: 'Arizona',
          jurisdictionType: 'State',
        },
      ],
    });
    t.deepEqual(
      [early.code, early.details?.taxCode],
      ['CONFLICT', 'TAX_TEMPLATE_IN_USE'],
      'used by a draft: a new jurisdiction refused early by the tool'
    );
    const tax = await us.doc.getDoc('Tax', 'State 6', {
      skipDocumentCache: true,
    });
    await (tax.details as Any[])[0].set('jurisdiction', 'Arizona');
    let code = '';
    try {
      await tax.sync();
    } catch (e) {
      code = (e as Any).code;
    }
    t.equal(
      code,
      'TAX_TEMPLATE_IN_USE',
      'and by the core on the model (the UI), with the same rule: a draft counts'
    );

    // Lead r20: on a used template, an empty jurisdiction (or type) may be
    // filled in; one set cannot change or be cleared. Tool and core alike.
    await usRun('create_tax_template', {
      name: 'Blank 3',
      details: [{ account: 'State Tax Payable', rate: '3' }],
    });
    await usRun('create_draft_sales_invoice', {
      party: 'Taxtpl Customer',
      date: '2026-07-02',
      items: [
        { item: 'Taxtpl Widget', quantity: 1, rate: '10.00', tax: 'Blank 3' },
      ],
    });
    const rows = async () =>
      (
        (await us.db.getAllRaw('TaxDetail', {
          fields: ['jurisdiction', 'jurisdictionType'],
          filters: { parent: 'Blank 3' },
        })) as Any[]
      ).map((r) => [r.jurisdiction ?? null, r.jurisdictionType ?? null]);
    const viaTool = async (
      jurisdiction?: string,
      jurisdictionType?: string,
      rate = '3'
    ) => {
      try {
        const out = await usRun('update_tax_template', {
          template: 'Blank 3',
          details: [
            {
              account: 'State Tax Payable',
              rate,
              ...(jurisdiction ? { jurisdiction } : {}),
              ...(jurisdictionType ? { jurisdictionType } : {}),
            },
          ],
        });
        return out.changed ? 'changed' : 'same';
      } catch (e) {
        return (e as AgentToolError).details?.taxCode as string;
      }
    };
    const viaModel = async (field: string, value: unknown) => {
      const d = await us.doc.getDoc('Tax', 'Blank 3', {
        skipDocumentCache: true,
      });
      await (d.details as Any[])[0].set(field, value);
      try {
        await d.sync();
        return 'saved';
      } catch (e) {
        return (e as Any).code as string;
      }
    };
    const fill = await viaTool('Arizona');
    const fillHistory = (await us.db.getAllRaw('AuditRecord', {
      fields: ['kind', 'before', 'after'],
      filters: { targetType: 'Tax', targetName: 'Blank 3' },
      orderBy: 'created',
      order: 'asc',
    })) as Record<string, string>[];
    t.deepEqual(
      [
        fill,
        await rows(),
        fillHistory.map((h) => h.kind),
        JSON.parse(fillHistory[1].before).details[0].jurisdiction ?? null,
        JSON.parse(fillHistory[1].after).details[0].jurisdiction,
      ],
      [
        'changed',
        [['Arizona', null]],
        ['TaxTemplateAdded', 'TaxTemplateChanged'],
        null,
        'Arizona',
      ],
      'used: empty -> set by the tool is allowed and recorded (TaxTemplateChanged, before and after)'
    );
    t.deepEqual(
      [await viaModel('jurisdictionType', 'State'), await rows()],
      ['saved', [['Arizona', 'State']]],
      'used: the empty type filled in on the model (the UI)'
    );
    t.deepEqual(
      [
        await viaTool('Utah', 'State'),
        await viaTool(),
        await viaTool('Arizona', 'County'),
        await viaTool('Arizona', 'State', '4'),
        await viaModel('jurisdiction', 'Utah'),
        await viaModel('jurisdiction', null),
        await viaModel('jurisdictionType', 'County'),
        await rows(),
      ],
      [
        'TAX_TEMPLATE_IN_USE',
        'TAX_TEMPLATE_IN_USE',
        'TAX_TEMPLATE_IN_USE',
        'TAX_TEMPLATE_IN_USE',
        'TAX_TEMPLATE_IN_USE',
        'TAX_TEMPLATE_IN_USE',
        'TAX_TEMPLATE_IN_USE',
        [['Arizona', 'State']],
      ],
      'used: set -> another, cleared, the type changed, or a fill with a new rate: refused by the tool and by the core'
    );
    t.equal(
      await viaTool('Arizona', 'State'),
      'same',
      'the same rows again: no change'
    );
  } finally {
    await us.close();
  }
});

test('the manifest lists the tools', (t) => {
  for (const name of [
    'get_tax_templates',
    'create_tax_template',
    'update_tax_template',
  ]) {
    t.ok(AGENT_TOOLS[name], name);
  }
  t.end();
});

closeTestFyo(fyo, __filename);
