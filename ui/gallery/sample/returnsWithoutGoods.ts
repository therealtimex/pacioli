import type { ReturnsWithoutGoodsList } from '../../src/lib/periodClose';

/** Issue 468: agent-tools/till/returnsWithoutGoods.ts. Made-up figures. */
export const RETURNS_WITHOUT_GOODS: ReturnsWithoutGoodsList = {
  count: 2,
  returns: [
    {
      name: 'SINV-1042',
      date: '2026-12-12',
      returnAgainst: 'SINV-1031',
      goods: [{ item: 'Sample cup', missing: 5 }],
      entered: [{ name: 'SMOV-1007', date: '2026-12-20' }],
    },
    {
      name: 'SINV-1077',
      date: '2026-12-29',
      returnAgainst: 'SINV-1060',
      goods: [
        { item: 'Sample tea', missing: 0.5 },
        { item: 'Sample phone', missing: 1, serial: true },
      ],
    },
  ],
};
