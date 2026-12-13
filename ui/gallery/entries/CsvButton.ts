import { h } from 'vue';
import CsvButton from '../../src/components/CsvButton.vue';
import { ApiError } from '../../src/lib/api';
import { as, clicked, SIGNED_IN } from '../as';
import { answered } from '../sampleApi';
import { defineEntry } from '../types';

/** The statement's CSV, as the view sends it (sample figures). */
const CSV =
  'Account,2026-01-01 – 2026-12-12\r\n511 · Revenue from sales and services,7367125000\r\n';
const csv = (fetchCsv: () => Promise<string | undefined>, lang?: 'vi') => () =>
  as({ ...SIGNED_IN.vnOwner, lang }, () =>
    answered({}, () =>
      h(CsvButton, { fetchCsv, fileName: 'profit-and-loss.csv' })
    )
  );
const pressed = (fetchCsv: () => Promise<string | undefined>) => () =>
  as(SIGNED_IN.vnOwner, () =>
    answered({}, () =>
      clicked('[data-test=csv]', () =>
        h(CsvButton, { fetchCsv, fileName: 'profit-and-loss.csv' })
      )
    )
  );

export default defineEntry({
  id: 'csv-button',
  title: 'Download CSV',
  group: 'Statements',
  source: 'CsvButton.vue',
  about:
    'Saves what a report shows as a CSV file, as the view sends it. The page passes the read (`fetchCsv`); here it answers with sample figures, so pressing Download CSV in the first state saves a small sample file. A failure says why beside the button.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Beside a statement',
      render: csv(() => Promise.resolve(CSV)),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Keyboard focus on Download CSV',
      focus: '[data-test=csv]',
      render: csv(() => Promise.resolve(CSV)),
    },
    {
      id: 'loading',
      kind: 'loading',
      label: 'Pressed: the CSV is being read',
      render: pressed(() => new Promise(() => undefined)),
    },
    {
      id: 'error',
      kind: 'error',
      label: 'The server couldn’t be reached',
      render: pressed(() =>
        Promise.reject(new ApiError(0, 'NETWORK', 'offline'))
      ),
    },
    {
      id: 'empty',
      kind: 'other',
      label: 'The server sent nothing: no empty file saved',
      render: pressed(() => Promise.resolve('')),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'In Vietnamese',
      alone: true,
      render: csv(() => Promise.resolve(CSV), 'vi'),
    },
  ],
  notApplicable: {
    disabled:
      'Download CSV is always offered; while the file is read it is busy (loading).',
  },
});
