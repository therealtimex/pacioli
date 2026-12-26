<script setup lang="ts">
/**
 * Issue 310: the messages handed to the agent, word for word, sent or not.
 * One that nobody knows to be sent is the owner's to settle: they look in the
 * channel. Until then nothing more goes to that person.
 */
import { computed } from 'vue';
import type { AskMessageView } from '../../../agent-tools/asking/viewTypes';
import Button from './ui/Button.vue';
import SettingsGroup from './ui/SettingsGroup.vue';
import { when } from '../lib/format';
import { t } from '../lib/session';

const props = defineProps<{
  messages: AskMessageView[];
  /** The number of the one being settled. */
  busy: number | null;
  /** What is still to be settled, or everything else. */
  unsettled: boolean;
  /** Those that an answer belongs to: nobody is asked again about them. */
  answered: number[];
}>();
const emit = defineEmits<{
  (e: 'settle', message: AskMessageView, outcome: 'sent' | 'failed'): void;
  /** The owner has told them otherwise: no second message. */
  (e: 'no-reminder', message: AskMessageView): void;
}>();

const shown = computed(() =>
  props.messages.filter(
    (m) => (!m.outcome || m.outcome === 'unknown') === props.unsettled
  )
);
const channel = (m: AskMessageView) => t(`asking.channel.${m.channel}`);
</script>

<template>
  <SettingsGroup
    v-if="shown.length"
    :id-base="unsettled ? 'asking-unsettled' : 'asking-messages'"
    :title="t(unsettled ? 'asking.messages.unsettled' : 'asking.messages')"
  >
    <ul class="divide-y divide-border">
      <li
        v-for="m in shown"
        :key="m.number"
        class="space-y-2 p-4"
        :data-number="m.number"
        data-test="asking-message"
      >
        <p class="font-medium break-words">
          {{ m.person }}
          <span class="text-sm font-normal text-text-muted"
            >{{ channel(m) }} <span class="id">·· {{ m.addressEnd }}</span> ·
            {{ when(m.givenOutAt) }}</span
          >
        </p>
        <p v-if="!unsettled" class="text-sm">
          {{ t(`asking.messages.${m.outcome}`) }}
        </p>
        <p v-if="m.settledBy" class="text-sm" data-test="asking-settled-by">
          {{ t('asking.messages.settledBy', { number: m.settledBy }) }}
        </p>
        <p
          v-if="m.withoutNumber.length"
          class="text-sm break-words"
          data-test="asking-without-number"
        >
          {{
            t('asking.messages.withoutNumber', {
              names: m.withoutNumber.join(', '),
            })
          }}
        </p>
        <p v-if="m.noReminder" class="text-sm" data-test="asking-no-second">
          {{ t('asking.messages.noReminderNow') }}
        </p>
        <Button
          v-else-if="m.outcome === 'sent' && !answered.includes(m.number)"
          size="sm"
          variant="outline"
          :disabled="busy === m.number"
          :aria-label="
            t('asking.messages.noReminderTo', {
              person: m.person,
              number: m.number,
            })
          "
          data-test="asking-no-reminder"
          @click="emit('no-reminder', m)"
          >{{ t('asking.messages.noReminder') }}</Button
        >
        <component :is="unsettled ? 'div' : 'details'">
          <summary v-if="!unsettled" class="cursor-pointer text-sm">
            {{ t('asking.messages.text') }}
          </summary>
          <p
            class="
              whitespace-pre-wrap
              break-words
              border border-border
              rounded-md
              p-3
              text-sm
            "
            data-test="asking-message-text"
          >
            {{ m.text }}
          </p>
        </component>
        <template v-if="unsettled">
          <p class="text-sm">
            {{ t('asking.messages.look', { channel: channel(m) }) }}
          </p>
          <div class="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="outline"
              :disabled="busy === m.number"
              :aria-label="t('asking.messages.wasSentTo', { person: m.person })"
              data-test="asking-was-sent"
              @click="emit('settle', m, 'sent')"
              >{{ t('asking.messages.wasSent') }}</Button
            >
            <Button
              size="sm"
              variant="outline"
              :disabled="busy === m.number"
              :aria-label="t('asking.messages.notSentTo', { person: m.person })"
              data-test="asking-not-sent"
              @click="emit('settle', m, 'failed')"
              >{{ t('asking.messages.notSent') }}</Button
            >
          </div>
        </template>
      </li>
    </ul>
  </SettingsGroup>
</template>
