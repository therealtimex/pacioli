/** Issue 403: declared imports on the purchase list. Synthetic. */
import type { ListedImports } from '../../../agent-tools/viewTypes';

const row = {
  declaration: '107000000001',
  declaredOn: '2026-08-03',
  party: 'Shenzhen Synthetic Machines Co.',
  slip: 'VND0001234',
  day: '2026-08-05',
  period: '2026-08',
  net: '170000000.00',
  vat: '17000000.00',
};
export const LISTED_IMPORTS: ListedImports = {
  rows: [
    row,
    {
      ...row,
      declaration: '107000000007',
      slip: null,
      day: '2026-08-11',
      period: null,
      net: '40000000.00',
      vat: '0.00',
    },
  ],
  net: '210000000.00',
  vat: '17000000.00',
  onBills: '168000000.00',
  total: { net: '542000000.00', vat: '47000000.00' },
  note: '',
};
/** Their slip is on another return: only the bill is in this list. */
export const ONLY_ON_BILLS: ListedImports = {
  ...LISTED_IMPORTS,
  rows: [],
  net: '0.00',
  vat: '0.00',
  total: { net: '332000000.00', vat: '30000000.00' },
};
