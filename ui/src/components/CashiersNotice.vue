<script setup lang="ts">
/**
 * Issue 398: the cashiers whose sign-in the owner's key hasn't signed. They
 * still open the till in this version; the owner makes them new ones before a
 * version comes that refuses the old. On the owner's Home (under "Needs you")
 * it is short and leads to the Cashiers page; there each row has its button.
 */
import { computed } from 'vue';
import { toMakeNew } from '../lib/cashiers';
import type { Cashier } from '../lib/cashiers';
import { day } from '../lib/format';
import { session, t } from '../lib/session';
import Button from './ui/Button.vue';
import Notice from './ui/Notice.vue';

const props = defineProps<{
  cashiers: Cashier[];
  oldUntil: string;
  home?: boolean;
}>();
const those = computed(() => toMakeNew(props.cashiers));
const namesOf = (isChanged: boolean) =>
  those.value
    .filter((c) => (c.makeNew === 'changed') === isChanged)
    .map((c) => c.fullName)
    .join(', ');
const old = computed(() => namesOf(false));
const changed = computed(() => namesOf(true));
</script>

<template>
  <Notice
    v-if="those.length"
    level="attention"
    :title="t('cashiers.old.title')"
    data-test="cashiers-old"
  >
    <p v-if="old" class="break-words" data-test="cashiers-old-names">
      {{ t(home ? 'cashiers.old.home' : 'cashiers.old.text', { names: old }) }}
    </p>
    <p v-if="changed" class="break-words" data-test="cashiers-changed">
      {{
        t(home ? 'cashiers.old.homeChanged' : 'cashiers.old.changed', {
          names: changed,
        })
      }}
    </p>
    <p>
      {{
        t(home ? 'cashiers.old.homeDay' : 'cashiers.old.do', {
          day: day(oldUntil, session.lang),
        })
      }}
    </p>
    <template v-if="home" #action>
      <Button
        size="sm"
        :to="{ name: 'till-cashiers' }"
        data-test="cashiers-open"
        >{{ t('cashiers.old.open') }}</Button
      >
    </template>
  </Notice>
</template>
