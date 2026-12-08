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
 *
 * ui r136 (Product/UX on r135): a name nothing in the list matches is said
 * at the field when it is left, in the page's language (S3 1; the pages
 * check again before sending); the one tap leaves focus in the field
 * (S3 2); a country with several zones says so, named in the page's
 * language (S4 1, S4 2).
 */
import { computed, ref } from 'vue';
import { countryName } from '../lib/countryName';
import { focusAfter } from '../lib/focusHeading';
import type { SetupCountry } from '../lib/setup';
import { session, t } from '../lib/session';
import {
  computerZone,
  countryZoneCase,
  readZone,
  sameZone,
  zoneChoices,
  zoneReadKey,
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
/** ui r136 (S3 1): the words for a name the list doesn't have, once the field is left. */
const typedIssue = ref('');
const issueWords = computed(() =>
  props.issue ? zoneRefusal(props.issue) : typedIssue.value
);
/** ui r136 (S4 1, S4 2): "several" or "no single", the country named in the page's language. */
const askWords = computed(() =>
  t(
    countryZoneCase(props.country?.timeZones) === 'several'
      ? 'setup.timeZoneAskSeveral'
      : 'setup.timeZoneAsk',
    {
      country: countryName(
        props.country?.name ?? '',
        session.lang,
        props.country?.code
      ),
    }
  )
);
/**
 * A place or another spelling typed, as the list's name, once the field
 * is left; a name the list doesn't have, said at the field (S3 1).
 */
function settle() {
  const r = readZone(props.modelValue, choices.value, session.lang);
  typedIssue.value =
    r && 'refused' in r ? t(zoneReadKey(r), { name: r.name }) : '';
  if (r && 'zone' in r && r.zone !== props.modelValue)
    emit('update:modelValue', r.zone);
}
function typed(v: string) {
  typedIssue.value = '';
  emit('update:modelValue', v);
}
/** ui r136 (S3 2): this computer's zone, focus kept in the field (the link hides). */
async function useComputer() {
  typedIssue.value = '';
  emit('update:modelValue', computer);
  await focusAfter(`#${props.id}`);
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
      :aria-invalid="!!issueWords"
      :aria-describedby="issueWords ? `${id}-help ${id}-error` : `${id}-help`"
      data-test="setup-zone"
      @update:model-value="typed"
      @change="settle"
    />
    <datalist :id="`${id}-choices`">
      <option v-for="z in choices" :key="z" :value="z" />
    </datalist>
    <HelpText :id="`${id}-help`" data-test="setup-zone-help">{{
      askWords
    }}</HelpText>
    <FieldError v-if="issueWords" :id="`${id}-error`" field="timeZone">{{
      issueWords
    }}</FieldError>
    <button
      v-if="offerComputer"
      type="button"
      class="link block text-left text-sm"
      data-test="setup-zone-computer"
      :data-zone="computer"
      @click="useComputer"
    >
      {{
        t('settings.zone.useComputer', {
          zone: zoneWords(computer, session.lang),
        })
      }}
    </button>
  </div>
</template>
