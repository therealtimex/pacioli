<script setup lang="ts">
/**
 * Issue 450: bills dated after the change to the deduction method, for goods
 * that came before it. Whether their VAT can be deducted is the accountant's to
 * say: named here, and in no figure. Loud only on the return that has it.
 */
import { computed, ref } from 'vue';
import { t } from '../lib/session';
import type { BoughtBeforeDeduction } from '../lib/vatReturn';
import { boughtBeforeNotices } from '../lib/vatReturnNotices';
import LinkedText from './LinkedText.vue';
import Notice from './ui/Notice.vue';

const props = defineProps<{ bought: BoughtBeforeDeduction }>();
const notices = computed(() => boughtBeforeNotices(props.bought, t));
const told = ref(false);
const open = ref<Record<string, boolean>>({});
</script>

<template>
  <Notice
    v-for="n in notices"
    :key="n.key"
    :level="n.key === 'here' ? 'attention' : 'note'"
    :data-test="`vat-return-bought-${n.key}`"
  >
    <LinkedText :text="n.text" :documents="n.documents" />
    <template v-if="n.words.length">
      <button
        type="button"
        class="link vat-return-no-print mt-2 block"
        :aria-expanded="told"
        :data-test="`vat-return-bought-${n.key}-details`"
        @click="told = !told"
      >
        {{ t(told ? 'close.stockHideDetails' : 'close.stockDetails') }}
      </button>
      <!-- On paper it is always there. -->
      <div :class="told ? '' : 'vat-return-print-only'">
        <p
          v-for="w in n.words"
          :key="w"
          class="mt-2"
          :data-test="`vat-return-bought-${n.key}-words`"
        >
          {{ w }}
        </p>
      </div>
    </template>
    <template v-if="n.bills.length">
      <button
        type="button"
        class="link vat-return-no-print mt-2 block"
        :aria-expanded="!!open[n.key]"
        :data-test="`vat-return-bought-${n.key}-toggle`"
        @click="open[n.key] = !open[n.key]"
      >
        {{
          t(open[n.key] ? 'vatReturn.boughtHide' : 'vatReturn.boughtShow', {
            count: String(n.count),
          })
        }}
      </button>
      <!-- On paper the list is always there. -->
      <ul
        class="mt-2 list-disc space-y-1 pl-5"
        :class="open[n.key] ? '' : 'vat-return-print-only'"
        :data-test="`vat-return-bought-${n.key}-list`"
      >
        <li v-for="d in n.bills" :key="d.name" class="wrap-anywhere">
          <LinkedText :text="d.text" :documents="[d]" />
        </li>
      </ul>
    </template>
  </Notice>
</template>
