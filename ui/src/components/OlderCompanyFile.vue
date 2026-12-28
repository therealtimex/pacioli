<script setup lang="ts">
/**
 * Issue 360: the copy of the passkeys beside the company file shows some that
 * the file lacks. It is probably older, so nothing is approved or posted until
 * the owner puts the right one back, or goes on with this one as it is, with
 * its own rules or none. Those, the newer ones that can't be chosen, and what
 * it doesn't open are said before the button. So are the sign-ins that end
 * again, as the owner had revoked them since, and a rule that nobody can meet
 * then. It asks the owner to look; it protects against nobody who can write in
 * the company's folder, and doesn't say that it does.
 */
import { computed, ref } from 'vue';
import type {
  OfferedVersion,
  RulesToConfirmView,
} from '../../../agent-tools/ruleViewTypes';
import { OWNER } from '../lib/approvalRules';
import { ownerAct } from '../lib/companies';
import { focusAfter } from '../lib/focusHeading';
import { when } from '../lib/format';
import { isRulesChanged } from '../lib/rulesRefused';
import { isPasswordSignIn, session, t, tn } from '../lib/session';
import { api, handleError, token } from '../lib/useApi';
import ApprovalRuleWords from './ApprovalRuleWords.vue';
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
  currency: string;
}>();
const emit = defineEmits<{ (e: 'confirmed'): void; (e: 'changed'): void }>();

const from = (where: OfferedVersion['from']) =>
  computed(() => props.toConfirm.offered.find((v) => v.from === where) ?? null);
const own = from('file');
const newer = from('copy');
const nameIn = (v: OfferedVersion | null) => (id: string) =>
  id === OWNER
    ? t('rules.owner')
    : v?.people.find((p) => p.id === id)?.name ?? id;

/** As they are numbered above it. */
const notMet = computed(() =>
  (own.value?.rules ?? []).flatMap((r, n) =>
    props.toConfirm.cannotBeMet.includes(r.id) ? [`R${n + 1}`] : []
  )
);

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
    <Alert
      v-if="toConfirm.way === 'newestFile'"
      tone="info"
      data-test="older-file-stopped"
      >{{ t('rules.confirm.newestFile') }}</Alert
    >
    <SettingsGroup
      v-if="toConfirm.way === 'goOn'"
      id-base="older-file"
      :title="t('rules.olderFile.goOn')"
      :intro="t('rules.olderFile.then')"
    >
      <form class="space-y-4 p-4 sm:p-6" novalidate @submit.prevent="send">
        <section class="space-y-2" data-test="older-file-after">
          <p class="font-medium">{{ t('rules.olderFile.after') }}</p>
          <p v-if="!own?.rules.length" class="text-sm">
            {{ t('rules.olderFile.afterNone') }}
          </p>
          <ApprovalRuleWords
            v-for="(r, n) in own?.rules ?? []"
            :key="r.id"
            :rule="r"
            :number="n + 1"
            :name-of="nameIn(own)"
            :currency="currency"
          />
        </section>
        <details v-if="newer" data-test="older-file-newer">
          <summary>{{ t('rules.olderFile.newer') }}</summary>
          <div class="space-y-2 pt-2">
            <p class="text-sm">{{ t('rules.olderFile.newerNote') }}</p>
            <p v-if="!newer.rules.length" class="text-sm">
              {{ t('rules.confirm.noRules') }}
            </p>
            <ApprovalRuleWords
              v-for="(r, n) in newer.rules"
              :key="r.id"
              :rule="r"
              :number="n + 1"
              :name-of="nameIn(newer)"
              :currency="currency"
            />
          </div>
        </details>
        <Notice
          v-if="toConfirm.cannotBeMet.length"
          level="attention"
          data-test="older-file-not-met"
        >
          <p v-for="rule in notMet" :key="rule">
            {{ t('rules.olderFile.cannotBeMet', { rule }) }}
          </p>
        </Notice>
        <section class="space-y-2" data-test="older-file-sign-ins">
          <p class="font-medium">{{ t('credentials.title') }}</p>
          <ul
            v-if="toConfirm.endsAgain.length"
            class="list-disc space-y-1 pl-5 text-sm"
          >
            <li v-for="p in toConfirm.endsAgain" :key="p.id">
              {{
                t('rules.olderFile.endsAgain', { name: p.name, at: when(p.at) })
              }}
            </li>
          </ul>
          <p v-if="toConfirm.lapses" class="text-sm">
            {{ tn('rules.confirm.lapses', toConfirm.lapses) }}
          </p>
          <p class="text-sm">{{ t('rules.olderFile.others') }}</p>
        </section>
        <p class="text-sm" data-test="older-file-stays">
          {{ t('rules.olderFile.stays') }}
        </p>
        <!-- Issue 414: said here, not after the form is filled in. -->
        <p v-if="isPasswordSignIn()" data-test="key-itself">
          {{ t('password.keyItself') }}
        </p>
        <template v-else>
          <div class="space-y-1">
            <Label for="older-file-reason">{{
              t('companies.act.reason')
            }}</Label>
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
          <Button
            type="submit"
            :loading="sending"
            data-test="older-file-send"
            >{{ t('rules.olderFile.send') }}</Button
          >
        </template>
      </form>
    </SettingsGroup>
  </div>
</template>
