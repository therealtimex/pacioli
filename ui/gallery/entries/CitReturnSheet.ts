import { CIT_USD_RETURN } from '../sample/citVnd';
import { h } from 'vue';
import CitReturnSheet from '../../src/components/CitReturnSheet.vue';
import type { CitReturn } from '../../src/lib/citReturn';
import { LONG_WORD } from '../demo';
import { defineEntry } from '../types';
import {
  CIT_RETURN_LOSS,
  CIT_RETURN_PAYABLE,
  CIT_RETURN_RATE_NOTES,
  CIT_RETURN_STATED,
  INTEREST_CAP_BASE_ZERO,
  INTEREST_CAP_FX,
  INTEREST_CAP_OVER,
  INTEREST_CAP_PROMPT,
  INTEREST_CAP_WITHIN,
} from '../sample/citReturn';

const sheet = (ret: CitReturn) => h(CitReturnSheet, { ret });

/** A long, unbroken payment name and a large profit (they wrap). */
const LONG: CitReturn = {
  ...CIT_RETURN_PAYABLE,
  indicators: CIT_RETURN_PAYABLE.indicators.map((i) =>
    i.id === 'A1'
      ? { ...i, value: '987654321000000.00' }
      : i.id === 'G2' && i.payments
      ? { ...i, payments: [{ ...i.payments[0], name: LONG_WORD }] }
      : i
  ),
};

/** Issue 116 piece 5: a micro-enterprise in tax group 2 or 4: A1 from B02-DNSN line 03. */
const MICRO: CitReturn = {
  ...CIT_RETURN_PAYABLE,
  indicators: CIT_RETURN_PAYABLE.indicators.map((i) =>
    i.id === 'A1' ? { ...i, from: 'B02-DNSN line 03' } : i
  ),
};

export default defineEntry({
  id: 'cit-return-sheet',
  title: 'CIT return (03/TNDN)',
  group: 'Statements',
  source: 'CitReturnSheet.vue',
  about:
    'Vietnam’s annual corporate income tax return 03/TNDN, a preview (issue 109): what is left to pay, the indicators the books fill with their Vietnamese labels, the non-deductible accounts in [B4] and the payments in [G2], the interest cap for a company with related parties (issue 111), the 80% paid during the year, the lines and appendices the books don’t fill, and what to look at.',
  states: [
    {
      id: 'usd',
      kind: 'other',
      label: 'USD ledger, VND form and document rates',
      render: () => sheet(CIT_USD_RETURN),
    },
    {
      id: 'default',
      kind: 'default',
      label: 'A profit, a fine not deductible, still to pay; the rate check',
      render: () => sheet(CIT_RETURN_PAYABLE),
    },
    {
      id: 'micro',
      kind: 'other',
      label:
        'A micro-enterprise (tax group 2 or 4): A1 from its B02-DNSN, line 03',
      render: () => sheet(MICRO),
    },
    {
      id: 'loss',
      kind: 'other',
      label:
        'A loss year, no account named, overpaid; a payment after 31 March',
      render: () => sheet(CIT_RETURN_LOSS),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'A late payment’s entry, focused',
      render: () => sheet(CIT_RETURN_LOSS),
      focus: '[data-test="cit-return-entry"]',
    },
    {
      id: 'stated',
      kind: 'other',
      label: 'A stated 15%, an account already counted, short of the 80%',
      render: () => sheet(CIT_RETURN_STATED),
    },
    {
      id: 'rate-notes',
      kind: 'other',
      label: 'A cooperative’s 15%, with a related party: what to check',
      render: () => sheet(CIT_RETURN_RATE_NOTES),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long, unbroken payment name and a large profit (they wrap)',
      render: () => sheet(LONG),
    },
    {
      id: 'cap-prompt',
      kind: 'other',
      label:
        'Related parties: the interest cap waits for loan-interest accounts',
      render: () =>
        sheet({ ...CIT_RETURN_PAYABLE, interestCap: INTEREST_CAP_PROMPT }),
    },
    {
      id: 'cap-over',
      kind: 'other',
      label: 'The interest cap: 17.1m over, carried forward',
      render: () =>
        sheet({ ...CIT_RETURN_PAYABLE, interestCap: INTEREST_CAP_OVER }),
    },
    {
      id: 'cap-base-zero',
      kind: 'other',
      label: 'The interest cap: a loss year, base below 0, no income ticked',
      render: () =>
        sheet({ ...CIT_RETURN_LOSS, interestCap: INTEREST_CAP_BASE_ZERO }),
    },
    {
      id: 'cap-within',
      kind: 'other',
      label: 'The interest cap: within it',
      render: () =>
        sheet({ ...CIT_RETURN_PAYABLE, interestCap: INTEREST_CAP_WITHIN }),
    },
    {
      id: 'cap-exchange',
      kind: 'other',
      label:
        'The interest cap on the default chart: Pacioli’s own exchange differences left out (task fx111)',
      render: () =>
        sheet({ ...CIT_RETURN_PAYABLE, interestCap: INTEREST_CAP_FX }),
    },
  ],
  notApplicable: {
    disabled: 'Nothing to act on but links to entries.',
    loading: 'Shown once the page has read the return, never on its own.',
    error:
      'The page says what is wrong with the rate, an account or an amount at its field, and the view’s refusals (a year before 2026, a fiscal year not from 1 January) above the sheet.',
  },
});
