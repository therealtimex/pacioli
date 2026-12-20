import { h } from 'vue';
import LandlordAppendixCard from '../../src/components/LandlordAppendixCard.vue';
import type { LandlordView } from '../../src/lib/landlord';
import { defineEntry } from '../types';
import { LANDLORD_DEFAULT } from '../sample/landlord';

const LONG: LandlordView = (() => {
  const v = JSON.parse(JSON.stringify(LANDLORD_DEFAULT)) as LandlordView;
  const r = v.figures!.year.appendix.rows[0];
  r[
    '04'
  ] = `Số 125/7B hẻm 42 đường Nguyễn Văn Trỗi nối dài, tổ dân phố 9 ${'Khôngngắtdòng'.repeat(
    3
  )}`;
  return v;
})();

export default defineEntry({
  id: 'landlord-appendix-card',
  title: 'Landlord appendix 01/BK-BĐS',
  group: 'Statements',
  source: 'LandlordAppendixCard.vue',
  about:
    'The landlord’s 01/BK-BĐS for the period, split (issue 139, Product/UX S2-1): a lead cell per lease with [04]–[08] stacked, then [09]–[13]; the totals and [20]–[22]; cards below 768 px.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'The year: two leases, the totals and [20]–[22]',
      render: () =>
        h(LandlordAppendixCard, {
          tax: LANDLORD_DEFAULT.figures!.year,
          periodName: 'Year 2026',
        }),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long address with an unbroken word',
      render: () =>
        h(LandlordAppendixCard, {
          tax: LONG.figures!.year,
          periodName: 'Year 2026',
        }),
    },
    {
      id: 'none',
      kind: 'other',
      label: 'No own lease in the period: the tenants file for all',
      render: () =>
        h(LandlordAppendixCard, {
          tax: {
            ...LANDLORD_DEFAULT.figures!.H1,
            appendix: { ...LANDLORD_DEFAULT.figures!.H1.appendix, rows: [] },
          },
          periodName: 'First half of 2026',
        }),
    },
    {
      id: 'withheld',
      kind: 'other',
      label:
        'Saved, but the figures couldn’t be read again: the heading stays, the figures held back (task ga9)',
      render: () =>
        h(LandlordAppendixCard, {
          tax: LANDLORD_DEFAULT.figures!.year,
          periodName: 'Year 2026',
          withheld: true,
        }),
    },
  ],
  notApplicable: {
    focus: 'Read-only: nothing in it takes focus.',
    disabled: 'Read-only: nothing to disable.',
    loading: 'Read with the page (the page’s skeleton).',
    error: 'Read with the page: its errors are the page’s.',
  },
});
