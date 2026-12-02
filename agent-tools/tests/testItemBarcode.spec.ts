/**
 * Pacioli (#21, lead core2-task r24): an item's barcode is digits only, of
 * length 8, 12, 13 or 14 (EAN-8, UPC-A, EAN-13, GTIN-14). Upstream took 12
 * only, and goods in Vietnam carry EAN-13 (893…). No check digit is
 * enforced. An item saved with a 12-digit barcode saves again unchanged;
 * the till's item lookup resolves an EAN-13 and a weight barcode's item
 * code.
 *
 * Lead r29: barcodes are compared by barcodeKey (utils/barcode.ts), a
 * 12-digit UPC-A as its EAN-13 spelling, so 036000291452 and 0036000291452
 * can't sit on two items, in the core (the model, so the Desk too) as well
 * as the tools. Stored as typed. verifier-2 r48 note 1: a refused change of
 * barcode through update_item.
 *
 * Synthetic VND company (TT133). All names and figures are made up (shared
 * rule 9).
 */
import { ModelNameEnum } from 'models/types';
import test from 'tape';
import { barcodeKey, barcodeSpellings } from 'utils/barcode';
import { getTestFyo } from 'tests/helpers';
import { invokeAgentTool } from '../invoke';
import { tillItemsView } from '../till/tillViews';
import { accountName, setupVnTestFyo } from './vnFixture';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
let seq = 0;
const fyo = getTestFyo();
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026 });

const write = async (tool: string, input: Record<string, unknown>) =>
  (
    await invokeAgentTool(fyo, tool, {
      idempotencyKey: `barcode-${tool}-${++seq}`,
      agentId: 'barcode-agent',
      reason: 'barcode test',
      ...input,
    })
  ).result as Any;
const outcome = async (fn: () => Promise<unknown>) => {
  try {
    await fn();
    return 'saved';
  } catch (e) {
    return `${String((e as Any).code ?? '')} ${(e as Error).message}`;
  }
};
const item = (name: string, barcode?: string, extra = {}) =>
  write('create_item', {
    name,
    for: 'Both',
    itemType: 'Product',
    incomeAccount: accountName('5111'),
    tax: null,
    trackItem: true,
    rate: '30000',
    ...(barcode === undefined ? {} : { barcode }),
    ...extra,
  });

test('EAN-8, UPC-A, EAN-13 and GTIN-14 are accepted (create_item and the model)', async (t) => {
  const accepted: [string, string][] = [
    ['EAN-8', '89300001'],
    ['UPC-A (12)', '036000291452'],
    ['EAN-13', '8934567890123'],
    ['GTIN-14', '18934567890120'],
    ['EAN-13, any check digit (not enforced)', '8934567890120'],
  ];
  for (const [label, barcode] of accepted) {
    t.equal(
      await outcome(() => item(`Hàng ${label}`, barcode)),
      'saved',
      `${label} ${barcode}: saved`
    );
  }
  const doc = fyo.doc.getNewDoc(ModelNameEnum.Item, {
    name: 'Hàng mẫu',
    for: 'Both',
    incomeAccount: accountName('5111'),
    expenseAccount: accountName('632'),
    rate: fyo.pesa(1000),
    barcode: '8930000000017',
  });
  t.equal(await outcome(() => doc.sync()), 'saved', 'the model: EAN-13 saved');
});

test('any other length, or a non-digit, is refused, naming the lengths', async (t) => {
  for (const barcode of [
    '8930000',
    '893000001',
    '8930000001',
    '89300000012',
    '893456789012345',
    '893456789012A',
    '893-4567890129',
  ]) {
    const out = await outcome(() => item(`Sai ${barcode}`, barcode));
    t.ok(
      out.includes('Barcode must be 8, 12, 13 or 14 digits.'),
      `${JSON.stringify(barcode)}: refused (${out})`
    );
  }
});

test('uniqueness unchanged: an EAN-13 another item has is refused', async (t) => {
  const out = await outcome(() => item('Hàng trùng', '8934567890123'));
  t.ok(out.startsWith('CONFLICT'), `refused: ${out}`);
});

test('an item saved with a 12-digit barcode (as an old file has) saves again unchanged', async (t) => {
  const old = (
    (await fyo.db.getAllRaw(ModelNameEnum.Item, {
      fields: ['name', 'barcode'],
      filters: { barcode: '036000291452' },
    })) as Any[]
  )[0];
  const doc = await fyo.doc.getDoc(ModelNameEnum.Item, old.name, {
    skipDocumentCache: true,
  });
  await doc.setAndSync({ description: 'saved again' });
  const back = (
    (await fyo.db.getAllRaw(ModelNameEnum.Item, {
      fields: ['barcode', 'description'],
      filters: { name: old.name },
    })) as Any[]
  )[0];
  t.deepEqual(
    [back.barcode, back.description],
    ['036000291452', 'saved again'],
    'the 12-digit barcode is kept'
  );
});

test("the till's item lookup resolves a plain EAN-13 and a weight barcode's item code", async (t) => {
  await item('Chuối cân', undefined, { unit: 'Kg' });
  const weighed = await fyo.doc.getDoc(ModelNameEnum.Item, 'Chuối cân', {
    skipDocumentCache: true,
  });
  await weighed.setAndSync({ itemCode: '12345' });
  const ean = await tillItemsView(fyo, { barcode: '8934567890123' });
  t.deepEqual(
    ean.items.map((i) => i.item),
    ['Hàng EAN-13'],
    'a scanned EAN-13 resolves its item'
  );
  // A 13-digit weight barcode, prefix "21", 5 digits of item code, 6 of
  // weight (the till page's parseScan, pinned in ui/tests): its item code
  // is what the lookup gets.
  const scanned = '2112345001250';
  const prefix = '21';
  const code = scanned.slice(prefix.length, prefix.length + 5);
  const weight = scanned.slice(prefix.length + 5);
  t.deepEqual([code, Number(weight)], ['12345', 1250], 'parsed: 12345, 1250 g');
  const byWeight = await tillItemsView(fyo, { barcode: code });
  t.deepEqual(
    byWeight.items.map((i) => i.item),
    ['Chuối cân'],
    "the weight barcode's item code resolves the weighed item"
  );
});

test('barcodeKey (lead r46, GS1): a numeric 8/12/13/14-digit code as 14 digits, zero-padded; anything else as it is', (t) => {
  t.deepEqual(
    [
      '036000291452',
      '0036000291452',
      '00036000291452',
      '89300001',
      '8934567890123',
      '18934567890120',
      'TS-01',
      '12345',
    ].map(barcodeKey),
    [
      '00036000291452',
      '00036000291452',
      '00036000291452',
      '00000089300001',
      '08934567890123',
      '18934567890120',
      'TS-01',
      '12345',
    ],
    'keys: UPC-A, its EAN-13 and its indicator-0 GTIN-14 are one; an EAN-8 padded; an indicator-1 GTIN-14 another; a shop code or a weight item code as typed'
  );
  t.deepEqual(
    barcodeSpellings('036000291452'),
    ['00036000291452', '0036000291452', '036000291452'],
    'a UPC-A: its GTIN-14, EAN-13 and UPC-A spellings'
  );
  t.deepEqual(
    barcodeSpellings('8934567890123'),
    ['08934567890123', '8934567890123'],
    'an EAN-13 not starting with 0: itself and its GTIN-14'
  );
  t.deepEqual(
    barcodeSpellings('89300001'),
    ['00000089300001', '0000089300001', '000089300001', '89300001'],
    'an EAN-8: every length it pads to'
  );
  t.deepEqual(
    barcodeSpellings('18934567890120'),
    ['18934567890120'],
    'a GTIN-14 with indicator 1: itself'
  );
  t.deepEqual(barcodeSpellings('12345'), ['12345'], 'a short code: itself');
  t.end();
});

/** An item saved through the model (the Desk path): the core's check alone. */
const modelItem = (name: string, values: Record<string, unknown>) =>
  outcome(async () => {
    const doc = fyo.doc.getNewDoc(ModelNameEnum.Item, {
      name,
      for: 'Both',
      incomeAccount: accountName('5111'),
      expenseAccount: accountName('632'),
      rate: fyo.pesa(1000),
      ...values,
    });
    await doc.sync();
  });

test('lead r46: a GTIN-14 with indicator 0 is the UPC-A it pads; indicator 1 is another item', async (t) => {
  t.equal(
    await modelItem('G14 UPC-A', { barcode: '071234567896' }),
    'saved',
    'a UPC-A saved'
  );
  const zero = await modelItem('G14 chỉ số 0', { barcode: '00071234567896' });
  t.ok(
    zero.includes("is item G14 UPC-A's barcode 071234567896") &&
      zero.includes('written as UPC-A and GTIN-14'),
    `its indicator-0 GTIN-14: refused, naming the item and both formats (${zero})`
  );
  t.equal(
    await modelItem('G14 chỉ số 1', { barcode: '10071234567893' }),
    'saved',
    'its indicator-1 GTIN-14 (a case of them): saved'
  );
  t.equal(
    await modelItem('G14 EAN-8', { barcode: '96385074' }),
    'saved',
    'an EAN-8 saved'
  );
  const ean8 = await modelItem('G14 EAN-8 padded', {
    barcode: '00000096385074',
  });
  t.ok(
    ean8.includes("is item G14 EAN-8's barcode 96385074"),
    `the EAN-8 padded to 14: refused (${ean8})`
  );
});

test('lead r51: one scan names one item: a barcode against item codes, an item code against barcodes, both ways, in the core', async (t) => {
  t.equal(
    await modelItem('Mã A', { itemCode: '0092345678906' }),
    'saved',
    'an item whose item code is an EAN-13'
  );
  const barcodeVsCode = await modelItem('Mã B', { barcode: '092345678906' });
  t.ok(
    barcodeVsCode.includes(
      "Barcode 092345678906 is item Mã A's item code 0092345678906"
    ),
    `a barcode that is its item code, the other spelling: refused, naming the item and the column (${barcodeVsCode})`
  );
  t.equal(
    await modelItem('Mã C', { barcode: '8930000000055' }),
    'saved',
    'an item with a barcode'
  );
  const codeVsBarcode = await modelItem('Mã D', { itemCode: '8930000000055' });
  t.ok(
    codeVsBarcode.includes("Item code 8930000000055 is item Mã C's barcode."),
    `an item code that is its barcode: refused (${codeVsBarcode})`
  );
  const codeVsCode = await modelItem('Mã E', { itemCode: '0092345678906' });
  t.ok(
    codeVsCode.includes("Item code 0092345678906 is item Mã A's item code."),
    `an item code that is another's item code: refused (${codeVsCode})`
  );
  const own = (await fyo.doc.getDoc(ModelNameEnum.Item, 'Mã A')) as Any;
  await own.set('barcode', '092345678906');
  t.equal(
    await outcome(() => own.sync()),
    'saved',
    "an item's own code respelled as its barcode: saved (its own)"
  );
  t.equal(
    await modelItem('Mã cân', { itemCode: '24680' }),
    'saved',
    "a weight barcode's short item code: saved, as typed (not padded)"
  );
});

test("one code, two spellings: the EAN-13 of an item's UPC-A is refused, and the other way round", async (t) => {
  const ean = await outcome(() => item('Hàng EAN của UPC', '0036000291452'));
  // lead r87: the tools answer first (assertScanFree, CONFLICT on the
  // field), ahead of the core's Item.validate (the model case below).
  t.ok(
    ean.startsWith('CONFLICT') &&
      ean.includes('item "Hàng UPC-A (12)"') &&
      ean.includes('stored as 036000291452'),
    `create_item, the EAN-13 spelling: refused (${ean})`
  );
  t.equal(
    await outcome(() => item('Hàng EAN-0', '0012345678905')),
    'saved',
    'an EAN-13 starting with 0: saved'
  );
  const model = fyo.doc.getNewDoc(ModelNameEnum.Item, {
    name: 'Hàng UPC của EAN',
    for: 'Both',
    incomeAccount: accountName('5111'),
    expenseAccount: accountName('632'),
    rate: fyo.pesa(1000),
    barcode: '012345678905',
  });
  const upc = await outcome(() => model.sync());
  t.ok(
    upc.includes(
      "Barcode 012345678905 is item Hàng EAN-0's barcode 0012345678905"
    ),
    `the model, its UPC-A spelling: refused (${upc})`
  );
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.Item, {
    fields: ['name'],
    filters: { name: ['in', ['Hàng EAN của UPC', 'Hàng UPC của EAN']] },
  })) as Any[];
  t.deepEqual(rows, [], 'neither saved');
});

test('lead r87: the tools refuse the other spelling on the field, both ways, naming the item', async (t) => {
  const refusal = async (tool: string, input: Record<string, unknown>) => {
    try {
      await write(tool, input);
    } catch (e) {
      return e as Any;
    }
    throw new Error(`${tool} was not refused`);
  };
  // A UPC-A stored (Hàng UPC-A (12): 036000291452), its EAN-13 asked.
  const upcStored = await refusal('create_item', {
    name: 'Hàng EAN hỏi',
    for: 'Both',
    itemType: 'Product',
    incomeAccount: accountName('5111'),
    tax: null,
    trackItem: true,
    rate: '30000',
    barcode: '0036000291452',
  });
  t.deepEqual(
    [
      upcStored.code,
      upcStored.details?.field,
      upcStored.details?.item,
      upcStored.details?.stored,
    ],
    ['CONFLICT', 'barcode', 'Hàng UPC-A (12)', '036000291452'],
    'UPC-A stored, EAN-13 asked (create_item): CONFLICT, naming the item and its spelling'
  );
  // An EAN-13 stored (Hàng EAN-0: 0012345678905), its UPC-A asked.
  const eanStored = await refusal('update_item', {
    name: 'Hàng mẫu',
    barcode: '012345678905',
  });
  t.deepEqual(
    [
      eanStored.code,
      eanStored.details?.field,
      eanStored.details?.item,
      eanStored.details?.stored,
    ],
    ['CONFLICT', 'barcode', 'Hàng EAN-0', '0012345678905'],
    'EAN-13 stored, UPC-A asked (update_item): CONFLICT, naming the item and its spelling'
  );
  t.equal(
    ((await fyo.db.get(ModelNameEnum.Item, 'Hàng mẫu', ['barcode'])) as Any)
      .barcode,
    '8930000000017',
    "Hàng mẫu's barcode unchanged"
  );
});

test('lead r88 (verifier-2 r82 note 1): item codes by both spellings too, both ways', async (t) => {
  const refusal = async (input: Record<string, unknown>) => {
    try {
      await item(
        input.name as string,
        input.barcode as string | undefined,
        input
      );
    } catch (e) {
      return e as Any;
    }
    throw new Error(`${String(input.name)} was not refused`);
  };
  // An item code stored as an EAN-13; a new barcode in its UPC-A spelling.
  await item('Hàng Mã Riêng', undefined, { itemCode: '0081234567893' });
  const barcodeAsked = await refusal({
    name: 'Hàng Vạch Mới',
    barcode: '081234567893',
  });
  t.deepEqual(
    [
      barcodeAsked.code,
      barcodeAsked.details?.field,
      barcodeAsked.details?.item,
      barcodeAsked.details?.as,
      barcodeAsked.details?.stored,
    ],
    ['CONFLICT', 'barcode', 'Hàng Mã Riêng', 'itemCode', '0081234567893'],
    "a barcode in the other spelling of another item's item code: CONFLICT on barcode, naming the item and the field it's in"
  );
  // A barcode stored as an EAN-13; a new item code in its UPC-A spelling.
  await item('Hàng Vạch Riêng', '0071234567890');
  const codeAsked = await refusal({
    name: 'Hàng Mã Mới',
    itemCode: '071234567890',
  });
  t.deepEqual(
    [
      codeAsked.code,
      codeAsked.details?.field,
      codeAsked.details?.item,
      codeAsked.details?.as,
      codeAsked.details?.stored,
    ],
    ['CONFLICT', 'itemCode', 'Hàng Vạch Riêng', 'barcode', '0071234567890'],
    "an item code in the other spelling of another item's barcode: CONFLICT on itemCode, the same"
  );
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.Item, {
    fields: ['name'],
    filters: { name: ['in', ['Hàng Vạch Mới', 'Hàng Mã Mới']] },
  })) as Any[];
  t.deepEqual(rows, [], 'neither saved');
});

test("the model refuses another item's barcode as typed (the Desk path, not only the tools)", async (t) => {
  const doc = fyo.doc.getNewDoc(ModelNameEnum.Item, {
    name: 'Hàng trùng mẫu',
    for: 'Both',
    incomeAccount: accountName('5111'),
    expenseAccount: accountName('632'),
    rate: fyo.pesa(1000),
    barcode: '8930000000017',
  });
  const out = await outcome(() => doc.sync());
  t.ok(
    out.includes("Barcode 8930000000017 is item Hàng mẫu's barcode."),
    `refused (${out})`
  );
});

test('update_item: a change to an 11-digit barcode is refused, the barcode kept (verifier-2 r48 note 1)', async (t) => {
  const out = await outcome(() =>
    write('update_item', { name: 'Hàng EAN-13', barcode: '89345678901' })
  );
  t.ok(
    out.includes('Barcode must be 8, 12, 13 or 14 digits.'),
    `refused (${out})`
  );
  const kept = (
    (await fyo.db.getAllRaw(ModelNameEnum.Item, {
      fields: ['barcode'],
      filters: { name: 'Hàng EAN-13' },
    })) as Any[]
  )[0];
  t.equal(kept.barcode, '8934567890123', 'the barcode kept');
});

test('cleanup', async () => {
  await fyo.close();
});
