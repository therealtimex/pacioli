import { h } from 'vue';
import PitLedgerSection from '../../src/components/PitLedgerSection.vue';
import type { PitYear } from '../../src/lib/pitYear';
import { as, SIGNED_IN } from '../as';
import { LONG_WORD } from '../demo';
import { PIT_RETURN_DIFFERS } from '../sample/pitReturn';
import {
  PIT_YEAR_MISSING,
  PIT_YEAR_USD,
  PIT_YEAR_WHOLE,
} from '../sample/pitYear';
import { defineEntry } from '../types';

const year =
  (ret: PitYear, lang?: 'vi', other = ret.ledger.otherYear) =>
  () =>
    as({ ...SIGNED_IN.vnOwner, lang }, () =>
      h(PitLedgerSection, {
        ledger: ret.ledger,
        declared: ret.ledger.declared33,
        declaredLine: '33',
        other,
        otherTitle: 'Posted in 2026 for another year’s payroll',
        currency: ret.currency,
      })
    );

export default defineEntry({
  id: 'pit-ledger-section',
  title: 'PIT returns: against the ledger (3335)',
  group: 'Statements',
  source: 'PitLedgerSection.vue',
  about:
    'On the year’s and the quarter’s payroll tax return (issue 109): the tax by payroll month beside account 3335, the difference, and entries posted in the period for another one’s payroll. One card per month at 560 and below.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'The year: it ties',
      render: year(PIT_YEAR_WHOLE),
    },
    {
      id: 'differs',
      kind: 'other',
      label: 'The year: August not pasted',
      render: year(PIT_YEAR_MISSING),
    },
    {
      id: 'vi',
      kind: 'other',
      label: 'In Vietnamese',
      render: year(PIT_YEAR_MISSING, 'vi'),
    },
    {
      id: 'usd',
      kind: 'other',
      label: 'Books in dollars',
      render: year(PIT_YEAR_USD),
    },
    {
      id: 'quarter',
      kind: 'other',
      label: 'A quarter that differs',
      render: () =>
        as(SIGNED_IN.vnOwner, () =>
          h(PitLedgerSection, {
            ledger: PIT_RETURN_DIFFERS.ledger,
            declared: PIT_RETURN_DIFFERS.ledger.declared42,
            declaredLine: '42',
            other: PIT_RETURN_DIFFERS.ledger.otherQuarter,
            otherTitle: 'Posted in the quarter for another one’s payroll',
            currency: PIT_RETURN_DIFFERS.currency,
          })
        ),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Keyboard focus on the months',
      focus: '[data-test=pit-return-ledger] [tabindex="0"]',
      render: year(PIT_YEAR_MISSING),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long entry name',
      render: year(PIT_YEAR_MISSING, undefined, [
        {
          schemaName: 'JournalEntry',
          name: `JV-${LONG_WORD}`,
          date: '2026-01-05',
          amount: '6000000.00',
          side: 'credit',
          month: '2025-12',
          monthFrom: 'payrollPeriod',
        },
      ]),
    },
  ],
  notApplicable: {
    disabled: 'Read only.',
    loading: 'It comes with the return.',
    error: 'It comes with the return.',
  },
});
