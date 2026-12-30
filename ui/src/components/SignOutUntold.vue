<script setup lang="ts">
/**
 * Issue 414: a sign-out the server couldn't be told of (lib/leave.ts). That
 * browser's sign-in still works at the server, so the page says so and offers
 * it again.
 */
import { computed } from 'vue';
import { signOutAgain, toldAgain, untold } from '../lib/leave';
import { t } from '../lib/session';
import Button from './ui/Button.vue';
import Notice from './ui/Notice.vue';

/**
 * The design gallery's states; the page passes none and reads lib/leave.
 * Not a boolean: Vue would make an absent one `false`, not "not given".
 */
const props = defineProps<{
  shown?: { trying: boolean; inFront?: boolean } | 'told' | null;
}>();
const now = computed(() =>
  props.shown === undefined
    ? untold.value
    : props.shown === 'told'
    ? null
    : props.shown
);
const isTold = computed(() =>
  props.shown === undefined ? toldAgain.value : props.shown === 'told'
);
</script>

<template>
  <Notice v-if="now" level="attention" data-test="sign-out-untold">
    <p>{{ t('signin.signOutUntold') }}</p>
    <p v-if="now.inFront" class="mt-2" data-test="sign-out-in-front">
      {{ t('signin.signOutInFront') }}
    </p>
    <Button
      variant="outline"
      class="mt-2"
      data-test="sign-out-again"
      :loading="now.trying"
      @click="signOutAgain()"
      >{{ t('signin.signOutAgain') }}</Button
    >
  </Notice>
  <p
    v-else-if="isTold"
    role="status"
    class="text-sm text-text-muted"
    data-test="sign-out-told"
  >
    {{ t('signin.signOutTold') }}
  </p>
</template>
