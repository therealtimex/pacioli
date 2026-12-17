<script setup lang="ts">
/**
 * issue 111 (task vn11; Product/UX 3): the documents one VND rate is for:
 * three, then all in place. An invoice with a payment before it says so:
 * one rate for the whole document can't give that part its own day's.
 */
import { computed, ref } from 'vue';
import { amt, day } from '../lib/format';
import { t } from '../lib/session';
import type { RateDocument } from '../lib/vndRates';
import WholeText from './WholeText.vue';

const SHOWN = 3;
const props = defineProps<{ docs: RateDocument[]; booksCurrency: string }>();
const all = ref(false);
const shown = computed(() =>
  all.value || props.docs.length <= SHOWN + 1
    ? props.docs
    : props.docs.slice(0, SHOWN)
);
</script>

<template>
  <ul class="min-w-0 space-y-1 text-sm">
    <li
      v-for="d in shown"
      :key="`${d.referenceType}/${d.referenceName}`"
      data-test="rates-doc"
    >
      <span class="flex flex-wrap gap-x-3">
        <router-link
          :to="{
            name: 'document',
            params: { schemaName: d.referenceType, name: d.referenceName },
          }"
          class="link id whitespace-nowrap"
          >{{ d.referenceName }}</router-link
        >{{ ' ' }}
        <span v-if="d.draft" class="text-text-muted" data-test="rates-draft">{{
          t('docStatus.Draft')
        }}</span
        >{{ ' ' }}
        <span v-if="d.party" class="wrap-anywhere min-w-0 text-text-muted">{{
          d.party
        }}</span
        >{{ ' ' }}
        <span class="tnum whitespace-nowrap"
          >{{ amt(d.amount, d.currency) }} {{ d.currency }}</span
        >
      </span>
      <span
        v-for="a in d.advances ?? []"
        :key="a.payment"
        class="block text-text-muted"
        data-test="rates-advance"
      >
        <WholeText
          :text="
            t('rates.advance', {
              amount: `${amt(a.amount, booksCurrency)} ${booksCurrency}`,
              date: day(a.date),
              payment: a.payment,
            })
          "
        />
      </span>
    </li>
    <li v-if="shown.length < docs.length">
      <button
        type="button"
        class="link"
        data-test="rates-docs-all"
        @click="all = true"
      >
        {{ t('rates.showAll', { count: String(docs.length) }) }}
      </button>
    </li>
  </ul>
</template>
