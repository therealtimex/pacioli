/**
 * Issue 245 (task dw1), commit A: a discount off a whole sales invoice,
 * before tax, through create_draft_sales_invoice and update_draft_invoice.
 *
 * - What is stored for an amount and for a percent (the mode not used is
 *   zeroed: setDiscountAmount is not in the signed content).
 * - Every refusal, by its code, with nothing saved or the draft unchanged:
 *   after tax (the lead's round-1 decision), a purchase bill, both modes,
 *   discounting off, no discount account, too precise, too large.
 * - An invoice without a discount has exactly the content hash it had
 *   before this change (a literal taken at base 51fbfec2), and an update
 *   that leaves the discount out takes it off back to that hash.
 * - The approval signs it: changing the discount, switching discounting
 *   off or changing the discount account after the request makes it stale.
 * - End to end, Singapore: issue 181's SR 200 + ZR 200 sale with 0.10 off
 *   posts as approved and the GST F5 reads 199.95 / 199.95. Vietnam: a
 *   50,000 discount before tax goes into the lines (no discount account
 *   needed, as the core's rule), and a credit note for one unit takes its
 *   share of it.
 *
 * Companies, names and figures are made up (shared rule 9).
 */
import type { DocValueMap } from 'fyo/core/types';
import { ModelNameEnum } from 'models/types';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { decideApproval, documentHash } from '../approvals';
import { AgentToolError } from '../errors';
import { discountProblems, discountView } from '../invoiceDiscount';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const SI = ModelNameEnum.SalesInvoice;
const PI = ModelNameEnum.PurchaseInvoice;
const TOKEN = 'test-approver-token-invoice-discount-245';
const INCOME = 'Sample Sales (synthetic)';
const EXPENSE = 'Sample Costs (synthetic)';
const DISCOUNT = 'Sample Discounts (synthetic)';
const DISCOUNT_2 = 'Sample Discounts Two (synthetic)';
const ITEM = 'Sample Service (synthetic)';
const ITEM_B = 'Sample Other Service (synthetic)';
const BUYER = 'Sample Buyer (synthetic)';
const SUPPLIER = 'Sample Supplier (synthetic)';

/**
 * The content hash of the plain draft below (SINV-1001) at base 51fbfec2,
 * before issue 245: an invoice without a discount hashes exactly as before.
 */
const BASE_PLAIN_HASH =
  '42812321f861f6e4e563ae329a7998b7236ebc4774546a635b738ab3eb774e0f';

const OPEN: ReturnType<typeof getTestFyo>[] = [];

function company(country: string) {
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  OPEN.push(fyo);
  let seq = 0;
  const tool = async (name: string, input: Record<string, unknown>) =>
    (
      await invokeAgentTool(fyo, name, {
        idempotencyKey: `dw1-${country}-${name}-${++seq}-abcdefgh`,
        agentId: 'dw1-agent',
        reason: 'issue 245 test (synthetic)',
        ...input,
      })
    ).result as Any;
  const read = async (name: string, input: Record<string, unknown>) =>
    (await invokeAgentTool(fyo, name, input)).result as Any;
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
  const count = async (schema: string) =>
    (await fyo.db.getAllRaw(schema, { fields: ['name'] })).length;
  const settings = async (values: Record<string, unknown>) =>
    await (
      await fyo.doc.getDoc('AccountingSettings')
    ).setAndSync(values as DocValueMap);
  const approve = async (schemaName: string, name: string) => {
    const { approval } = await tool('request_approval', { schemaName, name });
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
  const stored = async (schema: string, name: string) => {
    fyo.doc.removeFromCache(schema, name);
    return await fyo.doc.getDoc(schema, name);
  };
  const hashOf = async (schema: string, name: string) =>
    documentHash(await stored(schema, name));
  /** The discount fields as the file holds them. */
  const raw = async (schema: string, name: string) =>
    (
      await fyo.db.getAllRaw(schema, {
        fields: [
          'setDiscountAmount',
          'discountAmount',
          'discountPercent',
          'discountAfterTax',
        ],
        filters: { name },
      })
    )[0];

  const setup = async (taxes: { sales: string[]; purchase: string }) => {
    process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
    delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
    await setupInstance(
      ':memory:',
      await resolveSetupWizardOptions(fyo, {
        country,
        companyName: 'Sample Discount Input Co (synthetic)',
        bankName: 'Sample Bank',
        fiscalYearStart: '2026-01-01',
        fiscalYearEnd: '2026-12-31',
      }),
      fyo
    );
    const account = async (
      name: string,
      rootType: string,
      accountType?: string
    ) => {
      const [{ name: parentAccount }] = (await fyo.db.getAllRaw('Account', {
        fields: ['name'],
        filters: { rootType, isGroup: true },
        orderBy: 'name',
        order: 'asc',
      })) as { name: string }[];
      await fyo.doc
        .getNewDoc('Account', {
          name,
          parentAccount,
          rootType,
          ...(accountType ? { accountType } : {}),
          isGroup: false,
        } as DocValueMap)
        .sync();
    };
    await account(INCOME, 'Income', 'Income Account');
    await account(EXPENSE, 'Expense', 'Expense Account');
    await account(DISCOUNT, 'Expense');
    await account(DISCOUNT_2, 'Expense');
    await tool('create_party', { name: BUYER, role: 'Customer' });
    await tool('create_party', { name: SUPPLIER, role: 'Supplier' });
    for (const name of [ITEM, ITEM_B])
      await tool('create_item', {
        name,
        for: 'Both',
        itemType: 'Service',
        incomeAccount: INCOME,
        expenseAccount: EXPENSE,
        tax: null,
      });
    void taxes;
  };

  return {
    fyo,
    tool,
    read,
    refused,
    codeOf,
    count,
    settings,
    approve,
    stored,
    hashOf,
    raw,
    setup,
  };
}

/* ------------------------------------------------------------------ */
/* Singapore: inputs, refusals, hashes, staleness, the F5              */
/* ------------------------------------------------------------------ */

{
  const c = company('Singapore');
  const { fyo, tool, read, refused, codeOf, count, settings } = c;
  const lines = (sr: number, zr: number) => [
    { item: ITEM, quantity: 2, rate: String(sr), tax: 'SR' },
    { item: ITEM_B, quantity: 2, rate: String(zr), tax: 'ZR' },
  ];
  const sale = (more: Record<string, unknown> = {}) =>
    tool('create_draft_sales_invoice', {
      party: BUYER,
      date: '2026-03-10',
      items: lines(100, 100),
      ...more,
    });
  const update = (name: string, more: Record<string, unknown> = {}) =>
    tool('update_draft_invoice', {
      schemaName: SI,
      name,
      party: BUYER,
      date: '2026-03-10',
      items: lines(100, 100),
      ...more,
    });
  const fields = async (name: string) => {
    const doc = await c.stored(SI, name);
    return {
      setDiscountAmount: !!doc.setDiscountAmount,
      discountAmount: doc.discountAmount
        ? String((doc.discountAmount as Any).float)
        : null,
      discountPercent: Number(doc.discountPercent ?? 0),
      discountAfterTax: !!doc.discountAfterTax,
    };
  };

  test('Singapore: setup, GST-registered, discounting on', async (t) => {
    await c.setup({ sales: ['SR', 'ZR'], purchase: 'TX' });
    await settings({
      gstRegistrationNumber: 'M91234567X',
      enableDiscounting: true,
      discountAccount: DISCOUNT,
    });
    t.equal(fyo.singles.AccountingSettings!.discountAccount, DISCOUNT);
  });

  let plain = '';
  let plainHash = '';
  let plainRaw: unknown;
  test('an invoice without a discount: no `discount` in the answer, the hash it had before issue 245', async (t) => {
    const r = await sale();
    plain = r.name;
    plainHash = r.contentHash;
    t.equal(r.name, 'SINV-1001');
    t.notOk('discount' in r, 'no discount block');
    t.equal(r.grandTotal, '418.00', '400.00 + GST 9% of 200.00');
    t.deepEqual(
      await fields(plain),
      {
        setDiscountAmount: false,
        discountAmount: '0',
        discountPercent: 0,
        discountAfterTax: false,
      },
      'the discount fields as before (a loaded draft reads no amount as 0)'
    );
    t.equal(r.contentHash, BASE_PLAIN_HASH, 'the content hash taken at base');
    plainRaw = await c.raw(SI, plain);
    const again = await update(plain);
    t.equal(again.changed, false, 'updating it as it is changes nothing');
    t.equal(again.contentHash, plainHash);
  });

  test('ac1 (issue 253): discounts on the lines only, after tax, say so; before tax the answer is as before', async (t) => {
    const doc = await c.stored(SI, plain);
    await doc.set('discountAfterTax', true);
    t.deepEqual(discountView(doc), {}, 'no line has a discount');
    const line = (doc.items as Any[])[0];
    await line.set('itemDiscountPercent', 10);
    t.deepEqual(
      discountView(doc),
      { lineDiscountsAfterTax: true },
      'a percent'
    );
    await line.set('itemDiscountPercent', 0);
    await line.set('setItemDiscountAmount', true);
    await line.set('itemDiscountAmount', fyo.pesa(1));
    t.deepEqual(
      discountView(doc),
      { lineDiscountsAfterTax: true },
      'an amount'
    );
    await doc.set('discountAfterTax', false);
    t.deepEqual(discountView(doc), {}, 'before tax');
  });

  test('an amount: stored in amount mode, the percent zeroed; the answer shows it', async (t) => {
    const r = await sale({ discountAmount: '0.10' });
    t.deepEqual(r.discount, {
      amount: '0.10',
      afterTax: false,
      applied: '0.10',
      account: DISCOUNT,
    });
    t.equal(r.netTotal, '400.00', 'the lines as entered');
    t.equal(r.grandTotal, '417.90', '400.00 - 0.10 + GST 18.00 (9% of 199.95)');
    t.deepEqual(await fields(r.name), {
      setDiscountAmount: true,
      discountAmount: '0.1',
      discountPercent: 0,
      discountAfterTax: false,
    });
  });

  test('a percent: stored in percent mode, the amount zeroed', async (t) => {
    const r = await sale({ discountPercent: '10' });
    t.deepEqual(r.discount, {
      percent: '10',
      afterTax: false,
      applied: '40.00',
      account: DISCOUNT,
    });
    t.equal(
      r.grandTotal,
      '376.20',
      '400.00 - 40.00 + GST 16.20 (9% of 180.00)'
    );
    t.deepEqual(await fields(r.name), {
      setDiscountAmount: false,
      discountAmount: '0',
      discountPercent: 10,
      discountAfterTax: false,
    });
    const odd = await sale({ discountPercent: '2.5' });
    t.equal(odd.discount.applied, '10.00', '2.5% of 400.00');
    // Trailing zeros are no precision: 0.100 is 0.10, 2.50000 is 2.5.
    const zeros = await sale({ discountAmount: '0.100' });
    t.equal(
      zeros.discount.applied,
      '0.10',
      '0.100: SGD has 2 decimals, the third is a zero'
    );
    const pz = await sale({ discountPercent: '2.50000' });
    t.equal(
      pz.discount.applied,
      '10.00',
      '2.50000%: 4 decimals at most, the rest zeros'
    );
  });

  test('refusals: each by its code, nothing saved', async (t) => {
    const before = await count(SI);
    const cases: [Record<string, unknown>, string, string][] = [
      [
        { discountAfterTax: true, discountAmount: '1.00' },
        'discountAfterTax',
        'DISCOUNT_AFTER_TAX_NOT_HERE',
      ],
      [
        { discountAfterTax: true },
        'discountAfterTax',
        'DISCOUNT_AFTER_TAX_NOT_HERE',
      ],
      [
        { discountAmount: '1.00', discountPercent: '5' },
        'discountPercent',
        'DISCOUNT_BOTH_GIVEN',
      ],
      [{ discountPercent: '100' }, 'discountPercent', 'DISCOUNT_TOO_LARGE'],
      [{ discountPercent: '150' }, 'discountPercent', 'DISCOUNT_TOO_LARGE'],
      [
        { discountPercent: '2.12345' },
        'discountPercent',
        'DISCOUNT_TOO_PRECISE',
      ],
      [{ discountAmount: '0.001' }, 'discountAmount', 'DISCOUNT_TOO_PRECISE'],
      [{ discountAmount: '400.00' }, 'discountAmount', 'DISCOUNT_TOO_LARGE'],
      [{ discountAmount: '500.00' }, 'discountAmount', 'DISCOUNT_TOO_LARGE'],
    ];
    for (const [more, field, code] of cases) {
      const err = await refused(() => sale(more));
      t.deepEqual(
        [err.code, err.details?.field, codeOf(err)],
        ['VALIDATION_ERROR', field, code],
        `${JSON.stringify(more)}: ${code}`
      );
    }
    // 100% is refused before any draft is built, by its percent.
    const whole = await refused(() => sale({ discountPercent: '100' }));
    t.deepEqual(
      [
        whole.message.includes('100% would take off the whole invoice'),
        ((whole.details?.issues as Any[]) ?? [])[0]?.params,
      ],
      [true, { percent: '100' }],
      '100%: refused as a percent, not by its figures'
    );
    const big = await refused(() => sale({ discountAmount: '400.00' }));
    t.match(
      big.message,
      /discount of 400\.00 is not less than the 400\.00 it comes off.*Nothing was saved/,
      'the figures, and that nothing was saved'
    );
    t.equal(await count(SI), before, 'no draft saved');
    const most = await sale({ discountAmount: '399.99' });
    t.equal(
      most.discount.applied,
      '399.99',
      'just less than the lines is a discount'
    );
    t.ok(
      (await refused(() => sale({ discountAmount: '0' }))).code ===
        'VALIDATION_ERROR',
      'zero is not a discount (the input rule)'
    );
  });

  test('a purchase bill outside Vietnam: refused by name (Vietnam: issue 253)', async (t) => {
    const bill = await tool('create_draft_purchase_invoice', {
      party: SUPPLIER,
      date: '2026-03-10',
      items: [{ item: ITEM, quantity: 1, rate: '100', tax: 'TX' }],
    });
    const before = await count(PI);
    const created = await refused(() =>
      tool('create_draft_purchase_invoice', {
        party: SUPPLIER,
        date: '2026-03-10',
        items: [{ item: ITEM, quantity: 1, rate: '100', tax: 'TX' }],
        discountAmount: '5.00',
      })
    );
    t.deepEqual(
      [created.code, codeOf(created)],
      ['VALIDATION_ERROR', 'DISCOUNT_SALES_ONLY']
    );
    t.match(created.message, /each line at its price after the discount/);
    t.equal(await count(PI), before, 'nothing saved');
    const hash = bill.contentHash;
    const named = await refused(() =>
      tool('update_draft_invoice', {
        schemaName: PI,
        name: bill.name,
        party: SUPPLIER,
        date: '2026-03-10',
        items: [{ item: ITEM, quantity: 1, rate: '100', tax: 'TX' }],
        discountPercent: '5',
      })
    );
    t.deepEqual(
      [named.code, named.details?.field, codeOf(named)],
      ['VALIDATION_ERROR', 'discountPercent', 'DISCOUNT_SALES_ONLY']
    );
    t.equal(await c.hashOf(PI, bill.name), hash, 'the bill is unchanged');
  });

  test('discounting off, or no discount account: refused by name, nothing saved', async (t) => {
    const before = await count(SI);
    await settings({ enableDiscounting: false });
    const off = await refused(() => sale({ discountAmount: '1.00' }));
    t.deepEqual(
      [off.details?.field, codeOf(off)],
      ['discountAmount', 'DISCOUNTING_OFF']
    );
    t.match(
      off.message,
      /update_accounting_settings \{ enableDiscounting: true, discountAccount \}/
    );
    await settings({ enableDiscounting: true, discountAccount: null });
    const none = await refused(() => sale({ discountPercent: '5' }));
    t.deepEqual(
      [none.details?.field, codeOf(none)],
      ['discountPercent', 'DISCOUNT_ACCOUNT_MISSING']
    );
    await settings({ discountAccount: DISCOUNT });
    t.equal(await count(SI), before, 'nothing saved');
  });

  test('update: adding, changing and leaving out the discount; left out, the hash is the plain one again', async (t) => {
    const added = await update(plain, { discountAmount: '5.00' });
    t.equal(added.changed, true);
    t.equal(added.discount.amount, '5.00');
    const changed = await update(plain, { discountPercent: '10' });
    t.deepEqual(
      [changed.changed, changed.discount.percent, changed.discount.amount],
      [true, '10', undefined],
      'from an amount to a percent'
    );
    t.equal((await fields(plain)).setDiscountAmount, false);
    const kept = await update(plain, { discountPercent: '10' });
    t.equal(kept.changed, false, 'given again, kept as it was');
    const back = await update(plain, { discountAmount: '5.00' });
    t.deepEqual(
      [back.discount.amount, back.discount.percent],
      ['5.00', undefined],
      'from a percent back to an amount'
    );
    t.deepEqual(await fields(plain), {
      setDiscountAmount: true,
      discountAmount: '5',
      discountPercent: 0,
      discountAfterTax: false,
    });
    const dropped = await update(plain);
    t.equal(dropped.changed, true, 'left out: the update replaces the content');
    t.notOk('discount' in dropped, 'no discount any more');
    t.equal(
      dropped.contentHash,
      plainHash,
      'back to the hash of the plain draft'
    );
    t.deepEqual(
      await c.raw(SI, plain),
      plainRaw,
      'and the file holds the fields as a draft never discounted'
    );
    t.deepEqual(await fields(plain), {
      setDiscountAmount: false,
      discountAmount: '0',
      discountPercent: 0,
      discountAfterTax: false,
    });
    const refusedUpdate = await refused(() =>
      update(plain, { discountAmount: '1.00', discountAfterTax: true })
    );
    t.equal(codeOf(refusedUpdate), 'DISCOUNT_AFTER_TAX_NOT_HERE');
    t.equal(
      await c.hashOf(SI, plain),
      plainHash,
      'a refused update leaves the draft unchanged'
    );
  });

  test('a draft made elsewhere with a discount after tax: an update with a discount makes it before tax', async (t) => {
    const made = await sale({ discountAmount: '5.00' });
    const doc = await c.stored(SI, made.name);
    await doc.set('discountAfterTax', true);
    await doc.sync();
    t.equal(
      (await fields(made.name)).discountAfterTax,
      true,
      'after tax, as Frappe Books made it'
    );
    const r = await update(made.name, { discountAmount: '5.00' });
    t.equal(r.discount.afterTax, false, 'the answer: before tax');
    t.deepEqual(await fields(made.name), {
      setDiscountAmount: true,
      discountAmount: '5',
      discountPercent: 0,
      discountAfterTax: false,
    });
  });

  test('the approval signs it: a discount, the discounting switch or the discount account changed after it is stale', async (t) => {
    const r = await sale({ discountAmount: '0.10' });
    const approval = await c.approve(SI, r.name);
    t.ok(
      (approval.posting as Any[]).some(
        (l) => l.account === DISCOUNT && l.debit === '0.10'
      ),
      'the request shows Dr discounts 0.10'
    );
    const moved = await update(r.name, { discountAmount: '0.20' });
    t.deepEqual(
      moved.approvalsInvalidated,
      [approval.id],
      'a new discount invalidates it'
    );

    await update(r.name, { discountAmount: '0.10' });
    const again = await c.approve(SI, r.name);
    await settings({ enableDiscounting: false });
    const off = await refused(() =>
      tool('submit_document', { schemaName: SI, name: r.name })
    );
    t.equal(off.code, 'APPROVAL_STALE', 'discounting switched off after it');
    await settings({ enableDiscounting: true });
    await settings({ discountAccount: DISCOUNT_2 });
    const account = await refused(() =>
      tool('submit_document', { schemaName: SI, name: r.name })
    );
    t.equal(
      account.code,
      'APPROVAL_STALE',
      'another discount account after it'
    );
    await settings({ discountAccount: DISCOUNT });
    void again;
  });

  test('the saved draft against the request: each difference named', (t) => {
    const doc = (fields: Record<string, unknown>) =>
      ({
        fyo,
        setDiscountAmount: false,
        discountAmount: fyo.pesa(0),
        discountPercent: 0,
        discountAfterTax: false,
        ...fields,
      } as Any);
    const amount = { amount: '5.00' };
    const percent = { percent: '10' };
    const cases: [Record<string, unknown>, Any, string[]][] = [
      [{}, undefined, []],
      [{ discountAmount: fyo.pesa(1) }, undefined, ['invoice has a discount']],
      [{ discountPercent: 5 }, undefined, ['invoice has a discount']],
      [{ setDiscountAmount: true, discountAmount: fyo.pesa(5) }, amount, []],
      [
        {
          setDiscountAmount: true,
          discountAmount: fyo.pesa(5),
          discountAfterTax: true,
        },
        amount,
        ['the discount is after tax'],
      ],
      [
        { discountAmount: fyo.pesa(5) },
        amount,
        ['the discount is not an amount'],
      ],
      [
        { setDiscountAmount: true, discountAmount: fyo.pesa(4) },
        amount,
        ['discountAmount is 4.00'],
      ],
      [
        { setDiscountAmount: true, discountAmount: undefined },
        amount,
        ['discountAmount is 0.00'],
      ],
      [
        {
          setDiscountAmount: true,
          discountAmount: fyo.pesa(5),
          discountPercent: 3,
        },
        amount,
        ['discountPercent is 3'],
      ],
      [{ discountPercent: 10 }, percent, []],
      [
        { setDiscountAmount: true, discountPercent: 10 },
        percent,
        ['the discount is an amount'],
      ],
      [{ discountPercent: 9 }, percent, ['discountPercent is 9']],
      [
        { discountPercent: 10, discountAmount: fyo.pesa(2) },
        percent,
        ['discountAmount is 2.00'],
      ],
    ];
    for (const [stored, asked, problems] of cases)
      t.deepEqual(
        discountProblems(doc(stored), asked),
        problems,
        `${JSON.stringify(asked ?? 'none')} against ${
          Object.keys(stored).join(', ') || 'nothing'
        }`
      );
    t.end();
  });

  test('a quote made in the app with a discount: update_draft_quote refuses it as before', async (t) => {
    const quote = fyo.doc.getNewDoc(ModelNameEnum.SalesQuote, {
      party: BUYER,
      referenceType: 'Party',
      date: new Date('2026-03-11T00:00:00'),
      items: [{ item: ITEM, quantity: 1, rate: fyo.pesa(100), tax: 'SR' }],
      discountPercent: 10,
    } as DocValueMap);
    await quote.sync();
    const row = async () =>
      (
        await fyo.db.getAllRaw(ModelNameEnum.SalesQuote, {
          fields: ['modified', 'discountPercent', 'grandTotal'],
          filters: { name: quote.name! },
        })
      )[0];
    const before = await row();
    const err = await refused(() =>
      tool('update_draft_quote', {
        name: quote.name,
        party: BUYER,
        date: '2026-03-11',
        items: [{ item: ITEM, quantity: 1, rate: '100', tax: 'SR' }],
      })
    );
    t.equal(err.code, 'BUSINESS_RULE_VIOLATION');
    t.match(
      err.message,
      /invoice has a discount/,
      'its discount is not dropped'
    );
    t.deepEqual(await row(), before, 'the quote is unchanged');
  });

  test("end to end: issue 181's sale through the tool posts as approved; the F5 reads 199.95 / 199.95", async (t) => {
    const r = await tool('create_draft_sales_invoice', {
      party: BUYER,
      date: '2026-05-12',
      items: lines(100, 100),
      discountAmount: '0.10',
    });
    const approval = await c.approve(SI, r.name);
    const posted = await tool('submit_document', {
      schemaName: SI,
      name: r.name,
    });
    const net = (rows: Any[]) =>
      Object.fromEntries(
        rows
          .map((l) => [l.account, Number(l.debit) - Number(l.credit)] as const)
          .filter(([, v]) => v !== 0)
          .sort(([a], [b]) => (a < b ? -1 : 1))
      );
    const ledger = net(
      (posted.invoice?.ledgerEntries ?? posted.ledgerEntries) as Any[]
    );
    t.deepEqual(ledger, net(approval.posting), 'the ledger is the approval');
    t.equal(ledger[DISCOUNT], 0.1, 'Dr discounts 0.10');
    const { boxes } = await read('get_gst_f5_return', { period: '2026-05' });
    t.deepEqual(
      (boxes as Any[])
        .filter((b) => [1, 2].includes(b.box))
        .map((b) => [b.box, b.exact]),
      [
        [1, '199.95'],
        [2, '199.95'],
      ],
      'the values of supplies net of the discount'
    );
  });
}

/* ------------------------------------------------------------------ */
/* Vietnam: no discount account needed, and a credit note's share      */
/* ------------------------------------------------------------------ */

{
  const c = company('Vietnam');
  const { fyo, tool, settings } = c;

  test('Vietnam: setup, discounting on, no discount account', async (t) => {
    await c.setup({ sales: ['VAT-10-OUT'], purchase: 'VAT-10-IN' });
    await settings({ enableDiscounting: true, discountAccount: null });
    t.notOk(fyo.singles.AccountingSettings!.discountAccount);
  });

  test('a 50,000 discount before tax goes into the lines; a credit note for one unit takes its share', async (t) => {
    const r = await tool('create_draft_sales_invoice', {
      party: BUYER,
      date: '2026-06-02',
      items: [
        { item: ITEM, quantity: 2, rate: '500000', tax: 'VAT-10-OUT' },
        { item: ITEM_B, quantity: 1, rate: '300000', tax: 'VAT-10-OUT' },
      ],
      discountAmount: '50000',
    });
    t.deepEqual(
      [r.discount.amount, r.discount.applied, r.discount.account],
      ['50000.00', '50000.00', null],
      'no discount account: it comes off the lines'
    );
    const approval = await c.approve(SI, r.name);
    const posted = await tool('submit_document', {
      schemaName: SI,
      name: r.name,
    });
    void approval;
    void posted;
    const note = await tool('create_draft_credit_note', {
      invoiceType: SI,
      invoice: r.name,
      date: '2026-06-20',
      returnReason: 'One unit returned (synthetic)',
      lines: [{ item: ITEM, quantity: 1, line: 1 }],
    });
    const cn = note;
    t.deepEqual(
      [cn.netTotal, cn.discount?.applied, cn.taxes?.[0]?.amount, cn.grandTotal],
      ['-500000.00', '19231.00', '-48077.00', '-528846.00'],
      '500,000 less its 19,231 share of the discount; VAT 48,077 on 480,769'
    );
    t.equal(
      cn.taxes[0].rates[0].base,
      '-480769.00',
      'the VAT base is after the share'
    );
  });
}

test('teardown', (t) => {
  delete process.env.PACIOLI_APPROVER_TOKEN;
  t.end();
});
for (const fyo of OPEN) closeTestFyo(fyo, __filename);
