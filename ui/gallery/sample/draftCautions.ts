import type { DepreciationLeftOut, WriteOffOnto } from '../../src/lib/view';

/** Issue 245: agent-tools/writeOffOnto.ts. Made-up accounts and amounts. */
export const WRITE_OFF_ONTO: WriteOffOnto = {
  account: '1111 - Tiền Việt Nam',
  kind: 'cash',
  amount: '350000',
  tooHigh: true,
  note: '',
};
export const WRITE_OFFS_MANY = Array.from({ length: 8 }, (_, k) => ({
  name: `PAY-${1200 + k}`,
  writeOffOnto: {
    ...WRITE_OFF_ONTO,
    account: '131 - Phải thu của khách hàng',
    kind: 'receivable' as const,
    amount: String(120000 + k * 1000),
    tooHigh: k !== 7,
  },
}));

/** Issue 250: agent-tools/depreciationLeftOut.ts. Made-up assets. */
export const LEFT_OUT: DepreciationLeftOut = {
  month: '2026-08',
  date: '2026-08-31',
  assets: [
    {
      asset: 'TS-014',
      name: 'Máy in mẫu',
      kind: 'missing',
      amount: '1250000',
    },
  ],
  count: 1,
  note: '',
};
export const LEFT_OUT_KINDS: DepreciationLeftOut = {
  ...LEFT_OUT,
  assets: [
    ...LEFT_OUT.assets,
    {
      asset: 'TS-009',
      name: 'Xe tải mẫu',
      kind: 'soldLater',
      amount: '8000000',
      disposal: { entry: 'JV-1204', date: '2026-10-15' },
    },
    {
      asset: 'TS-011',
      name: 'Bàn làm việc mẫu',
      kind: 'disposalDrafted',
      amount: null,
      disposal: { entry: 'JV-1210', date: '2026-08-20' },
    },
    {
      asset: 'TS-012',
      name: 'Máy lạnh mẫu',
      kind: 'heldLater',
      amount: '900000',
      entries: ['JV-1198', 'JV-1199'],
    },
    {
      asset: 'TS-013',
      name: 'Máy chiếu mẫu',
      kind: 'draftedLater',
      amount: '10000000',
      entries: ['JV-1220'],
      nextYear: true,
    },
  ],
  count: 5,
};
export const LEFT_OUT_MANY: DepreciationLeftOut = {
  ...LEFT_OUT,
  assets: Array.from({ length: 100 }, (_, k) => ({
    ...LEFT_OUT.assets[0],
    asset: `TS-${200 + k}`,
  })),
  count: 130,
};
