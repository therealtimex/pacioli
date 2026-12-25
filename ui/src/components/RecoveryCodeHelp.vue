<script setup lang="ts">
/**
 * Issue 360: under each field where a recovery code is typed: what the code
 * opens, in normal text (Product/UX), then when to type it, as help. The
 * field names the whole by `id` in its aria-describedby.
 */
import { t } from '../lib/session';
import HelpText from './ui/HelpText.vue';

defineProps<{ id: string }>();
</script>

<template>
  <div :id="id" class="space-y-1">
    <p class="text-sm" data-test="code-opens">
      <strong>{{ t('device.code.lead') }}</strong> {{ t('device.code.opens') }}
    </p>
    <HelpText data-test="code-when">{{ t('device.code.safe') }}</HelpText>
  </div>
</template>
