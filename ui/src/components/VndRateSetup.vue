<script setup lang="ts">
/**
 * issue 111 (task vn11; Product/UX 3b): which rate, and where it comes
 * from, once above the list. Nothing is chosen for the owner. Done, it
 * closes to one line, so the first rate is near the top of a phone.
 */
import { computed, ref } from 'vue';
import { t } from '../lib/session';
import { slotsOf, SOURCE_MAX } from '../lib/vndRates';
import type { RateDraft } from '../lib/vndRates';
import Button from './ui/Button.vue';
import FieldError from './ui/FieldError.vue';
import HelpText from './ui/HelpText.vue';
import Input from './ui/Input.vue';
import Label from './ui/Label.vue';

const props = defineProps<{
  draft: RateDraft;
  open: boolean;
  /** Asked for by a save without a source. */
  needsSource: boolean;
}>();
const emit = defineEmits<{ (e: 'done'): void; (e: 'change'): void }>();

const tried = ref(false);
const empty = computed(
  () =>
    slotsOf(props.draft.method).find((s) => !props.draft.sources[s].trim()) ??
    null
);
const line = computed(() => {
  const slots = slotsOf(props.draft.method);
  const sources = [
    ...new Set(slots.map((s) => props.draft.sources[s].trim())),
  ].filter(Boolean);
  return [
    t(props.draft.method === 'one' ? 'rates.line.single' : 'rates.line.split'),
    sources.join(' / '),
    props.draft.dateWords.trim(),
  ]
    .filter(Boolean)
    .join(' · ');
});
function done() {
  tried.value = true;
  if (empty.value) {
    document.getElementById(`rates-source-${empty.value}`)?.focus();
    return;
  }
  tried.value = false;
  emit('done');
}
</script>

<template>
  <p v-if="!open" class="text-sm" data-test="rates-setup-line">
    <span class="wrap-anywhere">{{ line }}</span
    >{{ ' '
    }}<button
      id="rates-setup-change"
      type="button"
      class="link"
      data-test="rates-setup-change"
      @click="emit('change')"
    >
      {{ t('rates.setup.change') }}
    </button>
  </p>
  <div v-else class="max-w-prose space-y-4" data-test="rates-setup">
    <fieldset class="space-y-2">
      <legend class="text-sm font-semibold">{{ t('rates.method') }}</legend>
      <label
        v-for="m in ['one', 'two'] as const"
        :key="m"
        class="flex items-start gap-2 text-sm"
      >
        <input
          :id="`rates-method-${m}`"
          type="radio"
          name="rates-method"
          class="mt-1"
          :value="m"
          :checked="draft.method === m"
          :data-test="`rates-method-${m}`"
          @change="draft.method = m"
        />
        <span>{{
          t(m === 'one' ? 'rates.which.single' : 'rates.which.split')
        }}</span>
      </label>
      <HelpText>{{ t('rates.which.law') }}</HelpText>
    </fieldset>
    <template v-if="draft.method">
      <div v-for="s in slotsOf(draft.method)" :key="s" class="space-y-1">
        <Label :for="`rates-source-${s}`">{{ t(`rates.source.${s}`) }}</Label>
        <Input
          :id="`rates-source-${s}`"
          v-model="draft.sources[s]"
          :maxlength="SOURCE_MAX - 40"
          autocomplete="off"
          :aria-invalid="(tried || needsSource) && !draft.sources[s].trim()"
          aria-describedby="rates-source-help"
          :data-test="`rates-source-${s}`"
        />
        <FieldError
          v-if="(tried || needsSource) && !draft.sources[s].trim()"
          :field="`source-${s}`"
          >{{ t('rates.r.source') }}</FieldError
        >
      </div>
      <HelpText id="rates-source-help">{{ t('rates.source.help') }}</HelpText>
      <div class="space-y-1">
        <Label for="rates-date-words">{{ t('rates.dateWords') }}</Label>
        <Input
          id="rates-date-words"
          v-model="draft.dateWords"
          maxlength="38"
          autocomplete="off"
          aria-describedby="rates-date-words-help"
          data-test="rates-date-words"
        />
        <HelpText id="rates-date-words-help">{{
          t('rates.dateWords.help')
        }}</HelpText>
      </div>
      <Button
        variant="outline"
        size="sm"
        data-test="rates-setup-done"
        @click="done"
        >{{ t('rates.setup.done') }}</Button
      >
    </template>
  </div>
</template>
