<script setup lang="ts">
/**
 * Issue 414: a temporary passphrase, once. It lives in this dialog only: the
 * page gives it, and drops it when the dialog closes. Large and in blocks, as
 * it is read out in person or by phone; there is no button that copies it.
 */
import { computed } from 'vue';
import { when } from '../lib/format';
import { t } from '../lib/session';
import { placeOf } from '../lib/signin';
import type { MadeUser } from '../lib/users';
import Button from './ui/Button.vue';
import Dialog from './ui/Dialog.vue';
import Notice from './ui/Notice.vue';

const props = defineProps<{ made: MadeUser | null; hostname?: string }>();
const emit = defineEmits<{ (e: 'close'): void }>();
const blocks = computed(() => props.made?.passphrase.split('-') ?? []);
const isCloud = computed(
  () =>
    placeOf(
      props.hostname ?? globalThis.window?.location?.hostname ?? 'localhost'
    ) === 'cloud'
);
</script>

<template>
  <Dialog
    id="passphrase-once"
    :open="!!made"
    dismissal="explicit"
    role="alertdialog"
    data-test="passphrase-once"
    @close="emit('close')"
  >
    <template #title>{{
      made ? t('users.once.title', { name: made.name }) : ''
    }}</template>
    <template #description>
      <p>{{ t('users.once.give') }}</p>
    </template>
    <div v-if="made" class="space-y-4">
      <p
        class="
          flex flex-wrap
          justify-center
          gap-x-4 gap-y-2
          rounded-md
          border border-border
          p-4
          font-mono
          text-2xl
          font-semibold
        "
        data-test="passphrase"
      >
        <span v-for="(b, i) in blocks" :key="i">{{ b }}{{ ' ' }}</span>
      </p>
      <ul class="list-disc space-y-1 pl-5 text-sm">
        <li>
          {{
            t('users.once.works', {
              name: made.name,
              at: when(made.expiresAt),
            })
          }}
        </li>
        <li>{{ t('users.once.how') }}</li>
        <li>{{ t('users.once.noAgent') }}</li>
        <li>{{ t('users.once.lost') }}</li>
      </ul>
      <Notice v-if="isCloud" level="attention" data-test="passphrase-cloud">{{
        t('users.cloud')
      }}</Notice>
    </div>
    <template #footer>
      <Button data-test="passphrase-close" @click="emit('close')">{{
        t('users.once.done')
      }}</Button>
    </template>
  </Dialog>
</template>
