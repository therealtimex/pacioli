<script setup lang="ts">
/**
 * Issue 308: which new findings the owner's agent tells them of each working
 * morning, on Control findings. The owner's only (`tellOwner` on POST
 * /api/approvals/settings, agent-tools/controls/tellOwnerSetting.ts); others
 * don't see it. What is open when it is chosen is set aside: the row says how
 * many until the first confirmed message. Until an agent has looked, the row
 * waits, with the request for the agent to copy: Save alone sends nothing.
 * After a look it says the day and no more, as one look is no schedule and
 * Pacioli can't see that one (Product/UX); the request stays.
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
import Button from './ui/Button.vue';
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
const row = ref<{ start: () => void } | null>(null);
const copied = ref(false);
/** The request was asked for: shown too, where the clipboard is closed. */
const asked = ref(false);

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
const waiting = computed(
  () => !!now.value && now.value.what !== 'off' && !now.value.lookedDay
);
const value = computed(() => {
  const n = now.value;
  if (!n || n.what === 'off')
    return t(n?.unreadable ? 'tellOwner.offUnread' : 'tellOwner.what.off');
  return t(waiting.value ? 'tellOwner.waiting' : 'tellOwner.now', {
    what: t(`tellOwner.what.${n.what}`),
    language: t(`tellOwner.language.${n.language ?? 'en'}`),
  });
});
/** What this choice sets aside: only what it adds. */
const aside = computed(() => {
  if (what.value === 'off') return '';
  const was = now.value?.what;
  // Issue 308: those are named once, the first morning; Home has them anyway.
  const recurring =
    what.value === 'all' && was !== 'all' ? [t('tellOwner.asideRecurring')] : [];
  if (was === 'off') return [t('tellOwner.aside'), ...recurring].join(' ');
  return was === 'paidTwice' && what.value === 'all'
    ? [t('tellOwner.asideWider'), ...recurring].join(' ')
    : '';
});
const last = computed(() => {
  const l = now.value?.last;
  if (!now.value || now.value.what === 'off') return '';
  if (!l) return waiting.value ? '' : t('tellOwner.noneYet');
  // Only recurring documents were in it.
  if (!l.things)
    return t(
      l.confirmed ? 'tellOwner.lastNoFindings' : 'tellOwner.lastNoFindingsUnsure',
      { day: day(l.day) }
    );
  return t(l.confirmed ? 'tellOwner.last' : 'tellOwner.lastUnsure', {
    day: day(l.day),
    count: l.things,
  });
});

async function copy() {
  asked.value = true;
  try {
    await navigator.clipboard.writeText(t('tellOwner.ask'));
    copied.value = true;
  } catch {
    copied.value = false;
  }
}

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
    const count = out.tellOwnerRequest?.setAside ?? 0;
    saved.value = count
      ? t('tellOwner.savedAside', { count })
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
        level="attention"
        data-test="tell-owner-unreadable"
        >{{ t('tellOwner.unreadable')
        }}<template #action
          ><Button
            variant="outline"
            data-test="tell-owner-again"
            @click="row?.start()"
            >{{ t('tellOwner.again') }}</Button
          ></template
        ></Notice
      >
      <SettingsRow
        ref="row"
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
          <span
            v-if="now.setAside && !saved"
            class="block"
            data-test="tell-owner-aside"
            >{{ t('tellOwner.asideStill', { count: now.setAside }) }}</span
          >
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
        <p v-if="aside" class="text-sm text-text-muted">{{ aside }}</p>
      </SettingsRow>
      <Notice
        v-if="waiting"
        level="attention"
        :title="t('tellOwner.setUpTitle')"
        data-test="tell-owner-set-up"
      >
        <p>{{ t('tellOwner.setUp') }}</p>
        <p class="break-words">{{ t('tellOwner.ask') }}</p>
        <template #action>
          <Button variant="outline" data-test="tell-owner-copy" @click="copy">{{
            t('tellOwner.copy')
          }}</Button>
          <span role="status">{{ copied ? t('tellOwner.copied') : '' }}</span>
        </template>
      </Notice>
      <Notice
        v-else-if="now.lookedDay"
        level="note"
        data-test="tell-owner-looked"
        >{{ t('tellOwner.looked', { day: day(now.lookedDay) })
        }}<template v-if="asked">{{ ' ' }}{{ t('tellOwner.ask') }}</template
        ><template #action
          ><button
            type="button"
            class="link"
            data-test="tell-owner-copy"
            @click="copy"
          >
            {{ t('tellOwner.copy') }}</button
          ><span role="status">{{
            copied ? ` ${t('tellOwner.copied')}` : ''
          }}</span></template
        ></Notice
      >
    </template>
  </section>
</template>
