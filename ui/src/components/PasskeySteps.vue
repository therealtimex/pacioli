<script setup lang="ts">
/**
 * Issue 360: the steps that add a passkey, make a new recovery code or revoke
 * a passkey, one after another. The server says which one is next. A browser
 * asks the device only after a press, so each signature has its own button.
 */
import { onMounted, ref } from 'vue';
import type { PasskeyStart, PasskeyStep } from '../lib/device';
import { focusAfter } from '../lib/focusHeading';
import { t } from '../lib/session';
import { api, handleError, token } from '../lib/useApi';
import { makePasskey, signOnDevice } from '../lib/webauthn';
import Alert from './ui/Alert.vue';
import Button from './ui/Button.vue';
import Card from './ui/Card.vue';
import Input from './ui/Input.vue';
import Label from './ui/Label.vue';

const props = defineProps<{
  title: string;
  /** What begins it: a start of one's own, or a passkey to let in. */
  begin: () => Promise<PasskeyStep>;
}>();
const emit = defineEmits<{ (e: 'done'): void; (e: 'close'): void }>();

const step = ref<PasskeyStep | null>(null);
const typed = ref('');
const busy = ref(false);
const error = ref('');
/** How many times the device was asked: the first passkey signs right away. */
const signed = ref(0);

async function go(run: () => Promise<PasskeyStep>) {
  if (busy.value) return;
  busy.value = true;
  error.value = '';
  try {
    step.value = await run();
    typed.value = '';
    if (step.value.next === 'done') emit('done');
    void focusAfter('#passkey-step');
  } catch (err) {
    error.value = handleError(err);
    void focusAfter('#passkey-step-error');
  } finally {
    busy.value = false;
  }
}
onMounted(() => go(props.begin));

/** Where a narrow screen breaks a code: in the middle, after a dash. */
function halves(code: string) {
  const at = code.indexOf('-', code.length / 2) + 1;
  return at ? [code.slice(0, at), code.slice(at)] : [code];
}

const on = (path: 'typed' | 'created' | 'signed', body: object) =>
  api.passkeyStep(token(), step.value!.ceremony, path, body);

function next() {
  const s = step.value;
  if (s?.next === 'type') return go(() => on('typed', { typed: typed.value }));
  if (s?.next === 'create')
    return go(async () => on('created', await makePasskey(s.options)));
  if (s?.next === 'sign')
    return go(async () => {
      const answer = await on('signed', await signOnDevice(s.options));
      signed.value++;
      return answer;
    });
}
</script>

<template>
  <Card class="p-4 sm:p-6 space-y-4" data-test="passkey-steps">
    <h2 id="passkey-step" class="font-semibold text-lg" tabindex="-1">
      {{ title }}
    </h2>
    <form
      v-if="step && step.next !== 'done'"
      class="space-y-4"
      novalidate
      @submit.prevent="next"
    >
      <template v-if="step.next === 'type'">
        <p>{{ t('device.step.code') }}</p>
        <p
          class="id text-lg font-semibold break-words"
          data-test="recovery-code"
        >
          <span
            v-for="part in halves(step.code)"
            :key="part"
            class="inline-block"
            >{{ part }}</span
          >
        </p>
        <div class="space-y-1">
          <Label for="passkey-typed">{{ t('device.step.typeCode') }}</Label>
          <Input
            id="passkey-typed"
            v-model="typed"
            class="id"
            type="text"
            autocomplete="off"
            autocapitalize="characters"
            spellcheck="false"
            data-test="passkey-typed"
          />
        </div>
      </template>
      <p v-else-if="step.next === 'create'">{{ t('device.step.create') }}</p>
      <p v-else-if="step.next === 'sign'">
        {{ t(signed ? 'device.step.signAgain' : 'device.step.sign') }}
      </p>
      <template v-else-if="step.next === 'wait'">
        <p>{{ t('device.step.wait') }}</p>
        <p class="tnum text-2xl font-semibold" data-test="passkey-check">
          {{ step.check }}
        </p>
      </template>
      <div class="flex flex-wrap gap-2">
        <Button
          v-if="step.next !== 'wait'"
          type="submit"
          :loading="busy"
          data-test="passkey-next"
          >{{ t(`device.step.do.${step.next}`) }}</Button
        >
        <Button
          v-else
          type="button"
          data-test="passkey-waited"
          @click="emit('done')"
          >{{ t('device.step.do.wait') }}</Button
        >
        <Button
          variant="outline"
          type="button"
          :disabled="busy"
          data-test="passkey-stop"
          @click="emit('close')"
          >{{ t('device.step.stop') }}</Button
        >
      </div>
    </form>
    <Alert
      v-if="error"
      id="passkey-step-error"
      tone="error"
      tabindex="-1"
      data-test="passkey-step-error"
      >{{ error }}</Alert
    >
    <Button
      v-if="error && !step"
      variant="outline"
      data-test="passkey-close"
      @click="emit('close')"
      >{{ t('device.step.stop') }}</Button
    >
  </Card>
</template>
