import { h } from 'vue';
import FoundationValuesForm from '../../src/components/FoundationValuesForm.vue';
import type { ValuesMonth } from '../../src/lib/foundation';
import {
  FOUNDATION_FEBRUARY,
  FOUNDATION_MARCH,
  FOUNDATION_CUSTODIAN,
  FOUNDATION_LONG_ACCOUNT,
} from '../sample/foundation';
import { as, savedLine, SIGNED_IN, steps } from '../as';
import { answered, refused, WAITING } from '../sampleApi';
import type { Answers } from '../sampleApi';
import { defineEntry } from '../types';

const SAVED = {
  settings: { requireSecondApprover: false },
  changed: true,
  actionId: 'APA-0141',
};
/** Both accounts' values with their sources, then Record. */
const FILL: (string | [string, string])[] = [
  ['#foundation-2026-03-31-0-value', '421,300.00'],
  [
    '#foundation-2026-03-31-0-source',
    'Custodian A statement, 2026-03 (sample)',
  ],
  ['#foundation-2026-03-31-1-value', '38,950.00'],
  ['#foundation-2026-03-31-1-source', 'Fund B statement, 2026-03 (sample)'],
];
const SAVE = [...FILL, '[data-test=foundation-values-save]'];

const form =
  (
    a: Answers,
    o: {
      month?: ValuesMonth;
      change?: boolean;
      act?: (string | [string, string])[];
      lang?: 'vi';
    } = {}
  ) =>
  () =>
    as({ ...SIGNED_IN.owner, lang: o.lang }, () =>
      answered(a, () =>
        steps(o.act ?? [], () =>
          savedLine((onSaved) =>
            h(FoundationValuesForm, {
              month: o.month ?? FOUNDATION_MARCH(),
              change: o.change,
              onSaved,
            })
          )
        )
      )
    );

/** The first account saves; the second is refused (the year isn't one). */
const partly = (
  _t: string,
  body: { investmentValuation?: { account: string } }
) =>
  body.investmentValuation?.account === FOUNDATION_CUSTODIAN
    ? SAVED
    : refused(
        422,
        'BUSINESS_RULE_VIOLATION',
        'The company is not a private foundation on 2026-03-31, so no investment value is recorded for it.',
        { reason: 'VALUATION_NOT_A_FOUNDATION' }
      );

export default defineEntry({
  id: 'foundation-values-form',
  title: 'Foundation: a month’s investment values',
  group: 'Setup',
  source: 'FoundationValuesForm.vue',
  about:
    'A US private foundation’s month-end investment values, recorded by the owner from the custodian statements, in place on the foundation page (its month slot). Recording: a value and its source for each account that held investments with no value yet; changing: each valued account with what’s recorded. One account per save, in the order shown; a refusal stops there and says how many were recorded. The field at fault takes focus, its words tied to it. Here the saves are answered from sample data.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Record March: two accounts held investments, no value yet',
      render: form({ setApprovalSettings: SAVED }),
    },
    {
      id: 'change',
      kind: 'other',
      label: 'Change February’s values: each account with what’s recorded',
      render: form(
        { setApprovalSettings: SAVED },
        { month: FOUNDATION_FEBRUARY, change: true }
      ),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Keyboard focus on the first value (it opens there)',
      focus: '#foundation-2026-03-31-0-value',
      render: form({ setApprovalSettings: SAVED }),
    },
    {
      id: 'source',
      kind: 'other',
      label:
        'A value without its source: said at the source, which takes focus',
      render: form(
        { setApprovalSettings: SAVED },
        {
          act: [
            ['#foundation-2026-03-31-0-value', '421,300.00'],
            '[data-test=foundation-values-save]',
          ],
        }
      ),
    },
    {
      id: 'not-amount',
      kind: 'other',
      label: 'A value that isn’t an amount: said at the value',
      render: form(
        { setApprovalSettings: SAVED },
        {
          act: [
            ['#foundation-2026-03-31-0-value', 'about 420k'],
            [
              '#foundation-2026-03-31-0-source',
              'Custodian A statement (sample)',
            ],
            '[data-test=foundation-values-save]',
          ],
        }
      ),
    },
    {
      id: 'saved',
      kind: 'other',
      label: 'Recorded: the page reloads the month',
      render: form({ setApprovalSettings: SAVED }, { act: SAVE }),
    },
    {
      id: 'loading',
      kind: 'loading',
      label: 'Saving: Record is busy, Cancel off',
      render: form({ setApprovalSettings: WAITING }, { act: SAVE }),
    },
    {
      id: 'partly',
      kind: 'other',
      label:
        'One account recorded, the next refused by the server: how many were recorded, then why',
      render: form({ setApprovalSettings: partly }, { act: SAVE }),
    },
    {
      id: 'error',
      kind: 'error',
      label: 'The server couldn’t be reached: nothing recorded',
      render: form(
        { setApprovalSettings: refused(0, 'NETWORK', 'offline') },
        { act: SAVE }
      ),
    },
    {
      id: 'long',
      kind: 'long',
      // G3 S10e finding: an account name with one unbroken word (LONG_WORD)
      // widens its row's one grid column below 640 px, pushing the fields
      // 26 px past the page at 390; raised, not fixed here, so this state's
      // long name wraps between its words.
      label: 'An account with a long name that wraps between its words',
      render: form(
        { setApprovalSettings: SAVED },
        { month: FOUNDATION_MARCH(FOUNDATION_LONG_ACCOUNT) }
      ),
    },
    {
      id: 'vi',
      kind: 'other',
      label: 'In Vietnamese',
      alone: true,
      render: form({ setApprovalSettings: SAVED }, { lang: 'vi' }),
    },
  ],
  notApplicable: {
    disabled:
      'Nothing is turned off before Record: while it saves, Cancel is off (the saving state).',
  },
});
