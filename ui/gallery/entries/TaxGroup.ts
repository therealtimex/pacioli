import { h } from 'vue';
import TaxGroup from '../../src/components/TaxGroup.vue';
import type {
  ApprovalSettings,
  MicroTaxGroupSettings,
} from '../../src/lib/api';
import { as, SIGNED_IN, steps } from '../as';
import { LONG_WORD } from '../demo';
import { MICRO_GROUPS } from '../sample/microGroups';
import { answered, refused, WAITING } from '../sampleApi';
import type { Answers } from '../sampleApi';
import { defineEntry } from '../types';

/**
 * Task set3 (issue 142): Settings' Tax group, Vietnam only: a
 * micro-enterprise's tax group and a household's tax status (change rows),
 * and the CIT return's saved choices (read only; never a household's,
 * Product/UX S2-2).
 */
const MICRO: MicroTaxGroupSettings = {
  asOf: '2026-06-01',
  stretchFrom: '2026-01-01',
  regime: { regime: 'TT58', fiscalYearStart: '2026-01-01' },
  group: 2,
  vat: 'revenuePercent',
  cit: 'taxableIncome',
  effectiveFrom: '2026-01-01',
  books: [],
  groups: MICRO_GROUPS,
};
const CIT: NonNullable<ApprovalSettings['citReturnChoices']> = {
  nonDeductibleAccounts: ['811 - Chi phí khác'],
  interestAccounts: ['635 - Chi phí tài chính'],
  interestIncomeAccounts: [],
  years: { '2025': { rate: '20', priorYearInQ1: null } },
};
const HOUSEHOLD: {
  status: string | null;
  effectiveFrom: string | null;
  correctable?: {
    seq: number;
    status: string;
    effectiveFrom: string;
    until?: string | null;
  } | null;
} = {
  status: 'revenuePercent',
  effectiveFrom: '2026-01-01',
};
/**
 * task hh7 (issue 136): PIT on taxable income from 01/01/2026, and a second
 * status for that day refused (STATUS_DATE_TAKEN), the server's words.
 */
const ON_INCOME = { status: 'taxableIncome', effectiveFrom: '2026-01-01' };
const INCOME_WORDS = {
  en: 'VAT as a % of revenue, PIT on taxable income',
  vi: 'Thuế GTGT theo tỷ lệ % trên doanh thu, thuế TNCN trên thu nhập tính thuế',
  pl: 'VAT jako % przychodu, PIT od dochodu do opodatkowania',
};
const DATE_TAKEN_TODAY = {
  en: `An entry from 01/01/2026 is already recorded today: ${INCOME_WORDS.en}. A second one for the same day isn’t added. If that entry was a mistake, correct it today; otherwise record the new status from a later day. Nothing was changed.`,
  vi: `Hôm nay đã ghi dòng từ ngày 01/01/2026: ${INCOME_WORDS.vi}. Không thêm dòng thứ hai cho cùng ngày. Nếu dòng đó nhập nhầm, hãy sửa lại ngay trong hôm nay; nếu không, hãy ghi tình trạng mới từ một ngày sau đó. Chưa thay đổi gì.`,
  pl: `Wpis od 01/01/2026 zapisano już dziś: ${INCOME_WORDS.pl}. Drugiego na ten sam dzień nie dodajemy. Jeśli ten wpis był błędem, popraw go dziś; w przeciwnym razie zapisz nowy status od późniejszego dnia. Nic nie zmieniono.`,
};
const DATE_TAKEN = {
  en: `An entry from 01/01/2026 is already recorded: ${INCOME_WORDS.en}. A recorded status stands, so a second one for the same day isn’t added. To change the status, record the new one from a later day; the usual rules then apply. Nothing was changed.`,
  vi: `Đã có dòng từ ngày 01/01/2026: ${INCOME_WORDS.vi}. Tình trạng đã ghi được giữ nguyên, nên không thêm dòng thứ hai cho cùng ngày. Muốn đổi tình trạng, hãy ghi tình trạng mới từ một ngày sau đó; khi đó áp dụng các quy định thông thường. Chưa thay đổi gì.`,
  pl: `Wpis od 01/01/2026 jest już zapisany: ${INCOME_WORDS.pl}. Zapisany status obowiązuje, więc drugiego na ten sam dzień nie dodajemy. Aby zmienić status, zapisz nowy od późniejszego dnia; obowiązują wtedy zwykłe zasady. Nic nie zmieniono.`,
};
/** Task vn12 (issue 189): PIT on income from 2027, recorded on advice. */
const TAKE_BACK = {
  ...HOUSEHOLD,
  correctable: {
    seq: 2,
    status: 'taxableIncome',
    effectiveFrom: '2027-01-01',
    until: '2027-04-30',
  },
};
/** The same in January 2027: the status to take back is the one in force. */
const TAKE_BACK_JANUARY = {
  ...TAKE_BACK,
  asOf: '2027-01-05',
  status: 'taxableIncome',
  effectiveFrom: '2027-01-01',
};
/** Not subject from the same day, not ticked as a correction, saved. */
const SAVE_SAME_DAY: (string | [string, string])[] = [
  '#household-tax-status-change',
  '[data-test=household-tax-status-choice]:not(:checked)',
  ['#household-tax-status-reason', 'We stopped trading for a while (sample)'],
  '[data-row=household-tax-status] [data-test=setting-save]',
];
const dateTaken = (correctable: boolean) => ({
  setApprovalSettings: refused(422, 'BUSINESS_RULE_VIOLATION', 'x', {
    reason: 'STATUS_DATE_TAKEN',
    field: 'householdTaxStatus.effectiveFrom',
    existing: { seq: 1, ...ON_INCOME },
    correctable,
    words: correctable ? DATE_TAKEN_TODAY : DATE_TAKEN,
  }),
});
const SAVED = {
  settings: { requireSecondApprover: false },
  changed: true,
  actionId: 'APA-0142',
};
const REASON: [string, string] = [
  '#micro-tax-group-reason',
  'Revenue passed the threshold in 2026 (sample)',
];
const SAVE_MICRO: (string | [string, string])[] = [
  '#micro-tax-group-change',
  '[data-test=micro-tax-group-choice]:not(:checked)',
  REASON,
  '[data-row=tax-group] [data-test=setting-save]',
];

/** issue 143 (task set4): a US S corporation's two saved years. */
const TAX_DEP: NonNullable<ApprovalSettings['taxDepreciation']> = {
  years: [
    {
      taxYear: '2026',
      amount: '7000.00',
      source: `Form 4562, 2026, from our preparer (sample)`,
      savedOn: '2027-02-10',
      actionId: 'APA-0301',
    },
    {
      taxYear: '2025',
      amount: '4000.00',
      source: `Form 4562, 2025 (sample)`,
      savedOn: '2026-02-12',
      actionId: 'APA-0300',
    },
  ],
};

const group =
  (
    o: {
      taxDep?: typeof TAX_DEP | null;
      sCorp?: boolean;
      micro?: MicroTaxGroupSettings | null;
      household?: typeof HOUSEHOLD | null;
      cit?: typeof CIT | null;
      owner?: boolean;
      a?: Answers;
      act?: (string | [string, string])[];
      lang?: 'vi' | 'pl';
      yearStart?: string;
    } = {}
  ) =>
  () =>
    as(
      { ...(o.taxDep ? SIGNED_IN.owner : SIGNED_IN.vnOwner), lang: o.lang },
      () =>
        answered(o.a ?? { setApprovalSettings: SAVED }, () =>
          steps(o.act ?? [], () =>
            h(TaxGroup, {
              microGroup: o.micro === undefined ? MICRO : o.micro,
              thisYearStart: o.yearStart ?? '2026-01-01',
              household: o.household ?? null,
              cit: o.cit === undefined ? CIT : o.cit,
              taxDep: o.taxDep ?? null,
              sCorp: o.sCorp ?? false,
              owner: o.owner ?? true,
              reload: () => Promise.resolve(true),
            })
          )
        )
    );

export default defineEntry({
  id: 'tax-group',
  title: 'Settings: Tax',
  group: 'Setup',
  source: 'TaxGroup.vue',
  about:
    'Settings’ Tax group, Vietnam only (issue 142): a micro-enterprise’s tax group and a household business’s tax status change with a reason and the day they take effect; a day the group can’t apply from is said at its field. The CIT return’s saved choices are read only and open the CIT return page; a household has no CIT row. A US C or S corporation’s tax depreciation (issue 143) is read only here and opens its own form’s page at the latest saved year.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'A micro-enterprise: its tax group and CIT choices',
      render: group(),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Change on the tax group, focused',
      render: group(),
      focus: '#micro-tax-group-change',
    },
    {
      id: 'open',
      kind: 'other',
      label: 'The tax group open: the four groups and the day',
      render: group({ act: ['#micro-tax-group-change'] }),
    },
    {
      id: 'household',
      kind: 'other',
      label: 'A household business: its tax status, no CIT row',
      render: group({ micro: null, cit: null, household: HOUSEHOLD }),
    },
    {
      id: 'household-date-taken-today',
      kind: 'other',
      label:
        'A household: a second status for a day recorded today, refused; the correction tick and how to use it',
      render: group({
        micro: null,
        cit: null,
        household: { ...ON_INCOME, correctable: { seq: 1, ...ON_INCOME } },
        a: dateTaken(true),
        act: SAVE_SAME_DAY,
      }),
    },
    {
      id: 'household-date-taken-today-pl',
      kind: 'other',
      label: 'The same, in Polish: the longest words',
      render: group({
        micro: null,
        cit: null,
        household: { ...ON_INCOME, correctable: { seq: 1, ...ON_INCOME } },
        a: dateTaken(true),
        act: SAVE_SAME_DAY,
        lang: 'pl',
      }),
    },
    {
      id: 'household-date-taken',
      kind: 'other',
      label:
        'A household: a second status for a day recorded earlier, refused; a later day is the way',
      render: group({
        micro: null,
        cit: null,
        household: { ...ON_INCOME, correctable: null },
        a: dateTaken(false),
        act: SAVE_SAME_DAY,
      }),
    },
    {
      id: 'household-take-back',
      kind: 'other',
      label:
        'Issue 189: in December 2026, taking back a change that starts on 01/01/2027; the tick and its last day',
      render: group({
        micro: null,
        cit: null,
        household: TAKE_BACK,
        act: ['#household-tax-status-change'],
      }),
    },
    {
      id: 'household-take-back-january',
      kind: 'other',
      label:
        'The same from 1 January: the row opens on that status, with how to take it back',
      render: group({
        micro: null,
        cit: null,
        household: TAKE_BACK_JANUARY,
        yearStart: '2027-01-01',
        act: ['#household-tax-status-change'],
      }),
    },
    {
      id: 'household-take-back-pl',
      kind: 'other',
      label: 'The same, in Polish: the longest words',
      render: group({
        micro: null,
        cit: null,
        household: TAKE_BACK,
        act: ['#household-tax-status-change'],
        lang: 'pl',
      }),
    },
    {
      id: 'household-unset',
      kind: 'other',
      label: 'A household with no tax status yet',
      render: group({
        micro: null,
        cit: null,
        household: { status: null, effectiveFrom: null },
      }),
    },
    {
      id: 'refused-field',
      kind: 'other',
      label: 'Refused at a field: the day can’t be the group’s first',
      render: group({
        a: {
          setApprovalSettings: refused(422, 'BUSINESS_RULE_VIOLATION', 'x', {
            reason: 'BEFORE_BOOKS_START',
            earliestFrom: '2026-07-01',
          }),
        },
        act: SAVE_MICRO,
      }),
    },
    {
      id: 'loading',
      kind: 'loading',
      label: 'Saving',
      render: group({ a: { setApprovalSettings: WAITING }, act: SAVE_MICRO }),
    },
    {
      id: 'error',
      kind: 'error',
      label: 'The server couldn’t be reached',
      render: group({
        a: { setApprovalSettings: refused(0, 'NETWORK', 'offline') },
        act: SAVE_MICRO,
      }),
    },
    {
      id: 'us-s-corp',
      kind: 'other',
      label:
        'A US S corporation: its tax depreciation, the latest year and how many earlier',
      render: group({ micro: null, cit: null, taxDep: TAX_DEP, sCorp: true }),
    },
    {
      id: 'us-c-corp-unset',
      kind: 'other',
      label: 'A US C corporation with nothing saved',
      render: group({ micro: null, cit: null, taxDep: { years: [] } }),
    },
    {
      id: 'reader',
      kind: 'other',
      label: 'Not the owner: read only',
      render: group({ owner: false }),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'In Polish, long account names',
      alone: true,
      render: group({
        lang: 'pl',
        cit: {
          ...CIT,
          nonDeductibleAccounts: [LONG_WORD, LONG_WORD, LONG_WORD],
        },
      }),
    },
  ],
  notApplicable: {
    disabled:
      'Only the owner gets Change; anyone else reads the rows (the reader state). Nothing in it is turned off.',
  },
});
