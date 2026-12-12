import { h } from 'vue';
import HomePage from '../../screens/HomePage.vue';
import { SIGNED_IN } from '../../as';
import type { SampleSession } from '../../as';
import { COMPANY, VN_COMPANY } from '../../sample/company';
import { LONG_COMPANY } from '../../sample/decided';
import { NEW_COMPANY } from '../../sample/home';
import { inShell } from '../../screenShell';
import { defineEntry } from '../../types';

type HomeState = 'needs' | 'clear' | 'first' | 'loading' | 'error' | 'long';

/** The Screen in the real shell, on /: the menu marks Home. */
const screen = (state: HomeState, who: SampleSession, companyName: string) =>
  inShell({ who: { ...who, companyName }, route: '/' }, () =>
    h(HomePage, { state, companyName })
  );

const vn = (more: Partial<SampleSession> = {}) => ({
  ...SIGNED_IN.vnOwner,
  ...more,
});

export default defineEntry({
  id: 'screen-home-page',
  title: 'Home',
  group: 'Screens',
  source: 'screens/HomePage.vue',
  about:
    'Home as D2 puts it (G3 S8), from the real parts: PageHeader; Needs you (NeedsYou: up to four NeedsYouCards, most urgent first, or one line when nothing waits); where the books are (StatusBand); then the year so far: the figures and net profit by month (ChartSvg, a loss in red), its figures behind “Show the figures”. The next filing (a card and a band item) is sample data: Pacioli has no due-date source yet, so the real page shows it only once one exists. Screen text is sample English; the components’ own words follow the language.',
  states: [
    {
      id: 'needs',
      kind: 'default',
      label:
        'The Vietnamese sample: four things wait, November still open, four months with a loss',
      render: () => screen('needs', vn(), VN_COMPANY.companyName),
    },
    {
      id: 'clear',
      kind: 'other',
      label: 'The US sample (USD): nothing needs you, all up to date',
      render: () =>
        screen(
          'clear',
          { ...SIGNED_IN.owner, waiting: 0 },
          COMPANY.companyName
        ),
    },
    {
      id: 'first',
      kind: 'other',
      label: 'A company made today: connect your agent; nothing recorded yet',
      render: () =>
        screen('first', { ...SIGNED_IN.owner, waiting: 0 }, NEW_COMPANY.name),
    },
    {
      id: 'loading',
      kind: 'loading',
      label: 'Loading: each part holds its place',
      render: () =>
        screen('loading', vn({ waiting: null }), VN_COMPANY.companyName),
    },
    {
      id: 'error',
      kind: 'error',
      label:
        'What waits didn’t load (the rest did): it says so, with Try again',
      render: () =>
        screen('error', vn({ waiting: null }), VN_COMPANY.companyName),
    },
    {
      id: 'vi',
      kind: 'other',
      label:
        'In Vietnamese: the components’ words and the chart (the Screen’s sample text stays English)',
      render: () => screen('needs', vn({ lang: 'vi' }), VN_COMPANY.companyName),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'Long names: the company and a supplier',
      render: () => screen('long', vn(), LONG_COMPANY),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Keyboard focus on the first card’s action',
      focus: '[data-test=needs-you-action]',
      render: () => screen('needs', vn(), VN_COMPANY.companyName),
    },
  ],
  notApplicable: {
    disabled:
      'Home has nothing to turn off: a viewer has no Home (Approvals opens instead)',
  },
});
