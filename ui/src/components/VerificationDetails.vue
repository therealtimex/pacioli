<script setup lang="ts">
/**
 * Task 70b (#70 S3-2): the machine data (hashes, signatures, the checks
 * against the draft) out of the main flow, in one disclosure. Closed while
 * everything matches; open by itself when something doesn't (`mismatch`).
 */
import { t } from '../lib/session';
import Card from './ui/Card.vue';

defineProps<{ mismatch?: boolean }>();
</script>

<template>
  <Card
    as="details"
    class="p-4 sm:p-6"
    :open="mismatch || undefined"
    data-test="verification"
  >
    <summary class="font-semibold text-lg cursor-pointer">
      {{ t('review.verification') }}
    </summary>
    <p class="text-sm text-text-muted mt-1">
      {{ t('review.verificationHint') }}
    </p>
    <div class="mt-3 space-y-3 min-w-0">
      <slot />
    </div>
  </Card>
</template>
