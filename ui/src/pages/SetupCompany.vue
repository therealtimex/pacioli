<script setup lang="ts">
/**
 * #25: the company, created once, by the Human, while the server has none
 * (PACIOLI_COMPANY_SETUP=page). GET /api/setup/company offers the countries
 * with their currency, charts and fiscal year; POST /api/setup/company
 * creates it with the approver token, the one shown on /setup (plugin mode
 * requires that page first). An agent's token is refused by the server.
 *
 * The page proposes the country's defaults, checks what it can, asks for an
 * explicit confirmation (it is done once), then signs in with the token it
 * was given and opens Home.
 */
import { computed, nextTick, onMounted, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { ApiError } from '../lib/api';
import {
  fiscalYearEnd,
  formFor,
  SETUP_REFUSALS,
  setupBody,
  setupField,
  setupIssues,
  type SetupForm,
  type SetupStatus,
} from '../lib/setup';
import { session, signIn, t } from '../lib/session';
import { day, today } from '../lib/format';
import { api } from '../lib/useApi';
import { setupFinished } from '../lib/setupGate';
import Alert from '../components/ui/Alert.vue';
import Button from '../components/ui/Button.vue';
import Card from '../components/ui/Card.vue';
import Dialog from '../components/ui/Dialog.vue';
import FieldError from '../components/ui/FieldError.vue';
import HelpText from '../components/ui/HelpText.vue';
import Input from '../components/ui/Input.vue';
import Label from '../components/ui/Label.vue';
import Select from '../components/ui/Select.vue';
import Skeleton from '../components/ui/Skeleton.vue';

const router = useRouter();
const status = ref<SetupStatus | null>(null);
const loadError = ref('');
const form = ref<SetupForm | null>(null);
const approverToken = ref('');
const name = ref(session.name);
const issues = ref(new Map<string, string>());
const confirming = ref(false);
const sending = ref(false);
const sendError = ref('');

const countries = computed(() => status.value?.countries ?? []);
const country = computed(
  () => countries.value.find((c) => c.name === form.value?.country) ?? null
);
const claimPending = computed(
  () => !!status.value?.claim?.required && !status.value.claim.done
);
const end = computed(() =>
  form.value ? fiscalYearEnd(form.value.fiscalYearStart) : ''
);

onMounted(async () => {
  try {
    status.value = await api.setupStatus();
    if (!status.value.setupNeeded) {
      setupFinished();
      await router.replace({ name: session.token ? 'home' : 'signin' });
      return;
    }
    const first =
      countries.value.find((c) => c.code === 'vn') ?? countries.value[0];
    if (first) form.value = formFor(first, today());
  } catch (err) {
    loadError.value =
      err instanceof ApiError ? `${err.code}: ${err.message}` : String(err);
  }
});

// A new country brings its own currency, chart and fiscal year.
watch(
  () => form.value?.country,
  (c, old) => {
    if (!form.value || !old || c === old) return;
    const next = countries.value.find((x) => x.name === c);
    if (next) form.value = formFor(next, today(), form.value.companyName);
  }
);

async function ask() {
  sendError.value = '';
  if (!form.value) return;
  const found = new Map<string, string>();
  for (const i of setupIssues(form.value, countries.value))
    found.set(i.field, t(i.key));
  if (!name.value.trim()) found.set('name', t('signin.needName'));
  if (!approverToken.value.trim()) found.set('token', t('setup.issue.token'));
  issues.value = found;
  if (found.size) {
    await nextTick();
    document
      .querySelector<HTMLElement>('[aria-invalid="true"]')
      ?.focus();
    return;
  }
  confirming.value = true;
}

async function send() {
  if (!form.value) return;
  sending.value = true;
  sendError.value = '';
  const token = approverToken.value.trim();
  try {
    await api.createCompany(token, setupBody(form.value));
    setupFinished();
    confirming.value = false;
    // The person who created it signs in with the token they gave
    // (sessionStorage only, as on the sign-in page).
    signIn(token, name.value.trim());
    await router.replace({ name: 'home' });
  } catch (err) {
    if (err instanceof ApiError) {
      const key = SETUP_REFUSALS[err.code];
      const field = setupField(
        (err.details as { field?: string } | undefined)?.field
      );
      if (field) {
        confirming.value = false;
        issues.value = new Map([[field, err.message]]);
      } else if (err.code === 'approver_token_required' || err.code === 'setup_not_for_agents') {
        confirming.value = false;
        issues.value = new Map([['token', t(key ?? 'setup.refused.token')]]);
      } else {
        sendError.value = key
          ? `${t(key)} (${err.code})`
          : t('setup.failed', { message: `${err.code}: ${err.message}` });
      }
    } else {
      sendError.value = String(err);
    }
  } finally {
    sending.value = false;
  }
}

const issue = (f: string) => issues.value.get(f) ?? '';
</script>

<template>
  <main
    class="mx-auto max-w-2xl p-3 sm:p-6 space-y-4"
    data-test="setup-company"
  >
    <div class="space-y-1">
      <h1 class="text-2xl font-semibold">{{ t('setup.title') }}</h1>
      <p class="text-text-muted">{{ t('setup.intro') }}</p>
    </div>
    <Alert v-if="loadError" tone="error">{{ loadError }}</Alert>
    <Skeleton
      v-if="!status && !loadError"
      :label="t('app.loading')"
      :lines="4"
    />
    <Alert v-if="claimPending" tone="warn" data-test="setup-claim">
      {{ t('setup.claim') }}
      <a href="/setup" class="link ml-1">{{ t('setup.claimLink') }}</a>
    </Alert>

    <Card v-if="form" class="p-4 sm:p-6">
      <form class="space-y-4" novalidate @submit.prevent="ask">
        <div class="space-y-1" data-field="companyName">
          <Label for="setup-name">{{ t('setup.companyName') }}</Label>
          <Input
            id="setup-name"
            v-model="form.companyName"
            maxlength="140"
            :aria-invalid="!!issue('companyName')"
            data-test="setup-company-name"
          />
          <FieldError v-if="issue('companyName')" field="companyName">{{
            issue('companyName')
          }}</FieldError>
        </div>

        <div class="space-y-1" data-field="country">
          <Label for="setup-country">{{ t('setup.country') }}</Label>
          <Select
            id="setup-country"
            v-model="form.country"
            class="w-full max-w-full"
            data-test="setup-country"
          >
            <option v-for="c in countries" :key="c.code" :value="c.name">
              {{ c.name }}
            </option>
          </Select>
          <FieldError v-if="issue('country')" field="country">{{
            issue('country')
          }}</FieldError>
          <HelpText v-if="country?.currency">{{
            t('setup.countryHelp', {
              currency: country.currency,
              format: country.dateFormat,
            })
          }}</HelpText>
          <HelpText v-else-if="country">{{ t('setup.noCurrency') }}</HelpText>
        </div>

        <div class="grid gap-4 sm:grid-cols-2">
          <div class="space-y-1" data-field="currency">
            <Label for="setup-currency">{{ t('setup.currency') }}</Label>
            <Input
              id="setup-currency"
              v-model="form.currency"
              maxlength="3"
              class="uppercase"
              :aria-invalid="!!issue('currency')"
              data-test="setup-currency"
            />
            <FieldError v-if="issue('currency')" field="currency">{{
              issue('currency')
            }}</FieldError>
          </div>
          <div class="space-y-1" data-field="chartOfAccounts">
            <Label for="setup-chart">{{ t('setup.chart') }}</Label>
            <Select
              id="setup-chart"
              v-model="form.chartOfAccounts"
              class="w-full max-w-full"
              data-test="setup-chart"
            >
              <option v-for="c in country?.charts ?? []" :key="c" :value="c">
                {{ c }}
              </option>
            </Select>
            <FieldError
              v-if="issue('chartOfAccounts')"
              field="chartOfAccounts"
              >{{ issue('chartOfAccounts') }}</FieldError
            >
          </div>
        </div>

        <div class="space-y-1" data-field="fiscalYearStart">
          <Label for="setup-fy">{{ t('setup.fiscalYear') }}</Label>
          <div class="flex flex-wrap items-center gap-2">
            <Input
              id="setup-fy"
              v-model="form.fiscalYearStart"
              type="date"
              class="tnum"
              :aria-invalid="!!issue('fiscalYearStart')"
              data-test="setup-fy-start"
            />
            <span class="text-sm" data-test="setup-fy-end">{{
              end ? t('setup.fiscalYearTo', { end }) : ''
            }}</span>
          </div>
          <FieldError v-if="issue('fiscalYearStart')" field="fiscalYearStart">{{
            issue('fiscalYearStart')
          }}</FieldError>
          <HelpText>{{ t('setup.fiscalYearHelp') }}</HelpText>
        </div>

        <fieldset class="space-y-4 border-t border-border pt-4">
          <legend class="font-semibold">{{ t('setup.who') }}</legend>
          <div class="space-y-1" data-field="name">
            <Label for="setup-person">{{ t('signin.name') }}</Label>
            <Input
              id="setup-person"
              v-model="name"
              autocomplete="name"
              :aria-invalid="!!issue('name')"
              data-test="setup-person"
            />
            <FieldError v-if="issue('name')" field="name">{{
              issue('name')
            }}</FieldError>
          </div>
          <div class="space-y-1" data-field="token">
            <Label for="setup-token">{{ t('setup.token') }}</Label>
            <Input
              id="setup-token"
              v-model="approverToken"
              type="password"
              autocomplete="off"
              :aria-invalid="!!issue('token')"
              aria-describedby="setup-token-help"
              data-test="setup-token"
            />
            <FieldError v-if="issue('token')" field="token">{{
              issue('token')
            }}</FieldError>
            <HelpText id="setup-token-help">{{
              t('setup.tokenHelp')
            }}</HelpText>
          </div>
        </fieldset>

        <Button type="submit" :disabled="claimPending" data-test="setup-ask">
          {{ t('setup.create') }}
        </Button>
      </form>
    </Card>

    <Dialog
      id="setup-confirm"
      :open="confirming"
      dismissal="explicit"
      role="alertdialog"
      data-test="setup-confirm"
    >
      <template #title>{{ t('setup.confirm.title') }}</template>
      <template #description>
        <p>{{ t('setup.confirm.what') }}</p>
      </template>
      <dl v-if="form" class="text-sm space-y-1" data-test="setup-summary">
        <div class="flex gap-2">
          <dt class="text-text-muted shrink-0">
            {{ t('setup.companyName') }}:
          </dt>
          <dd class="break-words min-w-0">{{ form.companyName.trim() }}</dd>
        </div>
        <div class="flex gap-2">
          <dt class="text-text-muted">{{ t('setup.country') }}:</dt>
          <dd>{{ form.country }} · {{ form.currency.trim() }}</dd>
        </div>
        <div class="flex gap-2">
          <dt class="text-text-muted">{{ t('setup.chart') }}:</dt>
          <dd>{{ form.chartOfAccounts }}</dd>
        </div>
        <div class="flex gap-2">
          <dt class="text-text-muted">{{ t('setup.fiscalYear') }}:</dt>
          <dd class="tnum">{{ day(form.fiscalYearStart) }} – {{ day(end) }}</dd>
        </div>
      </dl>
      <Alert
        v-if="sendError"
        tone="error"
        tabindex="-1"
        data-test="setup-error"
        >{{ sendError }}</Alert
      >
      <template #footer>
        <Button
          variant="outline"
          :disabled="sending"
          data-test="setup-cancel"
          @click="confirming = false"
        >
          {{ t('decide.cancel') }}
        </Button>
        <Button :loading="sending" data-test="setup-send" @click="send">
          {{ t('setup.confirm.send') }}
        </Button>
      </template>
    </Dialog>
  </main>
</template>
