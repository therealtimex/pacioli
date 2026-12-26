<script setup lang="ts">
/**
 * Issue 310: how much and when the agent may ask. The page saves it; Pacioli
 * knows no public holidays, so the owner enters the days off.
 */
import { computed, onMounted, ref } from 'vue';
import type { AskLimitValues } from '../../../agent-tools/asking/viewTypes';
import { WEEKDAYS, weekdayName } from '../lib/asking';
import { focusAfter } from '../lib/focusHeading';
import { day } from '../lib/format';
import { session, t } from '../lib/session';
import Button from './ui/Button.vue';
import DateField from './ui/DateField.vue';
import FieldError from './ui/FieldError.vue';
import HelpText from './ui/HelpText.vue';
import Input from './ui/Input.vue';
import Label from './ui/Label.vue';

const props = defineProps<{
  limits: AskLimitValues;
  timeZone: string;
  saving: boolean;
}>();
const emit = defineEmits<{
  (e: 'save', limits: AskLimitValues): void;
  (e: 'cancel'): void;
}>();

const perDay = ref(String(props.limits.perDay));
const perPerson = ref(String(props.limits.perPerson));
const from = ref(props.limits.from);
const to = ref(props.limits.to);
const weekdays = ref([...props.limits.weekdays]);
const daysOff = ref([...props.limits.daysOff]);
const newDay = ref('');
onMounted(() => void focusAfter('#ask-per-day'));

const whole = (v: string, most: number) =>
  /^\d{1,3}$/.test(v.trim()) && +v >= 1 && +v <= most;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const tried = ref(false);
const issue = computed(() => {
  if (!whole(perDay.value, 50)) return 'perDay';
  if (!whole(perPerson.value, 5) || +perPerson.value > +perDay.value)
    return 'perPerson';
  if (!TIME.test(from.value) || !TIME.test(to.value) || from.value >= to.value)
    return 'hours';
  return weekdays.value.length ? '' : 'weekdays';
});
const FIELD: Record<string, string> = {
  perDay: '#ask-per-day',
  perPerson: '#ask-per-person',
  hours: '#ask-from',
  weekdays: '#ask-weekday-1',
};
const shown = (which: string) => tried.value && issue.value === which;
function addDay() {
  if (newDay.value && !daysOff.value.includes(newDay.value))
    daysOff.value = [...daysOff.value, newDay.value].sort();
  newDay.value = '';
}
function save() {
  tried.value = true;
  if (issue.value) return void focusAfter(FIELD[issue.value]);
  // A day chosen and not added yet is meant too.
  addDay();
  emit('save', {
    perDay: +perDay.value,
    perPerson: +perPerson.value,
    from: from.value,
    to: to.value,
    weekdays: [...weekdays.value].sort(),
    daysOff: daysOff.value,
  });
}
</script>

<template>
  <form
    class="space-y-4"
    novalidate
    data-test="ask-limits-form"
    @submit.prevent="save"
  >
    <div class="flex flex-wrap gap-4">
      <div class="space-y-1">
        <Label for="ask-per-day">{{ t('asking.limits.perDay') }}</Label>
        <Input
          id="ask-per-day"
          v-model="perDay"
          class="w-24"
          inputmode="numeric"
          :aria-invalid="shown('perDay')"
          data-test="ask-per-day"
        />
        <FieldError v-if="shown('perDay')" field="perDay">{{
          t('asking.limits.need.perDay')
        }}</FieldError>
      </div>
      <div class="space-y-1">
        <Label for="ask-per-person">{{ t('asking.limits.perPerson') }}</Label>
        <Input
          id="ask-per-person"
          v-model="perPerson"
          class="w-24"
          inputmode="numeric"
          :aria-invalid="shown('perPerson')"
          data-test="ask-per-person"
        />
        <FieldError v-if="shown('perPerson')" field="perPerson">{{
          t('asking.limits.need.perPerson')
        }}</FieldError>
      </div>
    </div>
    <fieldset class="space-y-1">
      <legend class="text-sm font-medium">
        {{ t('asking.limits.weekdays') }}
      </legend>
      <div class="flex flex-wrap gap-3">
        <label v-for="d in WEEKDAYS" :key="d" class="flex items-center gap-1">
          <input
            :id="`ask-weekday-${d}`"
            v-model="weekdays"
            type="checkbox"
            :value="d"
            data-test="ask-weekday"
          />
          <span>{{ weekdayName(d, session.lang) }}</span>
        </label>
      </div>
      <FieldError v-if="shown('weekdays')" field="weekdays">{{
        t('asking.limits.need.weekdays')
      }}</FieldError>
    </fieldset>
    <div class="space-y-1">
      <div class="flex flex-wrap gap-4">
        <div class="space-y-1">
          <Label for="ask-from">{{ t('asking.limits.from') }}</Label>
          <Input
            id="ask-from"
            v-model="from"
            class="w-24"
            placeholder="09:00"
            :aria-invalid="shown('hours')"
            data-test="ask-from"
          />
        </div>
        <div class="space-y-1">
          <Label for="ask-to">{{ t('asking.limits.to') }}</Label>
          <Input
            id="ask-to"
            v-model="to"
            class="w-24"
            placeholder="17:00"
            :aria-invalid="shown('hours')"
            data-test="ask-to"
          />
        </div>
      </div>
      <HelpText>{{ t('asking.limits.zone', { zone: timeZone }) }}</HelpText>
      <FieldError v-if="shown('hours')" field="hours">{{
        t('asking.limits.need.hours')
      }}</FieldError>
    </div>
    <div class="space-y-2">
      <Label for="ask-day-off">{{ t('asking.limits.daysOff') }}</Label>
      <HelpText>{{ t('asking.limits.daysOffHelp') }}</HelpText>
      <ul v-if="daysOff.length" class="flex flex-wrap gap-2">
        <li
          v-for="d in daysOff"
          :key="d"
          class="flex items-center gap-1"
          data-test="ask-day-off"
        >
          {{ day(d) }}
          <Button
            size="sm"
            variant="ghost"
            :aria-label="t('asking.limits.dropDay', { day: day(d) })"
            data-test="ask-day-drop"
            @click="daysOff = daysOff.filter((x) => x !== d)"
            >{{ t('asking.remove') }}</Button
          >
        </li>
      </ul>
      <div class="flex flex-wrap items-start gap-2">
        <DateField
          id="ask-day-off"
          v-model="newDay"
          optional
          blank-when-invalid
          data-test="ask-day-new"
        />
        <Button variant="outline" data-test="ask-day-add" @click="addDay">{{
          t('asking.limits.addDay')
        }}</Button>
      </div>
    </div>
    <div class="flex flex-wrap gap-2">
      <Button type="submit" :loading="saving" data-test="ask-limits-save">{{
        t('asking.limits.save')
      }}</Button>
      <Button
        variant="outline"
        :disabled="saving"
        data-test="ask-limits-cancel"
        @click="emit('cancel')"
        >{{ t('decide.cancel') }}</Button
      >
    </div>
  </form>
</template>
