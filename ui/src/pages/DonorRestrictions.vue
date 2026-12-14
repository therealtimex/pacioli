<script setup lang="ts">
/**
 * #90: donor restrictions, for a company on the US nonprofit pack. Each
 * restriction a donor put on a gift (a purpose, or a time it can't be used
 * before): what came in, what was released, anything else, and what is
 * left, as of a date (GET /api/view/donor-restrictions, core-dev-2's "#90
 * contract"), one card each (components/RestrictionCard.vue), then the
 * totals of what is shown.
 *
 * A release is made here as a draft (components/RestrictionRelease.vue:
 * POST /api/ui/drafts/restriction-release): Dr 4800 naming the
 * restriction / Cr 4800. It waits for approval like any draft
 * (components/OwnDraftActions.vue) and is never posted from this page.
 *
 * Task ga4 (G3 area 3 part 2, issue 150): on the Report template.
 * PageHeader (back to Reports, the intro; Add a restriction its one
 * primary, for the owner), the add form first under it (Product/UX ask 4
 * S4-4), As of (a DateField, the session's date format, whole dates only)
 * and Status the page's own row, on change and outside the read's block
 * (it keeps focus through a read: Product/UX ask 4), the list in
 * StateBlock with nothing to show its empty state (Show all its action
 * when every one is released), not on the pack a note.
 */
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { amt, isIsoDate, today } from '../lib/format';
import { currencyDecimals } from '../lib/money';
import {
  RESTRICTION_STATUSES,
  keepsRestrictions,
  readRestrictions,
  releaseId,
  restrictionStatus,
} from '../lib/restrictions';
import { focusAfter } from '../lib/focusHeading';
import { isOwnerSignIn, session, t } from '../lib/session';
import { api, handleError, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import { usePageTitle } from '../lib/usePageTitle';
import { errorWords } from '../lib/pageState';
import { reportState, reportsBack } from '../lib/reportPage';
import Alert from '../components/ui/Alert.vue';
import Button from '../components/ui/Button.vue';
import Card from '../components/ui/Card.vue';
import DateField from '../components/ui/DateField.vue';
import Label from '../components/ui/Label.vue';
import Notice from '../components/ui/Notice.vue';
import PageHeader from '../components/ui/PageHeader.vue';
import Select from '../components/ui/Select.vue';
import StateBlock from '../components/ui/StateBlock.vue';
import OwnDraftActions from '../components/OwnDraftActions.vue';
import RestrictionCard from '../components/RestrictionCard.vue';
import RestrictionRelease from '../components/RestrictionRelease.vue';
import RestrictionForm from '../components/RestrictionForm.vue';

usePageTitle(() => t('restrictions.title'));
const route = useRoute();
const router = useRouter();

const pack = computed(() => keepsRestrictions(session.companyView));
const asOf = computed(() => {
  const v = route.query.asOf;
  return typeof v === 'string' && isIsoDate(v) ? v : '';
});
const status = computed(() => restrictionStatus(route.query.status));
const currency = computed(
  () => session.companyView?.currency ?? session.company?.currency ?? null
);
const decimals = computed(
  () =>
    session.companyView?.currencyDecimals ?? currencyDecimals(currency.value)
);

const read = async (s: string) =>
  readRestrictions(
    await api.view<Record<string, unknown>>(token(), 'donor-restrictions', {
      asOf: asOf.value || undefined,
      status: s,
    })
  );
/**
 * ui r178 (core2 r168 sweep 5; Product/UX words-r178 Q2): Open stays the
 * default. When it comes back empty, one more read with "all" tells "none at
 * all" (the sentence on how one starts) from "every one fully released" (W1,
 * and a button to All).
 */
const allReleased = ref(false);
const data = useLoad(async () => {
  const v = await read(status.value);
  allReleased.value =
    status.value === 'open' &&
    !v.restrictions.length &&
    (await read('all')).restrictions.length > 0;
  return v;
});
/** W2: to All, then focus the filter (the button is gone with Open). */
function showAll() {
  setQuery('status', 'all');
  void focusAfter('#restrictions-status');
}
function setQuery(key: 'asOf' | 'status', v: string) {
  void router.replace({
    query: {
      ...route.query,
      [key]: v && !(key === 'status' && v === 'open') ? v : undefined,
    },
  });
}

/** The restriction whose release form is open, by name. */
const releasing = ref('');
const saved = ref<{
  name: string;
  amount: string;
  restriction: string;
  remark: string;
} | null>(null);
const sendRelease = (body: Record<string, unknown>) =>
  api.createDraft(token(), 'restriction-release', body);
/** v3 (live run): approved and posted from here, so the figures changed. */
function onPosted() {
  void data.load({ keep: true });
}
function onSaved(out: NonNullable<typeof saved.value>) {
  saved.value = out;
  releasing.value = '';
  void data.load({ keep: true });
  // ui r140 (Product/UX S3, #90 at 390): a release saved from a lower card
  // leaves the notice and "Approve and post" far above: focus goes there.
  void focusAfter('[data-test="release-saved"]');
}
/*
 * ui r172 (core2 r169; Product/UX words-r172): the owner adds a
 * restriction or changes one here (owner only, recorded, posts nothing).
 * core2 r169c (Product/UX r172 S3): Open is "not fully released", so a
 * new one, with nothing received yet, is listed under it: the filter
 * stays as the owner set it.
 */
const owner = computed(() => isOwnerSignIn());
/** The form open: 'new', a restriction's name, or none. */
const forming = ref('');
const formSaved = ref<{ key: string; name: string } | null>(null);
const sendRestriction = (body: Record<string, unknown>) =>
  api.donorRestriction(token(), {
    ...(body as { action: 'create' | 'update'; name: string }),
    approverId: session.name,
    approverKind: 'human',
    reason: t('restrictions.form.reason'),
  });
function openForm(name: string) {
  forming.value = name;
  releasing.value = '';
  formSaved.value = null;
  saved.value = null;
}
function onFormSaved(out: { key: string; name: string; changed: boolean }) {
  const was = forming.value;
  forming.value = '';
  formSaved.value = out.changed ? { key: out.key, name: out.name } : null;
  void data.load({ keep: true });
  void focusAfter(
    out.changed
      ? '[data-test="restriction-form-saved"]'
      : `#${releaseId(was, 'edit')}`
  );
}
function onFormCancel() {
  const was = forming.value;
  forming.value = '';
  void focusAfter(
    was === 'new'
      ? '[data-test="restriction-add"]'
      : `#${releaseId(was, 'edit')}`
  );
}

/** ui r140: Cancel closes the form and returns to the card's Release. */
function onCancel(name: string) {
  releasing.value = '';
  void focusAfter(`#${releaseId(name, 'open')}`);
}

/**
 * The list's block: none shown is its empty state. A save reads again with
 * keep, so a failed re-read is the error, not the old list without a word.
 */
const block = computed(() =>
  reportState(
    {
      data: data.error.value ? null : data.data.value,
      error: data.error.value,
    },
    !!data.data.value && !data.data.value.restrictions.length
  )
);

onMounted(() => {
  if (pack.value) void data.load();
});
// v3 (live run): opened directly (a reload), the company view arrives
// after mount; read the list once it says this is a nonprofit pack company.
watch([asOf, status, pack], () => {
  if (pack.value) void data.load();
});
</script>

<template>
  <main class="restrictions p-3 sm:p-6 space-y-4" data-test="restrictions">
    <PageHeader
      :title="t('restrictions.title')"
      :intro="t('restrictions.intro')"
      :back="reportsBack()"
    >
      <template v-if="pack && owner && forming !== 'new'" #actions>
        <Button data-test="restriction-add" @click="openForm('new')">{{
          t('restrictions.form.add')
        }}</Button>
      </template>
    </PageHeader>

    <Notice v-if="!pack" level="note" data-test="restrictions-not-pack">{{
      t('restrictions.refusal.PACK_REQUIRED')
    }}</Notice>

    <template v-else>
      <Card v-if="forming === 'new'" class="p-4">
        <RestrictionForm
          :send="sendRestriction"
          :describe="handleError"
          @saved="onFormSaved"
          @cancel="onFormCancel"
        />
      </Card>
      <div
        class="flex flex-wrap items-start gap-x-4 gap-y-3"
        data-test="restrictions-bar"
      >
        <div class="space-y-1">
          <Label for="restrictions-asof">{{ t('restrictions.asOf') }}</Label>
          <DateField
            id="restrictions-asof"
            size="sm"
            :model-value="asOf || data.data.value?.asOf || today()"
            data-test="restrictions-asof"
            @update:model-value="(v: string) => setQuery('asOf', v)"
          />
        </div>
        <div class="space-y-1">
          <Label for="restrictions-status">{{
            t('restrictions.status')
          }}</Label>
          <Select
            id="restrictions-status"
            :model-value="status"
            data-test="restrictions-status"
            @update:model-value="(v: string) => setQuery('status', v)"
          >
            <option v-for="s in RESTRICTION_STATUSES" :key="s" :value="s">
              {{ t(`restrictions.status.${s}`) }}
            </option>
          </Select>
        </div>
      </div>

      <Alert
        v-if="formSaved"
        tone="info"
        tabindex="-1"
        data-test="restriction-form-saved"
        >{{ t(formSaved.key, { name: formSaved.name }) }}</Alert
      >
      <template v-if="saved">
        <Alert tone="info" tabindex="-1" data-test="release-saved">
          {{
            t('restrictions.release.saved', {
              name: saved.name,
              amount: amt(saved.amount, currency),
            })
          }}
          <router-link
            :to="{
              name: 'document',
              params: { schemaName: 'JournalEntry', name: saved.name },
            }"
            class="link ml-1"
            >{{ t('restrictions.release.openDraft') }}</router-link
          >
        </Alert>
        <OwnDraftActions
          schema-name="JournalEntry"
          :name="saved.name"
          :summary="
            saved.remark
              ? `${saved.restriction}: ${saved.remark}`
              : saved.restriction
          "
          @posted="onPosted"
        />
      </template>
      <StateBlock
        :state="block"
        :rows="4"
        :error="errorWords(data.error.value)"
        retry-focus="block"
        @retry="data.load"
      >
        <template #empty
          ><span data-test="restrictions-none"
            ><span v-if="allReleased" data-test="restrictions-all-released">{{
              t('restrictions.noneAllReleased')
            }}</span
            ><template v-else>{{
              status === 'open'
                ? t('restrictions.none')
                : t('restrictions.noneAll')
            }}</template></span
          ></template
        >
        <template v-if="allReleased" #empty-action>
          <Button
            variant="secondary"
            data-test="restrictions-show-all"
            @click="showAll"
            >{{ t('restrictions.showAll') }}</Button
          >
        </template>
        <template v-if="data.data.value">
          <RestrictionCard
            v-for="r in data.data.value.restrictions"
            :key="r.name"
            :restriction="r"
            :currency="currency"
            :releasing="releasing === r.name"
            :editable="owner"
            :editing="forming === r.name"
            @release="
              releasing = r.name;
              forming = '';
              saved = null;
            "
            @edit="openForm(r.name)"
          >
            <RestrictionForm
              v-if="forming === r.name"
              :restriction="r"
              :send="sendRestriction"
              :describe="handleError"
              @saved="onFormSaved"
              @cancel="onFormCancel"
            />
            <RestrictionRelease
              v-if="releasing === r.name"
              :restriction="r"
              :currency="currency"
              :decimals="decimals"
              :date="asOf"
              :send="sendRelease"
              :describe="handleError"
              @saved="onSaved"
              @cancel="onCancel(r.name)"
            />
          </RestrictionCard>

          <Card
            v-if="data.data.value.restrictions.length"
            class="p-4"
            data-test="restrictions-totals"
          >
            <h2 class="font-semibold mb-2">{{ t('restrictions.totals') }}</h2>
            <dl class="grid grid-cols-2 sm:grid-cols-4 gap-2 text-sm">
              <div
                v-for="f in ['contributed', 'released', 'other', 'left'] as const"
                :key="f"
              >
                <dt class="text-text-muted">
                  {{
                    t(
                      f === 'other'
                        ? 'restrictions.otherAmount'
                        : `restrictions.${f}`
                    )
                  }}
                </dt>
                <dd class="tnum font-semibold">
                  {{ amt(data.data.value.totals[f], currency) }}
                </dd>
              </div>
            </dl>
          </Card>
        </template>
      </StateBlock>
    </template>
  </main>
</template>
