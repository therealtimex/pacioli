import { h } from 'vue';
import CardClearingCard from '../../src/components/CardClearingCard.vue';
import type {
  CardClearingOn,
  CardClearingView,
  CardMethod,
} from '../../src/lib/cardClearing';
import { as, savedLine, SIGNED_IN, steps } from '../as';
import { answered, refused, views, WAITING } from '../sampleApi';
import type { Answers } from '../sampleApi';
import { defineEntry } from '../types';

/** Where each card method stands, as GET /api/view/card-clearing says. */
const ON: CardMethod = {
  name: 'Card',
  account: 'Card Clearing',
  onClearing: true,
  clearingAccount: 'Card Clearing',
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
};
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
const REASON: [string, string] = [
  '[data-test=card-clearing-reason]',
  'Card takings settle two days later (sample)',
];
const SAVE: (string | [string, string])[] = [
  REASON,
  '[data-test=card-clearing-save]',
];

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
      lang?: 'vi';
      after?: CardMethod[];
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
            savedLine((onSaved) => h(CardClearingCard, { onSaved }))
          )
      )
    );
  };

export default defineEntry({
  id: 'card-clearing-card',
  title: 'Card clearing in Settings',
  group: 'Setup',
  source: 'CardClearingCard.vue',
  about:
    'The owner turns card clearing on, for “Card” or a named card method: card takings then wait on a clearing account until the payout reaches the bank, and fees post to their own account. The card lists each method and where it posts; turning one on needs a reason, and the answer says what was made or reused. It is on only: turning it off is refused by the server, so it isn’t offered. Here the list and the switch are answered from sample data.',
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
      label: 'Keyboard focus on the method’s name',
      focus: '[data-test=card-clearing-method-name]',
      render: card([CARD_NEVER]),
    },
    {
      id: 'reason',
      kind: 'other',
      label: 'Turn on with no reason: the reason is asked for',
      render: card(
        [CARD_NEVER],
        {},
        { act: ['[data-test=card-clearing-save]'] }
      ),
    },
    {
      id: 'saved',
      kind: 'other',
      label: 'Turned on: what was made, what was reused, and the list again',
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
      kind: 'disabled',
      label: 'Turning it on: the form is off while it waits',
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
      // G3 S10e finding: a method line with one unbroken word (LONG_WORD)
      // pushes the page sideways at 390 (the list item doesn't wrap
      // anywhere); raised, not fixed here, so this state's long names wrap
      // between their words.
      label: 'Long method and account names that wrap between their words',
      render: card([
        ON,
        {
          ...NEVER,
          name: 'Card (Processor A, the second terminal at the roastery counter)',
          account: 'Operating checking at the community credit union (sample)',
        },
      ]),
    },
    {
      id: 'vi',
      kind: 'other',
      label: 'In Vietnamese, the four methods',
      alone: true,
      render: card([ON, NEVER, NO_ACCOUNT, MOVED], {}, { lang: 'vi' }),
    },
  ],
});
