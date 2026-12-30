/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return */
/**
 * Issue 471: an agent passes on "500.000" as its Human wrote it. The tools
 * don't guess, in any currency: refused with both values, nothing saved, the
 * same key still free. Made-up companies.
 */
import test from 'tape';
import { groupsOfThree, withoutGroups } from 'utils/groupsOfThree';
import { AGENT_TOOLS } from '../registry';
import { invokeAgentTool } from '../invoke';
import { groupsMessage } from '../typedAmounts';
import { closeAll, make } from './vatCompany287';

type Any = any;
const TWO =
  '"500.000" can mean 500000 or 500, and isn\'t guessed. Send "500000", or "500" if 500 is meant. If you copied it from a field of a Pacioli answer, the dot is the decimal one. From a person or a paper, go by how they write numbers: in đồng 500.000 is half a million, in dollars 3.459 a gallon has decimals. If you can\'t tell, ask the Human';

test('issue 471: what has groups of three, and its values', (t) => {
  const rows: [string, string | null, string | null][] = [
    ['500.000', '500000', '500'],
    ['500,000', '500000', '500'],
    ['12.500', '12500', '12.5'],
    ['1.234', '1234', '1.234'],
    ['100.001', '100001', '100.001'],
    [' 500.000 ', '500000', '500'],
    ['500 000', '500000', null],
    ['500\u00a0000', '500000', null],
    ['1.500.000', '1500000', null],
    ['1,500,000', '1500000', null],
    ...[
      ...['500000', '500', '500.00', '500.0000', '12.5', '0.500', '0.000'],
      ...['0500.000', '1234.500', '1.500,000', '1.50.000', '', '.500', 'a'],
      ...['1.234,50', '2026.001.1', '500.000.'],
    ].map((x): [string, null, null] => [x, null, null]),
  ];
  for (const [text, whole, decimal] of rows)
    t.deepEqual(
      groupsOfThree(text),
      whole === null ? null : { whole, decimal },
      JSON.stringify(text)
    );
  t.equal(withoutGroups('500'), '500');
  t.equal(withoutGroups('1.234'), '1.2340', 'one more 0 says it');
  t.equal(groupsMessage('500.000'), TWO);
  t.notOk(/Pacioli answer/.test(groupsMessage('500,000') ?? ''), 'no comma');
  for (const x of ['500.000đ', '500.000 ₫', '500.000 VND', '-500.000 đồng'])
    t.match(groupsMessage(x) ?? '', /thousands: send "-?500000"$/, x);
  t.match(
    groupsMessage('909,091đ') ?? '',
    /can mean 909091 or 909\.091,.*In đồng 12,500 is nearly always twelve thousand/,
    'a comma can be the decimal one, with the sign too'
  );
  t.match(
    groupsMessage('12,500', 'number') ?? '',
    /12,500 kg on a Vietnamese paper can be 12\.5 or 12500/
  );
  t.equal(groupsMessage('500000 VND'), null, 'nothing to ask');
  t.match(
    groupsMessage('-1.234') ?? '',
    /-1234 or -1\.234,.*Send "-1234", or "-1\.2340" if -1\.234 is meant/
  );
  t.equal(
    groupsMessage('1.500.000'),
    '"1.500.000" has marks between its thousands: send "1500000"'
  );
  t.end();
});

const refusal = async (f: () => Promise<unknown>) => {
  try {
    await f();
  } catch (err) {
    const e = err as { code?: string; message: string; details?: Any };
    return { code: e.code, message: e.message, issues: e.details?.issues };
  }
  return null;
};
const call = (n: string) => ({
  idempotencyKey: `typed-471-${n}`,
  agentId: 'agent',
  reason: 'test',
});
const count = async (c: Any, schemaName: string) =>
  ((await c.fyo.db.getAllRaw(schemaName, { fields: ['name'] })) as Any[])
    .length;

test('issue 471: an invoice in đồng', async (t) => {
  const c = await make('tt133');
  const invoice = (n: string, rate: Any, quantity: Any = 1, more: Any = {}) =>
    invokeAgentTool(c.fyo, 'create_draft_sales_invoice', {
      ...call(n),
      party: 'KH',
      date: '2026-08-05',
      items: [{ item: 'Dịch vụ', quantity, rate, tax: 'VAT-10-OUT' }],
      ...more,
    });
  const before = [
    await count(c, 'SalesInvoice'),
    await count(c, 'AgentToolCall'),
  ];
  const no = await refusal(() => invoice('a', '500.000'));
  t.equal(no?.code, 'VALIDATION_ERROR');
  t.equal(no?.message, `items[0].rate: ${TWO}`);
  t.equal(no?.issues[0].rule, 'money');
  const line = { item: 'Dịch vụ', quantity: 1, tax: 'VAT-10-OUT' };
  const hundred = await refusal(() =>
    invoice('a', '1', 1, {
      items: Array.from({ length: 100 }, (_, i) => ({
        ...line,
        rate: i === 1 ? '12,500' : '500.000',
      })),
    })
  );
  t.equal(hundred?.issues.length, 21, '100 lines: 20 of them and the rest');
  t.equal(hundred?.issues[0].message, TWO, 'the first says how to tell');
  t.match(hundred?.issues[1].message, /In đồng 12,500 is/, 'so does a comma');
  t.equal(
    hundred?.issues[2].message,
    '"500.000" can mean 500000 or 500: send "500000", or "500"'
  );
  t.equal(hundred?.issues[20].message, 'and 80 more like these');
  t.equal(hundred?.issues[20].field, 'items[20].rate');
  for (const text of ['500,000', '500 000', '1.500.000'])
    t.match(
      (await refusal(() => invoice('a', text)))?.message ?? '',
      /send "(500000|1500000)"|Send "500000", or "500"/,
      text
    );
  const many = await refusal(() => invoice('a', '500.000', '1.500'));
  t.deepEqual(
    many?.issues.map((x: Any) => [x.field, x.rule]),
    [
      ['items[0].quantity', 'number'],
      ['items[0].rate', 'money'],
    ],
    'each is named'
  );
  t.match(
    many?.issues[0].message,
    /1500 or 1\.5,.*Send "1500", or "1\.5" \(or the JSON number 1\.5\) if/
  );
  t.deepEqual(
    [await count(c, 'SalesInvoice'), await count(c, 'AgentToolCall')],
    before,
    'nothing is saved or recorded'
  );
  // The same key, with what was meant.
  const made = (await invoice('a', '500000', 2)).result as Any;
  t.equal(Number(made.netTotal), 1000000);
  for (const [n, rate, quantity, net] of [
    ['b', '500', 1, 500],
    ['c', '500.0000', '3.0000', 1500],
    ['d', '1.2340', 1000, 1234],
    ['e', '0.500', '1000', 500],
  ] as const)
    t.equal(
      Number(((await invoice(n, rate, quantity)).result as Any).netTotal),
      net,
      `${rate} x ${quantity}`
    );
  t.match(
    (
      await refusal(() =>
        invokeAgentTool(c.fyo, 'update_draft_invoice', {
          ...call('u'),
          schemaName: 'SalesInvoice',
          name: made.name,
          items: [{ item: 'Dịch vụ', quantity: 1, rate: '600.000' }],
        })
      )
    )?.message ?? '',
    /600000 or 600/,
    'nor in a change'
  );
  // A page has read, and asked about, its numbers itself.
  const page = await invokeAgentTool(
    c.fyo,
    'create_draft_sales_invoice',
    {
      ...call('p'),
      party: 'KH',
      date: '2026-08-05',
      items: [{ item: 'Dịch vụ', quantity: 1000, rate: '1.234', tax: null }],
    },
    { isRead: true }
  );
  t.equal(Number((page.result as Any).netTotal), 1234, 'a page');
  t.end();
});

test('issue 471: a call that was made before is only answered again', async (t) => {
  const c = await make('tt133');
  const input = {
    ...call('old'),
    party: 'KH',
    date: '2026-08-05',
    items: [{ item: 'Dịch vụ', quantity: 1, rate: '500.000', tax: null }],
  };
  // As an earlier version took it.
  const tool = 'create_draft_sales_invoice';
  const first = await invokeAgentTool(c.fyo, tool, input, { isRead: true });
  const drafts = await count(c, 'SalesInvoice');
  const again = await invokeAgentTool(c.fyo, tool, input);
  t.ok(again.idempotency?.replayed, 'answered again');
  t.equal((again.result as Any).name, (first.result as Any).name);
  t.equal(await count(c, 'SalesInvoice'), drafts, 'no second one');
  t.end();
});

test('issue 471: journal entries, rates, templates, a payroll sheet', async (t) => {
  const c = await make('tt133');
  const said = async (tool: string, input: Any) =>
    (await refusal(() =>
      invokeAgentTool(c.fyo, tool, { ...call(tool), ...input })
    )) ?? { message: 'taken', issues: [] };
  const lines = [
    { account: '6422', debit: '500.000' },
    { account: '1111', credit: '500.000' },
  ];
  const fields = (r: Any) => (r.issues ?? []).map((x: Any) => x.field);
  t.deepEqual(
    fields(
      await said('create_draft_journal_entry', { date: '2026-08-05', lines })
    ),
    ['lines[0].debit', 'lines[1].credit'],
    'a journal entry that balances at 500'
  );
  t.match(
    (
      await said('create_draft_purchase_invoice', {
        party: 'NCC',
        date: '2026-08-05',
        exchangeRate: '25.340',
        items: [{ item: 'Dịch vụ', quantity: 1, rate: '10', tax: null }],
      })
    ).message,
    /exchangeRate: "25\.340" can mean 25340 or 25\.34/
  );
  const template = {
    name: 'Rent',
    frequency: 'monthly',
    startDate: '2026-08-01',
  };
  t.deepEqual(
    fields(
      await said('create_recurring_template', {
        ...template,
        documentType: 'JournalEntry',
        body: { lines },
      })
    ),
    ['body.lines[0].debit', 'body.lines[1].credit'],
    'a template'
  );
  const sheet = await said('import_payroll_run', {
    period: '2026-08',
    content: 'code,grossPay\nE001,10000000\nE002,12.500',
  });
  t.match(
    sheet.message,
    /line 3, grossPay: has a dot, a comma or a space before three digits/
  );
  t.notOk(/12\.500/.test(sheet.message), 'the cell is not repeated');
  const people = (n: number) =>
    said('import_payroll_run', {
      period: '2026-08',
      content: ['code,grossPay,netPay']
        .concat(
          Array.from({ length: n }, (_, i) => `E${i + 1},12.500.000,10.500`)
        )
        .join('\n'),
    });
  const ten = await people(10);
  t.equal(ten.issues.length, 20, '20 cells are all named');
  t.notOk(/more like these/.test(ten.message), 'and no more are counted');
  const fifty = await people(50);
  t.equal(fifty.issues.length, 21, 'a long sheet: 20 cells and the rest');
  t.match(fifty.message, /line 2, netPay: the same; /);
  t.match(fifty.message, /: and 80 more like these$/);
  t.equal(fifty.message.split("isn't guessed").length, 2, 'how, once');
  t.ok(JSON.stringify(fifty.issues).length < 4000, 'a short answer');
  t.end();
});

test('issue 471: books in dollars', async (t) => {
  const c = await make(null, undefined, true, { currency: 'USD' });
  let n = 0;
  const bill = (line: Any, more: Any = {}) =>
    refusal(() =>
      invokeAgentTool(c.fyo, 'create_draft_purchase_invoice', {
        ...call(`usd-${n++}`),
        party: 'NCC',
        date: '2026-08-05',
        items: [
          { item: 'Dịch vụ', quantity: 1, rate: '10', tax: null, ...line },
        ],
        ...more,
      })
    );
  const said = async (line: Any, more?: Any) =>
    (await bill(line, more))?.message ?? 'taken';
  t.match(
    await said({ rate: '1.250' }),
    /items\[0\]\.rate: "1\.250" can mean 1250 or 1\.25,.*Send "1250", or "1\.25" if/
  );
  t.match(await said({ rate: '1,250' }), /can mean 1250 or 1\.25,/, 'a comma');
  const fuel = await said({ rate: '3.459' });
  t.match(fuel, /Send "3459", or "3\.4590" if 3\.459 is meant/);
  t.match(fuel, /in dollars 3\.459 a gallon has decimals/);
  t.notOk(/Only if/.test(fuel), 'not steered to 3459');
  t.equal(await said({ rate: '3.4590' }), 'taken', 'as it says');
  t.match(await said({ quantity: '1.250' }), /can mean 1250 or 1\.25,/);
  t.match(await said({}, { vndRate: '25.400' }), /can mean 25400 or 25\.4,/);
  t.notOk(
    /can mean/.test(await said({}, { exchangeRate: '1.085' })),
    'an exchange rate is written so'
  );
  t.equal(
    await said({ rate: '1.2340', quantity: '2.0000' }),
    'taken',
    'as the refusal says to send it'
  );
  t.end();
});

test('issue 471: a percent stays, and what a reading tool is told', async (t) => {
  const c = await make('tt133');
  const rule = (kind: string, value: string) =>
    refusal(() =>
      invokeAgentTool(c.fyo, 'create_pricing_rule', {
        ...call(`rule-${kind}`),
        title: kind,
        items: [{ item: 'Dịch vụ' }],
        discount: { kind, value },
      })
    );
  t.notOk(/can mean/.test((await rule('percentage', '33.335'))?.message ?? ''));
  t.match(
    (await rule('amount', '33.335'))?.message ?? '',
    /discount\.value: "33\.335" can mean 33335 or 33\.335/
  );
  t.match(
    (
      await refusal(() =>
        invokeAgentTool(c.fyo, 'get_vat_return', {
          period: '2026-08',
          carriedForwardIn: '500.000',
        })
      )
    )?.message ?? '',
    /carriedForwardIn: "500\.000" can mean 500000 or 500,/
  );
  t.end();
});

/** Every field of a tool that takes text, with an input that has only it. */
function leaves(schema: Any, build: (v: Any) => Any, path: string): Any[] {
  const any = schema.anyOf ?? schema.oneOf;
  if (any) return any.flatMap((x: Any) => leaves(x, build, path));
  if (schema.type === 'object')
    return Object.entries(schema.properties ?? {}).flatMap(([k, x]) =>
      leaves(x, (v) => build({ [k]: v }), path ? `${path}.${k}` : k)
    );
  if (schema.type === 'array')
    return leaves(schema.items, (v) => build([v]), `${path}[0]`);
  return schema.type === 'string' && !schema.enum && !schema.format
    ? [{ schema, path, input: build('500.000') }]
    : [];
}

test('issue 471: every tool that takes an amount as text', (t) => {
  const missing: string[] = [];
  let seen = 0;
  for (const tool of Object.values(AGENT_TOOLS)) {
    const schema = tool.input.schema() as Any;
    for (const leaf of leaves(schema, (v) => v, '')) {
      const { pattern, description = '' } = leaf.schema;
      const isNumber = pattern
        ? new RegExp(pattern).test('500.000') &&
          !new RegExp(pattern).test('abc.def')
        : /decimal string|\bamount\b.*"\d+(\.\d+)?"|đồng\b|^The (amount|instalment)|estimated income tax|set-aside|tax booked/i.test(
            description
          );
      if (!isNumber) continue;
      const out: Any[] = [];
      tool.input.amounts?.(leaf.input, '', out);
      if (out.some((x) => x.path === leaf.path)) seen++;
      else missing.push(`${tool.name} ${leaf.path}`);
    }
  }
  t.ok(seen >= 200, `${seen} fields`);
  t.deepEqual(missing.sort(), LEFT_OUT, 'the others are percents or no amount');
  t.end();
});
const LEFT_OUT: string[] = [
  'create_draft_purchase_invoice discountPercent',
  'create_draft_sales_invoice discountPercent',
  'create_property_unit share',
  'create_rental_property ownerShare',
  'create_tax_template details[0].rate',
  'get_vat_return period',
  'set_company_contact phone',
  'set_party_contact phone',
  'update_draft_invoice discountPercent',
  'update_rental_property ownerShare',
  'update_tax_template details[0].rate',
];

/** Rates in the books' currency; any other rate is a price or in đồng. */
const BOOK_RATES =
  /exchangeRate$|customsRate$|^rates\[0\]\.(rate|receivable|payable)$/;

test('issue 471: a rate says which currency it is in', (t) => {
  const wrong: string[] = [];
  let seen = 0;
  for (const tool of Object.values(AGENT_TOOLS))
    for (const leaf of leaves(tool.input.schema() as Any, (v) => v, '')) {
      const out: Any[] = [];
      tool.input.amounts?.(leaf.input, '', out);
      const found = out.find((x) => x.path === leaf.path);
      if (!found) continue;
      const isOne = BOOK_RATES.test(leaf.path) && tool.name !== 'set_vnd_rates';
      if (isOne) seen++;
      if (isOne !== Boolean(found.bookRate))
        wrong.push(`${tool.name} ${leaf.path}`);
    }
  t.ok(seen >= 15, `${seen} rates`);
  t.deepEqual(wrong, []);
  t.end();
});

test('issue 471: books with three decimals', async (t) => {
  const c = await make(null, undefined, true, { currency: 'KWD' });
  let n = 0;
  const said = async (line: Any) =>
    (
      await refusal(() =>
        invokeAgentTool(c.fyo, 'create_draft_sales_invoice', {
          ...call(`kwd-${n++}`),
          party: 'KH',
          date: '2026-08-05',
          items: [
            { item: 'Dịch vụ', quantity: 1, rate: '10', tax: null, ...line },
          ],
        })
      )
    )?.message ?? 'taken';
  t.equal(await said({ rate: '12.345' }), 'taken', 'as amounts are written');
  t.match(await said({ rate: '12,345' }), /can mean 12345 or 12\.345,/);
  t.match(await said({ quantity: '1.250' }), /can mean 1250 or 1\.25,/);
  t.end();
});

test('close', async (t) => {
  await closeAll();
  t.end();
});
