import { CIT_USD_RETURN } from '../sample/citVnd';
import { h } from 'vue';
import { RouterLink } from 'vue-router';
import Notice from '../../src/components/ui/Notice.vue';
import CitReturnSheet from '../../src/components/CitReturnSheet.vue';
import type { CitReturn } from '../../src/lib/citReturn';
import { LONG_WORD } from '../demo';
import { t } from '../../src/lib/session';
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

/**
 * Issue 116 piece 5: a micro-enterprise in tax group 2 or 4: A1 from
 * B02-DNSN line 03. Dated 2027 (Product/UX S4-1): 2026 is a Circular 132
 * year, which the page refuses for a micro-enterprise.
 */
const NEXT_YEAR = JSON.parse(
  JSON.stringify(CIT_RETURN_PAYABLE)
    .replace(/\b2027-(\d\d-\d\d)/g, '2028-$1')
    .replace(/\b2026-(\d\d-\d\d)/g, '2027-$1')
    .replace(/JV-2026/g, 'JV-2027')
    .replace(/for 2026: B02-DNN/g, 'for 2027: B02-DNSN')
) as CitReturn;
const MICRO: CitReturn = {
  ...NEXT_YEAR,
  year: 2027,
  indicators: NEXT_YEAR.indicators.map((i) =>
    i.id === 'A1' ? { ...i, from: 'B02-DNSN line 03' } : i
  ),
  // Verifier v35 S4-2: 2027's prior year is 2026, a Circular 132 year for
  // this micro-enterprise: the tool gives no total (citRateCheck 'tt132').
  issues: NEXT_YEAR.issues.map((i) =>
    i.code === 'CIT_RATE_CHECK'
      ? {
          ...i,
          why: 'tt132',
          priorYear: 2026,
          priorYearTotal: null,
          pointsTo: null,
          message:
            '2026 is in a fiscal year still on Circular 132, for which Pacioli keeps no B02-DNSN, …',
        }
      : i
  ),
};

/**
 * Product/UX S4-2: one of the notes the page gives in place of a year's
 * return (group 1: CIT on revenue), with its way on, as the page has it
 * above the sheet.
 */
const refusedNote = () =>
  h(
    Notice,
    { level: 'note', 'data-test': 'cit-return-refused' },
    {
      default: () => t('citReturn.refused.citOnRevenue', { year: '2027' }),
      action: () =>
        h(
          RouterLink,
          { class: 'link', to: { name: 'revenue-tax', query: {} } },
          () => t('citReturn.refused.revenueTaxLink')
        ),
    }
  );

/** Issue 400: some of what was overpaid came back, and more after the filing. */
const CAME_BACK: CitReturn = {
  ...CIT_RETURN_PAYABLE,
  result: { kind: 'payable', amount: '26000000.00' },
  indicators: CIT_RETURN_PAYABLE.indicators.map((i) =>
    i.id === 'G'
      ? { ...i, value: '220000000.00' }
      : ['I', 'I1'].includes(i.id)
      ? { ...i, value: '26000000.00' }
      : i.id === 'G1'
      ? {
          ...i,
          value: '20000000.00',
          takenBack: [
            {
              name: 'JV-SAMPLE-1010',
              date: '2026-06-15',
              amount: '30000000.00',
            },
          ],
        }
      : i
  ),
  issues: [
    ...CIT_RETURN_PAYABLE.issues,
    {
      code: 'CIT_BACK_AFTER_FILING_DEADLINE',
      message: '',
      entries: ['JV-SAMPLE-1011'],
    },
  ],
};

/** Issue 277: agent-tools/earlierLosses.ts. */
const EARLIER_LOSSES: CitReturn = {
  ...CIT_RETURN_PAYABLE,
  issues: [
    ...CIT_RETURN_PAYABLE.issues,
    {
      code: 'CIT_EARLIER_LOSSES',
      message: '',
      words: {
        en: 'Your books show a loss from earlier years: 120,000,000 đồng on 4211 on 1 January. This return takes none of it off. Before you pay, ask your accountant how much can still be taken off ([C3a], appendix 03-2). What counts is the returns you filed for those years, not this amount.',
        vi: 'Sổ sách còn lỗ của các năm trước: 120.000.000 đồng trên 4211 vào ngày 01/01. Tờ khai này chưa trừ khoản lỗ nào. Trước khi nộp thuế, hãy hỏi kế toán còn được chuyển bao nhiêu ([C3a], phụ lục 03-2). Số lỗ được chuyển tính theo tờ khai đã nộp của các năm đó, không theo số tiền này.',
        pl: 'W księgach jest strata z lat ubiegłych: 120 000 000 đồng na 4211 na 1 stycznia. Ta deklaracja nie odlicza żadnej straty z lat ubiegłych. Zanim zapłacisz, zapytaj księgowego, ile można jeszcze odliczyć ([C3a], załącznik 03-2). Liczą się deklaracje złożone za tamte lata, a nie ta kwota.',
      },
      rules: [
        {
          en: 'The amount isn’t yours to choose. Each year with a profit has to take off all that its profit allows, for up to five years after the loss. The oldest loss usually goes first.',
          vi: 'Doanh nghiệp không tự chọn số lỗ được chuyển. Mỗi năm có lãi phải chuyển hết số lỗ mà thu nhập năm đó cho phép, tối đa 5 năm kể từ năm sau năm phát sinh lỗ. Thông thường, lỗ của năm cũ nhất được chuyển trước.',
          pl: 'Kwoty nie wybiera się dowolnie. W każdym roku z zyskiem trzeba odliczyć tyle, na ile pozwala dochód, najdłużej przez pięć lat po roku straty. Zwykle najpierw odlicza się najstarszą stratę.',
        },
        {
          en: 'Did you file a loss for 2021? This is the last return that can use it. What is left of it after that is gone.',
          vi: 'Tờ khai quyết toán năm 2021 có lỗ không? Đây là tờ khai cuối cùng được chuyển khoản lỗ đó. Phần còn lại sau tờ khai này không được chuyển nữa.',
          pl: 'Czy zeznanie za 2021 rok wykazało stratę? To ostatnia deklaracja, w której można ją odliczyć. To, co z niej potem zostanie, przepada.',
        },
        {
          en: 'Did the return of a year after the loss show a profit, and take off less than it could? That part belongs to that year, not to this return. Ask your accountant about correcting that year’s return before you file this one.',
          vi: 'Sau năm lỗ, có tờ khai quyết toán năm nào có lãi mà chuyển lỗ ít hơn mức được chuyển không? Phần đó thuộc về năm ấy, không thuộc tờ khai này. Trước khi nộp tờ khai này, hãy hỏi kế toán về việc khai bổ sung cho năm ấy.',
          pl: 'Czy deklaracja za któryś rok po stracie wykazała zysk, a odliczono w niej mniej, niż było można? Ta część należy do tamtego roku, a nie do tej deklaracji. Zanim złożysz tę deklarację, zapytaj księgowego o korektę tamtej.',
        },
      ],
    },
  ],
};

/** Issue 277: a loss this year, and the return warns of the exemption. */
const LOSS_YEAR: CitReturn = {
  ...CIT_RETURN_PAYABLE,
  indicators: CIT_RETURN_PAYABLE.indicators.map((i) => {
    if (['A1', 'B13', 'B14', 'C1'].includes(i.id))
      return { ...i, value: '-40000000.00' };
    return /^[A-Z]\d*$/.test(i.id) ? { ...i, value: '0.00' } : i;
  }),
  loss: '40000000.00',
  result: { kind: 'settled', amount: '0.00' },
  issues: [
    {
      code: 'CIT_LOSS_YEAR',
      message: '',
      rules: [
        {
          en: 'If this year is exempt from the tax, this may not hold: ask your accountant before you use it.',
          vi: 'Nếu năm nay được miễn thuế, những điều trên có thể không áp dụng: hãy hỏi kế toán trước khi dùng.',
          pl: 'Jeśli ten rok jest zwolniony z podatku, może to nie obowiązywać: najpierw zapytaj księgowego.',
        },
      ],
    },
  ],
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
      id: 'earlier-losses',
      kind: 'other',
      label: 'A loss of earlier years in the books',
      render: () => sheet(EARLIER_LOSSES),
    },
    {
      id: 'loss-year',
      kind: 'other',
      label: 'A loss this year; the year may be exempt from the tax',
      render: () => sheet(LOSS_YEAR),
    },
    {
      id: 'came-back',
      kind: 'other',
      label: 'Some of what was overpaid came back, and more after the filing',
      render: () => sheet(CAME_BACK),
    },
    {
      id: 'micro',
      kind: 'other',
      label:
        'A micro-enterprise (tax group 2 or 4): A1 from its B02-DNSN, line 03',
      render: () => sheet(MICRO),
    },
    {
      id: 'micro-refused',
      kind: 'other',
      label:
        'A micro-enterprise in tax group 1: no return, CIT is on revenue (the page’s note)',
      render: refusedNote,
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
      'The page says what is wrong with the rate, an account or an amount at its field, and the view’s refusals above the sheet, in place of the year’s return: a year before 2026, a fiscal year not from 1 January, and for a micro-enterprise a Circular 132 year, the year it became one, no tax group for all of the year, a tax group change onto CIT on revenue, CIT on revenue (groups 1 and 3: state micro-refused) and books kept in another currency.',
  },
});
