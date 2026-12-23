<script setup lang="ts">
/**
 * Issue 326: a stock document dated before a supplier's bill that was entered
 * earlier. The server words it in the three languages, with the amount that
 * stays in the wrong place, its account and what can be done
 * (agent-tools/beforeItsBill.ts). Display only: the person can still approve.
 */
import { ref } from 'vue';
import { SHOWN, titleKey } from '../lib/beforeItsBill';
import { focusAfter } from '../lib/focusHeading';
import { session, t } from '../lib/session';
import type { BeforeItsBill } from '../lib/view';
import LinkedText from './LinkedText.vue';
import Notice from './ui/Notice.vue';

defineProps<{ bills: BeforeItsBill[] }>();
/** In a batch, the rows whose documents are all shown, not the first few. */
const whole = ref(new Set<number>());
const documentsOf = (b: BeforeItsBill, i: number) =>
  whole.value.has(i) ? b.documents ?? [] : (b.documents ?? []).slice(0, SHOWN);
/** To the first document that wasn't on screen. */
async function showAll(i: number) {
  whole.value = new Set([...whole.value, i]);
  await focusAfter(
    `[data-row="${i}"] [data-test=before-its-bill-documents] a:nth-of-type(${
      SHOWN + 1
    })`
  );
}
const words = (b: BeforeItsBill) => b.words[session.lang] ?? b.words.en;
</script>

<template>
  <Notice v-if="bills.length" level="attention" data-test="before-its-bill">
    <template #title
      ><span tabindex="-1" data-test="before-its-bill-heading">{{
        t(titleKey(bills))
      }}</span></template
    >
    <div
      v-for="(b, i) in bills"
      :key="i"
      :class="{ 'mt-3': i > 0 }"
      :data-bill="b.bill"
      :data-row="i"
      data-test="before-its-bill-row"
    >
      <p v-if="b.documents?.length" class="break-words">
        <LinkedText
          :text="
            documentsOf(b, i)
              .map((d) => d.name)
              .join(', ')
          "
          :documents="documentsOf(b, i)"
          data-test="before-its-bill-documents"
        />
        <template v-if="documentsOf(b, i).length < b.documents.length"
          >{{ ' '
          }}<button
            type="button"
            class="link"
            data-test="before-its-bill-more"
            @click="showAll(i)"
          >
            {{ t('beforeItsBill.more', { count: b.documents.length - SHOWN }) }}
          </button></template
        >
      </p>
      <p class="break-words">
        <LinkedText
          :text="words(b)"
          :documents="[{ schemaName: 'PurchaseInvoice', name: b.bill }]"
        />
      </p>
    </div>
  </Notice>
</template>
