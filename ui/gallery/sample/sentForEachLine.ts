import type { SentForEachLineList } from '../../src/lib/periodClose';

/** Issue 464: agent-tools/till/sentForEachLine.ts. Made-up figures. */
export const SENT_FOR_EACH_LINE: SentForEachLineList = {
  count: 2,
  returns: [
    {
      name: 'SINV-1042',
      date: '2026-12-12',
      returnAgainst: 'SINV-1031',
      session: 'TILL-0012',
      posted: true,
      total: '216000.00',
      goods: [{ item: 'Sample cup', typed: 1, recorded: 2 }],
    },
    {
      name: 'SINV-1077',
      date: '2026-12-29',
      returnAgainst: 'SINV-1060',
      session: 'TILL-0021',
      posted: false,
      total: '97200.00',
      goods: [
        { item: 'Sample coffee', typed: 0.15, recorded: 0.3 },
        { item: 'Sample tea', typed: 1, recorded: 3 },
      ],
    },
  ],
};
