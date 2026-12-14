import { h } from 'vue';
import CardClearingRow from '../../src/components/CardClearingRow.vue';
import SettingsGroup from '../../src/components/ui/SettingsGroup.vue';
import type {
  CardClearingOn,
  CardClearingView,
  CardMethod,
} from '../../src/lib/cardClearing';
import { as, SIGNED_IN, steps } from '../as';
import { LONG_WORD } from '../demo';
import { answered, refused, views, WAITING } from '../sampleApi';
import type { Answers } from '../sampleApi';
import { defineEntry } from '../types';

/** Where each card method stands, as GET /api/view/card-clearing says. */
const ON: CardMethod = {
  name: 'Card',
  account: 'Card Clearing',
  onClearing: true,
  clearingAccount: 'Card Clearing',
  // task set3 P3b (Product/UX P3a): where its fees post, in the value.
  feeAccount: 'Merchant Fees',
  posted: true,
  note: null,
};
const NEVER: CardMethod = {
  name: 'Card (Processor A)',
  account: 'Checking',
  onClearing: false,
  clearingAccount: null,
  note: 'Posts straight to the bank; card clearing was never turned on for it.',
};
const NO_ACCOUNT: CardMethod = {
  name: 'Card (Processor C)',
  account: null,
  onClearing: false,
  clearingAccount: null,
  note: 'Posts to no account.',
};
const MOVED: CardMethod = {
  name: 'Card (Processor B)',
  account: 'Checking',
  onClearing: false,
  clearingAccount: 'Card Clearing (Card (Processor B))',
  note: 'Moved off its clearing account.',
};
/** The built-in Card, posting straight to the bank. */
const CARD_NEVER: CardMethod = {
  ...NEVER,
  name: 'Card',
  posted: true,
};
/** The same, with no takings posted yet: no word on earlier takings. */
const CARD_FRESH: CardMethod = { ...CARD_NEVER, posted: false };
const view = (methods: CardMethod[]): CardClearingView => ({
  methods,
  method: null,
  clearing: null,
});
const DONE: CardClearingOn = {
  on: true,
  method: {
    name: 'Card',
    account: 'Card Clearing',
    created: false,
    onClearing: true,
  },
  clearingAccount: {
    name: 'Card Clearing',
    accountNumber: null,
    created: true,
  },
  feeAccount: {
    name: 'Merchant Fees',
    accountNumber: null,
    created: false,
  },
};
const SWITCH = { cardClearing: DONE, till: null, auditRecord: 'AUD-0074' };
const OPEN = '#card-clearing-change';
const REASON: [string, string] = [
  '#card-clearing-reason',
  'Card takings settle two days later (sample)',
];
const SAVE_BUTTON = '[data-row=card-clearing] [data-test=setting-save]';
const SAVE: (string | [string, string])[] = [OPEN, REASON, SAVE_BUTTON];

/**
 * The card's list, then the switch. `a` replaces either answer. Once the
 * switch is answered, the list it reads again is `o.after` (as the server
 * would answer it then), else the same.
 */
const card =
  (
    methods: CardMethod[] | 'waiting' | 'offline',
    a: Answers = {},
    o: {
      act?: (string | [string, string])[];
      lang?: 'vi' | 'pl';
      after?: CardMethod[];
      owner?: boolean;
    } = {}
  ) =>
  () => {
    let switched = false;
    const list = () =>
      view(switched && o.after ? o.after : (methods as CardMethod[]));
    return as({ ...SIGNED_IN.owner, lang: o.lang }, () =>
      answered(
        {
          view:
            methods === 'waiting'
              ? WAITING
              : methods === 'offline'
              ? refused(0, 'NETWORK', 'offline')
              : (token: string, route: string) =>
                  views({ 'card-clearing': list() })(token, route),
          setCardClearing: () => {
            switched = true;
            return SWITCH;
          },
          ...a,
        },
        () =>
          steps(o.act ?? [], () =>
            h(
              SettingsGroup,
              { idBase: 'gallery-selling', title: 'Selling' },
              () =>
                h(CardClearingRow, {
                  owner: o.owner ?? true,
                  reload: () => Promise.resolve(true),
                })
            )
          )
      )
    );
  };

export default defineEntry({
  id: 'card-clearing-row',
  title: 'Settings: card clearing',
  group: 'Setup',
  source: 'CardClearingRow.vue',
  about:
    'A change row of Settings’ Selling group (issue 142; it was the card clearing card). The owner turns card clearing on, for “Card” or a named card method: card takings then wait on a clearing account until the payout reaches the bank, and fees post to their own account. The row’s value lists each method and where it posts; Change opens the method’s name, and Save needs the row’s reason; saved, one sentence says it is on, and the value says where each method’s takings wait and its fees post. Before Save, when the method has takings posted, a note says they stay where they posted. Card already on clearing is said in the row and nothing is sent. It is on only: turning it off is refused by the server, so it isn’t offered. Here the list and the switch are answered from sample data.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Card is on clearing',
      render: card([ON]),
    },
    {
      id: 'several',
      kind: 'other',
      label: 'Four methods: on, never on, no account, moved off',
      render: card([ON, NEVER, NO_ACCOUNT, MOVED]),
    },
    {
      id: 'none',
      kind: 'other',
      label: 'No card method yet',
      render: card([]),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Change, focused',
      focus: OPEN,
      render: card([CARD_NEVER]),
    },
    {
      id: 'open',
      kind: 'other',
      label:
        'Open: what it does, the method’s name; Card has takings posted, so before Save: they stay where they posted',
      render: card([CARD_NEVER], {}, { act: [OPEN] }),
    },
    {
      id: 'open-fresh',
      kind: 'other',
      label:
        'Open: Card has no takings posted yet, so nothing on earlier takings',
      render: card([CARD_FRESH], {}, { act: [OPEN] }),
    },
    {
      id: 'already-on',
      kind: 'other',
      label: 'Open, Card already on clearing: said before Save',
      render: card([ON], {}, { act: [OPEN] }),
    },
    {
      id: 'already-on-save',
      kind: 'other',
      label:
        'Card already on clearing, Save: said in the row, nothing sent (Product/UX P3a S4)',
      render: card([ON], {}, { act: SAVE }),
    },
    {
      id: 'reason',
      kind: 'other',
      label: 'Turn on with no reason: the reason is asked for',
      render: card([CARD_NEVER], {}, { act: [OPEN, SAVE_BUTTON] }),
    },
    {
      id: 'saved',
      kind: 'other',
      label:
        'Turned on: one sentence; the value says where takings wait and fees post',
      render: card([CARD_NEVER], {}, { act: SAVE, after: [ON] }),
    },
    {
      id: 'refused',
      kind: 'other',
      label: 'Refused: a till session is open (in the session’s words)',
      render: card(
        [CARD_NEVER],
        {
          setCardClearing: refused(409, 'CONFLICT', 'A till session is open.', {
            reason: 'TILL_SESSION_OPEN',
            session: 'POS-0007',
          }),
        },
        { act: SAVE }
      ),
    },
    {
      id: 'loading',
      kind: 'loading',
      label: 'The methods still loading',
      render: card('waiting'),
    },
    {
      id: 'saving',
      kind: 'other',
      label: 'Turning it on: Save waits',
      render: card([CARD_NEVER], { setCardClearing: WAITING }, { act: SAVE }),
    },
    {
      id: 'error',
      kind: 'error',
      label: 'The list couldn’t be read: the server couldn’t be reached',
      render: card('offline'),
    },
    {
      id: 'error-save',
      kind: 'other',
      label: 'Turning it on: the server couldn’t be reached',
      render: card(
        [CARD_NEVER],
        { setCardClearing: refused(0, 'NETWORK', 'offline') },
        { act: SAVE }
      ),
    },
    {
      id: 'long',
      kind: 'long',
      // G3 S10e item 1 (task set3 P3): an unbroken word wraps in the row.
      label: 'Long method and account names, one unbroken word',
      render: card([
        ON,
        {
          ...NEVER,
          name: `Card (${LONG_WORD})`,
          account: `Operating checking ${LONG_WORD} (sample)`,
        },
      ]),
    },
    {
      id: 'reader',
      kind: 'other',
      label: 'Not the owner: read only',
      render: card([ON], {}, { owner: false }),
    },
    {
      id: 'vi',
      kind: 'other',
      label: 'In Vietnamese, the four methods',
      alone: true,
      render: card([ON, NEVER, NO_ACCOUNT, MOVED], {}, { lang: 'vi' }),
    },
  ],
  notApplicable: {
    disabled:
      'Only the owner gets Change; anyone else reads the row (the reader state). While saving, Save waits.',
  },
});
