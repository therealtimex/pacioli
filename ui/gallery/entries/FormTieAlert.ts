import { h } from 'vue';
import type { VNodeChild } from 'vue';
import FormTieAlert from '../../src/components/FormTieAlert.vue';
import { as, SIGNED_IN } from '../as';
import { amt } from '../../src/lib/format';
import { t } from '../../src/lib/session';
import { tieLines } from '../../src/lib/reports';
import type { TieProblem } from '../../src/lib/reports';
import { LONG_WORD } from '../demo';
import { defineEntry } from '../types';

/** B01a: total assets (270) against total sources (440), this year's column. */
const B01A: TieProblem = {
  column: 'end',
  left: { code: '270', amount: '1250400000', column: 'end' },
  right: { code: '440', amount: '1248900000', column: 'end' },
  difference: '1500000',
};
const COLUMNS: Record<string, string> = {
  end: 'Cuối năm 2026',
  start: 'Đầu năm 2026',
  debit: 'Nợ',
  credit: 'Có',
};
/** As the forms page words them (lib/reports tieLines). */
const words = (problems: TieProblem[]) =>
  tieLines(problems, {
    t,
    amt: (v) => amt(v, 'VND'),
    columnLabel: (k) => COLUMNS[k] ?? k,
  });
const alert =
  (problems: TieProblem[], leftOut: number, lang?: 'vi') => (): VNodeChild =>
    as({ ...SIGNED_IN.vnOwner, lang }, () =>
      h(FormTieAlert, {
        title: t('forms.tie.title'),
        lines: words(problems),
        linkText: leftOut
          ? t('forms.tie.seeLeftOut', { count: leftOut })
          : t('forms.tie.seeCoverage'),
      })
    );

export default defineEntry({
  id: 'form-tie-alert',
  title: 'Statutory form: it doesn’t tie',
  group: 'Statements',
  source: 'FormTieAlert.vue',
  about:
    'A statutory form whose own check doesn’t tie (B01a: line 270 ≠ line 440), said before the form, with the way to what was left out of it. The page gives the words (lib/reports tieLines); with none, nothing is shown.',
  states: [
    {
      id: 'default',
      kind: 'error',
      label: 'B01a: total assets and total sources differ, this year’s column',
      render: alert([B01A], 3),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Keyboard focus on the way to what was left out',
      focus: '[data-test=form-tie-left-out]',
      render: alert([B01A], 3),
    },
    {
      id: 'columns',
      kind: 'other',
      label:
        'Two problems, one across columns (debit against credit); nothing left out: the coverage report',
      render: alert(
        [
          B01A,
          {
            column: 'debit',
            left: { code: 'TC', amount: '845300000', column: 'debit' },
            right: { code: 'TC', amount: '845250000', column: 'credit' },
            difference: '50000',
          },
        ],
        0
      ),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long column name with one unbroken word, large amounts',
      render: alert(
        [
          {
            ...B01A,
            column: LONG_WORD,
            left: { ...B01A.left, amount: '123456789012345' },
          },
        ],
        12
      ),
    },
    {
      id: 'vi',
      kind: 'other',
      label: 'In Vietnamese',
      alone: true,
      render: alert([B01A], 3, 'vi'),
    },
  ],
  notApplicable: {
    default:
      'It shows only when a form doesn’t tie: its first state is that error.',
    disabled: 'One link, always offered.',
    loading: 'Shown with its form, never on its own.',
  },
});
