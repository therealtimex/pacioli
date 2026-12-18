import { h } from 'vue';
import RelatedPartyForm from '../../src/components/RelatedPartyForm.vue';
import { NOT_RELATED } from '../../src/lib/relatedParties';
import type { RelatedTerms } from '../../src/lib/relatedParties';
import { as, SIGNED_IN, steps } from '../as';
import { LONG_WORD } from '../demo';
import { answered, refused, WAITING } from '../sampleApi';
import type { Answers } from '../sampleApi';
import { defineEntry } from '../types';

// Synthetic parties (sample data, shared rule 9).
const PARENT = 'Gamma Holdings (sample)';
const LENDER: RelatedTerms = {
  relationship: 'd',
  since: '2025-03-01',
  until: null,
};
const YEARS = ['2025', '2026'].map((year) => ({
  year,
  from: `${year}-01-01`,
  to: `${year}-12-31`,
  related: [] as string[],
}));
const RELATED_YEARS = YEARS.map((y) => ({ ...y, related: [PARENT] }));
const LETTERS = ['a', 'b', 'c', 'd', 'dd', 'e', 'g', 'h', 'i', 'k', 'l', 'm'];
const ANSWER = {
  settings: { requireSecondApprover: false },
  changed: true,
  actionId: 'APA-0412',
  relatedPartyRequest: {
    party: PARENT,
    added: false,
    changed: true,
    actionId: 'APA-0412',
    after: LENDER,
  },
};
const NO_PARTY = refused(404, 'NOT_FOUND', 'No such party.', {
  field: 'relatedParty.party',
});
const PARTIES = {
  settings: { requireSecondApprover: false },
  parties: { names: [PARENT], truncated: false },
};
const CHOOSE_A = '[data-test=related-rel-a]';
const SAVE = '[data-test=related-save]';

const form =
  (
    a: Answers,
    o: {
      party?: string;
      now?: RelatedTerms;
      act?: (string | [string, string])[];
      lang?: 'vi' | 'pl';
    } = {}
  ) =>
  () =>
    as({ ...SIGNED_IN.vnOwner, lang: o.lang }, () =>
      answered({ partyNames: PARTIES, ...a }, () =>
        steps(o.act ?? [], () =>
          h(RelatedPartyForm, {
            party: o.party ?? PARENT,
            now: o.now ?? LENDER,
            idBase: 'gallery-related',
            relationships: LETTERS,
            citYears: (o.now ?? LENDER).relationship ? RELATED_YEARS : YEARS,
            known: () => NOT_RELATED,
          })
        )
      )
    );
const saves = { setApprovalSettings: ANSWER };
const fresh = { party: '', now: NOT_RELATED };

export default defineEntry({
  id: 'related-party-form',
  title: 'Related parties: the owner marks one',
  group: 'Setup',
  source: 'RelatedPartyForm.vue',
  about:
    'On the Related parties page (issue 111), under the party (Change) or after the list (the name typed). The 12 relationships of Decree 255/2026 under four headings; on Change the list is closed behind “Change these”. Above Save: the years whose CIT return starts or stops showing the interest cap. “Remove this mark” is for a party marked by mistake, and asks again. The owner’s only. Here the saves are answered from sample data.',
  notApplicable: {
    disabled:
      'Nothing is off by itself: the buttons are off only while saving (the loading state).',
  },
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Change a related party: the relationship in full',
      render: form(saves),
    },
    {
      id: 'another',
      kind: 'other',
      label: '“Change these”: the 12, with the help on (d)',
      render: form(saves, { act: ['[data-test=related-another]'] }),
    },
    {
      id: 'several',
      kind: 'other',
      label: 'Several apply: each in full',
      render: form(saves, { now: { ...LENDER, also: ['a', 'k'] } }),
    },
    {
      id: 'mark',
      kind: 'other',
      label: 'Mark a related party: nothing chosen yet',
      render: form(saves, fresh),
    },
    {
      id: 'years',
      kind: 'other',
      label: 'A relationship chosen: the years whose return shows the cap',
      render: form(saves, {
        ...fresh,
        act: [['[data-test=related-party]', PARENT], CHOOSE_A],
      }),
    },
    {
      id: 'ended',
      kind: 'other',
      label: 'It ended in 2025: the year whose return drops the cap',
      render: form(saves, {
        act: [['[data-test=related-until]', '2025-06-30']],
      }),
    },
    {
      id: 'older',
      kind: 'other',
      label: 'An older “(đ) or (e)”: nothing chosen for the owner',
      render: form(saves, { now: { ...LENDER, relationship: 'de' } }),
    },
    {
      id: 'remove',
      kind: 'other',
      label: 'Remove this mark: asked again, with the years',
      render: form(saves, { act: ['[data-test=related-remove]'] }),
    },
    {
      id: 'add',
      kind: 'other',
      label: 'Nobody has the name: add it at the field',
      render: form(
        { setApprovalSettings: NO_PARTY },
        {
          ...fresh,
          act: [['[data-test=related-party]', PARENT], CHOOSE_A, SAVE],
        }
      ),
    },
    {
      id: 'no-choice',
      kind: 'other',
      label: 'Saved without a relationship: said at the choices',
      render: form(saves, {
        ...fresh,
        act: [['[data-test=related-party]', PARENT], SAVE],
      }),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Keyboard focus on “Change these”',
      focus: '[data-test=related-another]',
      render: form(saves),
    },
    {
      id: 'loading',
      kind: 'loading',
      label: 'Saving',
      render: form(
        { setApprovalSettings: WAITING },
        { act: [['[data-test=related-until]', '2025-06-30'], SAVE] }
      ),
    },
    {
      id: 'error',
      kind: 'error',
      label: 'The server couldn’t be reached',
      render: form(
        { setApprovalSettings: refused(0, 'NETWORK', 'offline') },
        { act: [['[data-test=related-until]', '2025-06-30'], SAVE] }
      ),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long party name',
      render: form(saves, {
        party: `Holding ${LONG_WORD} and Partners (sample)`,
      }),
    },
    {
      id: 'vi',
      kind: 'other',
      label: 'In Vietnamese, changing them',
      render: form(saves, {
        lang: 'vi',
        act: ['[data-test=related-another]'],
      }),
    },
    {
      id: 'pl',
      kind: 'other',
      label: 'In Polish, changing them',
      render: form(saves, {
        lang: 'pl',
        act: ['[data-test=related-another]'],
      }),
    },
  ],
});
