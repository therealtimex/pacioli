<script setup lang="ts">
/**
 * Issue 462: a sale in Vietnam from 1 January 2027 with a line that may be
 * fuel, which had no VAT declared up to 31 December (agent-tools/fuelVat.ts).
 * The question and the rule once, then the server's sentence for each line; in
 * a batch under its sale's name. Display only: the person can still approve.
 */
import { computed } from 'vue';
import { session, t } from '../lib/session';
import type { VatNotDeclared } from '../lib/view';
import Notice from './ui/Notice.vue';

const props = defineProps<{
  /** In a batch, each with its sale's name. */
  notes: (VatNotDeclared & { name?: string })[];
}>();
const inLang = (words: { en: string; vi: string; pl: string }) =>
  words[session.lang] ?? words.en;
const about = computed(() => props.notes[0]?.about);
</script>

<template>
  <Notice v-if="about" level="attention" data-test="vat-not-declared">
    <template #title
      ><span tabindex="-1" data-test="vat-not-declared-heading">{{
        t('vatNotDeclared.title')
      }}</span></template
    >
    <p data-test="vat-not-declared-about">{{ inLang(about) }}</p>
    <div
      v-for="n in notes"
      :key="n.name ?? ''"
      class="mt-2"
      data-test="vat-not-declared-sale"
    >
      <p v-if="n.name" class="id wrap-anywhere">{{ n.name }}</p>
      <p
        v-for="l in n.lines"
        :key="l.line"
        class="break-words"
        :data-line="l.line"
        data-test="vat-not-declared-line"
      >
        {{ inLang(l.words) }}
      </p>
    </div>
  </Notice>
</template>
