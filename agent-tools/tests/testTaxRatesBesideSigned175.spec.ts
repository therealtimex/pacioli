/**
 * Task pr1 (Refs #175): orders, quotes and approvals show each tax rate of
 * their lines, where they showed the first line's rate beside an account's
 * whole tax (gst1 did it for invoices).
 *
 * - Orders and quotes: `rate` is null when a row's lines are at different
 *   rates, and `rates` gives each with its base and tax, adding up to the
 *   row. An order prints one tax row per rate. What is stored (tax rows, net
 *   and grand totals) is pinned here in four countries to the figures master
 *   b8baa4dd stored, one row per account with the first line's rate (one per
 *   account and rate in Vietnam).
 * - Approvals: `taxRates` beside the signed snapshot, read from the live
 *   document while it still has the tax that was signed, else no rate. The
 *   snapshot, its hash, the signature and what posts are untouched.
 * All names and figures are made up (shared rule 9).
 */
import type { DocValueMap } from 'fyo/core/types';
import { Fyo } from 'fyo';
import { contentHashOf } from 'models/posting/postingContent';
import { ModelNameEnum } from 'models/types';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { getApproval } from '../approvals';
import { withTaxRates } from '../approvalTaxRates';
import { handleApprovalsRequest } from '../approverHttp';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { printModel } from '../print/printModel';

const APPROVER_TOKEN = 'test-approver-token-pr1-175-0123456789';
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
let seq = 0;

const toolsOf = (fyo: Fyo) => {
  const read = async (tool: string, input: Record<string, unknown>) =>
    (await invokeAgentTool(fyo, tool, input)).result as Any;
  const write = (tool: string, input: Record<string, unknown>) =>
    read(tool, {
      idempotencyKey: `pr1-${tool}-${++seq}`,
      agentId: 'pr1-agent',
      reason: 'pr1 test',
      ...input,
    });
  return { read, write };
};

/* ------------------------------------------------------------------ */
/* What is stored, per country                                         */
/* ------------------------------------------------------------------ */

const COUNTRIES = [
  {
    country: 'India',
    templates: ['GST-5', 'GST-18'],
    // 2.5% of 333.33 + 9% of 99.91 = 8.33325 + 8.9919: 17.33 together,
    // 17.32 rounded apart, so the larger part takes the 0.01.
    stored: [
      [2.5, '17.33'],
      [2.5, '17.33'],
    ],
    rates: [
      [null, [2.5, 9]],
      [null, [2.5, 9]],
    ],
    parts: ['8.33', '9.00'],
    grand: '467.90',
  },
  {
    country: 'Singapore',
    chart: 'Singapore - Chart of Accounts',
    own: [0, 9],
    stored: [[0, '8.99']],
    rates: [[null, [0, 9]]],
    parts: ['0.00', '8.99'],
    grand: '442.23',
  },
  {
    country: 'United States',
    own: [4, 8.25],
    // 13.3332 + 8.242575: 21.58 together, 21.57 rounded apart.
    stored: [[4, '21.58']],
    rates: [[null, [4, 8.25]]],
    parts: ['13.34', '8.24'],
    grand: '454.82',
  },
  {
    country: 'Vietnam',
    own: [8, 10],
    // Whole đồng lines: 333 and 100; a row per rate.
    stored: [
      [8, '27.00'],
      [10, '10.00'],
    ],
    rates: [
      [8, [8]],
      [10, [10]],
    ],
    parts: null,
    grand: '470.00',
  },
];

for (const c of COUNTRIES) {
  const fyo = getTestFyo();
  const { read } = toolsOf(fyo);

  test(`${c.country}: orders and a quote keep what they stored; each reads its rates`, async (t) => {
    await setupInstance(
      ':memory:',
      (await resolveSetupWizardOptions(fyo, {
        country: c.country,
        companyName: 'Two Rates Co (synthetic)',
        fiscalYearStart: '2026-01-01',
        ...(c.chart ? { chartOfAccounts: c.chart } : {}),
      } as Any)) as Any,
      fyo
    );
    const leaf = async (filters: Record<string, unknown>) =>
      (
        (await fyo.db.getAllRaw('Account', {
          fields: ['name'],
          filters: { ...filters, isGroup: false },
          orderBy: 'name',
          order: 'asc',
        })) as { name: string }[]
      ).map((r) => r.name);
    let [account] = await leaf({ accountType: 'Tax' });
    if (!account) {
      // The United States chart has none until a template is set up.
      const [parent] = (await fyo.db.getAllRaw('Account', {
        fields: ['name'],
        filters: { rootType: 'Liability', isGroup: true },
        orderBy: 'lft',
        order: 'asc',
      })) as { name: string }[];
      account = 'Two Rates Sales Tax';
      await fyo.doc
        .getNewDoc('Account', {
          name: account,
          rootType: 'Liability',
          accountType: 'Tax',
          parentAccount: parent.name,
        } as DocValueMap)
        .sync();
    }
    const templates = c.templates ?? [];
    for (const [i, rate] of (c.own ?? []).entries()) {
      templates.push(`Two Rates ${i}`);
      await fyo.doc
        .getNewDoc('Tax', {
          name: `Two Rates ${i}`,
          details: [{ account, rate }],
        } as DocValueMap)
        .sync();
    }
    // Vietnam: that account is 1331; a sale's tax is on 33311.
    const [output] = (await leaf({ accountType: 'Tax' })).filter((n) =>
      n.startsWith('33311')
    );
    const ofSales = output && c.own ? [] : templates;
    if (output)
      for (const [i, rate] of (c.own ?? []).entries()) {
        ofSales.push(`Two Rates ${i}, sales`);
        await fyo.doc
          .getNewDoc('Tax', {
            name: ofSales[i],
            details: [{ account: output, rate }],
          } as DocValueMap)
          .sync();
      }
    for (const [name, role] of [
      ['Two Buyer', 'Customer'],
      ['Two Seller', 'Supplier'],
    ])
      await fyo.doc.getNewDoc(ModelNameEnum.Party, { name, role }).sync();
    await fyo.doc
      .getNewDoc(ModelNameEnum.Item, {
        name: 'Two Item',
        rate: fyo.pesa(100),
        for: 'Both',
        itemType: 'Service',
        incomeAccount: (await leaf({ rootType: 'Income' }))[0],
        expenseAccount: (await leaf({ rootType: 'Expense' }))[0],
      })
      .sync();

    const lineAmounts =
      c.country === 'Vietnam' ? ['333.00', '100.00'] : ['333.33', '99.91'];
    for (const schema of ['SalesOrder', 'PurchaseOrder', 'SalesQuote']) {
      const isQuote = schema === 'SalesQuote';
      const doc = fyo.doc.getNewDoc(schema, {
        party: schema === 'PurchaseOrder' ? 'Two Seller' : 'Two Buyer',
        date: '2026-07-10',
      } as DocValueMap);
      for (const [i, rate] of [333.33, 99.91].entries())
        await doc.append('items', {
          item: 'Two Item',
          ...(isQuote ? { quantity: 1 } : { transferQuantity: 1 }),
          rate: fyo.pesa(rate),
          tax: (schema === 'PurchaseOrder' ? templates : ofSales)[i],
        } as DocValueMap);
      await doc.sync();
      const name = doc.name!;

      const stored = async () =>
        JSON.stringify([
          await fyo.db.getAllRaw('TaxSummary', {
            fields: ['name', 'account', 'rate', 'amount', 'idx'],
            filters: { parent: name },
            orderBy: 'idx',
            order: 'asc',
          }),
          await fyo.db.getAllRaw(schema, {
            fields: ['name', 'netTotal', 'grandTotal'],
            filters: { name },
          }),
        ]);
      const before = await stored();
      const [taxRows, [totals]] = JSON.parse(before) as [Any[], Any[]];
      const two = (v: unknown) => Number(v).toFixed(2);
      if (!isQuote) {
        t.deepEqual(
          taxRows.map((r) => [Number(r.rate), two(r.amount)]),
          c.stored,
          `${schema}: the stored rows, as master stored them`
        );
        t.equal(two(totals.grandTotal), c.grand, `${schema}: and the total`);
      } else if (c.country !== 'Vietnam') {
        t.deepEqual(
          taxRows.map((r) => Number(r.rate)),
          c.stored.map(([rate]) => rate),
          'the quote: the stored rates, as master stored them'
        );
        t.ok(
          taxRows.every(
            (r, i) => Math.abs(Number(r.amount) - Number(c.stored[i][1])) < 0.01
          ),
          'the quote: and its amounts (kept unrounded)'
        );
      }

      const taxes = (
        isQuote
          ? await read('get_quote', { name })
          : (await read('get_order', { order: name })).order
      ).taxes as Any[];
      t.deepEqual(
        taxes.map((r) => [r.rate, (r.rates as Any[]).map((p) => p.rate)]),
        c.rates,
        `${schema}: each rate, from its lines`
      );
      if (c.parts)
        t.deepEqual(
          taxes[0].rates.map((p: Any) => p.amount),
          c.parts,
          `${schema}: each rate's own tax`
        );
      t.deepEqual(
        taxes.flatMap((r) => (r.rates as Any[]).map((p) => p.base)),
        taxes.flatMap((r) =>
          (r.rates as Any[]).length > 1
            ? lineAmounts
            : [lineAmounts[taxes.indexOf(r)]]
        ),
        `${schema}: each rate's base is its line's amount`
      );
      for (const r of taxes)
        t.equal(
          two((r.rates as Any[]).reduce((a, p) => a + Number(p.amount), 0)),
          r.amount,
          `${schema}: the parts add up to ${String(r.amount)}`
        );
      if (!isQuote) {
        const printed = (await printModel(fyo, schema as Any, name)).taxes;
        t.deepEqual(
          printed.map((r) => r.rate),
          c.rates
            .flatMap((row) => row[1] as number[])
            .filter((rate) => rate !== 0),
          `${schema}: the print has a row per rate (none for a nil-rated part)`
        );
      }
      t.equal(await stored(), before, `${schema}: reading wrote nothing`);
    }
    t.end();
  });
  closeTestFyo(fyo, `${__filename}-${c.country}`);
}

/* ------------------------------------------------------------------ */
/* Approvals (India)                                                   */
/* ------------------------------------------------------------------ */
{
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  const { read, write } = toolsOf(fyo);
  const http = async (
    method: string,
    id: string,
    extra: Record<string, unknown> = {}
  ) => {
    const out = await handleApprovalsRequest(
      {
        method,
        id,
        headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
        ...extra,
      } as Any,
      { getFyo: () => fyo }
    );
    return out.payload as Any;
  };
  const approve = (id: string) =>
    http('POST', id, {
      action: 'decide',
      body: {
        decision: 'approve',
        approverId: 'human-1',
        approverKind: 'human',
        reason: 'ok',
      },
    });
  const items = (lines: [string, string][]) =>
    lines.map(([rate, tax], i) => ({
      item: `Mix ${i}`,
      quantity: 1,
      rate,
      tax,
    }));
  const MIXED: [string, string][] = [
    ['100.00', 'GST-0'],
    ['1000.00', 'GST-5'],
    ['1000.00', 'GST-18'],
    ['1000.00', 'IGST-12'],
  ];
  const RATES = [
    [null, [0, 2.5, 9]],
    [null, [0, 2.5, 9]],
    [12, [12]],
  ];
  const ratesOf = (taxRates: Any[]) =>
    taxRates.map((r) => [
      r.rate,
      r.rates ? (r.rates as Any[]).map((p) => p.rate) : null,
    ]);
  const draft = async (lines = MIXED) =>
    (
      await write('create_draft_sales_invoice', {
        party: 'Mix Buyer',
        date: '2026-07-10',
        items: items(lines),
      })
    ).name as string;
  const request = async (schemaName: string, name: string, action?: string) =>
    (
      await write('request_approval', {
        schemaName,
        name,
        ...(action ? { action } : {}),
      })
    ).approval as Any;

  test('approvals: setup', async (t) => {
    process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
    delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
    await setupInstance(
      ':memory:',
      await resolveSetupWizardOptions(fyo, {
        country: 'India',
        companyName: 'Mixed Approvals Pvt Ltd',
        fiscalYearStart: '2026-04-01',
      }),
      fyo
    );
    for (const [name, role] of [
      ['Mix Buyer', 'Customer'],
      ['Mix Seller', 'Supplier'],
    ])
      await write('create_party', { name, role });
    for (const i of [0, 1, 2, 3])
      await write('create_item', {
        name: `Mix ${i}`,
        for: 'Both',
        itemType: 'Product',
        incomeAccount: 'Sales',
        expenseAccount: 'Cost of Goods Sold',
        // A draft saved on another date takes its items' rates again.
        rate: i ? '1000.00' : '100.00',
        tax: 'GST-18',
        hsnCode: '8471',
      });
    // A purchase order above this needs a confirm approval.
    await (
      await fyo.doc.getDoc('AccountingSettings')
    ).setAndSync('purchaseOrderApprovalAbove', fyo.pesa(1000));
    t.end();
  });

  test('an invoice approval shows each rate beside what was signed; the hash and the posting do not move', async (t) => {
    const name = await draft();
    const asked = await request('SalesInvoice', name);
    t.deepEqual(ratesOf(asked.taxRates), RATES, 'the request’s answer');
    const row = await fyo.db.get('AgentApproval', asked.id);

    const { approval } = await http('GET', asked.id);
    t.deepEqual(
      approval.snapshot.taxes,
      [
        { account: 'CGST', rate: '0', amount: '115.00' },
        { account: 'SGST', rate: '0', amount: '115.00' },
        { account: 'IGST', rate: '12', amount: '120.00' },
      ],
      'signed: one row per account, the first line’s rate'
    );
    t.deepEqual(
      approval.taxRates,
      [
        ...['CGST', 'SGST'].map((account) => ({
          account,
          rate: null,
          rates: [
            { rate: 0, base: '100.00', amount: '0.00' },
            { rate: 2.5, base: '1000.00', amount: '25.00' },
            { rate: 9, base: '1000.00', amount: '90.00' },
          ],
        })),
        {
          account: 'IGST',
          rate: 12,
          rates: [{ rate: 12, base: '1000.00', amount: '120.00' }],
        },
      ],
      'beside it: each rate with its own base and tax'
    );
    t.equal(
      contentHashOf(approval.snapshot),
      approval.contentHash,
      'the signed content hashes as it did: no rates inside it'
    );
    t.equal(approval.contentHash, row.contentHash, 'the hash did not move');
    t.equal(approval.current, true, 'and it still matches the draft');
    t.notOk(
      JSON.stringify(approval.snapshot).includes('taxRates') ||
        JSON.stringify(approval.posting).includes('taxRates'),
      'outside the snapshot and the posting'
    );
    t.deepEqual(
      (await read('get_approval', { id: asked.id })).taxRates,
      approval.taxRates,
      'the agent reads the same'
    );

    const decided = await approve(asked.id);
    t.equal(decided.approval.status, 'approved');
    t.deepEqual(ratesOf(decided.approval.taxRates), RATES, 'once decided');
    t.deepEqual(
      (await getApproval(fyo, asked.id))!.snapshot,
      approval.snapshot,
      'the stored snapshot is as signed'
    );
    await write('submit_document', { schemaName: 'SalesInvoice', name });
    const posted = (await http('GET', asked.id)).approval;
    t.equal(posted.effectiveStatus, 'posted', 'it posts on that approval');
    t.equal(posted.contentHash, row.contentHash, 'with the same hash');
    t.deepEqual(ratesOf(posted.taxRates), RATES, 'and still shows its rates');

    const cancel = await request('SalesInvoice', name, 'cancel');
    t.deepEqual(ratesOf(cancel.taxRates), RATES, 'its cancel request too');
    t.end();
  });

  test('a draft whose tax changed since: no rate on a mixed row, never the first line’s; a gone draft too', async (t) => {
    const name = await draft();
    const asked = await request('SalesInvoice', name);
    const doc = await fyo.doc.getDoc('SalesInvoice', name, {
      skipDocumentCache: true,
    });
    await doc.setAndSync({ date: '2026-07-11' } as DocValueMap);
    const dated = (await http('GET', asked.id)).approval;
    t.equal(dated.current, false, 'another date: the approval is stale');
    t.deepEqual(
      ratesOf(dated.taxRates),
      RATES,
      'its tax is as signed, so its rates still read'
    );

    await (doc.items as Any[])[2].set('rate', fyo.pesa(2000));
    await doc.sync();
    const changed = (await http('GET', asked.id)).approval;
    const NONE = [
      [null, null],
      [null, null],
      [12, null],
    ];
    t.deepEqual(
      ratesOf(changed.taxRates),
      NONE,
      'another amount: no rate where the lines differ; the one-rate row keeps its own'
    );
    await doc.delete();
    const { taxRates } = await withTaxRates(
      fyo,
      (await getApproval(fyo, asked.id))!
    );
    t.deepEqual(ratesOf(taxRates!), NONE, 'the draft gone: the same');
    t.end();
  });

  test('one rate per account: nothing is added (the signed rate is right)', async (t) => {
    const name = await draft([
      ['1000.00', 'GST-18'],
      ['500.00', 'GST-18'],
      ['500.00', 'IGST-12'],
    ]);
    const asked = await request('SalesInvoice', name);
    t.notOk('taxRates' in asked, 'the request');
    t.notOk('taxRates' in (await http('GET', asked.id)).approval, 'the page');
    t.end();
  });

  test('a batch: each opened item shows its rates; the batch hash does not move', async (t) => {
    const names = [await draft(), await draft([['1000.00', 'GST-18']])];
    const req = await write('request_batch_approval', {
      documents: names.map((name) => ({ schemaName: 'SalesInvoice', name })),
    });
    const { batch } = await http('GET', req.batch.id, {
      query: { snapshots: '1' },
    });
    t.deepEqual(ratesOf(batch.items[0].taxRates), RATES, 'the mixed one');
    t.notOk('taxRates' in batch.items[1], 'the one-rate one: nothing added');
    t.equal(batch.batchHash, req.batch.batchHash, 'the batch hash');
    for (const item of batch.items)
      t.equal(contentHashOf(item.snapshot), item.contentHash, 'each item’s');
    await approve(req.batch.id);
    const out = await write('submit_batch', { batchId: req.batch.id });
    t.equal(out.posted, 2, 'and it posts on it');
    t.end();
  });

  test('a purchase order’s confirm approval: each rate, and it confirms on it', async (t) => {
    const order = fyo.doc.getNewDoc('PurchaseOrder', {
      party: 'Mix Seller',
      date: '2026-07-10',
    } as DocValueMap);
    for (const [i, [rate, tax]] of MIXED.entries())
      await order.append('items', {
        item: `Mix ${i}`,
        transferQuantity: 1,
        rate: fyo.pesa(rate),
        tax,
      } as DocValueMap);
    await order.sync();
    const asked = await request('PurchaseOrder', order.name!, 'confirm');
    const { approval } = await http('GET', asked.id);
    t.deepEqual(ratesOf(approval.taxRates), RATES, 'beside the signed order');
    t.deepEqual(
      approval.snapshot.document.taxes.map((r: Any) => r.rate),
      ['0', '0', '12'],
      'signed as stored'
    );
    t.equal(contentHashOf(approval.snapshot), approval.contentHash, 'its hash');
    await approve(asked.id);
    await write('confirm_order', { order: order.name! });
    const after = (await http('GET', asked.id)).approval;
    t.equal(after.contentHash, approval.contentHash, 'unmoved');
    t.equal(after.order.status, 'confirmed', 'confirmed on that approval');
    t.end();
  });

  closeTestFyo(fyo, `${__filename}-approvals`);
}
