<script setup lang="ts">
/**
 * #25: the company, created once, by the Human, while the server has none
 * (PACIOLI_COMPANY_SETUP=page). GET /api/setup/company offers the countries
 * with their currency, charts and fiscal year; POST /api/setup/company
 * creates it with the approver token. An agent's token is refused by the
 * server.
 *
 * Plugin mode (claim.required): "/" opens this page (server/routes/ui.ts),
 * which shows the approver token once (POST /api/setup/claim, as /setup
 * does) and keeps it in memory only, in this component: never in a URL or
 * in storage. Once the company is created the page signs in with it, the
 * same session as the sign-in page (sessionStorage, this tab only).
 *
 * The page proposes the country's defaults, checks what it can, asks for an
 * explicit confirmation (it is done once), then opens Connect your agent
 * (issue 363; Home when no agent key is needed). It polls
 * GET /api/setup/company: created elsewhere, it leaves.
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { ApiError } from '../lib/api';
import {
  dateExample,
  fiscalYearEnd,
  fiscalYearStartFrom,
  formFor,
  offersNonprofitChart,
  SETUP_REFUSALS,
  setupBody,
  setupField,
  setupFieldRefusal,
  refusalWords,
  setupIssues,
  typesOf,
  withOrganizationType,
  type ClaimedToken,
  type SetupForm,
  type SetupStatus,
} from '../lib/setup';
import { session, signIn, t } from '../lib/session';
import { day, today } from '../lib/format';
import { api } from '../lib/useApi';
import { setupFinished } from '../lib/setupGate';
import { errorWords } from '../lib/pageState';
import Alert from '../components/ui/Alert.vue';
import Button from '../components/ui/Button.vue';
import Card from '../components/ui/Card.vue';
import Dialog from '../components/ui/Dialog.vue';
import FieldError from '../components/ui/FieldError.vue';
import HelpText from '../components/ui/HelpText.vue';
import Input from '../components/ui/Input.vue';
import Label from '../components/ui/Label.vue';
import Select from '../components/ui/Select.vue';
import PageHeader from '../components/ui/PageHeader.vue';
import StateBlock from '../components/ui/StateBlock.vue';
import DateField from '../components/ui/DateField.vue';
import SetupTimeZone from '../components/SetupTimeZone.vue';
import WholeText from '../components/WholeText.vue';
import { checkZoneField, zoneWords } from '../lib/zone';
import {
  PRIVATE_FOUNDATION,
  typeBrings,
  typeOptionText,
  typesLater,
  typeWords,
} from '../lib/organizationType';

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
// Plugin mode: the token this page showed. Memory only (see above).
const shown = ref<ClaimedToken | null>(null);
const claiming = ref(false);
const claimError = ref('');
// Through a web server, the owner's one-time permission, asked only after the
// address refused (server/keyRelease.ts phraseOpens). Memory only.
const askPermission = ref(false);
const permission = ref('');
const saved = ref(false);
const copied = ref('');

const countries = computed(() => status.value?.countries ?? []);
const country = computed(
  () => countries.value.find((c) => c.name === form.value?.country) ?? null
);
const claimPending = computed(
  () =>
    !shown.value &&
    !!status.value?.claim?.required &&
    !status.value.claim.done
);
// Shown elsewhere (/setup, another tab, before a reload): typed below.
const shownElsewhere = computed(
  () =>
    !shown.value &&
    !!status.value?.claim?.required &&
    !!status.value.claim.done
);

let poll: ReturnType<typeof setInterval> | undefined;
let left = false;
async function leave() {
  if (left) return;
  left = true;
  stopPolling();
  setupFinished();
  await router.replace({ name: session.token ? 'home' : 'signin' });
}
function stopPolling() {
  if (poll !== undefined) clearInterval(poll);
  poll = undefined;
}
// Created from another tab, or the claim done elsewhere: follow it.
async function refresh() {
  if (sending.value || left) return;
  try {
    const next = await api.setupStatus();
    if (sending.value || left) return;
    if (!next.setupNeeded) return await leave();
    if (status.value) status.value = { ...status.value, claim: next.claim };
  } catch {
    // Keep what the page shows; the next poll tries again.
  }
}
onBeforeUnmount(stopPolling);

/**
 * The setup status, read when the page opens; task a5l (Product/UX ask 1):
 * again with StateBlock's Try again, so a failed read isn't a dead end.
 */
async function load() {
  loadError.value = '';
  try {
    status.value = await api.setupStatus();
    if (!status.value.setupNeeded) return await leave();
    const first =
      countries.value.find((c) => c.code === 'vn') ?? countries.value[0];
    if (first && !form.value) form.value = formFor(first, today());
    if (poll === undefined && !left) poll = setInterval(refresh, 5000);
  } catch (err) {
    loadError.value =
      err instanceof ApiError ? `${err.code}: ${err.message}` : String(err);
  }
}
onMounted(load);
/** Task a5l: StateBlock's state for the status read. */
const statusState = computed(() =>
  status.value ? 'ready' : loadError.value ? 'error' : 'loading'
);

// A new country brings its own currency, chart and fiscal year.
watch(
  () => form.value?.country,
  (c, old) => {
    if (!form.value || !old || c === old) return;
    const next = countries.value.find((x) => x.name === c);
    if (next) form.value = formFor(next, today(), form.value.companyName);
  }
);

/** issue 107/98 (core r95): the country's organization types ([] for most). */
const types = computed(() => typesOf(country.value));
/**
 * issue 112 v2 (Product/UX S3-1): a type whose chart is hidden (a
 * household business) is told by what it brings, not by the chart's name.
 */
const chartHidden = computed(
  () =>
    types.value.find((o) => o.value === form.value?.organizationType)
      ?.hiddenChart ===
    true
);
/**
 * ui r148 (Product/UX r102b S4): the type field is described by every line
 * under it: the chart (or, for a hidden chart, what the type brings), what
 * the type brings, and when the chart can still change.
 */
const typeHelpIds = computed(() =>
  [
    'setup-chart-of-type',
    !chartHidden.value && typeBrings(form.value?.organizationType, t)
      ? 'setup-type-brings'
      : '',
    form.value?.organizationType === 'micro' ? 'setup-micro-eligibility' : '',
    form.value?.organizationType === PRIVATE_FOUNDATION
      ? 'setup-not-covered'
      : '',
    'setup-chart-later',
  ]
    .filter(Boolean)
    .join(' ')
);
/** A type chosen brings its chart. */
function chooseType(v: string) {
  if (form.value && country.value)
    form.value = withOrganizationType(form.value, country.value, v);
}

// Either day of the fiscal year fills the other (one year apart).
function setStart(v: string) {
  if (!form.value) return;
  form.value.fiscalYearStart = v;
  const e = fiscalYearEnd(v);
  if (e) form.value.fiscalYearEnd = e;
}
function setEnd(v: string) {
  if (!form.value) return;
  form.value.fiscalYearEnd = v;
  const s = fiscalYearStartFrom(v);
  if (s) form.value.fiscalYearStart = s;
}

async function showToken() {
  claiming.value = true;
  claimError.value = '';
  try {
    shown.value = askPermission.value
      ? await api.claimToken(permission.value)
      : await api.claimToken();
    approverToken.value = shown.value.token;
    permission.value = '';
  } catch (err) {
    const key = err instanceof ApiError ? SETUP_REFUSALS[err.code] : undefined;
    // Through a web server: the tunnel and the page, with the server's port.
    const named = err instanceof ApiError ? err.details : undefined;
    if (err instanceof ApiError && err.code === 'setup_through_web_server')
      askPermission.value = true;
    claimError.value = key
      ? refusalWords(t, key, named)
      : t('setup.failed', {
          message:
            err instanceof ApiError
              ? `${err.code}: ${err.message}`
              : String(err),
        });
    await refresh();
  } finally {
    claiming.value = false;
  }
}

async function copyToken() {
  if (!shown.value) return;
  try {
    await navigator.clipboard.writeText(shown.value.token);
    copied.value = t('setup.claim.copied');
  } catch {
    copied.value = t('setup.claim.copyFailed');
  }
}

async function ask() {
  sendError.value = '';
  if (!form.value) return;
  const found = new Map<string, string>();
  for (const i of setupIssues(form.value, countries.value))
    found.set(i.field, t(i.key));
  // ui r136 (Product/UX S3 1): a zone name the list doesn't have is said at
  // the field, in the page's language, before the confirmation.
  const c = countries.value.find((x) => x.name === form.value?.country);
  if (c && c.timeZone === null) {
    const z = checkZoneField(form.value.timeZone, c.timeZones, session.lang, t);
    if ('issue' in z) found.set('timeZone', z.issue);
    else if (z.zone) form.value.timeZone = z.zone;
  }
  if (!name.value.trim()) found.set('name', t('signin.needName'));
  if (!approverToken.value.trim()) found.set('token', t('setup.issue.token'));
  if (shown.value && !saved.value) found.set('saved', t('setup.issue.saved'));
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
    left = true;
    stopPolling();
    setupFinished();
    confirming.value = false;
    // The person who created it signs in with the token they gave
    // (sessionStorage only, as on the sign-in page).
    signIn(token, name.value.trim());
    // Issue 363: the new company's agents need the key from their first
    // call, the one that helped with the setup too: hand it over now. When
    // that can't be read, Connect your agent says so and reads it again.
    const needsKey = await api
      .agentAccess(token)
      .then((v) => v.company.key?.agentKeyRequired === true)
      .catch(() => true);
    await router.replace(needsKey ? '/agent-key?new=1' : { name: 'home' });
  } catch (err) {
    if (err instanceof ApiError) {
      const key = SETUP_REFUSALS[err.code];
      const field = setupField(
        (err.details as { field?: string } | undefined)?.field
      );
      if (field) {
        confirming.value = false;
        // issue 168: a withdrawn currency in the page's language.
        issues.value = new Map([
          [
            field,
            setupFieldRefusal(field, err.message, err.details, session.lang, t),
          ],
        ]);
        await focusRefused();
      } else if (err.code === 'approver_token_required' || err.code === 'setup_not_for_agents') {
        confirming.value = false;
        issues.value = new Map([['token', t(key ?? 'setup.refused.token')]]);
      } else {
        // ui r141 (Product/UX on r140): our words alone; a code only with
        // the server's own message.
        sendError.value = key
          ? t(key)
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

/**
 * issue 168 (Product/UX cur2 S3-1): after the confirmation closes, the
 * refused field, not Create: on a phone the refusal is above the screen.
 * The dialog gives focus back to its opener one tick after it closes, so
 * this waits one tick more.
 */
async function focusRefused() {
  await nextTick();
  await nextTick();
  document.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
}

// issue 168 (Product/UX cur2 S4-1): a currency refusal goes once the code
// is changed, not at the next Create.
watch(
  () => form.value?.currency,
  () => {
    if (!issues.value.has('currency')) return;
    const left = new Map(issues.value);
    left.delete('currency');
    issues.value = left;
  }
);
// The country's date format, with the fiscal year's first day written in it.
const dateFormatShown = computed(() => {
  const pattern = country.value?.dateFormat ?? '';
  const example = form.value
    ? dateExample(pattern, form.value.fiscalYearStart)
    : '';
  return example
    ? t('setup.dateFormatExample', { pattern, example })
    : pattern;
});
/**
 * #84: the zone the company starts with, for the confirmation: the
 * country's, the one picked, or UTC until one is picked. Null from an
 * older server (no line).
 */
const zoneShown = computed(() => {
  const c = country.value;
  if (!c || c.timeZone === undefined) return null;
  const z = c.timeZone ?? form.value?.timeZone.trim();
  return z ? zoneWords(z, session.lang) : t('setup.timeZoneNone');
});
</script>

<template>
  <main class="p-3 sm:p-6 space-y-4" data-test="setup-company">
    <!-- Task a5l (G3 area 5, issue 165): a centred form, its title above
         the Cards, as Sign in. -->
    <PageHeader :title="t('setup.title')" :intro="t('setup.intro')" />
    <StateBlock
      :state="statusState"
      :error="errorWords(loadError)"
      :rows="4"
      @retry="load"
    >
      <div class="space-y-4">
        <!-- Plugin mode: the approver token, shown once, kept in memory. -->
        <Card
          v-if="form && (claimPending || shown)"
          class="p-4 sm:p-6 space-y-3"
          data-test="setup-claim"
        >
          <h2 class="text-lg font-semibold">{{ t('setup.claim.title') }}</h2>
          <template v-if="!shown">
            <p>
              <strong>{{ t('setup.claim.once') }}</strong
              >{{ ' ' }}{{ t('setup.claim.save') }}
            </p>
            <ul class="list-disc pl-5 space-y-1 text-sm">
              <li>{{ t('setup.claim.use') }}</li>
              <li>{{ t('setup.claim.never') }}</li>
            </ul>
            <Alert
              v-if="claimError"
              tone="error"
              data-test="setup-claim-error"
              >{{ claimError }}</Alert
            >
            <div v-if="askPermission" class="space-y-1">
              <Label for="setup-permission">{{
                t('setup.claim.permission')
              }}</Label>
              <Input
                id="setup-permission"
                v-model="permission"
                type="password"
                autocomplete="off"
                spellcheck="false"
                data-test="setup-permission"
              />
            </div>
            <Button
              :loading="claiming"
              data-test="setup-show-token"
              @click="showToken"
            >
              {{ t('setup.claim.show') }}
            </Button>
          </template>
          <template v-else>
            <div class="space-y-1">
              <Label for="setup-shown">{{ t('setup.token') }}</Label>
              <div class="flex flex-wrap items-center gap-2">
                <Input
                  id="setup-shown"
                  :model-value="shown.token"
                  readonly
                  spellcheck="false"
                  autocomplete="off"
                  class="font-mono min-w-0 flex-1"
                  data-test="setup-shown-token"
                />
                <Button
                  variant="outline"
                  data-test="setup-copy"
                  @click="copyToken"
                  >{{ t('setup.claim.copy') }}</Button
                >
              </div>
              <p class="text-sm" role="status" data-test="setup-copied">
                {{ copied }}
              </p>
            </div>
            <p class="text-sm">{{ t('setup.claim.notAgain') }}</p>
            <div class="space-y-1" data-field="saved">
              <label class="flex items-center gap-2 text-sm">
                <input
                  :checked="saved"
                  type="checkbox"
                  :aria-invalid="!!issue('saved')"
                  data-test="setup-saved"
                  @change="saved = ($event.target as HTMLInputElement).checked"
                />
                {{ t('setup.claim.saved') }}
              </label>
              <FieldError v-if="issue('saved')" field="saved">{{
                issue('saved')
              }}</FieldError>
            </div>
          </template>
        </Card>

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
              <!-- ui r143 (Product/UX S4-2): with types, no chart to change. -->
              <HelpText
                v-if="country?.currency"
                data-test="setup-country-help"
                >{{
                  t(
                    types.length
                      ? 'setup.countryHelpTypes'
                      : 'setup.countryHelp'
                  )
                }}</HelpText
              >
              <HelpText v-else-if="country">{{
                t('setup.noCurrency')
              }}</HelpText>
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
              <!-- issue 107/98 (core r95): a country with types: the type decides
               the chart; one without a pack names its issue, disabled. -->
              <div
                v-if="types.length"
                class="space-y-1 sm:col-span-2"
                data-field="organizationType"
              >
                <Label for="setup-org-type">{{ t('setup.orgType') }}</Label>
                <Select
                  id="setup-org-type"
                  :model-value="form.organizationType ?? ''"
                  class="w-full max-w-full"
                  :aria-invalid="!!issue('organizationType')"
                  :aria-describedby="typeHelpIds"
                  data-test="setup-org-type"
                  @update:model-value="(v) => chooseType(String(v))"
                >
                  <option
                    v-for="o in types"
                    :key="o.value"
                    :value="o.value"
                    :disabled="!o.available"
                  >
                    {{ typeOptionText(o, t) }}
                  </option>
                </Select>
                <HelpText
                  id="setup-chart-of-type"
                  data-test="setup-chart-of-type"
                  ><WholeText
                    :text="
                      chartHidden
                        ? typeBrings(form.organizationType, t)
                        : t('setup.chartOfType', {
                            chart: form.chartOfAccounts,
                          })
                    "
                /></HelpText>
                <HelpText
                  v-if="!chartHidden && typeBrings(form.organizationType, t)"
                  id="setup-type-brings"
                  data-test="setup-type-brings"
                  ><WholeText :text="typeBrings(form.organizationType, t)"
                /></HelpText>
                <!-- ui r181 (issue 105; Product/UX words-105 A5): the gap, once. -->
                <HelpText
                  v-if="form.organizationType === PRIVATE_FOUNDATION"
                  id="setup-not-covered"
                  data-test="setup-not-covered"
                  >{{ t('orgType.foundationNotCovered') }}</HelpText
                >
                <!-- task k113 (issue 113 C7): a cooperative is a preview; what
                 it covers, and where the charter and members go. -->
                <HelpText
                  v-if="form.organizationType === 'cooperative'"
                  id="setup-coop-note"
                  data-test="setup-coop-note"
                  >{{ t('setup.coopNote') }}</HelpText
                >
                <!-- ui r149 (issue 116, 116-6): who is micro, a note, never a check. -->
                <HelpText
                  v-if="form.organizationType === 'micro'"
                  id="setup-micro-eligibility"
                  data-test="setup-micro-eligibility"
                  >{{ t('setup.microEligibility') }}
                  <span class="block" data-test="setup-micro-basis">{{
                    t('setup.microEligibilityBasis')
                  }}</span></HelpText
                >
                <HelpText
                  id="setup-chart-later"
                  data-test="setup-chart-later"
                  >{{ t('setup.chartLater') }}</HelpText
                >
                <HelpText
                  v-if="typesLater(types, t)"
                  data-test="setup-types-later"
                  >{{ typesLater(types, t) }}</HelpText
                >
                <FieldError
                  v-if="issue('organizationType')"
                  field="organizationType"
                  >{{ issue('organizationType') }}</FieldError
                >
              </div>
              <div v-else class="space-y-1" data-field="chartOfAccounts">
                <Label for="setup-chart">{{ t('setup.chart') }}</Label>
                <Select
                  id="setup-chart"
                  v-model="form.chartOfAccounts"
                  class="w-full max-w-full"
                  :aria-describedby="
                    offersNonprofitChart(country?.charts)
                      ? 'setup-chart-help'
                      : undefined
                  "
                  data-test="setup-chart"
                >
                  <option
                    v-for="c in country?.charts ?? []"
                    :key="c"
                    :value="c"
                  >
                    {{ c }}
                  </option>
                </Select>
                <HelpText
                  v-if="offersNonprofitChart(country?.charts)"
                  id="setup-chart-help"
                  >{{ t('setup.chartNonprofitHelp') }}</HelpText
                >
                <FieldError
                  v-if="issue('chartOfAccounts')"
                  field="chartOfAccounts"
                  >{{ issue('chartOfAccounts') }}</FieldError
                >
              </div>
            </div>

            <fieldset class="space-y-1">
              <legend class="font-medium text-sm">
                {{ t('setup.fiscalYear') }}
              </legend>
              <div class="grid gap-4 sm:grid-cols-2">
                <div class="space-y-1" data-field="fiscalYearStart">
                  <Label for="setup-fy">{{ t('setup.fiscalYearStart') }}</Label>
                  <!-- Product/UX a5l S3-1: YYYY-MM-DD in every language. -->
                  <DateField
                    id="setup-fy"
                    :model-value="form.fiscalYearStart"
                    blank-when-invalid
                    :error="issue('fiscalYearStart') || null"
                    data-test="setup-fy-start"
                    @update:model-value="setStart"
                  />
                </div>
                <div class="space-y-1" data-field="fiscalYearEnd">
                  <Label for="setup-fy-end">{{
                    t('setup.fiscalYearEnd')
                  }}</Label>
                  <DateField
                    id="setup-fy-end"
                    :model-value="form.fiscalYearEnd"
                    blank-when-invalid
                    :error="issue('fiscalYearEnd') || null"
                    data-test="setup-fy-end"
                    @update:model-value="setEnd"
                  />
                </div>
              </div>
              <HelpText>{{ t('setup.fiscalYearHelp') }}</HelpText>
            </fieldset>

            <div class="space-y-1" data-field="dateFormat">
              <span class="font-medium text-sm">{{
                t('setup.dateFormat')
              }}</span>
              <p class="text-sm tnum" data-test="setup-date-format">
                {{ dateFormatShown }}
              </p>
              <HelpText>{{ t('setup.dateFormatHelp') }}</HelpText>
            </div>

            <SetupTimeZone
              id="setup-zone"
              v-model="form.timeZone"
              :country="country"
              :issue="issue('timeZone')"
            />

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
                  t(
                    shown
                      ? 'setup.tokenFromAbove'
                      : shownElsewhere
                      ? 'setup.tokenShownElsewhere'
                      : 'setup.tokenHelp'
                  )
                }}</HelpText>
              </div>
            </fieldset>

            <Button
              type="submit"
              :disabled="claimPending"
              data-test="setup-ask"
            >
              {{ t('setup.create') }}
            </Button>
          </form>
        </Card>
      </div>
    </StateBlock>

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
          <dt class="text-text-muted flex-shrink-0">
            {{ t('setup.companyName') }}:
          </dt>
          <dd class="break-words min-w-0">{{ form.companyName.trim() }}</dd>
        </div>
        <div class="flex gap-2">
          <dt class="text-text-muted">{{ t('setup.country') }}:</dt>
          <dd>{{ form.country }} · {{ form.currency.trim() }}</dd>
        </div>
        <div v-if="form.organizationType" class="flex gap-2">
          <dt class="text-text-muted">{{ t('setup.orgType') }}:</dt>
          <dd data-test="setup-confirm-type">
            {{ typeWords(form.organizationType, t) }}
          </dd>
        </div>
        <div v-if="!chartHidden" class="flex gap-2">
          <dt class="text-text-muted">{{ t('setup.chart') }}:</dt>
          <dd>{{ form.chartOfAccounts }}</dd>
        </div>
        <div v-else class="flex gap-2">
          <dt class="text-text-muted">{{ t('setup.typeBrings') }}:</dt>
          <dd data-test="setup-confirm-brings">
            <WholeText :text="typeBrings(form.organizationType, t)" />
          </dd>
        </div>
        <div class="flex gap-2">
          <dt class="text-text-muted">{{ t('setup.fiscalYear') }}:</dt>
          <dd class="tnum">
            {{ day(form.fiscalYearStart) }} – {{ day(form.fiscalYearEnd) }}
          </dd>
        </div>
        <div class="flex gap-2">
          <dt class="text-text-muted">{{ t('setup.dateFormat') }}:</dt>
          <dd class="tnum">{{ dateFormatShown }}</dd>
        </div>
        <div v-if="zoneShown" class="flex gap-2" data-test="setup-confirm-zone">
          <dt class="text-text-muted">{{ t('setup.timeZone') }}:</dt>
          <dd>{{ zoneShown }}</dd>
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
