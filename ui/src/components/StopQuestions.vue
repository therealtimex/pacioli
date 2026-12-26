<script setup lang="ts">
/**
 * Issue 310: in the owner's menu, on every page: "Stop new questions", at
 * once and without asking again. Only while questions are on; they are turned
 * on again on their own page, with the limits in view. Read each time the
 * menu opens; if that fails the menu is as it always was.
 */
import { ref, watch } from 'vue';
import { ownerAct } from '../lib/companies';
import { isOwnerSignIn, session, t } from '../lib/session';
import { api, handleError, token } from '../lib/useApi';
import Button from './ui/Button.vue';

const props = defineProps<{
  /** Whether the menu is open. */
  open: boolean;
}>();

const on = ref(false);
const stopped = ref(false);
const busy = ref(false);
const error = ref('');

async function read() {
  stopped.value = false;
  error.value = '';
  try {
    on.value = (await api.askingSwitch(token())).stopped === null;
  } catch {
    on.value = false;
  }
}
watch(
  () => props.open,
  (open) => {
    // A person's own device has no such page.
    if (open && session.token && isOwnerSignIn() && !session.device)
      void read();
  },
  { immediate: true }
);

async function stop() {
  busy.value = true;
  error.value = '';
  try {
    await api.stopAsking(
      token(),
      ownerAct(session.name, t('asking.reason.stop'))
    );
    on.value = false;
    stopped.value = true;
  } catch (err) {
    error.value = handleError(err);
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <div
    v-if="session.token && isOwnerSignIn() && (on || stopped)"
    class="space-y-2 text-sm"
    data-test="stop-questions"
  >
    <Button
      v-if="on"
      variant="outline"
      size="sm"
      :loading="busy"
      data-test="stop-questions-do"
      @click="stop"
      >{{ t('asking.stop') }}</Button
    >
    <p v-else role="status" data-test="stop-questions-done">
      {{ t('asking.done.off') }}
      <RouterLink :to="{ name: 'asking' }" class="underline">{{
        t('asking.title')
      }}</RouterLink>
    </p>
    <p v-if="error" role="alert" class="break-words">{{ error }}</p>
  </div>
</template>
