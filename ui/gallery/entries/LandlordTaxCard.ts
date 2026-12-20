import { h } from 'vue';
import LandlordTaxCard from '../../src/components/LandlordTaxCard.vue';
import type { LandlordPeriod, LandlordView } from '../../src/lib/landlord';
import { defineEntry } from '../types';
import {
  LANDLORD_CHOSEN,
  LANDLORD_DEFAULT,
  LANDLORD_UNDER,
} from '../sample/landlord';

const NAMES: Record<LandlordPeriod, string> = {
  H1: 'First half of 2026',
  H2: 'Second half of 2026',
  year: 'Year 2026',
};
const card = (
  v: LandlordView,
  p: LandlordPeriod,
  more: {
    canEdit?: boolean;
    open?: boolean;
    busy?: boolean;
    saved?: string;
    failed?: string;
  } = {}
) =>
  h(LandlordTaxCard, {
    view: v,
    tax: v.figures![p],
    periodName: NAMES[p],
    canEdit: more.canEdit ?? true,
    open: more.open ?? false,
    busy: more.busy ?? false,
    saved: more.saved ?? '',
    failed: more.failed ?? '',
  });

/** A long ward and province, and one unbroken word. */
const LONG: LandlordView = (() => {
  const v = JSON.parse(JSON.stringify(LANDLORD_DEFAULT)) as LandlordView;
  const f = v.figures!.H2;
  f.payments = f.payments.map((p) => ({
    ...p,
    ward: `Phường Hiệp Bình Phước Thủ Đức Mới Sáp Nhập ${'Rấtdàikhôngngắt'.repeat(
      3
    )}`,
  }));
  return v;
})();

export default defineEntry({
  id: 'landlord-tax-card',
  title: 'Landlord return card',
  group: 'Statements',
  source: 'LandlordTaxCard.vue',
  about:
    'An individual landlord’s year and one return, a preview (issue 139): the year’s rent against 1 billion, the summary line, the defaults notice with the owner’s one button, 01/BĐS’s A lines box by box, payment by location (B), the notes and the reading; the owner’s form opens in place of its button.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label:
        'The first half, Pacioli’s defaults: the notice and its button (owner)',
      render: () => card(LANDLORD_DEFAULT, 'H1'),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'The owner’s form open: focus on the filing choice',
      render: () => card(LANDLORD_DEFAULT, 'H1', { open: true }),
      focus: '#landlord-filing-twice',
    },
    {
      id: 'loading',
      kind: 'loading',
      label: 'Read again after a save: the card stays, figures dimmed',
      render: () => card(LANDLORD_DEFAULT, 'H2', { busy: true }),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long ward name with an unbroken word in part B',
      render: () => card(LONG, 'H2'),
    },
    {
      id: 'viewer',
      kind: 'other',
      label: 'A viewer: the defaults said, the owner chooses, no button',
      render: () => card(LANDLORD_DEFAULT, 'H2', { canEdit: false }),
    },
    {
      id: 'chosen',
      kind: 'other',
      label:
        'Once a year, the owner’s own spread; the saved line by the button',
      render: () =>
        card(LANDLORD_CHOSEN, 'year', {
          saved: 'Saved: the figures now follow your choice.',
        }),
    },
    {
      id: 'chosen-form',
      kind: 'other',
      label: 'The form with the owner’s amounts: focus on the first allowance',
      render: () => card(LANDLORD_CHOSEN, 'year', { open: true }),
      focus: '#landlord-allowance-0',
    },
    {
      id: 'error',
      kind: 'error',
      label:
        'Saved, but the figures couldn’t be read again: said in their place with Try again (a read only); the saved line stays (task ga9)',
      render: () =>
        card(LANDLORD_CHOSEN, 'year', {
          saved: 'Saved: the figures now follow your choice.',
          failed: 'Pacioli could not be reached. Check that it is running.',
        }),
    },
    {
      id: 'under',
      kind: 'other',
      label: 'At or under 1 billion: revenue only, the notice’s due date',
      render: () => card(LANDLORD_UNDER, 'year'),
    },
  ],
  notApplicable: {
    disabled:
      'Nothing is disabled: a sign-in that may not choose reads who does (the viewer state).',
  },
});
