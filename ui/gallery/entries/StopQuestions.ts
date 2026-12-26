import { h } from 'vue';
import StopQuestions from '../../src/components/StopQuestions.vue';
import { as, SIGNED_IN, steps } from '../as';
import type { Lang } from '../../src/lib/money';
import { answered, refused, WAITING } from '../sampleApi';
import type { Answers } from '../sampleApi';
import { defineEntry } from '../types';

const STOP = '[data-test=stop-questions-do]';
const at =
  (answers: Answers = {}, presses: string[] = [], lang?: Lang) =>
  () =>
    as({ ...SIGNED_IN.owner, lang }, () =>
      answered(
        {
          askingSwitch: { stopped: null, unsettled: 0, answers: 0 },
          ...answers,
        },
        () => steps(presses, () => h(StopQuestions, { open: true }))
      )
    );
const DONE: Answers = { stopAsking: { changed: true } };

export default defineEntry({
  id: 'stop-questions',
  title: 'Account menu: stop new questions',
  group: 'Shell',
  source: 'StopQuestions.vue',
  about:
    'In the owner’s menu while their agent may ask people: it stops at once. Questions are turned on again only on their own page.',
  states: [
    { id: 'default', kind: 'default', label: 'Questions are on', render: at() },
    { id: 'done', kind: 'other', label: 'Stopped', render: at(DONE, [STOP]) },
    {
      id: 'may-still-go',
      kind: 'other',
      label: 'Stopped, with a message handed out just before',
      render: at(
        { ...DONE, askingSwitch: { stopped: null, unsettled: 1, answers: 0 } },
        [STOP]
      ),
    },
    {
      id: 'loading',
      kind: 'loading',
      label: 'It is being stopped',
      render: at({ stopAsking: WAITING }, [STOP]),
    },
    {
      id: 'error',
      kind: 'error',
      label: 'It couldn’t be stopped',
      render: at({ stopAsking: refused(0, 'NETWORK', 'offline') }, [STOP]),
    },
    {
      id: 'vi',
      kind: 'long',
      label: 'Stopped, in Vietnamese',
      alone: true,
      render: at(DONE, [STOP], 'vi'),
    },
  ],
  notApplicable: {
    focus: 'Its button is a Button, shown there.',
    disabled: 'With questions off there is nothing to stop, and it isn’t here.',
  },
});
