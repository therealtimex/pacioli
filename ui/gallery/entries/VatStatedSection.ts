import { h } from 'vue';
import VatStatedSection from '../../src/components/VatStatedSection.vue';
import type { VatFiledPage } from '../../src/lib/vatFiled';
import type { VatNamedFor, VatReturn } from '../../src/lib/vatReturn';
import type { StatedChoice, StatedLine } from '../../src/lib/vatStated';
import { as, SIGNED_IN, steps } from '../as';
import { FILED, FILED_NONE } from '../sample/vatFiled';
import { VAT_RETURN_OCTOBER } from '../sample/vatReturn';
import { answered, refused, WAITING } from '../sampleApi';
import type { Answers } from '../sampleApi';
import { defineEntry } from '../types';

const SAVED = {
  settings: { requireSecondApprover: false },
  changed: true,
  actionId: 'APA-0010',
};
const named = (amount: string, line: StatedLine = '37'): VatNamedFor => ({
  line,
  amounts: [{ period: '2026-08', amount }],
});
const THREE = '3000000.00';
const NAMED: VatReturn = { ...VAT_RETURN_OCTOBER, namedFor: [named(THREE)] };
const choice = (more: Partial<StatedChoice> = {}): StatedChoice =>
  ({
    from: 'saved',
    value: THREE,
    savedOn: '2026-11-12',
    by: 'Lan Nguyen',
    reason: 'Matched what Pacioli named when stated',
    namedThen: [named(THREE)],
    namedNow: [named(THREE)],
    since: null,
    ...more,
  } as StatedChoice);
const stated = (adjustmentDown: StatedChoice): VatReturn => ({
  ...VAT_RETURN_OCTOBER,
  choices: { ...VAT_RETURN_OCTOBER.choices, adjustmentDown },
});
const OPEN = '[data-test=vat-stated-open]';
const SAVE = '[data-test=vat-stated-save]';
const section =
  (
    ret: VatReturn,
    o: {
      page?: VatFiledPage;
      act?: (string | [string, string])[];
      who?: keyof typeof SIGNED_IN;
      lang?: 'vi';
      filled?: Partial<Record<StatedLine, string>>;
      api?: Answers;
    } = {}
  ) =>
  () =>
    as({ ...SIGNED_IN[o.who ?? 'vnOwner'], lang: o.lang }, () =>
      answered(o.api ?? { setApprovalSettings: SAVED }, () =>
        steps(o.act ?? [], () =>
          h(VatStatedSection, {
            ret,
            page: o.page ?? FILED_NONE,
            owner: (o.who ?? 'vnOwner') === 'vnOwner',
            reload: () => Promise.resolve(),
            filled: o.filled,
          })
        )
      )
    );

export default defineEntry({
  id: 'vat-stated-section',
  title: 'VAT return: [37] and [38] as the owner states them',
  group: 'Statements',
  source: 'VatStatedSection.vue',
  about:
    'Vietnam (issue 455): the owner states [37] and [38] of a VAT return that isn’t recorded as filed. What Pacioli names stands beside each field, and nothing is taken over by itself. The return, its paper and the tax calendar then have these amounts. Here the save is answered from sample data.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'An amount is named, and nothing stated',
      render: section(NAMED),
    },
    {
      id: 'form',
      kind: 'other',
      label: 'The form, with the named amount beside its field',
      alone: true,
      render: section(NAMED, { act: [OPEN] }),
    },
    {
      id: 'other-amount',
      kind: 'other',
      label: 'Another amount than the named one: a reason is asked',
      alone: true,
      render: section(NAMED, {
        act: [
          OPEN,
          ['#vat-stated-37', '2000000'],
          ['#vat-stated-38', '0'],
          SAVE,
        ],
      }),
    },
    {
      id: 'link',
      kind: 'other',
      label: 'Filled in from a link, and not saved',
      alone: true,
      render: section(NAMED, { filled: { '37': '3000000' } }),
    },
    {
      id: 'saved',
      kind: 'other',
      label: 'Stated: who, when and why',
      render: section(stated(choice())),
    },
    {
      id: 'changed',
      kind: 'other',
      label: 'Something else is named since',
      render: section(
        stated(
          choice({
            namedNow: [named('3500000.00')],
            since: { more: [{ period: '2026-08', amount: '500000.00' }] },
          })
        )
      ),
    },
    {
      id: 'less',
      kind: 'other',
      label: 'Less than named, with a reason',
      render: section(
        stated(
          choice({ value: '1000000.00', reason: 'As our accountant said' })
        )
      ),
    },
    {
      id: 'filed',
      kind: 'other',
      label: 'The return is recorded as filed: history',
      render: section(
        stated(choice({ from: 'beforeFiled' } as Partial<StatedChoice>)),
        { page: FILED }
      ),
    },
    {
      id: 'unchecked',
      kind: 'other',
      label: 'An entry that today’s approver key can’t check',
      render: section(
        stated(
          choice({
            from: 'none',
            value: null,
            unchecked: true,
          } as Partial<StatedChoice>)
        )
      ),
    },
    {
      id: 'reader',
      kind: 'disabled',
      label: 'Somebody who isn’t the owner: read only',
      render: section(stated(choice()), { who: 'namedApprover' }),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Keyboard focus on the button',
      focus: OPEN,
      render: section(NAMED),
    },
    {
      id: 'loading',
      kind: 'loading',
      label: 'Being saved',
      alone: true,
      render: section(NAMED, {
        act: [OPEN, '[data-test=vat-stated-take]', SAVE],
        api: { setApprovalSettings: WAITING },
      }),
    },
    {
      id: 'error',
      kind: 'error',
      label: 'The server couldn’t be reached',
      alone: true,
      render: section(NAMED, {
        act: [OPEN, '[data-test=vat-stated-take]', SAVE],
        api: { setApprovalSettings: refused(0, 'NETWORK', 'offline') },
      }),
    },
    {
      id: 'refused',
      kind: 'other',
      label: 'The save is refused: why, and the code for support',
      alone: true,
      render: section(NAMED, {
        act: [OPEN, '[data-test=vat-stated-take]', SAVE],
        api: {
          setApprovalSettings: refused(
            400,
            'VALIDATION_ERROR',
            "vatLines.asNamed: [37] isn't exactly what Pacioli names now: say why, or open the page again. Nothing was saved.",
            { field: 'vatLines.asNamed' }
          ),
        },
      }),
    },
    {
      id: 'vi',
      kind: 'long',
      label: 'In Vietnamese, with the message of an empty form',
      alone: true,
      render: section(NAMED, { lang: 'vi', act: [OPEN, SAVE] }),
    },
  ],
});
