<script setup lang="ts">
/**
 * #84: a new company's time zone, on the setup page and Companies' New
 * company. A country with one zone gives it (said, not asked: the owner
 * changes it later in Settings); a country with none or several asks for
 * one, optionally: without it the company starts on UTC (`fallback`).
 * An older server sends no `timeZone`: nothing is shown.
 *
 * The name typed is sent as it is; the server checks it and its refusal
 * words come back on this field (setupField 'timeZone').
 *
 * ui r135 (Product/UX S3 5, S4 1): the country's zones are listed first;
 * this computer's zone is one tap when it isn't the one in the field; a
 * typed place ("los angeles") becomes the list's name when the field is
 * left; a refusal reads from the quoted name on ("timeZone:" dropped) and
 * is the field's description.
 */
import { computed } from 'vue';
import type { SetupCountry } from '../lib/setup';
import { session, t } from '../lib/session';
import {
  computerZone,
  matchZone,
  sameZone,
  zoneChoices,
  zoneRefusal,
  zoneWords,
} from '../lib/zone';
import FieldError from './ui/FieldError.vue';
import HelpText from './ui/HelpText.vue';
import Input from './ui/Input.vue';
import Label from './ui/Label.vue';

const props = defineProps<{
  country: SetupCountry | null;
  modelValue: string;
  /** The field's id (and its list's and help's, suffixed). */
  id: string;
  issue?: string;
}>();
const emit = defineEmits<{ (e: 'update:modelValue', v: string): void }>();

const given = computed(() => props.country?.timeZone ?? null);
const asks = computed(() => !!props.country && props.country.timeZone === null);
const choices = computed(() => zoneChoices(props.country?.timeZones));
const computer = computerZone();
const offerComputer = computed(
  () => asks.value && !sameZone(computer, props.modelValue.trim())
);
const issueWords = computed(() =>
  props.issue ? zoneRefusal(props.issue) : ''
);
/** A place or another spelling typed, as the list's name, once the field is left. */
function settle() {
  const listed = matchZone(props.modelValue, choices.value, session.lang);
  if (listed && listed !== props.modelValue) emit('update:modelValue', listed);
}
</script>

<template>
  <div
    v-if="given"
    class="space-y-1"
    data-field="timeZone"
    data-test="setup-zone-given"
    :data-zone="given"
  >
    <span class="font-medium text-sm">{{ t('setup.timeZone') }}</span>
    <p class="text-sm">
      {{ t('setup.timeZoneCountry', { zone: zoneWords(given, session.lang) }) }}
    </p>
  </div>
  <div
    v-else-if="asks"
    class="space-y-1"
    data-field="timeZone"
    data-test="setup-zone-ask"
  >
    <Label :for="id">{{ t('setup.timeZone') }}</Label>
    <Input
      :id="id"
      :model-value="modelValue"
      :list="`${id}-choices`"
      autocomplete="off"
      spellcheck="false"
      class="w-full max-w-sm"
      :aria-invalid="!!issue"
      :aria-describedby="issue ? `${id}-help ${id}-error` : `${id}-help`"
      data-test="setup-zone"
      @update:model-value="(v: string) => emit('update:modelValue', v)"
      @change="settle"
    />
    <datalist :id="`${id}-choices`">
      <option v-for="z in choices" :key="z" :value="z" />
    </datalist>
    <HelpText :id="`${id}-help`">{{
      t('setup.timeZoneAsk', { country: country?.name ?? '' })
    }}</HelpText>
    <FieldError v-if="issue" :id="`${id}-error`" field="timeZone">{{
      issueWords
    }}</FieldError>
    <button
      v-if="offerComputer"
      type="button"
      class="link block text-left text-sm"
      data-test="setup-zone-computer"
      :data-zone="computer"
      @click="emit('update:modelValue', computer)"
    >
      {{
        t('settings.zone.useComputer', {
          zone: zoneWords(computer, session.lang),
        })
      }}
    </button>
  </div>
</template>
