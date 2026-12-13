<script setup lang="ts">
/**
 * ui r186 (issue 104 P6, core r138; Product/UX words-r186 K and words-p3a):
 * an association's kind (Form 1120-H Item A), the owner's to set in
 * Settings (POST /api/approvals/settings `associationKind`, recorded as an
 * approver action with a reason). It sets how the 1120-H preview measures
 * the 85% homes test, and what each unit's tick on Units means: changing
 * it says so before Save (K7).
 */
import { computed, ref, watch } from 'vue';
import type { AssociationKind, AssociationSettings } from '../lib/api';
import { associationKindRefusal } from '../lib/association';
import { ownerAct } from '../lib/companies';
import { focusAfter } from '../lib/focusHeading';
import { session, t } from '../lib/session';
import { api, handleError, token } from '../lib/useApi';
import LateFeeRule from './LateFeeRule.vue';
import Alert from './ui/Alert.vue';
import Button from './ui/Button.vue';
import FieldError from './ui/FieldError.vue';
import HelpText from './ui/HelpText.vue';
import Label from './ui/Label.vue';
import Select from './ui/Select.vue';
import Textarea from './ui/Textarea.vue';

const props = defineProps<{ association: AssociationSettings }>();
const emit = defineEmits<{ (e: 'saved'): void }>();

const KINDS: AssociationKind[] = ['condominium', 'residential'];
const kindWords = (k: AssociationKind) => t(`settings.association.kind.${k}`);
/** A unit's tick, as Units heads its column (quoted in K7). */
const tickWords = (k: AssociationKind) => t(`propUnits.col.home.${k}`);

const chosen = ref<AssociationKind | ''>(
  props.association.associationKind ?? ''
);
watch(
  () => props.association.associationKind,
  (k) => (chosen.value = k ?? '')
);
const reason = ref('');
const tried = ref(false);
const saving = ref(false);
const done = ref('');
const refused = ref('');

const now = computed(() => props.association.associationKind);
const changes = computed(() => !!chosen.value && chosen.value !== now.value);
/** K7: the units' tick changes meaning when a kind was set before. */
const tickChange = computed(() =>
  changes.value && now.value
    ? t('settings.association.confirmKind', {
        old: tickWords(now.value),
        new: tickWords(chosen.value as AssociationKind),
      })
    : ''
);

async function save() {
  tried.value = true;
  done.value = '';
  refused.value = '';
  if (!changes.value) return;
  if (!reason.value.trim()) return focusAfter('#association-reason');
  saving.value = true;
  try {
    const kind = chosen.value as AssociationKind;
    await api.setApprovalSettings(token(), {
      associationKind: kind,
      ...ownerAct(session.name, reason.value),
    });
    done.value = t('settings.association.done', { label: kindWords(kind) });
    reason.value = '';
    tried.value = false;
    emit('saved');
    await focusAfter('[data-test="association-done"]');
  } catch (err) {
    refused.value = associationKindRefusal(err, t) ?? handleError(err);
    await focusAfter('[data-test="association-refused"]');
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <div class="space-y-3" data-test="association-settings">
    <Alert v-if="done" tone="ok" tabindex="-1" data-test="association-done">{{
      done
    }}</Alert>
    <Alert
      v-if="refused"
      tone="error"
      tabindex="-1"
      data-test="association-refused"
      >{{ refused }}</Alert
    >
    <form
      class="space-y-3"
      novalidate
      :aria-label="t('settings.association.kind')"
      data-test="association-submit"
      @submit.prevent="save"
    >
      <!-- Product/UX r186 S3-2: pl's longest kind (408 px) wraps in the
           card, not past it, at 390. -->
      <fieldset :disabled="saving" class="min-w-0 space-y-3">
        <div class="min-w-0 space-y-1 max-w-md">
          <Label for="association-kind">{{
            t('settings.association.kind')
          }}</Label>
          <Select
            id="association-kind"
            v-model="chosen"
            aria-describedby="association-kind-help"
            class="w-full max-w-full"
            data-test="association-kind"
          >
            <option v-if="!now" value="" disabled>
              {{ t('settings.association.kindNone') }}
            </option>
            <option v-for="k in KINDS" :key="k" :value="k">
              {{ kindWords(k) }}
            </option>
          </Select>
          <HelpText id="association-kind-help">{{
            t('settings.association.help')
          }}</HelpText>
          <p
            v-if="tickChange"
            class="text-sm font-medium"
            role="status"
            data-test="association-tick-change"
          >
            {{ tickChange }}
          </p>
        </div>
        <div class="space-y-1">
          <Label for="association-reason">{{ t('settings.reason') }}</Label>
          <Textarea
            id="association-reason"
            v-model="reason"
            rows="2"
            maxlength="2000"
            :aria-invalid="(tried && changes && !reason.trim()) || undefined"
            data-test="association-reason"
          />
          <FieldError
            v-if="tried && changes && !reason.trim()"
            field="associationReason"
            >{{ t('decide.needReason') }}</FieldError
          >
          <HelpText>{{
            t('settings.reasonHelp', { name: session.name })
          }}</HelpText>
        </div>
        <Button
          type="submit"
          :disabled="saving || !changes"
          data-test="association-save"
          >{{ t('settings.association.save') }}</Button
        >
      </fieldset>
    </form>
    <!-- task u104 (issue 104 P6): the late-fee rule, its own form. -->
    <LateFeeRule
      :association="association"
      class="border-t border-border pt-4"
      @saved="emit('saved')"
    />
  </div>
</template>
