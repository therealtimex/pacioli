<script setup lang="ts">
/**
 * Issue 376: both keys that were just made for this company file, shown this
 * once: in the page's memory only, until they are put away.
 */
import { ref } from 'vue';
import type { NewKeys } from '../lib/companyCopy';
import { t } from '../lib/session';
import Button from './ui/Button.vue';
import HelpText from './ui/HelpText.vue';
import Input from './ui/Input.vue';
import Label from './ui/Label.vue';

const props = defineProps<{ keys: NewKeys; title: string }>();
defineEmits<{ (e: 'saved'): void }>();

const copied = ref('');
async function copyKey(key: keyof NewKeys) {
  try {
    await navigator.clipboard.writeText(props.keys[key]);
    copied.value = t('setup.claim.copied');
  } catch {
    copied.value = t('setup.claim.copyFailed');
  }
}
</script>

<template>
  <div class="space-y-3" role="status" data-test="company-file-keys">
    <p class="font-semibold">{{ title }}</p>
    <div
      v-for="k in ['approverToken', 'agentToken'] as const"
      :key="k"
      class="space-y-1"
    >
      <Label :for="`company-file-${k}`">{{ t(`companies.token.${k}`) }}</Label>
      <div class="flex flex-wrap items-center gap-2">
        <Input
          :id="`company-file-${k}`"
          :model-value="keys[k]"
          readonly
          spellcheck="false"
          autocomplete="off"
          class="font-mono min-w-0 flex-1"
          :data-test="`company-file-${k}`"
        />
        <Button
          variant="outline"
          :data-test="`company-file-copy-${k}`"
          @click="copyKey(k)"
          >{{ t('setup.claim.copy') }}</Button
        >
      </div>
      <HelpText>{{ t(`companies.token.${k}Help`) }}</HelpText>
    </div>
    <p class="text-sm">{{ copied }}</p>
    <p class="text-sm">{{ t('copy.keys.notAgain') }}</p>
    <Button data-test="company-file-keys-saved" @click="$emit('saved')">{{
      t('companies.saved')
    }}</Button>
  </div>
</template>
