import { h } from 'vue';
import FctTermsForm from '../../src/components/FctTermsForm.vue';
import { NO_TERMS } from '../../src/lib/fctTerms';
import type { FctNow } from '../../src/lib/fctTerms';
import { as, SIGNED_IN, steps } from '../as';
import { LONG_WORD } from '../demo';
import { answered, refused, WAITING } from '../sampleApi';
import type { Answers } from '../sampleApi';
import { defineEntry } from '../types';

// Synthetic suppliers (sample data, shared rule 9).
const MARKED: FctNow = {
  party: 'Alpha Consulting (sample)',
  terms: {
    foreignContractor: true,
    vatGroup: 'services',
    citLine: 'securitiesReinsurance',
    securitiesKind: null,
    priceIncludesTax: true,
    treatyCitReliefPercent: 0,
    borneTaxAccount: null,
  },
  returnMonths: ['2026-08', '2026-09', '2026-10'],
};
const UNMARKED: FctNow = {
  party: 'Beta Services (sample)',
  terms: NO_TERMS,
  returnMonths: ['2026-08'],
};
const MANY: FctNow = {
  ...MARKED,
  returnMonths: ['2026-07', '2026-09', '2026-11', '2027-01', '2027-03'],
};
const LONG: FctNow = {
  ...MARKED,
  party: `Contractor ${LONG_WORD} and Partners (sample)`,
};
const VAT = [
  ['goods', 1],
  ['services', 5],
  ['productionTransportConstructionWithMaterials', 3],
  ['other', 2],
  ['notSubject', 0],
] as const;
const CIT = [
  ['services', 5],
  ['hotelRestaurantCasinoManagement', 10],
  ['servicesWithGoodsUnsplit', 2],
  ['goods', 1],
  ['royalties', 10],
  ['aircraftShipLease', 2],
  ['machineryLease', 5],
  ['interest', 5],
  ['securitiesReinsurance', 0.1],
  ['derivatives', 2],
  ['capitalTransfer', 2],
  ['constructionTransportOther', 2],
  ['notSubject', 0],
] as const;
const rates = (r: readonly (readonly [string, number])[]) =>
  r.map(([key, percent]) => ({ key, percent }));

const ANSWER = {
  settings: { requireSecondApprover: false },
  changed: true,
  actionId: 'APA-0411',
  foreignContractorTermsRequest: {
    party: MARKED.party,
    changed: true,
    actionId: 'APA-0411',
    after: MARKED.terms,
  },
};
const PARTIES = {
  settings: { requireSecondApprover: false },
  parties: { names: ['Beta Services (sample)'], truncated: false },
};
const SAVE = ['[data-test=fct-vat-goods]', '[data-test=fct-save]'];

const form =
  (
    a: Answers,
    o: {
      now?: FctNow;
      typed?: boolean;
      act?: (string | [string, string])[];
      lang?: 'vi' | 'pl';
    } = {}
  ) =>
  () =>
    as({ ...SIGNED_IN.vnOwner, lang: o.lang }, () =>
      answered({ partyNames: PARTIES, ...a }, () =>
        steps(o.act ?? [], () =>
          h(FctTermsForm, {
            now: o.now ?? MARKED,
            typed: o.typed,
            idBase: 'gallery-fct',
            vatRates: rates(VAT),
            citRates: rates(CIT),
            accounts: ['64227 - Other cash expenses (sample)'],
            known: (party: string) => ({ ...UNMARKED, party }),
            names: [UNMARKED.party],
          })
        )
      )
    );
const saves = { setApprovalSettings: ANSWER };

export default defineEntry({
  id: 'fct-terms-form',
  title: 'Foreign contractor tax: the owner sets the terms',
  group: 'Setup',
  source: 'FctTermsForm.vue',
  about:
    'On the Foreign contractor tax page (issue 111), under the contractor (Change), beside another supplier (Mark), or after the lists (the name typed). Whether tax is withheld, the VAT and CIT rates with the percent first, the contract price and the treaty relief. Just above Save: every month whose return will change. With No, the terms hide (they’re kept). The owner’s only. Here the saves are answered from sample data.',
  notApplicable: {
    disabled:
      'Nothing is off by itself: Save and Cancel are off only while saving (the loading state).',
  },
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Change a contractor: the chosen CIT kind in full',
      render: form(saves),
    },
    {
      id: 'months',
      kind: 'other',
      label: 'A term changed: the months whose returns change',
      render: form(saves, { act: ['[data-test=fct-vat-goods]'] }),
    },
    {
      id: 'months-many',
      kind: 'other',
      label: 'More than three groups of months: the rest on request',
      render: form(saves, { now: MANY, act: ['[data-test=fct-vat-goods]'] }),
    },
    {
      id: 'mark',
      kind: 'other',
      label: 'Mark a supplier: nothing decided yet',
      render: form(saves, { now: UNMARKED }),
    },
    {
      id: 'typed',
      kind: 'other',
      label: '“Mark another supplier”: the name typed, with suggestions',
      render: form(saves, {
        now: { ...UNMARKED, party: '', returnMonths: [] },
        typed: true,
      }),
    },
    {
      id: 'no',
      kind: 'other',
      label: 'No: the terms hidden (kept), and the months named',
      render: form(saves, { act: ['[data-test=fct-withhold-no]'] }),
    },
    {
      id: 'reinsurance',
      kind: 'other',
      label:
        'The CIT kind that takes in reinsurance: whether it is, and the form it goes on',
      render: form(saves, { act: ['[data-test=fct-kind-reinsurance]'] }),
    },
    {
      id: 'excludes',
      kind: 'other',
      label: 'A price without the taxes: the account to bear them',
      render: form(saves, { act: ['[data-test=fct-price-excludes]'] }),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Keyboard focus on the CIT rate',
      focus: '[data-test=fct-cit]',
      render: form(saves),
    },
    {
      id: 'relief-refused',
      kind: 'other',
      label: 'A relief over 100: said at the field',
      render: form(saves, {
        act: [['[data-test=fct-relief]', '101'], '[data-test=fct-save]'],
      }),
    },
    {
      id: 'loading',
      kind: 'loading',
      label: 'Saving',
      render: form({ setApprovalSettings: WAITING }, { act: SAVE }),
    },
    {
      id: 'error',
      kind: 'error',
      label: 'The server couldn’t be reached',
      render: form(
        { setApprovalSettings: refused(0, 'NETWORK', 'offline') },
        { act: SAVE }
      ),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long supplier name',
      render: form(saves, { now: LONG }),
    },
    {
      id: 'vi',
      kind: 'other',
      label: 'In Vietnamese, a term changed',
      render: form(saves, { lang: 'vi', act: ['[data-test=fct-vat-goods]'] }),
    },
    {
      id: 'pl',
      kind: 'other',
      label: 'In Polish, a term changed',
      render: form(saves, { lang: 'pl', act: ['[data-test=fct-vat-goods]'] }),
    },
  ],
});
