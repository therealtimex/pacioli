import { h } from 'vue';
import EarlierReturns from '../../src/components/EarlierReturns.vue';
import type { CitReturn } from '../../src/lib/citReturn';
import { typedOf } from '../../src/lib/earlierReturns';
import type {
  EarlierReturnsInput,
  SavedEarlier,
  TypedEntry,
} from '../../src/lib/earlierReturns';
import { as, SIGNED_IN } from '../as';
import { CIT_RETURN_PAYABLE } from '../sample/citReturn';
import { defineEntry } from '../types';

const NO = [
  'realEstate',
  'incentive',
  'abroad',
  'reorganised',
  'otherPeriod',
  'exemptIncome',
].map((question) => ({ question, answer: 'no' as const }));
const filed = (
  year: number,
  c1: string,
  took: { of: string; amount: string }[] = []
) => ({ year: String(year), filed: 'filed' as const, c1, c2: '0', took });

/** Losses in 2021, 2023 and 2025; 2022 and 2024 without a profit. */
const ENTRY: EarlierReturnsInput = {
  returns: [
    filed(2021, '-30000000'),
    filed(2022, '0'),
    filed(2023, '-50000000'),
    filed(2024, '0'),
    filed(2025, '-40000000'),
  ],
  answers: NO,
};
/** 2022 took off less than it could, and one answer isn't known. */
const GAP: EarlierReturnsInput = {
  returns: [
    filed(2021, '-30000000'),
    filed(2022, '20000000', [{ of: '2021', amount: '5000000' }]),
    { year: '2023', filed: 'unknown' },
    filed(2024, '0'),
    filed(2025, '-40000000'),
  ],
  answers: NO.map((a) =>
    a.question === 'abroad' ? { ...a, answer: 'unknown' as const } : a
  ),
};
const year = (y: number, loss: string, now: string, left: string) => ({
  ...{ year: y, loss, before: '0.00', now, left, lastYear: y + 5 },
  ends: '0.00',
});
const SAVED: SavedEarlier = {
  entry: ENTRY,
  savedOn: '2027-02-10',
  savedBy: 'Chủ Mẫu',
  taken: '60000000.00',
  lines: [
    year(2021, '30000000.00', '30000000.00', '0.00'),
    year(2023, '50000000.00', '30000000.00', '20000000.00'),
    year(2025, '40000000.00', '0.00', '40000000.00'),
  ],
  stops: [],
};
const STOPPED: SavedEarlier = {
  ...SAVED,
  entry: GAP,
  taken: null,
  lines: [],
  stops: [
    { why: 'tookLess', year: 2022, amount: '15000000.00' },
    { why: 'missing', year: 2023 },
    { why: 'question', question: 'abroad', answer: 'unknown' },
  ] as SavedEarlier['stops'],
};
const ret = (earlierReturns?: SavedEarlier, loss: string | null = null) =>
  ({
    ...CIT_RETURN_PAYABLE,
    year: 2026,
    loss,
    ...(earlierReturns ? { earlierReturns } : {}),
    indicators: CIT_RETURN_PAYABLE.indicators.map((i) =>
      i.id === 'C1' ? { ...i, value: '60000000.00' } : i
    ),
  } as CitReturn);
const block = (
  of: CitReturn,
  {
    typed,
    lang = 'en',
    owner = true,
  }: {
    typed?: TypedEntry;
    lang?: 'en' | 'vi' | 'pl';
    owner?: boolean;
  } = {}
) =>
  as({ ...SIGNED_IN.vnOwner, lang }, () =>
    h(EarlierReturns, { ret: of, owner, typed })
  );
/** A figure that can't be read, for its words. */
const unread = () => {
  const typed = typedOf(2026, GAP);
  typed.years[0].c1 = '30 triệu';
  return typed;
};

export default defineEntry({
  id: 'earlier-returns',
  title: 'Income tax: losses of earlier years',
  group: 'Statements',
  source: 'EarlierReturns.vue',
  about:
    'Under the result of Vietnam’s corporate income tax return (issue 277): the owner enters what the returns of the five years before showed, and the return takes off what the law allows ([C3a], appendix 03-2) or says why nothing. The form shows a preview; only Save changes the return. The owner’s only, signed in.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Nothing entered yet',
      render: () => block(ret()),
    },
    {
      id: 'empty-form',
      kind: 'other',
      label: 'The form, empty',
      render: () => block(ret(), { typed: typedOf(2026) }),
    },
    {
      id: 'typed',
      kind: 'focus',
      label: 'The form filled in: the preview takes 60,000,000 off',
      render: () => block(ret(), { typed: typedOf(2026, ENTRY) }),
    },
    {
      id: 'typed-stopped',
      kind: 'other',
      label: 'The form filled in, and nothing can be taken off yet',
      render: () => block(ret(), { typed: typedOf(2026, GAP) }),
    },
    {
      id: 'unread',
      kind: 'error',
      label: 'A figure that can’t be read: Save says it at the field',
      render: () => block(ret(), { typed: unread() }),
    },
    {
      id: 'saved',
      kind: 'other',
      label: 'Saved: what is taken off',
      render: () => block(ret(SAVED)),
    },
    {
      id: 'stopped',
      kind: 'other',
      label: 'Saved: why nothing is taken off',
      render: () => block(ret(STOPPED)),
    },
    {
      id: 'loss-year',
      kind: 'other',
      label: 'A loss this year, with an entry made before',
      render: () => block(ret(STOPPED, '10000000.00')),
    },
    {
      id: 'not-owner',
      kind: 'disabled',
      label: 'Somebody other than the owner',
      render: () => block(ret(SAVED), { owner: false }),
    },
    {
      id: 'vi',
      kind: 'long',
      label: 'The form in Vietnamese',
      render: () => block(ret(), { typed: typedOf(2026, GAP), lang: 'vi' }),
    },
    {
      id: 'pl',
      kind: 'long',
      label: 'The form in Polish',
      render: () => block(ret(), { typed: typedOf(2026, GAP), lang: 'pl' }),
    },
  ],
  notApplicable: {
    loading: 'It comes with the return, which has its own loading state.',
  },
});
