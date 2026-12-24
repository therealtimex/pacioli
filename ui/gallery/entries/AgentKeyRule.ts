import { h } from 'vue';
import AgentKeyRule from '../../src/components/AgentKeyRule.vue';
import type { AgentKeyView } from '../../src/lib/agentAccess';
import { as, SIGNED_IN, steps } from '../as';
import { LONG_WORD } from '../demo';
import { answered, refused, WAITING } from '../sampleApi';
import type { Answers } from '../sampleApi';
import { defineEntry } from '../types';

/** Issue 363: "Agents always need their key", on Connect your agent. */
const OFF: AgentKeyView = {
  agentKeyRequired: false,
  because: [],
  keptOn: false,
  stored: 'off',
  exists: true,
};
const ON: AgentKeyView = {
  ...OFF,
  agentKeyRequired: true,
  because: ['agent_key_always'],
  stored: 'on',
};
const KEPT: AgentKeyView = { ...ON, keptOn: true, stored: 'off' };
const SEEN = '2026-12-24T08:05:00.000Z';
const REASON: [string, string] = [
  '#agent-key-rule-reason',
  'Every agent has its key now (sample)',
];
const rule =
  (
    key: AgentKeyView,
    o: {
      a?: Answers;
      act?: (string | [string, string])[];
      lang?: 'vi' | 'pl';
      name?: string;
      seen?: string | null;
    } = {}
  ) =>
  () =>
    as({ ...SIGNED_IN.owner, lang: o.lang }, () =>
      answered(o.a ?? {}, () =>
        steps(o.act ?? [], () =>
          h(AgentKeyRule, {
            rule: key,
            keyInUseAt: o.seen ?? null,
            companyName: o.name ?? 'Sample Co',
          })
        )
      )
    );
const B = (x: string) => `[data-test=agent-key-rule-${x}]`;

export default defineEntry({
  id: 'agent-key-rule',
  title: 'Connect your agent: agents always need their key',
  group: 'Setup',
  source: 'AgentKeyRule.vue',
  about:
    'Whether every agent call needs the company’s key (issue 363), on Connect your agent, the one place that changes it. It says what is in force and why; a change needs a reason and is recorded. When an older company file was put back, the key stays needed and the owner decides here.',
  states: [
    { id: 'default', kind: 'default', label: 'On', render: rule(ON) },
    { id: 'off', kind: 'other', label: 'Off', render: rule(OFF) },
    {
      id: 'off-needed',
      kind: 'other',
      label: 'Off, but needed for other reasons',
      render: rule({
        ...OFF,
        agentKeyRequired: true,
        because: ['several_companies', 'cashier_sign_ins'],
      }),
    },
    {
      id: 'review',
      kind: 'other',
      label: 'An older company file was put back: the owner decides',
      render: rule(KEPT),
    },
    {
      id: 'unreadable',
      kind: 'other',
      label: 'The setting can’t be read',
      render: rule({ ...ON, stored: 'unreadable' }),
    },
    {
      id: 'disabled',
      kind: 'disabled',
      label: 'No agent key: it can’t be turned on',
      render: rule({ ...OFF, exists: false }),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Turn off, focused',
      focus: B('off'),
      render: rule(ON),
    },
    {
      id: 'ask-on',
      kind: 'other',
      label: 'Turning it on: no agent has sent the key yet',
      alone: true,
      render: rule(OFF, { act: [B('on')] }),
    },
    {
      id: 'ask-on-seen',
      kind: 'other',
      label: 'Turning it on: an agent has sent the key',
      alone: true,
      render: rule(OFF, { act: [B('on')], seen: SEEN }),
    },
    {
      id: 'ask-off',
      kind: 'other',
      label: 'Turning it off',
      alone: true,
      render: rule(ON, { act: [B('off')] }),
    },
    {
      id: 'loading',
      kind: 'loading',
      label: 'Saving',
      alone: true,
      render: rule(OFF, {
        a: { setAgentKeyAlways: WAITING },
        act: [B('on'), REASON, B('send')],
      }),
    },
    {
      id: 'error',
      kind: 'error',
      label: 'Not saved',
      alone: true,
      render: rule(OFF, {
        a: { setAgentKeyAlways: refused(0, 'NETWORK', 'offline') },
        act: [B('on'), REASON, B('send')],
      }),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long company name, in Polish',
      alone: true,
      render: rule(ON, { act: [B('off')], name: LONG_WORD, lang: 'pl' }),
    },
    {
      id: 'vi',
      kind: 'other',
      label: 'In Vietnamese, the owner decides',
      render: rule(KEPT, { lang: 'vi' }),
    },
  ],
});
