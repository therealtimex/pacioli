<script setup lang="ts">
/**
 * Task set3 (issue 142; Product/UX's settings audit §1b, §3.3): "Whom the
 * agent drafts for" (#95 P2), moved from Sign-ins to Settings' Approvals
 * group: the same call (`agentDraftsFor`), now a change row. The owner, a
 * live named approver, or not said; the warning when a second approver is
 * required and it isn't said (a person could then approve what they had
 * the agent draft). The sign-ins come from the page (the owner's list).
 */
import { computed, ref } from 'vue';
import type { Credential } from '../lib/credentials';
import { draftsForChoices, draftsForUnsaid } from '../lib/credentials';
import { ownerAct } from '../lib/companies';
import { when } from '../lib/format';
import { session, t } from '../lib/session';
import { api, handleError, token } from '../lib/useApi';
import Icon from './ui/Icon.vue';
import SettingsRow from './ui/SettingsRow.vue';

const props = defineProps<{
  /** The setting (null: not said). */
  draftsFor: string | null;
  requireSecondApprover: boolean;
  /** The company's sign-ins ([]: not read, or none). */
  credentials: readonly Credential[];
  owner: boolean;
  reload: () => Promise<boolean>;
}>();

const row = ref<{ start(): void } | null>(null);
const draft = ref('');
const saving = ref(false);
const error = ref('');
const saved = ref('');

const warn = computed(() =>
  draftsForUnsaid({
    requireSecondApprover: props.requireSecondApprover,
    agentDraftsFor: props.draftsFor,
  })
);
const choices = computed(() => {
  const out = draftsForChoices(props.credentials);
  // The one said, though revoked since: kept, so the row shows it.
  if (props.draftsFor && !out.includes(props.draftsFor))
    out.push(props.draftsFor);
  return out;
});
const byId = (id: string) => props.credentials.find((c) => c.id === id) ?? null;
/** "You (the owner)", or a named approver's name and id. */
function choiceText(id: string): string {
  if (id === 'owner') return t('credentials.draftsFor.owner');
  const c = byId(id);
  // Not the owner: the sign-ins aren't read here (verifier P2 S4-2).
  return c ? `${c.fullName} (${id})` : t('settings.draftsFor.named', { id });
}
const inline = (id: string) =>
  id === 'owner' ? t('credentials.draftsFor.ownerInline') : choiceText(id);
const value = computed(() => {
  const v = props.draftsFor;
  if (!v) return t('credentials.draftsFor.unset');
  const c = v === 'owner' ? null : byId(v);
  const said = t('credentials.draftsFor.is', { who: inline(v) });
  return c?.revokedAt
    ? `${said} ${t('credentials.draftsFor.revoked', { at: when(c.revokedAt) })}`
    : said;
});

function opened() {
  draft.value = props.draftsFor ?? '';
  error.value = '';
  saved.value = '';
}
async function save(reason: string) {
  saving.value = true;
  error.value = '';
  try {
    const v = draft.value || null;
    await api.setApprovalSettings(token(), {
      agentDraftsFor: v,
      ...ownerAct(session.name, reason),
    });
    await props.reload();
    saved.value = v
      ? t('credentials.draftsFor.saved', { who: inline(v) })
      : t('credentials.draftsFor.cleared');
  } catch (err) {
    error.value = handleError(err);
  } finally {
    saving.value = false;
  }
}

defineExpose({ start: () => row.value?.start() });
</script>

<template>
  <SettingsRow
    ref="row"
    kind="change"
    id-base="drafts-for"
    focus-checked="drafts-for"
    :label="t('credentials.draftsFor.title')"
    :value="value"
    :read-only="!owner"
    :dirty="draft !== (draftsFor ?? '')"
    :saving="saving"
    :error="error"
    :saved="saved"
    data-row="drafts-for"
    :data-value="draftsFor ?? ''"
    @open="opened"
    @save="save"
  >
    <template #help
      ><span>{{ t('settings.draftsFor.what') }}</span
      ><span v-if="warn" class="drafts-for-warn" data-test="drafts-for-warn"
        ><Icon name="warning" class="drafts-for-warn-icon" />{{ ' '
        }}{{ t('credentials.draftsFor.warn') }}</span
      ></template
    >
    <fieldset class="space-y-2">
      <legend class="text-sm font-medium mb-1">
        {{ t('credentials.draftsFor.title') }}
      </legend>
      <label v-for="id in choices" :key="id" class="radio break-words">
        <input
          v-model="draft"
          type="radio"
          name="drafts-for"
          :value="id"
          autocomplete="off"
          data-test="drafts-for-choice"
        />
        <span class="min-w-0 flex-1" data-test="radio-words">{{
          choiceText(id)
        }}</span>
      </label>
      <label class="radio break-words">
        <input
          v-model="draft"
          type="radio"
          name="drafts-for"
          value=""
          autocomplete="off"
          data-test="drafts-for-choice"
        />
        <span class="min-w-0 flex-1" data-test="radio-words">{{
          t('credentials.draftsFor.none')
        }}</span>
      </label>
    </fieldset>
  </SettingsRow>
</template>

<style>
/* The warning's own line, in the warning colour (as CompanyGroup's). */
.drafts-for-warn {
  display: block;
  margin-top: 0.25rem;
  color: var(--color-status-warn-fg);
}
.drafts-for-warn-icon {
  vertical-align: -0.125em;
}
</style>
