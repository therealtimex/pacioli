/**
 * Issue 291: a supplier's VAT invoice imported onto a fixed asset takes the
 * template on 1332 where the company has it, and is the same invoice when it
 * is imported again; and who is told of those templates. Synthetic.
 */
import test from 'tape';
import { templatesFor } from 'models/baseModels/Tax/counterpartTax';
import { offersFixedAssetVat } from '../fixedAssetVat';
import { serialized } from '../invoke';
import { draftPurchaseVatInvoice } from '../tools/vatInvoiceImports';
import { handleViewRequest } from '../viewHttp';
import {
  Any,
  closeAll,
  Company,
  group,
  make,
  PI,
  status,
  TOKEN,
} from './vatCompany287';

const DAY = '2026-08-05';
const method = (value: string) => ({
  vatMethod: { method: value, effectiveFrom: '2026-01-01' },
});
const template = (c: Company, rate: string) =>
  c.write('create_tax_template', {
    name: `VAT-${rate}-IN-TSCD`,
    details: [{ account: '1332', rate }],
  });

let key = 0;
type Line = [rate: string, net: string, vat: string];
const enter = (c: Company, number: string, account: string, lines: Line[]) =>
  serialized(() =>
    draftPurchaseVatInvoice(
      c.fyo,
      {
        vendor: { taxId: '0109990009', name: 'NCC' },
        series: '1C26TAA',
        number,
        date: DAY,
        account,
        lines: lines.map(([rate, net, vat]) => ({ rate, net, vat })),
      },
      { agentId: 'agent', key: `tscd-${++key}` }
    )
  );
const list = (c: Company, number: string, account: string, lines: Line[]) =>
  c.write('import_purchase_invoices', {
    layout: 'vat-list',
    account,
    content: [
      'Ký hiệu,Số hóa đơn,Ngày lập,MST,Tên,Tiền chưa thuế,Thuế suất,Thuế GTGT,Tiền tệ,Trạng thái',
      ...lines.map(([rate, net, vat]) =>
        [
          '1C26TAA',
          number,
          '05/08/2026',
          '0109990009',
          'NCC',
          net,
          `${rate}%`,
          vat,
          'VND',
          'Gốc',
        ].join(',')
      ),
    ].join('\n'),
  });
/** Each line's account number and tax, and each tax row's account number. */
const taken = async (c: Company, name: string) => {
  const doc = (await c.doc(PI, name)) as Any;
  const code = (account: string) => account.split(' ')[0];
  return [
    doc.items.map((i: Any) => [code(i.account), i.tax]),
    doc.taxes.map((r: Any) => [code(r.account), Number(r.rate)]),
  ];
};

test('291 TSCD: an imported line on a fixed asset takes 1332’s template', async (t) => {
  const c = await make('tt133');
  const before = await enter(c, '1', '2111', [['10', '50000000', '5000000']]);
  t.deepEqual(
    await taken(c, before.draft.name),
    [[['2111', 'VAT-10-IN']], [['1331', 10]]],
    'while the company has none: 1331’s'
  );
  await template(c, '10');

  const after = await enter(c, '2', '2111', [
    ['10', '50000000', '5000000'],
    ['8', '1000000', '80000'],
    ['KCT', '300000', '0'],
  ]);
  t.deepEqual(
    await taken(c, after.draft.name),
    [
      [
        ['2111', 'VAT-10-IN-TSCD'],
        ['2111', 'VAT-8-IN'],
        ['2111', 'VAT-KCT-IN'],
      ],
      [
        ['1332', 10],
        ['1331', 8],
      ],
    ],
    'only at the rate it has'
  );
  await c.post(PI, after.draft.name);
  t.deepEqual(await c.balances('1332', '1331', '2111'), {
    1332: 5000000,
    1331: 80000,
    2111: 51300000,
  });

  for (const account of ['6422', '153', '242']) {
    const { draft } = await enter(c, `3${account}`, account, [
      ['10', '1000000', '100000'],
    ]);
    t.deepEqual(
      await taken(c, draft.name),
      [[[account, 'VAT-10-IN']], [['1331', 10]]],
      `${account} stays on 1331`
    );
  }
});

test('291 TSCD: imported again, it is the same invoice on either account', async (t) => {
  const c = await make('tt133');
  const line: Line[] = [['10', '50000000', '5000000']];
  const everyday = await list(c, '11', '2111', line);
  t.equal(everyday.created, 1, JSON.stringify(everyday.refused));
  t.deepEqual(everyday.documents[0].fixedAssetOn1331?.templates, [
    'VAT-10-IN-TSCD',
  ]);
  const second = await list(c, '14', '2111', [['8', '1000000', '80000']]);
  const plain = await list(c, '15', '6422', line);
  t.deepEqual(
    [second, plain].map((x) => x.documents[0].fixedAssetOn1331?.templates),
    [['VAT-8-IN-TSCD'], undefined],
    'each rate’s own; nothing for a line that isn’t an asset’s'
  );
  await template(c, '10');
  // The way out that the note gives.
  await c.discard(everyday.documents[0].name);
  const moved = await list(c, '11', '2111', line);
  t.deepEqual(
    [moved.created, moved.documents[0].fixedAssetOn1331],
    [1, undefined]
  );
  t.deepEqual(await taken(c, moved.documents[0].name), [
    [['2111', 'VAT-10-IN-TSCD']],
    [['1332', 10]],
  ]);
  const asset = await list(c, '12', '2111', line);
  t.deepEqual(await taken(c, asset.documents[0].name), [
    [['2111', 'VAT-10-IN-TSCD']],
    [['1332', 10]],
  ]);
  for (const [number, account] of [
    ['11', '2111'],
    ['12', '2111'],
    ['15', '2111'],
    ['12', '6422'],
  ]) {
    const again = await list(c, number, account, line);
    t.deepEqual(
      [again.created, again.existing, again.conflicts],
      [0, 1, []],
      `${number}, to ${account}`
    );
  }

  // One invoice for a machine and its supplies, drafted by an agent: the
  // import's own item is on the account it was first used with, 2111.
  const both = await c.bill({
    invoiceSeries: '1C26TAA',
    invoiceNumber: '13',
    invoiceDate: DAY,
    items: [
      {
        item: 'Hàng hóa, dịch vụ mua vào',
        tax: 'VAT-10-IN-TSCD',
        rate: '40000000',
      },
      { item: 'Dịch vụ', tax: 'VAT-10-IN', rate: '10000000' },
    ].map((x) => ({ quantity: 1, ...x })),
  });
  t.equal((await taken(c, both.name))[1].length, 2, 'two tax rows at 10%');
  const same = await list(c, '13', '2111', line);
  t.deepEqual([same.created, same.existing, same.conflicts], [0, 1, []]);
  const other = await list(c, '13', '2111', [['10', '50000000', '4999999']]);
  t.deepEqual(
    other.conflicts.map((x: Any) => x.differences),
    [['VAT at 10% is 5000000, source says 4999999']],
    'the two rows’ sum is compared'
  );
});

test('291 TSCD: a list’s foreign invoice, with lines on both in the books', async (t) => {
  const c = await make('tt133');
  await template(c, '10');
  await enter(c, '30', '2111', [['10', '1000000', '100000']]);
  const converted = (number: string) =>
    c.write('import_purchase_invoices', {
      layout: 'vat-list',
      account: '2111',
      content: [
        'Đơn vị tiền: Đồng Việt Nam (VND)',
        'Ký hiệu,Số hóa đơn,Ngày lập,MST,Tên,Mặt hàng,Tiền chưa thuế,Thuế suất,Thuế GTGT,Tiền tệ,Trạng thái',
        `1C26TAA,${number},05/08/2026,0109990009,NCC,100 USD * Tỷ giá 25.000 VND/USD,2500000,10%,250000,USD,Gốc`,
      ].join('\n'),
    });
  const lines = (...taxes: [string, string][]) =>
    taxes.map(([tax, rate], i) => ({
      item: ['Hàng hóa, dịch vụ mua vào', 'Dịch vụ'][i],
      quantity: 1,
      tax,
      rate,
    }));
  const byHand = (number: string, items: Any[]) =>
    c.bill({
      invoiceSeries: '1C26TAA',
      invoiceNumber: number,
      invoiceDate: DAY,
      items,
    });
  await byHand('31', lines(['VAT-10-IN-TSCD', '2500000']));
  await byHand(
    '32',
    lines(['VAT-10-IN-TSCD', '2000000'], ['VAT-10-IN', '500000'])
  );
  const one = await converted('31');
  t.deepEqual(
    one.conflicts.map((x: Any) => x.differences),
    [['the basis of the VAT at 10% is none, source says 100 USD at 25000']],
    'one VAT row: its basis is compared'
  );
  const both = await converted('32');
  t.deepEqual(
    [both.created, both.existing, both.conflicts],
    [0, 1, []],
    'two: each has a part of it, so it isn’t'
  );
});

test('291 TSCD: one made earlier in another shape is never proposed', async (t) => {
  const c = await make('tt133');
  const code = async (number: string) =>
    (
      (await c.fyo.db.getAllRaw('Account', {
        fields: ['name'],
        filters: { accountNumber: number },
      })) as { name: string }[]
    )[0].name;
  const [a1331, a1332] = [await code('1331'), await code('1332')];
  const own = (name: string, details: Any[]) =>
    c.fyo.doc.getNewDoc('Tax', { name, details }).sync();
  await own('VAT-10-IN-TSCD', [{ account: a1331, rate: 10 }]);
  await own('VAT-8-IN-TSCD', [
    { account: a1332, rate: 8, payment_account: a1331 },
  ]);
  await own('VAT-5-IN-TSCD', [
    { account: a1332, rate: 5 },
    { account: a1331, rate: 5 },
  ]);
  const ours = async () =>
    (await templatesFor(c.fyo, 'purchase', true)).fits.filter((n) =>
      n.endsWith('TSCD')
    );
  t.deepEqual(await ours(), []);
  const out = await list(c, '40', '2111', [
    ['10', '1000000', '100000'],
    ['8', '1000000', '80000'],
    ['5', '1000000', '50000'],
  ]);
  t.deepEqual(
    (await taken(c, out.documents[0].name))[0].map((x: Any) => x[1]).sort(),
    ['VAT-10-IN', 'VAT-5-IN', 'VAT-8-IN']
  );
  t.equal(
    out.documents[0].fixedAssetOn1331,
    undefined,
    'not told to add a name that is taken'
  );

  const d = await make('tt133');
  const d1332 = (
    (await d.fyo.db.getAllRaw('Account', {
      fields: ['name'],
      filters: { accountNumber: '1332' },
    })) as { name: string }[]
  )[0].name;
  for (const [name, rate] of [
    ['VAT-10-IN-TSCD', 8],
    ['VAT-8-IN-TSCD', 8],
  ])
    await d.fyo.doc
      .getNewDoc('Tax', { name, details: [{ account: d1332, rate }] })
      .sync();
  t.deepEqual(
    (await templatesFor(d.fyo, 'purchase', true)).fits.filter((n) =>
      n.endsWith('TSCD')
    ),
    ['VAT-8-IN-TSCD'],
    'another rate isn’t it; the right shape is'
  );
});

test('291 TSCD: a company that can’t deduct has this VAT in the cost too', async (t) => {
  const c = await make('tt133', method('direct'));
  const none = await list(c, '20', '2111', [['10', '1000000', '100000']]);
  t.equal(none.documents[0].fixedAssetOn1331, undefined, 'nothing to move');
  await c.discard(none.documents[0].name);
  await template(c, '10');
  const { draft } = await enter(c, '21', '2111', [
    ['10', '50000000', '5000000'],
  ]);
  await c.post(PI, draft.name);
  t.deepEqual(await c.balances('133', '2111', '331'), {
    133: 0,
    2111: 55000000,
    331: -55000000,
  });
});

test('291 TSCD: only a company that may deduct VAT is told of them', async (t) => {
  for (const [type, settings, told] of [
    ['tt133', undefined, true],
    ['tt133', method('deduction'), true],
    ['tt133', method('direct'), false],
    [null, undefined, true],
    ['micro', undefined, true],
    ['micro', group(1), false],
    ['micro', group(2), false],
    ['micro', group(3), true],
    ['household', status('taxableIncome'), false],
    ['landlord', undefined, false],
  ] as [string | null, Any, boolean][]) {
    const c = await make(type, settings);
    t.equal(
      await offersFixedAssetVat(c.fyo, DAY),
      told,
      `${String(type)} ${JSON.stringify(settings ?? null)}`
    );
    // The page asks for today, by the same rule.
    const { status: code, payload } = (await handleViewRequest(
      {
        method: 'GET',
        route: 'tax-templates',
        query: {},
        headers: { authorization: `Bearer ${TOKEN}` },
      },
      { getFyo: () => c.fyo }
    )) as Any;
    t.deepEqual([code, !!payload.fixedAssetVat], [200, told], 'the page');
  }
  await closeAll();
});
