import { h } from 'vue';
import KeysShownNotice from '../../src/components/KeysShownNotice.vue';
import type { CompaniesView } from '../../src/lib/companies';
import { as, SIGNED_IN } from '../as';
import { LONG_WORD } from '../demo';
import { defineEntry } from '../types';

type Listed = CompaniesView['companies'][number];
const shown =
  (name: string, times: string[], lang?: 'vi' | 'pl') => () =>
    as({ ...SIGNED_IN.owner, lang }, () =>
      h(KeysShownNotice, {
        view: {
          companies: [{ id: 'main', name } as Listed],
          keyRelease: {
            openUntil: null,
            shownThroughWebServer: times.map((at) => ({ at, company: 'main' })),
          },
        },
      })
    );
const ONE = ['2026-12-30T08:05:00.000Z'];
const NAME = 'Sample Trading Co';

export default defineEntry({
  id: 'keys-shown-notice',
  title: 'A company’s keys were shown at a web address',
  group: 'Setup',
  source: 'KeysShownNotice.vue',
  about:
    'On the owner’s Home for 30 days after a company’s keys were shown at a web address with a one-time permission, as on Companies. “Dismiss” hides it in this browser, until keys are shown that way again.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Shown once',
      render: shown(NAME, ONE),
    },
    {
      id: 'twice',
      kind: 'other',
      label: 'Shown twice, the newest first',
      render: shown(NAME, ['2026-12-31T09:10:00.000Z', ...ONE]),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long word in the company’s name',
      render: shown(LONG_WORD, ONE),
    },
    {
      id: 'vietnamese',
      kind: 'other',
      label: 'In Vietnamese',
      render: shown(NAME, ONE, 'vi'),
    },
    {
      id: 'polish',
      kind: 'other',
      label: 'In Polish',
      render: shown(NAME, ONE, 'pl'),
    },
  ],
  notApplicable: {
    focus: 'Its one button is the shared one.',
    disabled: 'Its button always works.',
    loading: 'Until the list is there it shows nothing: the page doesn’t wait.',
    error: 'Where the read fails it shows nothing; Companies says it.',
  },
});
