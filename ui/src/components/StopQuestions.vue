<script setup lang="ts">
/**
 * Issue 310: in the owner's menu, on every page: "Stop new questions", at
 * once and without asking again. Only while questions are on, or a message
 * is handed out and nobody knows whether it went; they are turned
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
/** A message was handed out and may still go: a stop doesn't call it back. */
const mayGo = ref(false);
const stopped = ref(false);
const busy = ref(false);
const error = ref('');

async function read() {
  stopped.value = false;
  error.value = '';
  try {
    const now = await api.askingSwitch(token());
    on.value = now.stopped === null;
    mayGo.value = now.unsettled > 0;
  } catch {
    on.value = mayGo.value = false;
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
    v-if="session.token && isOwnerSignIn() && (on || stopped || mayGo)"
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
    <p v-if="stopped || mayGo" role="status" data-test="stop-questions-done">
      <template v-if="stopped">{{ t('asking.done.off') }} </template>
      <template v-if="mayGo">{{ t('asking.messages.mayStillGo') }} </template>
      <RouterLink :to="{ name: 'asking' }" class="underline">{{
        t('asking.title')
      }}</RouterLink>
    </p>
    <p v-if="error" role="alert" class="break-words">{{ error }}</p>
  </div>
</template>
