<script setup lang="ts">
/**
 * issue 235 round 4 (task vn12; the lead's decision on the round-1 S2): the
 * owner states the year's 31 December true-up, the CIT booked by 31
 * December above the four quarters (Dr 821 / Cr 3334). The tax calendar
 * then moves that much (at most Q4's amount) from Q4 to the year's
 * remainder, due with the return. Beside the amount booked in the next
 * year's first quarter; its own block, so the return's view never reads
 * it. The owner's only (`citReturnChoices.yearEndTrueUp` on POST
 * /api/approvals/settings); others read what is saved.
 */
import { computed, nextTick, ref, watch } from 'vue';
import { ownerAct } from '../lib/companies';
import { amt } from '../lib/format';
import { wholeDong } from '../lib/pitReturn';
import { session, t } from '../lib/session';
import { api, handleError, token } from '../lib/useApi';
import Alert from './ui/Alert.vue';
import Button from './ui/Button.vue';
import FieldError from './ui/FieldError.vue';
import HelpText from './ui/HelpText.vue';
import Input from './ui/Input.vue';
import Label from './ui/Label.vue';

const props = defineProps<{
  year: string;
  saved: { value: string; actionId: string | null } | null;
  owner: boolean;
}>();
const emit = defineEmits<{ (e: 'saved'): void }>();

const ID = 'cit-true-up';
const typed = ref(props.saved?.value ?? '');
// Each by itself: read again and still the same, what is typed stays.
watch(
  [() => props.year, () => props.saved?.value],
  () => (typed.value = props.saved?.value ?? '')
);
const problem = ref('');
const error = ref('');
const notice = ref('');
const sending = ref(false);
const shown = computed(() =>
  props.saved ? amt(props.saved.value) : t('citTrueUp.none')
);

async function save() {
  if (sending.value) return;
  problem.value = '';
  error.value = '';
  notice.value = '';
  const s = typed.value.trim();
  const d = s ? wholeDong(s, 18) : null;
  if (s && d === null) {
    problem.value = 'citQuarters.problem.amount';
    await nextTick();
    document.getElementById(`${ID}-amount`)?.focus();
    return;
  }
  sending.value = true;
  try {
    const out = await api.setApprovalSettings(token(), {
      citReturnChoices: {
        year: props.year,
        yearEndTrueUp: d && d !== '0' ? d : null,
      },
      ...ownerAct(session.name, t('citTrueUp.reason')),
    });
    const r = out.citReturnChoicesRequest;
    notice.value = r?.changed
      ? t('citTrueUp.saved', { id: r.actionId ?? '' })
      : t('citTrueUp.same');
    if (r?.changed) emit('saved');
  } catch (err) {
    error.value = handleError(err);
  } finally {
    sending.value = false;
  }
}
</script>

<template>
  <section
    class="space-y-2"
    :aria-labelledby="`${ID}-title`"
    data-test="cit-true-up"
  >
    <h2 :id="`${ID}-title`" class="text-base font-semibold">
      {{ t('citTrueUp.title', { year }) }}
    </h2>
    <p class="text-sm text-text-muted">{{ t('citTrueUp.what') }}</p>
    <p v-if="!owner" data-test="cit-true-up-shown">
      {{ t('citTrueUp.stated', { amount: shown }) }}
    </p>
    <form
      v-else
      class="flex flex-col gap-2 sm:flex-row sm:items-end"
      novalidate
      data-test="cit-true-up-form"
      @submit.prevent="save"
    >
      <div class="space-y-1">
        <Label :for="`${ID}-amount`">{{ t('citTrueUp.amount') }}</Label>
        <Input
          :id="`${ID}-amount`"
          v-model="typed"
          inputmode="numeric"
          :aria-invalid="problem ? true : undefined"
          :aria-describedby="`${ID}-help`"
          data-test="cit-true-up-amount"
          @input="problem = ''"
        />
        <HelpText :id="`${ID}-help`">{{ t('citTrueUp.help') }}</HelpText>
        <FieldError v-if="problem" field="yearEndTrueUp">{{
          t(problem)
        }}</FieldError>
      </div>
      <Button
        type="submit"
        variant="outline"
        :loading="sending"
        data-test="cit-true-up-save"
        >{{ t('citTrueUp.save') }}</Button
      >
    </form>
    <Alert v-if="notice" tone="ok" data-test="cit-true-up-notice">{{
      notice
    }}</Alert>
    <Alert v-if="error" tone="error" data-test="cit-true-up-error">{{
      error
    }}</Alert>
  </section>
</template>
