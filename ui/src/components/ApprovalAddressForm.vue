<script setup lang="ts">
/**
 * Issue 360: where people approve on their own device: the address, and the
 * certificate of the web server that is the only way to it. With passkeys a
 * change waits for the owner's; the page then says so.
 */
import { computed, ref } from 'vue';
import type { PasskeyState } from '../lib/device';
import { ownerAct } from '../lib/companies';
import { focusAfter } from '../lib/focusHeading';
import { when } from '../lib/format';
import { waitingChangeOf } from '../lib/passkeyWords';
import { session, t } from '../lib/session';
import { api, handleError, token } from '../lib/useApi';
import Alert from './ui/Alert.vue';
import Button from './ui/Button.vue';
import FieldError from './ui/FieldError.vue';
import HelpText from './ui/HelpText.vue';
import Input from './ui/Input.vue';
import Label from './ui/Label.vue';
import Textarea from './ui/Textarea.vue';

const props = defineProps<{
  address: PasskeyState['address'];
  /** Once there are passkeys, a new address ends them. */
  registered: boolean;
}>();
const emit = defineEmits<{ (e: 'saved'): void; (e: 'refused'): void }>();

const origin = ref(props.address.origin ?? '');
const certificate = ref(props.address.certificate ?? '');
const reason = ref('');
const tried = ref(false);
const sending = ref(false);
const error = ref('');
const waits = ref(false);

/** A name alone is https: nothing else is allowed. */
const typedOrigin = computed(() => {
  const s = origin.value.trim();
  return !s || s.includes('://') ? s : ['https', s].join('://');
});
const newOrigin = computed(
  () => !!typedOrigin.value && typedOrigin.value !== props.address.origin
);
const newCertificate = computed(
  () =>
    !!certificate.value.trim() &&
    certificate.value.trim() !== props.address.certificate
);

async function send(approvalAddress: {
  origin?: string;
  certificate?: string;
  endOldCertificate?: true;
}) {
  tried.value = true;
  error.value = '';
  if (!reason.value.trim()) {
    void focusAfter('#approval-address-reason');
    return;
  }
  sending.value = true;
  try {
    await api.setApprovalSettings(token(), {
      ...ownerAct(session.name, reason.value),
      approvalAddress,
    });
    emit('saved');
  } catch (err) {
    error.value = handleError(err);
    // No error of theirs; and the list of what waits is new then.
    waits.value = !!waitingChangeOf(err);
    emit('refused');
  } finally {
    sending.value = false;
  }
}
const save = () =>
  send({
    ...(newOrigin.value ? { origin: typedOrigin.value } : {}),
    ...(newCertificate.value ? { certificate: certificate.value.trim() } : {}),
  });
</script>

<template>
  <form
    class="space-y-4"
    novalidate
    data-test="approval-address"
    @submit.prevent="save"
  >
    <div class="space-y-1">
      <Label for="approval-origin">{{ t('passkeys.address.origin') }}</Label>
      <Input
        id="approval-origin"
        v-model="origin"
        type="url"
        autocomplete="off"
        spellcheck="false"
        placeholder="https://"
        data-test="approval-origin"
      />
      <HelpText>{{ t('passkeys.address.originHelp') }}</HelpText>
      <HelpText v-if="registered && newOrigin" data-test="approval-origin-new"
        >{{ t('passkeys.address.originNew') }}
        {{ t('passkeys.address.originSeen') }}</HelpText
      >
    </div>
    <div class="space-y-1">
      <Label for="approval-certificate">{{
        t('passkeys.address.certificate')
      }}</Label>
      <Input
        id="approval-certificate"
        v-model="certificate"
        class="id"
        type="text"
        autocomplete="off"
        spellcheck="false"
        data-test="approval-certificate"
      />
      <HelpText>{{ t('passkeys.address.certificateHelp') }}</HelpText>
    </div>
    <p
      v-if="address.oldCertificate"
      class="text-sm"
      data-test="old-certificate"
    >
      {{ t('passkeys.address.old', { at: when(address.changedAt ?? '') }) }}
    </p>
    <div class="space-y-1">
      <Label for="approval-address-reason">{{
        t('companies.act.reason')
      }}</Label>
      <Textarea
        id="approval-address-reason"
        v-model="reason"
        rows="2"
        :aria-invalid="tried && !reason.trim()"
        data-test="approval-address-reason"
      />
      <FieldError v-if="tried && !reason.trim()" field="reason">{{
        t('credentials.reasonRequired')
      }}</FieldError>
    </div>
    <Alert
      v-if="error"
      :tone="waits ? 'info' : 'error'"
      data-test="approval-address-error"
      >{{ error }}</Alert
    >
    <div class="flex flex-wrap gap-2">
      <Button
        type="submit"
        :loading="sending"
        :disabled="!newOrigin && !newCertificate"
        data-test="approval-address-save"
        >{{ t('settingsRow.save') }}</Button
      >
      <Button
        v-if="address.oldCertificate"
        type="button"
        variant="outline"
        :disabled="sending"
        data-test="old-certificate-end"
        @click="send({ endOldCertificate: true })"
        >{{ t('passkeys.address.endOld') }}</Button
      >
    </div>
  </form>
</template>
