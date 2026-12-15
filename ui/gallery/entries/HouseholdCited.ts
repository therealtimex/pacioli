import { h } from 'vue';
import HouseholdCited from '../../src/components/HouseholdCited.vue';
import { EXEMPT, ND252 } from '../sample/householdReturnsVn8';
import { defineEntry } from '../types';

const OFFSET_EN =
  'The year is overpaid by 35.000 đồng. An overpayment of 50,000 đồng or less isn’t refunded: it’s offset against your tax for the next period (Decree 252/2026/NĐ-CP Art. 29(4)(b)). Don’t ask for it back in [21]–[24].';
const OFFSET_VI =
  'Số thuế nộp thừa của năm là 35.000 đồng. Số nộp thừa từ 50.000 đồng trở xuống không được hoàn mà được bù trừ với số thuế phải nộp của kỳ tính thuế tiếp theo (Nghị định 252/2026/NĐ-CP Điều 29 khoản 4 điểm b). Không đề nghị hoàn số này ở [21]–[24].';

/** Muted text, as the returns card shows it (its sub-rows and blocks). */
const line = (text: string, basis: string, width?: string) => () =>
  h(
    'p',
    {
      class: 'text-sm text-text-muted',
      style: width ? { maxWidth: width } : undefined,
    },
    [h(HouseholdCited, { text, basis, url: ND252 })]
  );

export default defineEntry({
  id: 'household-cited',
  title: 'HouseholdCited',
  group: 'Statements',
  source: 'HouseholdCited.vue',
  about:
    'Task vn8: a sentence citing a decree, inline. The basis links the signed text (a new tab); decree numbers, articles and code ranges such as [21]–[24] stay on one line. Used on the Household returns card.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: '[18]’s exemption basis (en)',
      render: line(EXEMPT.words.en, EXEMPT.basisWords.en),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Keyboard focus on the basis link',
      focus: 'a',
      render: line(EXEMPT.words.en, EXEMPT.basisWords.en),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'The offset sentence in vi, narrow: the decree number kept whole',
      render: line(
        OFFSET_VI,
        'Nghị định 252/2026/NĐ-CP Điều 29 khoản 4 điểm b',
        '16rem'
      ),
    },
    {
      id: 'no-basis',
      kind: 'other',
      label: 'A sentence that doesn’t carry the basis: plain text, no link',
      render: line(OFFSET_EN, 'Decree 1/2026'),
    },
  ],
  notApplicable: {
    disabled: 'Read-only text; the link always opens.',
    loading: 'The card loads the return before the sentence.',
    error: 'The card handles a refusal before showing the return.',
  },
});
