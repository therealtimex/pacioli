import { h } from 'vue';
import PointsBackCard from '../../src/components/PointsBackCard.vue';
import { LONG_WORD } from '../demo';
import { defineEntry } from '../types';

const BACK = {
  sale: 'SINV-1002',
  program: 'Club',
  points: 5,
  value: '5.00',
  lastDay: '2026-04-18',
  today: { program: 'Club', use: 'ok', worth: null },
};
const card = (
  extra: Record<string, unknown> = {},
  props: Record<string, unknown> = {}
) =>
  h(PointsBackCard, {
    back: { ...BACK, ...extra } as never,
    total: '-105.00',
    currency: 'USD',
    ...props,
  });
const now = (use: string, program: string | null = 'Club') => ({
  today: { program, use, worth: null },
});

export default defineEntry({
  id: 'points-back-card',
  title: 'Loyalty points a return gives back',
  group: 'Document',
  source: 'PointsBackCard.vue',
  about:
    'A return of a sale partly paid with loyalty points (issue 201): what comes back as money and what as points, until when, and whether the customer can use them now. On its approval, in a batch and on its own page.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Money and points',
      render: () => card(),
    },
    {
      id: 'none',
      kind: 'default',
      label: 'No whole point',
      render: () =>
        card(
          { points: 0, value: '0.33', lastDay: null, today: null },
          { total: '-109.67' }
        ),
    },
    {
      id: 'stays',
      kind: 'default',
      label: 'All goods back, some points stay',
      render: () => card({ stays: { points: 5, value: '5.00' } }),
    },
    {
      id: 'only-points',
      kind: 'default',
      label: 'No money',
      render: () => card({ points: 110, value: '110.00' }, { total: '0.00' }),
    },
    {
      id: 'worth-today',
      kind: 'default',
      label: 'Worth something else now',
      render: () =>
        card({ today: { program: 'Gold', use: 'ok', worth: '10.00' } }),
    },
    {
      id: 'expired',
      kind: 'default',
      label: 'Their last day has passed',
      render: () => card(now('expired')),
    },
    {
      id: 'expired-posted',
      kind: 'default',
      label: 'The same, on the posted credit note’s page',
      render: () => card(now('expired'), { posted: true, page: true }),
    },
    {
      id: 'ended',
      kind: 'default',
      label: 'The program has ended',
      render: () => card(now('ended')),
    },
    {
      id: 'no-program',
      kind: 'default',
      label: 'In no program',
      render: () => card(now('none', null)),
    },
    {
      id: 'drafted',
      kind: 'default',
      label: 'Another return posted since it was drafted',
      render: () =>
        card({ drafted: { money: '105.01', points: 4, value: '4.99' } }),
    },
    {
      id: 'drafted-in-batch',
      kind: 'default',
      label: 'The same, in a batch',
      render: () =>
        card(
          { drafted: { money: '105.01', points: 4, value: '4.99' } },
          { batch: true }
        ),
    },
    {
      id: 'moved',
      kind: 'default',
      label: 'Another return posted since approval was asked for',
      render: () =>
        card({ now: { money: '105.01', points: 4, value: '4.99' } }),
    },
    {
      id: 'draft-page',
      kind: 'default',
      label: 'On the draft’s own page',
      render: () => card({}, { page: true }),
    },
    {
      id: 'cancel',
      kind: 'default',
      label: 'A request to cancel it',
      render: () => card({}, { cancels: true }),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long program name',
      render: () => card(now('off', `${LONG_WORD} club`)),
    },
  ],
  notApplicable: {
    focus: 'nothing in it takes focus',
    disabled: 'it only reads; nothing to switch off',
    loading: 'it comes with the document, read once',
    error:
      'it has no error of its own: a document that gives no points back shows no card',
  },
});
