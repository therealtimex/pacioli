/**
 * agent-dev, lead r69 (verifier-2 r72 note 2): the till page's weight
 * barcode rule (`parseScan`, ui/src/lib/till.ts) and the tools' copy
 * (`readsAsWeightBarcode`, agent-tools/till/weightBarcode.ts) agree on every
 * code below, so the tools refuse exactly the barcodes the page would read
 * as a weight barcode. If either changes, this fails until both do.
 *
 * Here in ui/tests (not agent-tools/tests): importing the page's module
 * brings the UI's session state, which must not load before ui-dev's suite.
 * For ui-dev to see.
 */
import test from 'tape';
import {
  WeightBarcodeRule,
  readsAsWeightBarcode,
} from 'agent-tools/till/weightBarcode';

const rules: (WeightBarcodeRule | null)[] = [
  null,
  { prefix: '21', itemCodeDigits: 5, weightDigits: 5 },
  { prefix: '20', itemCodeDigits: 5, weightDigits: 5 },
  { prefix: '2', itemCodeDigits: 6, weightDigits: 5 },
  { prefix: '021', itemCodeDigits: 4, weightDigits: 5 },
];
const codes = [
  '211234501250',
  '201234501250',
  '211234567890',
  '2112345012501',
  '21123450125',
  '2123456012501',
  '021123401250',
  '893000000001',
  '8930000000017',
  ' 211234501250 ',
  '21A234501250',
  '',
  '12345',
];

test('the page and the tools read the same codes as weight barcodes', async (t) => {
  const { parseScan } = await import('../src/lib/till');
  let checked = 0;
  const differ: string[] = [];
  for (const rule of rules)
    for (const code of codes) {
      const page = parseScan(code, rule).weight !== null;
      const tools = readsAsWeightBarcode(code, rule);
      checked++;
      if (page !== tools)
        differ.push(
          `${JSON.stringify(code)} with ${JSON.stringify(rule)}: page ${String(
            page
          )}, tools ${String(tools)}`
        );
    }
  t.deepEqual(differ, [], `${checked} code × rule pairs agree`);
  t.ok(
    rules.some((r) => codes.some((c) => readsAsWeightBarcode(c, r))) &&
      rules.some((r) => codes.some((c) => !readsAsWeightBarcode(c, r))),
    'the table has both kinds'
  );
});
