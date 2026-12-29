<script setup lang="ts">
/**
 * Issue 414: a new viewer, cashier or (U3) approver: who, and what they do.
 * The server makes the passphrase, and the page shows it once
 * (PassphraseOnce). An approver approves at this computer until they have a
 * passkey or a long key, and the owner confirms their first sign-in: said
 * before anything is filled in, with the way to a key of their own. So is
 * that a RealTimeX cloud address lets nobody through with a password.
 */
import { computed, ref } from 'vue';
import { isCloudHost } from '../lib/cloudHost';
import { ownerAct } from '../lib/companies';
import { NAME_MAX, nameIssue } from '../lib/credentials';
import { focusAfter } from '../lib/focusHeading';
import { detailsOf } from '../lib/ownerAccount';
import { waitingChangeOf } from '../lib/passkeyWords';
import { session, t } from '../lib/session';
import { api, handleError, token } from '../lib/useApi';
import type { MadeUser, PasswordRole, UserRole } from '../lib/users';
import Alert from './ui/Alert.vue';
import Button from './ui/Button.vue';
import FieldError from './ui/FieldError.vue';
import HelpText from './ui/HelpText.vue';
import Input from './ui/Input.vue';
import Label from './ui/Label.vue';
import Notice from './ui/Notice.vue';

const props = defineProps<{
  /** What the agent needs once somebody signs in here (issue 68). */
  agent?: 'willNeed' | 'keyInUse' | null;
  /** From the till: a cashier is meant. */
  role?: UserRole;
  hostname?: string;
  /** U3.2b: the owner's passkey confirms an approver, not a number. */
  passkeysOn?: boolean;
}>();
const emit = defineEmits<{
  (e: 'made', made: MadeUser): void;
  (e: 'approver'): void;
}>();

const ORDER: UserRole[] = ['viewer', 'cashier', 'approver'];
const role = ref<UserRole>(props.role ?? 'viewer');
const fullName = ref('');
const tried = ref(false);
const busy = ref(false);
const error = ref('');
const waits = ref(false);
const isTaken = ref(false);
const nameError = computed(() => {
  const key = tried.value ? nameIssue(fullName.value) : null;
  return key ? t(key) : isTaken.value ? t('users.add.taken') : '';
});
const isCloud = computed(() => isCloudHost(props.hostname));

async function add() {
  if (busy.value) return;
  tried.value = true;
  isTaken.value = waits.value = false;
  error.value = '';
  if (nameError.value) {
    void focusAfter('#users-name');
    return;
  }
  busy.value = true;
  try {
    const made = await api.newUser(token(), {
      ...ownerAct(session.name, t('users.reason.make')),
      kind: role.value as PasswordRole,
      fullName: fullName.value.normalize('NFC').trim(),
    });
    fullName.value = '';
    tried.value = false;
    emit('made', made);
  } catch (err) {
    isTaken.value = detailsOf(err).reason === 'taken';
    waits.value = !!waitingChangeOf(err);
    if (isTaken.value) void focusAfter('#users-name');
    else error.value = handleError(err);
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <form
    class="space-y-4 p-4 sm:p-6"
    novalidate
    autocomplete="off"
    data-test="users-add"
    @submit.prevent="add"
  >
    <fieldset class="space-y-2">
      <legend class="mb-1 text-sm font-medium">
        {{ t('credentials.make.kind') }}
      </legend>
      <template v-for="r in ORDER" :key="r">
        <label class="radio">
          <input
            v-model="role"
            type="radio"
            name="users-role"
            :value="r"
            autocomplete="off"
            :data-test="`users-role-${r}`"
          />
          {{ t(`users.role.${r}`) }}
        </label>
        <HelpText class="pl-6">{{ t(`users.roleHelp.${r}`) }}</HelpText>
      </template>
    </fieldset>
    <Notice v-if="role === 'approver'" level="note" data-test="users-approver">
      {{ t(passkeysOn ? 'users.add.approverPasskeys' : 'users.add.approver') }}
      <template #action>
        <Button
          size="sm"
          variant="outline"
          data-test="users-to-approver"
          @click="emit('approver')"
          >{{ t('users.add.toApprover') }}</Button
        >
      </template>
    </Notice>
    <div class="space-y-4">
      <Notice v-if="isCloud" level="attention" data-test="users-cloud">{{
        t('users.cloud')
      }}</Notice>
      <Notice
        v-if="agent"
        :level="agent === 'willNeed' ? 'attention' : 'note'"
        data-test="users-agent-before"
        >{{ t(`users.agent.${agent}`) }}</Notice
      >
      <div class="space-y-1">
        <Label for="users-name">{{ t('credentials.make.name') }}</Label>
        <Input
          id="users-name"
          v-model="fullName"
          autocomplete="off"
          autocapitalize="words"
          :maxlength="NAME_MAX"
          :aria-invalid="nameError ? 'true' : undefined"
          aria-describedby="users-name-help"
          data-test="users-name"
        />
        <HelpText id="users-name-help">{{ t('users.add.nameHelp') }}</HelpText>
        <FieldError v-if="nameError" field="fullName">{{
          nameError
        }}</FieldError>
      </div>
      <p class="text-sm">{{ t('users.add.next') }}</p>
      <Alert
        v-if="error"
        :tone="waits ? 'info' : 'error'"
        data-test="users-add-error"
        >{{ error }}</Alert
      >
      <Button type="submit" :loading="busy" data-test="users-add-send">{{
        t(`users.add.send.${role}`)
      }}</Button>
    </div>
  </form>
</template>
