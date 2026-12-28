<script setup lang="ts">
/**
 * Issue 414 U3: the owner's tap on an approver's first sign-in, on a page of
 * its own (`/settings/users/:id/confirm`), opened from Home's "Needs you" and
 * from the person's row on Users. The number is read here and sent back with
 * the answer, so a Yes counts only for the number this page showed. The
 * owner's only (OWNER_PAGES); ConfirmPerson draws it (its gallery entry).
 */
import { onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import ConfirmPerson from '../components/ConfirmPerson.vue';
import PageHeader from '../components/ui/PageHeader.vue';
import StateBlock from '../components/ui/StateBlock.vue';
import { ownerAct } from '../lib/companies';
import { focusAfter } from '../lib/focusHeading';
import { recordState } from '../lib/pageState';
import { session, t } from '../lib/session';
import { api, handleError, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import { usePageTitle } from '../lib/usePageTitle';

const props = defineProps<{ id: string }>();
usePageTitle(() => t('confirmPerson.title'));
const router = useRouter();
const page = useLoad(() => api.userTap(token(), props.id));
onMounted(page.load);
const busy = ref<'yes' | 'no' | null>(null);
const done = ref<'yes' | 'no' | null>(null);
const error = ref('');

async function answer(what: 'yes' | 'no') {
  const shown = page.data.value;
  if (!shown || busy.value) return;
  busy.value = what;
  error.value = '';
  try {
    await api.userTapAnswer(
      token(),
      props.id,
      what === 'yes' ? 'tap-yes' : 'tap-no',
      {
        ...ownerAct(session.name, t(`confirmPerson.reason.${what}`)),
        number: shown.number,
      }
    );
    done.value = what;
    void focusAfter('[data-test="confirm-done"]');
  } catch (err) {
    error.value = handleError(err);
  } finally {
    busy.value = null;
  }
}

/** After "No": the new passphrase is made on Users, and shown there once. */
function newPassphrase() {
  void router.push({ name: 'credentials', query: { person: props.id } });
}
</script>

<template>
  <main class="space-y-4 p-3 sm:p-6">
    <PageHeader :title="t('confirmPerson.title')" />
    <StateBlock
      :state="recordState(!!page.data.value, page.error.value)"
      :rows="4"
      :error="page.error.value"
      @retry="page.load"
    >
      <template #empty>{{ t('confirmPerson.nobody') }}</template>
      <ConfirmPerson
        v-if="page.data.value"
        :name="page.data.value.name"
        :number="page.data.value.number"
        :at="page.data.value.since ?? ''"
        :until="page.data.value.until ?? ''"
        :again="!!page.data.value.again"
        :waiting="page.data.value.waitingApprovals ?? []"
        :busy="busy"
        :error="error"
        :done="done"
        @yes="answer('yes')"
        @no="answer('no')"
        @new-passphrase="newPassphrase"
      />
    </StateBlock>
  </main>
</template>
