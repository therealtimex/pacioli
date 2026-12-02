<script setup lang="ts">
/**
 * #46 (lead r63): the companies of this installation.
 * - The company this token is for (GET /api/session), and how to switch:
 *   sign out, then sign in with the other company's approver token. There
 *   is no picker across tokens, and no token is kept for another company.
 * - For the owner (main's approver token): every company, the folders that
 *   didn't open with their reason in words, and New company (POST
 *   /api/companies). The two new tokens are shown once, here, in memory
 *   only: never in browser storage, never in the URL, never logged; gone
 *   when the page is left or the owner says they are saved.
 * - Anyone else: their own company, and plainly that only the owner sees
 *   every company and makes new ones (the server answers 403 owner_only).
 */
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { ApiError } from '../lib/api';
import {
  brokenReasonKey,
  COMPANY_REFUSALS,
  newCompanyBody,
  newCompanyIssues,
  suggestedId,
  type CompaniesView,
  type MadeCompany,
  type NewCompanyForm,
} from '../lib/companies';
import { session, signOut, t } from '../lib/session';
import { api, handleError, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import { usePageTitle } from '../lib/usePageTitle';
import Alert from '../components/ui/Alert.vue';
import Button from '../components/ui/Button.vue';
import Card from '../components/ui/Card.vue';
import FieldError from '../components/ui/FieldError.vue';
import HelpText from '../components/ui/HelpText.vue';
import Input from '../components/ui/Input.vue';
import Label from '../components/ui/Label.vue';
import Skeleton from '../components/ui/Skeleton.vue';

usePageTitle(() => t('companies.title'));
const router = useRouter();
const list = useLoad(async () => api.companies(token()));
onMounted(list.load);
const view = computed<CompaniesView | null>(() => list.data.value);
const brokenWords = (reason: string) => {
  const k = brokenReasonKey(reason);
  return k ? t(k) : reason;
};

// ------------------------------------------------------------ new company
const form = reactive<NewCompanyForm>({
  id: '',
  companyName: '',
  country: '',
  currency: '',
});
/** The id follows the name until the owner types one of their own. */
const idTouched = ref(false);
watch(
  () => form.companyName,
  (name) => {
    if (!idTouched.value) form.id = suggestedId(name);
  }
);
const tried = ref(false);
const issues = computed(() => (tried.value ? newCompanyIssues(form) : {}));
const sending = ref(false);
const sendError = ref('');
/** The new company and its two tokens: this page's memory, nowhere else. */
const made = ref<MadeCompany | null>(null);
const copied = ref('');

function refusal(err: unknown): string {
  if (err instanceof ApiError) {
    const k = COMPANY_REFUSALS[err.code];
    if (k) return `${t(k)} (${err.code})`;
  }
  return handleError(err);
}

async function create() {
  tried.value = true;
  sendError.value = '';
  if (Object.keys(newCompanyIssues(form)).length) return;
  sending.value = true;
  try {
    made.value = await api.newCompany(token(), newCompanyBody(form));
    form.id = '';
    form.companyName = '';
    form.country = '';
    form.currency = '';
    idTouched.value = false;
    tried.value = false;
    copied.value = '';
    await list.load();
  } catch (err) {
    sendError.value = refusal(err);
  } finally {
    sending.value = false;
  }
}

async function copy(which: 'approverToken' | 'agentToken') {
  if (!made.value) return;
  try {
    await navigator.clipboard.writeText(made.value[which]);
    copied.value = t('setup.claim.copied');
  } catch {
    copied.value = t('setup.claim.copyFailed');
  }
}
/** Saved: the tokens leave the page. */
function forget() {
  made.value = null;
  copied.value = '';
}
onBeforeUnmount(forget);

function switchCompany() {
  forget();
  signOut();
  void router.push({ name: 'signin' });
}
</script>

<template>
  <main class="mx-auto max-w-5xl p-3 sm:p-6 space-y-4" data-test="companies">
    <div class="space-y-1">
      <h1 class="text-2xl font-semibold">{{ t('companies.title') }}</h1>
      <p class="text-text-muted">{{ t('companies.intro') }}</p>
    </div>

    <Card class="p-4 space-y-2" data-test="companies-current">
      <p>
        {{ t('companies.current') }}{{ ' '
        }}<strong data-test="companies-current-name">{{
          session.company?.name || session.company?.id || '—'
        }}</strong>
        <span v-if="session.company" class="text-text-muted id">
          ({{ session.company.id }})</span
        >
      </p>
      <p class="text-sm">{{ t('companies.switchHow') }}</p>
      <Button
        variant="outline"
        data-test="companies-switch"
        @click="switchCompany"
      >
        {{ t('companies.switch') }}
      </Button>
    </Card>

    <Alert v-if="list.error.value" tone="error">{{ list.error.value }}</Alert>
    <Skeleton
      v-if="list.loading.value && !view"
      :label="t('app.loading')"
      :lines="3"
    />

    <template v-if="view && !view.owner">
      <Alert tone="info" data-test="companies-not-owner">{{
        t('companies.notOwner')
      }}</Alert>
    </template>

    <template v-if="view && view.owner">
      <Card class="p-4 space-y-3">
        <h2 class="font-semibold">{{ t('companies.list') }}</h2>
        <table class="tbl tbl-cards" role="table" data-test="companies-table">
          <thead role="rowgroup">
            <tr role="row">
              <th role="columnheader">{{ t('companies.col.name') }}</th>
              <th role="columnheader">{{ t('companies.col.id') }}</th>
              <th role="columnheader">{{ t('companies.col.country') }}</th>
              <th role="columnheader">{{ t('companies.col.currency') }}</th>
            </tr>
          </thead>
          <tbody role="rowgroup">
            <tr
              v-for="c in view.companies"
              :key="c.id"
              role="row"
              :data-company="c.id"
              data-test="companies-row"
            >
              <td class="break-words" role="cell">
                {{ c.name ?? '—' }}
                <span
                  v-if="session.company?.id === c.id"
                  class="text-text-muted text-sm"
                  data-test="companies-this"
                  >· {{ t('companies.thisOne') }}</span
                >
              </td>
              <td class="id" role="cell" :data-label="t('companies.col.id')">
                {{ c.id }}
              </td>
              <td role="cell" :data-label="t('companies.col.country')">
                {{ c.country ?? '—' }}
              </td>
              <td role="cell" :data-label="t('companies.col.currency')">
                {{ c.currency ?? '—' }}
              </td>
            </tr>
          </tbody>
        </table>
        <div v-if="view.broken.length" class="space-y-1">
          <h3 class="font-semibold">{{ t('companies.brokenTitle') }}</h3>
          <ul class="text-sm space-y-1" data-test="companies-broken">
            <li
              v-for="b in view.broken"
              :key="b.id"
              :data-company="b.id"
              data-test="companies-broken-row"
            >
              <span class="id">{{ b.id }}:</span>{{ ' '
              }}{{ brokenWords(b.reason) }}
            </li>
          </ul>
        </div>
      </Card>

      <Card
        v-if="made"
        class="p-4 space-y-3"
        data-test="companies-made"
        role="status"
      >
        <h2 class="font-semibold">
          {{
            t('companies.made', {
              name: made.company.name ?? made.company.id,
            })
          }}
        </h2>
        <p class="text-sm">{{ t('setup.claim.once') }}</p>
        <div
          v-for="which in ['approverToken', 'agentToken'] as const"
          :key="which"
          class="space-y-1"
        >
          <Label :for="`companies-${which}`">{{
            t(`companies.token.${which}`)
          }}</Label>
          <div class="flex flex-wrap items-center gap-2">
            <Input
              :id="`companies-${which}`"
              :model-value="made[which]"
              readonly
              spellcheck="false"
              autocomplete="off"
              class="font-mono min-w-0 flex-1"
              :data-test="`companies-${which}`"
            />
            <Button
              variant="outline"
              :data-test="`companies-copy-${which}`"
              @click="copy(which)"
              >{{ t('setup.claim.copy') }}</Button
            >
          </div>
          <HelpText>{{ t(`companies.token.${which}Help`) }}</HelpText>
        </div>
        <p class="text-sm" role="status" data-test="companies-copied">
          {{ copied }}
        </p>
        <p class="text-sm">{{ t('companies.notAgain') }}</p>
        <Button data-test="companies-saved" @click="forget">{{
          t('companies.saved')
        }}</Button>
      </Card>

      <Card
        as="form"
        class="p-4 space-y-3"
        novalidate
        data-test="companies-new"
        @submit.prevent="create"
      >
        <h2 class="font-semibold">{{ t('companies.new.title') }}</h2>
        <p class="text-sm text-text-muted">{{ t('companies.new.intro') }}</p>
        <div class="space-y-1" data-field="companyName">
          <Label for="companies-name">{{ t('setup.companyName') }}</Label>
          <Input
            id="companies-name"
            v-model="form.companyName"
            autocomplete="off"
            :aria-invalid="!!issues.companyName"
            data-test="companies-new-name"
          />
          <FieldError v-if="issues.companyName" field="companyName">{{
            t(issues.companyName)
          }}</FieldError>
        </div>
        <div class="space-y-1" data-field="id">
          <Label for="companies-id">{{ t('companies.new.id') }}</Label>
          <Input
            id="companies-id"
            :model-value="form.id"
            autocomplete="off"
            spellcheck="false"
            class="font-mono"
            :aria-invalid="!!issues.id"
            data-test="companies-new-id"
            @update:model-value="
              (v) => {
                idTouched = true;
                form.id = v;
              }
            "
          />
          <HelpText>{{ t('companies.new.idHelp') }}</HelpText>
          <FieldError v-if="issues.id" field="id">{{
            t(issues.id)
          }}</FieldError>
        </div>
        <div class="space-y-1" data-field="country">
          <Label for="companies-country">{{ t('setup.country') }}</Label>
          <Input
            id="companies-country"
            v-model="form.country"
            autocomplete="off"
            :aria-invalid="!!issues.country"
            data-test="companies-new-country"
          />
          <HelpText>{{ t('companies.new.countryHelp') }}</HelpText>
          <FieldError v-if="issues.country" field="country">{{
            t(issues.country)
          }}</FieldError>
        </div>
        <div class="space-y-1" data-field="currency">
          <Label for="companies-currency">{{ t('setup.currency') }}</Label>
          <Input
            id="companies-currency"
            v-model="form.currency"
            autocomplete="off"
            class="w-32"
            data-test="companies-new-currency"
          />
          <HelpText>{{ t('companies.new.currencyHelp') }}</HelpText>
        </div>
        <Alert v-if="sendError" tone="error" data-test="companies-new-error">{{
          sendError
        }}</Alert>
        <Button
          type="submit"
          :loading="sending"
          data-test="companies-new-send"
          >{{ t('companies.new.send') }}</Button
        >
      </Card>
    </template>
  </main>
</template>
