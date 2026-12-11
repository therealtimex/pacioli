/**
 * agent r222 (the lead, from Product/UX on ui r175; words-r222): the
 * sales-invoice line refusals from the pricing rules carry a stable `code`
 * and the facts a page words them from (`params`: lineNumber, 1-based;
 * item; rule; and the case's own), beside the agent's sentence.
 * - PRICING_RULE_DISCOUNTS_OFF, end to end through create_draft_sales_invoice
 *   (details.issues).
 * - The others on readPricing, which the draft tools call on the built
 *   draft: a draft carrying the rule the core recorded for each line.
 * The stock one (STOCK_LINE_ONE_LOCATION) is pinned in testStockTools.
 * Synthetic company (the test fixture).
 */
import { Doc } from 'fyo/model/doc';
import test from 'tape';
import { closeTestFyo, getTestFyo, setupTestFyo } from 'tests/helpers';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { readPricing } from '../tools/pricingApply';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const fyo = getTestFyo();
setupTestFyo(fyo, __filename);

let seq = 0;
const who = { agentId: 'codes-agent', reason: 'refusal codes test' };
const write = async (tool: string, input: Record<string, unknown>) =>
  (
    await invokeAgentTool(fyo, tool, {
      idempotencyKey: `codes222-${tool}-${++seq}`,
      ...who,
      ...input,
    })
  ).result as Any;
async function fails(tool: string, input: Record<string, unknown>) {
  try {
    await write(tool, input);
  } catch (err) {
    if (err instanceof AgentToolError) return err as Any;
    throw err;
  }
  throw new Error(`${tool} unexpectedly succeeded`);
}

const rules: Record<string, string> = {};

test('masters and rules', async (t) => {
  await write('create_party', { name: 'Code Customer', role: 'Customer' });
  for (const name of ['Tea', 'Cake', 'Scone', 'Jam'])
    await write('create_item', {
      name,
      for: 'Sales',
      itemType: 'Service',
      incomeAccount: 'Service',
      expenseAccount: 'Cost of Goods Sold',
      tax: null,
    });
  rules.percent = (
    await write('create_pricing_rule', {
      validFrom: '2026-01-01',
      validTo: '2026-12-31',
      title: '10% off tea',
      items: [{ item: 'Tea' }],
      discount: { kind: 'percentage', value: '10' },
    })
  ).name;
  rules.coupon = (
    await write('create_pricing_rule', {
      validFrom: '2026-01-01',
      validTo: '2026-12-31',
      title: 'Cake at 3 with a coupon',
      items: [{ item: 'Cake' }],
      discount: { kind: 'rate', value: '3.00' },
      couponOnly: true,
    })
  ).name;
  await write('create_coupon_code', {
    code: 'CAKE3',
    validFrom: '2026-01-01',
    validTo: '2026-12-31',
    name: 'Cake coupon',
    pricingRule: rules.coupon,
  });
  rules.free = (
    await write('create_pricing_rule', {
      validFrom: '2026-01-01',
      validTo: '2026-12-31',
      title: 'Scone rule, made a product discount below',
      items: [{ item: 'Scone' }],
      discount: { kind: 'rate', value: '2.00' },
    })
  ).name;
  rules.rate = (
    await write('create_pricing_rule', {
      validFrom: '2026-01-01',
      validTo: '2026-12-31',
      title: 'Jam at 4',
      items: [{ item: 'Jam' }],
      discount: { kind: 'rate', value: '4.00' },
    })
  ).name;
  t.ok(Object.values(rules).every(Boolean), JSON.stringify(rules));
  t.end();
});

test('PRICING_RULE_DISCOUNTS_OFF through create_draft_sales_invoice: details.issues[0] has the code and the facts, the agent sentence kept', async (t) => {
  const settings = await fyo.doc.getDoc('AccountingSettings');
  await settings.setAndSync('enablePricingRule', true);
  const err = await fails('create_draft_sales_invoice', {
    party: 'Code Customer',
    date: '2026-10-15',
    items: [
      { item: 'Jam', quantity: 1, rate: '5.00', tax: null },
      { item: 'Tea', quantity: 2, rate: '10.00', tax: null },
    ],
  });
  await settings.setAndSync('enablePricingRule', false);
  t.deepEqual(
    (err.details?.issues as Any[]).find((i) => i.field === 'items[1]'),
    {
      field: 'items[1]',
      message: `pricing rule ${rules.percent} takes a percentage discount, which takes effect only with discounts on: set enableDiscounting and a discountAccount with update_accounting_settings, or disable the rule`,
      code: 'PRICING_RULE_DISCOUNTS_OFF',
      params: {
        lineNumber: 2,
        item: 'Tea',
        rule: rules.percent,
        kind: 'percentage',
      },
    }
  );
  t.end();
});

/** A draft whose lines carry the rule the core recorded for each. */
async function priced(
  lines: { item: string; rule?: string; free?: boolean }[],
  coupons: string[] = []
) {
  const doc = fyo.doc.getNewDoc('SalesInvoice') as Doc;
  for (const l of lines) {
    await doc.append('items', {
      item: l.item,
      quantity: 1,
      ...(l.free ? { isFreeItem: true } : {}),
    });
    if (l.rule)
      await doc.append('pricingRuleDetail', {
        referenceName: l.rule,
        referenceItem: l.item,
      });
  }
  for (const c of coupons) await doc.append('coupons', { coupons: c });
  return doc;
}
const issuesOf = async (
  doc: Doc,
  conversions: boolean[],
  requested: string[] = []
) =>
  (await readPricing(fyo, doc, conversions, requested)).issues.map((i) => ({
    field: i.field,
    code: i.code,
    params: i.params,
  }));

test('PRICING_RULE_COUPON_ONLY (no code asked) and PRICING_RULE_COUPON_NOT_KEPT (asked, not kept)', async (t) => {
  const doc = await priced([
    { item: 'Tea' },
    { item: 'Cake', rule: rules.coupon },
  ]);
  t.deepEqual(
    await issuesOf(doc, [false, false]),
    [
      {
        field: 'items[1]',
        code: 'PRICING_RULE_COUPON_ONLY',
        params: { lineNumber: 2, item: 'Cake', rule: rules.coupon },
      },
    ],
    'coupon only'
  );
  t.deepEqual(
    await issuesOf(doc, [false, false], ['CAKE3']),
    [
      {
        field: 'items[1]',
        code: 'PRICING_RULE_COUPON_NOT_KEPT',
        params: {
          lineNumber: 2,
          item: 'Cake',
          rule: rules.coupon,
          coupon: 'CAKE3',
        },
      },
    ],
    'asked for, not kept'
  );
  t.end();
});

test('PRICING_RULE_FREE_ITEMS: a product-discount rule (named), and a free line the core added (rule null); the agent sentences no longer say "until stock exists"', async (t) => {
  const rule = await fyo.doc.getDoc('PricingRule', rules.free);
  rule.discountType = 'Product Discount'; // in memory only: what readPricing reads
  const doc = await priced([
    { item: 'Scone', rule: rules.free },
    { item: 'Scone', free: true },
  ]);
  const read = await readPricing(fyo, doc, [false, false]);
  t.deepEqual(
    read.issues.map((i) => [i.field, i.code, i.params, i.message]),
    [
      [
        'items[0]',
        'PRICING_RULE_FREE_ITEMS',
        { lineNumber: 1, item: 'Scone', rule: rules.free },
        `pricing rule ${rules.free} is a product discount (free items), which invoices don't take; disable the rule`,
      ],
      [
        'items[1]',
        'PRICING_RULE_FREE_ITEMS',
        { lineNumber: 2, item: 'Scone', rule: null },
        "a product-discount rule added a free item, Scone; free-item rules aren't taken on invoices: disable the rule",
      ],
    ]
  );
  rule.discountType = 'Price Discount';
  t.end();
});

test('PRICING_RULE_OTHER_UNIT on items[N].unit: the line in another unit, with the line unit and the stock unit', async (t) => {
  const doc = await priced([{ item: 'Jam', rule: rules.rate }]);
  const row = (doc.items as Doc[])[0];
  row.transferUnit = 'Box';
  row.unit = 'Unit';
  t.deepEqual(await issuesOf(doc, [true]), [
    {
      field: 'items[0].unit',
      code: 'PRICING_RULE_OTHER_UNIT',
      params: {
        lineNumber: 1,
        item: 'Jam',
        rule: rules.rate,
        unit: 'Box',
        stockUnit: 'Unit',
      },
    },
  ]);
  t.end();
});

test('close', async (t) => {
  await closeTestFyo(fyo, __filename);
  t.end();
});
