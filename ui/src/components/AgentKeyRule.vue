<script setup lang="ts">
/**
 * Issue 363 (Product/UX): "Agents always need their key", on Connect your
 * agent: the one place that changes it. Settings links here.
 *
 * - What is in force and why: on; off; off, but needed now for another
 *   reason (sign-ins, several companies).
 * - After an older company file was put back (`keptOn`), or when the setting
 *   can't be read: the key stays needed, and the owner decides. Keeping it
 *   and turning it off are both recorded.
 * - Turning it on says that agents without the key will stop, and whether
 *   the key has been seen in use. That one use doesn't prove that every
 *   agent has it, so it isn't said to. With no agent key at all it can't be
 *   turned on.
 * - It also says when a call last came without the key (issue 372): whatever
 *   made that one will stop.
 * - Turning it off says what then holds: off never opens more than before.
 */
import { computed, ref } from 'vue';
import type { AgentKeyView } from '../lib/agentAccess';
import { ownerAct } from '../lib/companies';
import { focusAfter } from '../lib/focusHeading';
import { when } from '../lib/format';
import { session, t } from '../lib/session';
import { api, handleError, token } from '../lib/useApi';
import Alert from './ui/Alert.vue';
import Button from './ui/Button.vue';
import Dialog from './ui/Dialog.vue';
import FieldError from './ui/FieldError.vue';
import HelpText from './ui/HelpText.vue';
import Label from './ui/Label.vue';
import Notice from './ui/Notice.vue';
import SettingsGroup from './ui/SettingsGroup.vue';
import Textarea from './ui/Textarea.vue';

const props = defineProps<{
  rule: AgentKeyView;
  /** When an agent last sent this company's key, or null. */
  keyInUseAt: string | null;
  /** Issue 372: when Pacioli last answered a call without the key, or null. */
  withoutKeyAt?: string | null;
  companyName: string;
}>();
const emit = defineEmits<{ (e: 'saved', rule: AgentKeyView): void }>();

const review = computed(
  () => props.rule.keptOn || props.rule.stored === 'unreadable'
);
const on = computed(() => props.rule.stored === 'on');
/** The other reasons the key is needed, in words. */
const others = computed(() =>
  props.rule.because
    .filter((b) => b !== 'agent_key_always')
    .map((b) => t(`agentKey.always.because.${b}`))
);
const state = computed(() =>
  on.value
    ? t('agentKey.always.on')
    : others.value.length
    ? t('agentKey.always.offNeeded')
    : t('agentKey.always.off')
);

type Act = 'on' | 'keep' | 'off';
const asking = ref<Act | null>(null);
/** The words of the closing dialog stay until it has gone. */
const act = ref<Act>('on');
const reason = ref('');
const tried = ref(false);
const sending = ref(false);
const error = ref('');
const saved = ref(false);

function ask(what: Act) {
  act.value = what;
  asking.value = what;
  reason.value = '';
  tried.value = false;
  error.value = '';
  saved.value = false;
}
function close() {
  if (!sending.value) asking.value = null;
}
async function send() {
  tried.value = true;
  error.value = '';
  if (!reason.value.trim()) {
    void focusAfter('#agent-key-rule-reason');
    return;
  }
  sending.value = true;
  try {
    const out = await api.setAgentKeyAlways(
      token(),
      act.value !== 'off',
      ownerAct(session.name, reason.value)
    );
    asking.value = null;
    saved.value = true;
    emit('saved', out.key);
    void focusAfter('#agent-key-rule-title');
  } catch (err) {
    error.value = handleError(err);
  } finally {
    sending.value = false;
  }
}
</script>

<template>
  <SettingsGroup
    id-base="agent-key-rule"
    :title="t('agentKey.always.title')"
    data-test="agent-key-rule"
  >
    <div class="p-4 sm:p-6 space-y-3">
      <template v-if="review">
        <Notice level="attention" data-test="agent-key-rule-review">
          <p>
            {{
              t(
                rule.keptOn
                  ? 'agentKey.always.review'
                  : 'agentKey.always.unreadable'
              )
            }}
          </p>
        </Notice>
        <div class="flex flex-wrap gap-2">
          <Button data-test="agent-key-rule-keep" @click="ask('keep')">{{
            t('agentKey.always.keep')
          }}</Button>
          <Button
            variant="outline"
            data-test="agent-key-rule-off"
            @click="ask('off')"
            >{{ t('agentKey.always.turnOff') }}</Button
          >
        </div>
      </template>
      <template v-else>
        <p class="text-sm" data-test="agent-key-rule-state">{{ state }}</p>
        <ul
          v-if="!on && others.length"
          class="list-disc pl-5 text-sm"
          data-test="agent-key-rule-because"
        >
          <li v-for="x in others" :key="x">{{ x }}</li>
        </ul>
        <p
          v-if="!on && !rule.exists"
          id="agent-key-rule-no-key"
          class="text-sm"
          data-test="agent-key-rule-no-key"
        >
          {{ t('agentKey.always.noKey') }}
        </p>
        <Button
          v-if="on"
          variant="outline"
          data-test="agent-key-rule-off"
          @click="ask('off')"
          >{{ t('agentKey.always.turnOff') }}</Button
        >
        <Button
          v-else
          variant="outline"
          :disabled="!rule.exists"
          :aria-describedby="rule.exists ? undefined : 'agent-key-rule-no-key'"
          data-test="agent-key-rule-on"
          @click="ask('on')"
          >{{ t('agentKey.always.turnOn') }}</Button
        >
      </template>
      <p
        :class="saved ? 'text-sm' : 'sr-only'"
        role="status"
        data-test="agent-key-rule-saved"
      >
        {{ saved ? t('settingsRow.saved') : '' }}
      </p>
    </div>

    <Dialog
      id="agent-key-rule-ask"
      :open="asking !== null"
      dismissal="explicit"
      role="alertdialog"
      data-test="agent-key-rule-confirm"
      @close="close"
    >
      <template #title>{{ t(`agentKey.always.confirm.${act}`) }}</template>
      <template #description>
        <div class="space-y-2" data-test="agent-key-rule-what">
          <template v-if="act === 'off'">
            <template v-if="others.length">
              <p>{{ t('agentKey.always.offStill') }}</p>
              <ul class="list-disc pl-5">
                <li v-for="x in others" :key="x">{{ x }}</li>
              </ul>
            </template>
            <p v-else>
              {{ t('agentKey.always.offWhat', { name: companyName }) }}
            </p>
          </template>
          <template v-else>
            <p>{{ t('agentKey.always.onWhat') }}</p>
            <p>
              {{
                keyInUseAt
                  ? t('agentKey.always.onSeen', { at: when(keyInUseAt) })
                  : t('agentKey.always.onNotSeen')
              }}
            </p>
            <p v-if="withoutKeyAt" data-test="agent-key-rule-without">
              {{ t('agentKey.always.onWithout', { at: when(withoutKeyAt) }) }}
            </p>
          </template>
        </div>
      </template>
      <div class="space-y-1" data-field="reason">
        <Label for="agent-key-rule-reason">{{
          t('companies.act.reason')
        }}</Label>
        <Textarea
          id="agent-key-rule-reason"
          v-model="reason"
          rows="2"
          maxlength="2000"
          :aria-invalid="tried && !reason.trim()"
          data-test="agent-key-rule-reason"
        />
        <HelpText>{{
          t('companies.act.reasonHelp', { name: session.name })
        }}</HelpText>
        <FieldError v-if="tried && !reason.trim()" field="reason">{{
          t('companies.act.reasonRequired')
        }}</FieldError>
        <Alert v-if="error" tone="error" data-test="agent-key-rule-error">{{
          error
        }}</Alert>
      </div>
      <template #footer>
        <Button
          variant="outline"
          :disabled="sending"
          data-test="agent-key-rule-cancel"
          @click="close"
          >{{ t('decide.cancel') }}</Button
        >
        <Button
          :loading="sending"
          data-test="agent-key-rule-send"
          @click="send"
          >{{
            t(
              act === 'off'
                ? 'agentKey.always.turnOff'
                : act === 'keep'
                ? 'agentKey.always.keep'
                : 'agentKey.always.turnOn'
            )
          }}</Button
        >
      </template>
    </Dialog>
  </SettingsGroup>
</template>
