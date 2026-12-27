import { h } from 'vue';
import PassphraseOnce from '../../src/components/PassphraseOnce.vue';
import { as, SIGNED_IN } from '../as';
import { LONG_WORD } from '../demo';
import { PASSPHRASE } from '../sample/users';
import { defineEntry } from '../types';

const dialog =
  (more: { name?: string; hostname?: string } = {}, lang?: 'vi' | 'pl') =>
  () =>
    as({ ...SIGNED_IN.owner, lang }, () =>
      h(PassphraseOnce, {
        made: { ...PASSPHRASE, name: more.name ?? PASSPHRASE.name },
        hostname: more.hostname,
      })
    );

export default defineEntry({
  id: 'passphrase-once',
  title: 'A temporary passphrase, once',
  group: 'Setup',
  source: 'PassphraseOnce.vue',
  about:
    'Issue 414: read out in person or by phone, so large and in five blocks. Nothing copies it. The way back when it is lost is said before it closes.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Just made',
      render: dialog(),
      alone: true,
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'The way out',
      render: dialog(),
      focus: '[data-test=passphrase-close]',
      alone: true,
    },
    {
      id: 'cloud',
      kind: 'other',
      label: 'At a RealTimeX cloud address',
      render: dialog({ hostname: 'sample.cloud.realtimex.ai' }),
      alone: true,
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long name',
      render: dialog({ name: `Mai ${LONG_WORD}` }),
      alone: true,
    },
    {
      id: 'vi',
      kind: 'other',
      label: 'In Vietnamese',
      render: dialog({}, 'vi'),
      alone: true,
    },
    {
      id: 'pl',
      kind: 'other',
      label: 'In Polish',
      render: dialog({}, 'pl'),
      alone: true,
    },
  ],
  notApplicable: {
    disabled: 'The one button can always be pressed.',
    loading: 'It opens once the passphrase is there.',
    error: 'The form or the row it comes from says it.',
  },
});
