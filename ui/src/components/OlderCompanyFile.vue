<script setup lang="ts">
/**
 * Issue 360: the company file has no approval rules, and the copy of the
 * passkeys beside it shows some that the file lacks. It is probably older, so
 * nothing is approved or posted until the owner puts the right one back, or
 * goes on with this one as it is. What that doesn't open is said before the
 * button. It asks the owner to look; it protects against nobody who can write
 * in the company's folder, and doesn't say that it does.
 */
import { ref } from 'vue';
import type { RulesToConfirmView } from '../../../agent-tools/ruleViewTypes';
import { ownerAct } from '../lib/companies';
import { focusAfter } from '../lib/focusHeading';
import { when } from '../lib/format';
import { isRulesChanged } from '../lib/rulesRefused';
import { session, t } from '../lib/session';
import { api, handleError, token } from '../lib/useApi';
import Alert from './ui/Alert.vue';
import Button from './ui/Button.vue';
import FieldError from './ui/FieldError.vue';
import HelpText from './ui/HelpText.vue';
import Label from './ui/Label.vue';
import Notice from './ui/Notice.vue';
import SettingsGroup from './ui/SettingsGroup.vue';
import Textarea from './ui/Textarea.vue';

const props = defineProps<{
  toConfirm: RulesToConfirmView;
  ownerName: string | null;
}>();
const emit = defineEmits<{ (e: 'confirmed'): void; (e: 'changed'): void }>();

const reason = ref('');
const tried = ref(false);
const sending = ref(false);
const error = ref('');

async function send() {
  tried.value = true;
  error.value = '';
  if (!reason.value.trim()) {
    void focusAfter('#older-file-reason');
    return;
  }
  sending.value = true;
  try {
    await api.goOnWithOlderFile(token(), {
      ...ownerAct(session.name, reason.value),
      seen: props.toConfirm.seen,
    });
    emit('confirmed');
  } catch (err) {
    error.value = handleError(err);
    if (isRulesChanged(err)) emit('changed');
  } finally {
    sending.value = false;
  }
}
</script>

<template>
  <div class="space-y-4" data-test="older-file">
    <Notice
      level="stop"
      :title="t('rules.olderFile.title')"
      :data-why="toConfirm.why"
    >
      <p>
        {{
          toConfirm.passkeysSince
            ? t('rules.olderFile.what', { at: when(toConfirm.passkeysSince) })
            : t('rules.olderFile.whatUnread')
        }}
      </p>
      <p>{{ t('rules.olderFile.putBack') }}</p>
    </Notice>
    <SettingsGroup
      v-if="toConfirm.way === 'goOn'"
      id-base="older-file"
      :title="t('rules.olderFile.goOn')"
      :intro="t('rules.olderFile.then')"
    >
      <form class="space-y-4 p-4 sm:p-6" novalidate @submit.prevent="send">
        <p class="text-sm" data-test="older-file-stays">
          {{ t('rules.olderFile.stays') }}
        </p>
        <div class="space-y-1">
          <Label for="older-file-reason">{{ t('companies.act.reason') }}</Label>
          <Textarea
            id="older-file-reason"
            v-model="reason"
            rows="2"
            :aria-invalid="tried && !reason.trim()"
            data-test="older-file-reason"
          />
          <HelpText>{{
            t('companies.act.reasonHelp', { name: ownerName ?? session.name })
          }}</HelpText>
          <FieldError v-if="tried && !reason.trim()" field="reason">{{
            t('credentials.reasonRequired')
          }}</FieldError>
        </div>
        <Alert v-if="error" tone="error" data-test="older-file-error">{{
          error
        }}</Alert>
        <Button type="submit" :loading="sending" data-test="older-file-send">{{
          t('rules.olderFile.send')
        }}</Button>
      </form>
    </SettingsGroup>
  </div>
</template>
