import { h } from 'vue';
import CitRateSources from '../../src/components/CitRateSources.vue';
import { CIT_VND_SOURCE } from '../sample/citVnd';
import { defineEntry } from '../types';
const render = () => h(CitRateSources, { source: CIT_VND_SOURCE });
export default defineEntry({
  id: 'cit-rate-sources',
  title: 'CitRateSources',
  group: 'Statements',
  source: 'CitRateSources.vue',
  about:
    'Document-based VND CIT preview with the books-currency check kept separate.',
  states: [
    { id: 'default', kind: 'default', label: 'USD books', render },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Keyboard focus',
      focus: 'button',
      render,
    },
    {
      id: 'long',
      kind: 'long',
      label: 'Source details and linked documents',
      render,
    },
  ],
  notApplicable: {
    disabled: 'Read-only figures.',
    loading: 'The page loads the preview.',
    error: 'The page handles refusal before showing figures.',
  },
});
