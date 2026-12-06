import { defineComponent, h, ref } from 'vue';
import Alert from '../../../src/components/ui/Alert.vue';
import Button from '../../../src/components/ui/Button.vue';
import Dialog from '../../../src/components/ui/Dialog.vue';
import { LONG, PARTIES } from '../../demo';
import { defineEntry } from '../../types';

/**
 * A dialog open from the start, with the button that opens it again: the
 * parent owns `open`, as on a page.
 */
function demo(p: {
  title: string;
  body: () => ReturnType<typeof h>[] | string;
  /** The description slot (under the title), when given. */
  description?: string;
  dismissal?: 'quick' | 'explicit';
  role?: 'dialog' | 'alertdialog';
  wide?: boolean;
}) {
  return defineComponent({
    setup() {
      const open = ref(true);
      return () => [
        h(
          Button,
          { variant: 'outline', onClick: () => (open.value = true) },
          () => 'Open the dialog'
        ),
        h(
          Dialog,
          {
            open: open.value,
            dismissal: p.dismissal,
            role: p.role,
            wide: p.wide,
            id: 'g-dialog',
            onClose: () => (open.value = false),
          },
          {
            title: () => p.title,
            ...(p.description
              ? { description: () => p.description as string }
              : {}),
            default: p.body,
            footer: () => [
              h(
                Button,
                { variant: 'outline', onClick: () => (open.value = false) },
                () => 'Cancel'
              ),
              h(Button, { onClick: () => (open.value = false) }, () => 'Send'),
            ],
          }
        ),
      ];
    },
  });
}

const QUICK = demo({
  title: 'Approve APR-0007?',
  body: () =>
    `JV-1007, requested by ${PARTIES.agent}. It posts once the agent submits it.`,
});
const EXPLICIT = demo({
  title: 'Send this decision?',
  dismissal: 'explicit',
  role: 'alertdialog',
  body: () => 'Esc and a click outside don’t answer it: only its buttons do.',
});
const WIDE = demo({
  title: 'The stored content',
  wide: true,
  body: () => 'Room for a document as it was signed.',
});
const ERROR = demo({
  title: 'Approve APR-0007?',
  body: () => [
    h(
      Alert,
      { tone: 'error' },
      () => 'The server refused the decision: the draft changed.'
    ),
  ],
});
// verifier-2 r84 note 1 (lead r117): the description too, so its
// overflow-wrap is drawn and checked at 390.
const LONG_DEMO = demo({ title: LONG, description: LONG, body: () => LONG });

export default defineEntry({
  id: 'dialog',
  title: 'Dialog',
  group: 'Base components',
  source: 'ui/Dialog.vue',
  about:
    'A modal: focus moves in, Tab stays inside, the page behind is inert, closing gives focus back. Quick (Esc, a click outside) or explicit (its buttons only).',
  states: [
    {
      id: 'quick',
      kind: 'default',
      label: 'Quick dismissal',
      alone: true,
      focus: '[role=dialog]',
      render: () => h(QUICK),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Focus on opening (the box, so its title is read first)',
      alone: true,
      focus: '[role=dialog]',
      render: () => h(QUICK),
    },
    {
      id: 'explicit',
      kind: 'other',
      label: 'Explicit (an alertdialog: the decide confirmation)',
      alone: true,
      focus: '[role=alertdialog]',
      render: () => h(EXPLICIT),
    },
    {
      id: 'wide',
      kind: 'other',
      label: 'Wide',
      alone: true,
      focus: '[role=dialog]',
      render: () => h(WIDE),
    },
    {
      id: 'error',
      kind: 'error',
      label: 'With an error inside',
      alone: true,
      focus: '[role=dialog]',
      render: () => h(ERROR),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'Long text',
      alone: true,
      focus: '[role=dialog]',
      render: () => h(LONG_DEMO),
    },
  ],
  notApplicable: {
    disabled: 'not a control: its buttons are (Button)',
    loading: 'its send button shows loading (Button)',
  },
});
