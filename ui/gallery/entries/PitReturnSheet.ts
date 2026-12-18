import { h } from 'vue';
import PitReturnSheet from '../../src/components/PitReturnSheet.vue';
import type { PitReturn } from '../../src/lib/pitReturn';
import { as, SIGNED_IN } from '../as';
import { LONG_WORD } from '../demo';
import { defineEntry } from '../types';
import {
  PIT_RETURN_DIFFERS,
  PIT_RETURN_Q3,
  PIT_RETURN_USD,
  PIT_RETURN_USD_RATE_CHANGED,
} from '../sample/pitReturn';

const sheet = (ret: PitReturn) => h(PitReturnSheet, { ret });
/** Q3 opened from a whole year pasted once: its months used, the rest left. */
const fromYear = (lang?: 'vi') =>
  as({ ...SIGNED_IN.vnOwner, lang }, () =>
    h(PitReturnSheet, {
      ret: PIT_RETURN_Q3,
      used: ['2026-07', '2026-08', '2026-09'],
      left: ['01', '02', '03', '04', '05', '06', '10', '11', '12'].map(
        (m) => `2026-${m}`
      ),
    })
  );

/** A long, unbroken code and entry name (they wrap). */
const LONG_RETURN: PitReturn = {
  ...PIT_RETURN_DIFFERS,
  people: [
    { ...PIT_RETURN_DIFFERS.people[0], code: 'NV-0001-PHONG-KE-TOAN-TONG-HOP' },
    ...PIT_RETURN_DIFFERS.people.slice(1),
  ],
  ledger: {
    ...PIT_RETURN_DIFFERS.ledger,
    differences: [
      { ...PIT_RETURN_DIFFERS.ledger.differences[0], name: LONG_WORD },
    ],
  },
};

export default defineEntry({
  id: 'pit-return-sheet',
  title: 'PIT return 05/KK-TNCN',
  group: 'Statements',
  source: 'PitReturnSheet.vue',
  about:
    'Vietnam’s return of personal income tax withheld from wages, 05/KK-TNCN, a preview (issue 109): the form’s indicators [15]–[44] with their printed labels, people as counts, [29]–[31] marked secondary, what the books don’t tell, the people by anonymous code, and the tie to 3335 month by month.',
  states: [
    {
      id: 'usd-books',
      kind: 'other',
      label: 'VND form and two payroll-entry rates, USD ledger tie',
      render: () => sheet(PIT_RETURN_USD),
    },
    {
      id: 'usd-rate-changed',
      kind: 'other',
      label:
        'A changed rate with a long source, a USD difference, and the VND form unchanged',
      render: () => sheet(PIT_RETURN_USD_RATE_CHANGED),
    },
    {
      id: 'default',
      kind: 'default',
      label:
        'A quarter that ties: three people, one a non-resident; a withholding posted after its month',
      render: () => sheet(PIT_RETURN_Q3),
    },
    {
      id: 'from-year',
      kind: 'other',
      label: 'Q3 opened from a pasted year: the months it used',
      render: () => fromYear(),
    },
    {
      id: 'from-year-vi',
      kind: 'other',
      label: 'The same, in Vietnamese',
      render: () => fromYear('vi'),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'An entry, focused',
      render: () => sheet(PIT_RETURN_Q3),
      focus: '[data-test="pit-return-entry"]',
    },
    {
      id: 'differs',
      kind: 'other',
      label: 'September short in the ledger, an entry that is neither',
      render: () => sheet(PIT_RETURN_DIFFERS),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long code and a long, unbroken entry name (they wrap)',
      render: () => sheet(LONG_RETURN),
    },
  ],
  notApplicable: {
    disabled: 'Nothing to act on but links to entries.',
    loading: 'Shown once the page has read the return, never on its own.',
    error:
      'The page says what is wrong with the pasted runs, line by line, and the view’s refusals above the sheet.',
  },
});
