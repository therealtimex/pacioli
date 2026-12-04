import { h } from 'vue';
import Alert from '../../../src/components/ui/Alert.vue';
import { LONG } from '../../demo';
import { defineEntry } from '../../types';

export default defineEntry({
  id: 'alert',
  title: 'Alert',
  group: 'Base components',
  source: 'ui/Alert.vue',
  about:
    'A notice in a status tone: error, warn, info, ok. Errors and warnings are announced.',
  states: [
    {
      id: 'info',
      kind: 'default',
      label: 'Info',
      render: () =>
        h(Alert, { tone: 'info' }, () => 'The bank statement was imported.'),
    },
    {
      id: 'ok',
      kind: 'other',
      label: 'OK',
      render: () => h(Alert, { tone: 'ok' }, () => 'Posted 3 of 3.'),
    },
    {
      id: 'warn',
      kind: 'other',
      label: 'Warning',
      render: () =>
        h(Alert, { tone: 'warn' }, () => 'This draft changed after approval.'),
    },
    {
      id: 'error',
      kind: 'error',
      label: 'Error',
      render: () =>
        h(Alert, { tone: 'error' }, () => 'The server refused the decision.'),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'Long text',
      render: () => h(Alert, { tone: 'warn' }, () => LONG),
    },
  ],
  notApplicable: {
    focus: 'not a control: announced (alert or status), never in the Tab order',
    disabled: 'not a control',
    loading: 'no loading form: a Skeleton or a busy Button shows loading',
  },
});
