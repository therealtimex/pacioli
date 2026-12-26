<script setup lang="ts">
/**
 * Issue 308: which new findings the owner's agent tells them of each working
 * morning, on Control findings. The owner's only (`tellOwner` on POST
 * /api/approvals/settings, agent-tools/controls/tellOwnerSetting.ts); others
 * don't see it. What is open when it is chosen is set aside: the row says how
 * many, once, after the save.
 */
import { computed, onMounted, ref } from 'vue';
import { ownerAct } from '../lib/companies';
import { day } from '../lib/format';
import { isOwnerSignIn, session, t } from '../lib/session';
import {
  TELL_CHOICES,
  TELL_LANGUAGES,
  tellLanguage,
  type TellChoice,
  type TellLanguage,
  type TellOwner,
} from '../lib/tellOwner';
import { api, handleError, token } from '../lib/useApi';
import Label from './ui/Label.vue';
import Notice from './ui/Notice.vue';
import Select from './ui/Select.vue';
import SettingsRow from './ui/SettingsRow.vue';

const now = ref<TellOwner | null>(null);
const failed = ref('');
const what = ref<TellChoice>('off');
const language = ref<TellLanguage>('en');
const saving = ref(false);
const error = ref('');
const saved = ref('');

async function load() {
  try {
    now.value = (await api.approvalSettings(token())).settings.tellOwner ?? null;
    failed.value = '';
  } catch (err) {
    failed.value = handleError(err);
  }
}
onMounted(() => {
  if (isOwnerSignIn()) void load();
});

function start() {
  if (!now.value) return;
  what.value = now.value.what;
  language.value = tellLanguage(now.value, session.lang);
  error.value = '';
  saved.value = '';
}
const dirty = computed(
  () =>
    !!now.value &&
    (what.value !== now.value.what ||
      (what.value !== 'off' && language.value !== now.value.language))
);
const value = computed(() =>
  now.value && now.value.what !== 'off'
    ? t('tellOwner.now', {
        what: t(`tellOwner.what.${now.value.what}`),
        language: t(`tellOwner.language.${now.value.language ?? 'en'}`),
      })
    : t('tellOwner.what.off')
);
const last = computed(() => {
  const l = now.value?.last;
  if (!now.value || now.value.what === 'off') return '';
  if (!l) return t('tellOwner.noneYet');
  return t(l.confirmed ? 'tellOwner.last' : 'tellOwner.lastUnsure', {
    day: day(l.day),
    count: l.things,
  });
});

async function save() {
  if (saving.value) return;
  saving.value = true;
  error.value = '';
  try {
    const out = await api.setApprovalSettings(token(), {
      tellOwner: {
        what: what.value,
        ...(what.value === 'off' ? {} : { language: language.value }),
      },
      ...ownerAct(session.name, t('tellOwner.reason')),
    });
    const aside = out.tellOwnerRequest?.setAside ?? 0;
    saved.value = aside
      ? t('tellOwner.savedAside', { count: aside })
      : t('settingsRow.saved');
    await load();
  } catch (err) {
    error.value = handleError(err);
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <section
    v-if="now || failed"
    class="space-y-2"
    data-test="tell-owner"
    :aria-label="t('tellOwner.title')"
  >
    <Notice v-if="failed" level="note" data-test="tell-owner-failed">{{
      failed
    }}</Notice>
    <template v-else-if="now">
      <Notice
        v-if="now.unreadable"
        level="note"
        data-test="tell-owner-unreadable"
        >{{ t('tellOwner.unreadable') }}</Notice
      >
      <SettingsRow
        kind="change"
        id-base="tell-owner"
        :label="t('tellOwner.title')"
        :value="value"
        :dirty="dirty"
        :saving="saving"
        :error="error"
        :saved="saved"
        no-reason
        focus-checked="tell-owner-what"
        @open="start"
        @save="save"
      >
        <template #help>
          {{ t('tellOwner.help') }}
          <span v-if="last" class="block" data-test="tell-owner-last">{{
            last
          }}</span>
        </template>
        <fieldset class="min-w-0 space-y-1">
          <legend class="sr-only">{{ t('tellOwner.title') }}</legend>
          <label v-for="c in TELL_CHOICES" :key="c" class="radio break-words">
            <input
              v-model="what"
              type="radio"
              name="tell-owner-what"
              :value="c"
              :data-test="`tell-owner-${c}`"
            />
            <span class="min-w-0 flex-1">{{ t(`tellOwner.what.${c}`) }}</span>
          </label>
        </fieldset>
        <div v-if="what !== 'off'" class="space-y-1">
          <Label for="tell-owner-language">{{
            t('tellOwner.languageLabel')
          }}</Label>
          <Select
            id="tell-owner-language"
            v-model="language"
            data-test="tell-owner-language"
          >
            <option v-for="l in TELL_LANGUAGES" :key="l" :value="l">
              {{ t(`tellOwner.language.${l}`) }}
            </option>
          </Select>
        </div>
        <p v-if="what !== 'off'" class="text-sm text-text-muted">
          {{ t('tellOwner.aside') }}
        </p>
      </SettingsRow>
    </template>
  </section>
</template>
