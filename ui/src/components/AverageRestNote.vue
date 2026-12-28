<script setup lang="ts">
/**
 * Issue 404: goods go back to a supplier, and stock is at average cost. The
 * supplier credits the price of their delivery, and the books have them at
 * another. The difference is a cost of the goods that are gone. The posting
 * shown and signed holds it; this says why. Read live, not part of what is
 * signed.
 */
import { t } from '../lib/session';
import type { AverageRestView } from '../lib/view';
import AverageRestText from './AverageRestText.vue';
import FirstFive from './FirstFive.vue';
import Notice from './ui/Notice.vue';

defineProps<{ rests: AverageRestView[]; currency: string | null }>();
</script>

<template>
  <Notice level="note" data-test="average-rest-note">
    <p class="font-medium">{{ t('averageRest.title') }}</p>
    <AverageRestText
      v-if="rests.length === 1"
      :rest="rests[0]"
      :currency="currency"
      :named="rests[0].isRounding"
    />
    <FirstFive v-else :items="rests">
      <template #default="{ item }">
        <AverageRestText :rest="item" :currency="currency" named />
      </template>
    </FirstFive>
  </Notice>
</template>
