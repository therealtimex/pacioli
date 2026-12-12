<script setup lang="ts">
/**
 * issue 120 SG5 (words-120 with Product/UX's edits): a Singapore company's UEN
 * and GST registration number in Settings. The owner's sign-in gets the
 * form (a reason, as every owner act); anyone else reads them. The core
 * decides what is stored (trimmed and uppercased, a GST number without its
 * dashes) and warns, never refuses, when one doesn't look right (plan Q7
 * (a)): a stored value's warning is said at its field, in the session's
 * words. An empty field clears the number.
 */
import { nextTick, ref, watch } from 'vue';
import { session, t } from '../lib/session';
import { api, handleError, token } from '../lib/useApi';
import { ownerAct } from '../lib/companies';
import {
  sgIdentifierBlank,
  sgIdentifierInput,
  sgWarningWords,
} from '../lib/sgIdentifiers';
import type { SgIdentifiers } from '../lib/sgIdentifiers';
import Alert from './ui/Alert.vue';
import Button from './ui/Button.vue';
import FieldError from './ui/FieldError.vue';
import HelpText from './ui/HelpText.vue';
import Input from './ui/Input.vue';
import Label from './ui/Label.vue';
import Textarea from './ui/Textarea.vue';

const props = defineProps<{
  /** The settings' `sgIdentifiers`. */
  settings: SgIdentifiers;
  /** The owner's sign-in: the form; anyone else reads. */
  owner: boolean;
  /**
   * After a save, the page reads the settings again; true when that read
   * worked. The card waits for it, so a new warning is focused only once it
   * shows, and never later (verifier S3 on the sweep).
   */
  reload?: () => Promise<boolean>;
}>();

type Field = 'uen' | 'gstRegistrationNumber';
const FIELDS: Field[] = ['uen', 'gstRegistrationNumber'];
const LABEL: Record<Field, string> = {
  uen: 'sgIds.uen',
  gstRegistrationNumber: 'sgIds.gst',
};
const HELP: Record<Field, string> = {
  uen: 'sgIds.uenHelp',
  gstRegistrationNumber: 'sgIds.gstHelp',
};
const ID: Record<Field, string> = {
  uen: 'sg-ids-uen',
  gstRegistrationNumber: 'sg-ids-gst',
};
/** A field of only dashes or spaces: what to type, or how to clear it. */
const BLANK: Record<Field, string> = {
  uen: 'sgIds.blankUen',
  gstRegistrationNumber: 'sgIds.blankGst',
};

const typed = ref<Record<Field, string>>({
  uen: '',
  gstRegistrationNumber: '',
});
function fill(s: SgIdentifiers) {
  typed.value = {
    uen: s.uen ?? '',
    gstRegistrationNumber: s.gstRegistrationNumber ?? '',
  };
}
fill(props.settings);
// After a save, the page reads the settings again: the fields show what
// the core stored (uppercased, without dashes).
watch(
  () => props.settings,
  (s) => fill(s)
);

const reason = ref('');
const tried = ref(false);
const sending = ref(false);
const error = ref('');
const notice = ref('');

/**
 * A stored value's warning at its field, in the session's words, while the
 * field still holds that value. Once the owner types something else, the
 * warning is about a value no longer shown, and the field's own check, if
 * any, speaks (Product/UX S3 on sweep-1).
 */
function warningAt(field: Field): string | null {
  if (typed.value[field] !== (props.settings[field] ?? '')) return null;
  const w = props.settings.warnings.find((x) => x.field === field);
  return w ? sgWarningWords(w, t) : null;
}
/** After a try: a field of only dashes or spaces (Product/UX, the sweep). */
const blankAt = (field: Field) =>
  tried.value && sgIdentifierBlank(typed.value[field]);
const describedBy = (field: Field) =>
  [
    `${ID[field]}-help`,
    blankAt(field) ? `${ID[field]}-blank` : null,
    warningAt(field) ? `${ID[field]}-warning` : null,
  ]
    .filter(Boolean)
    .join(' ');

async function focus(id: string) {
  await nextTick();
  if (typeof document !== 'undefined') document.getElementById(id)?.focus();
}

async function save() {
  tried.value = true;
  error.value = '';
  notice.value = '';
  // A field of only dashes or spaces first, in the form's order: nothing
  // is sent, and focus goes to the field (its words say what to do).
  const blank = FIELDS.find((f) => sgIdentifierBlank(typed.value[f]));
  if (blank) return focus(ID[blank]);
  if (!reason.value.trim()) return focus('sg-ids-reason');
  sending.value = true;
  // What was stored before this save: a warning is new only at a field
  // this save changed (verifier SG5 S3-1).
  const before = {
    uen: props.settings.uen,
    gstRegistrationNumber: props.settings.gstRegistrationNumber,
  };
  try {
    const out = await api.setApprovalSettings(token(), {
      sgIdentifiers: {
        uen: sgIdentifierInput(typed.value.uen),
        gstRegistrationNumber: sgIdentifierInput(
          typed.value.gstRegistrationNumber
        ),
      },
      ...ownerAct(session.name, reason.value),
    });
    const req = out.sgIdentifiersRequest;
    reason.value = '';
    tried.value = false;
    // A new warning says "Saved, but …" at the field this save changed: no
    // second notice then, and focus goes to it. A warning already shown at
    // a field left as it was doesn't say this save happened: "Saved." does.
    const fresh = (req?.warnings ?? []).find(
      (w) => req?.changed && req[w.field] !== before[w.field]
    );
    // The page reads the settings again, and the card waits for it: the new
    // warning shows only then. If that read fails, the warning can't show,
    // so "Saved." says the save happened (the page says the read failed).
    const read = props.reload ? await props.reload() : false;
    // Product/UX S4 (as-built words): "Saved." names its record.
    notice.value = !req?.changed
      ? t('sgIds.unchanged')
      : fresh && read
      ? ''
      : t('sgIds.saved', { id: req.actionId ?? '' });
    if (notice.value) await focus('sg-ids-notice');
    else if (fresh) await focus(`${ID[fresh.field]}-warning`);
  } catch (err) {
    error.value = handleError(err);
    await focus('sg-ids-error');
  } finally {
    sending.value = false;
  }
}
</script>

<template>
  <section class="space-y-3" data-test="sg-ids">
    <dl v-if="!owner" class="space-y-1 text-sm">
      <div
        v-for="f in FIELDS"
        :key="f"
        class="flex flex-wrap gap-x-2"
        data-test="sg-ids-line"
      >
        <dt class="font-medium">{{ t(LABEL[f]) }}</dt>
        <dd>
          {{
            (f === 'uen' ? settings.uen : settings.gstRegistrationNumber) ??
            t('sgIds.notSet')
          }}
        </dd>
      </div>
    </dl>
    <form
      v-else
      class="space-y-3"
      novalidate
      data-test="sg-ids-form"
      @submit.prevent="save"
    >
      <div v-for="f in FIELDS" :key="f" class="space-y-1 max-w-xs">
        <Label :for="ID[f]">{{ t(LABEL[f]) }}</Label>
        <Input
          :id="ID[f]"
          v-model="typed[f]"
          maxlength="20"
          autocomplete="off"
          :aria-describedby="describedBy(f)"
          :aria-invalid="blankAt(f)"
          :data-test="ID[f]"
        />
        <HelpText :id="`${ID[f]}-help`">{{ t(HELP[f]) }}</HelpText>
        <FieldError v-if="blankAt(f)" :id="`${ID[f]}-blank`" :field="ID[f]">{{
          t(BLANK[f])
        }}</FieldError>
        <Alert
          v-if="warningAt(f)"
          :id="`${ID[f]}-warning`"
          tone="warn"
          tabindex="-1"
          data-test="sg-ids-warning"
          >{{ warningAt(f) }}</Alert
        >
      </div>
      <div class="space-y-1">
        <Label for="sg-ids-reason">{{ t('companies.act.reason') }}</Label>
        <Textarea
          id="sg-ids-reason"
          v-model="reason"
          rows="2"
          maxlength="2000"
          :aria-invalid="tried && !reason.trim()"
          data-test="sg-ids-reason"
        />
        <FieldError v-if="tried && !reason.trim()" field="sgIdsReason">{{
          t('decide.needReason')
        }}</FieldError>
      </div>
      <Alert
        v-if="notice"
        id="sg-ids-notice"
        tone="ok"
        tabindex="-1"
        data-test="sg-ids-notice"
        >{{ notice }}</Alert
      >
      <Alert
        v-if="error"
        id="sg-ids-error"
        tone="error"
        tabindex="-1"
        data-test="sg-ids-error"
        >{{ error }}</Alert
      >
      <Button type="submit" :loading="sending" data-test="sg-ids-save">{{
        t('sgIds.save')
      }}</Button>
    </form>
  </section>
</template>
