<script setup lang="ts">
/**
 * Issue 231 part 2 (Product/UX (c)): the files chosen on a new draft's
 * form, as chips, until Save sends them. Nothing is sent before the draft
 * exists, so no file is left belonging to nothing.
 * - "Attach a file" opens the system dialog (several files, the allowed
 *   types offered); type and size are checked here.
 * - A name taken among the chips gets a free one ("scan (2).pdf"), said on
 *   the chip; the same file picked again is left out, and said.
 * - Each chip: name, size, Remove (focus to the next chip's Remove, the
 *   previous one's, or Attach). Refused files: one alert, which takes focus.
 */
import { nextTick, ref } from 'vue';
import { addChips, ATTACH_ACCEPT, sizeParts } from '../lib/sources';
import type { FileChip } from '../lib/sources';
import { num } from '../lib/format';
import { t } from '../lib/session';
import Alert from './ui/Alert.vue';
import Button from './ui/Button.vue';

const props = withDefaults(
  defineProps<{
    modelValue: FileChip<File>[];
    disabled?: boolean;
  }>(),
  { disabled: false }
);
const emit = defineEmits<{
  (e: 'update:modelValue', v: FileChip<File>[]): void;
}>();

const root = ref<HTMLElement | null>(null);
const picker = ref<HTMLInputElement | null>(null);
const refused = ref<{ name: string; text: string }[]>([]);
const said = ref('');

const size = (bytes: number) => {
  const p = sizeParts(bytes);
  return `${num(p.value)} ${t(p.unit)}`;
};
const focusOn = async (sel: string) => {
  await nextTick();
  root.value?.querySelector<HTMLElement>(sel)?.focus();
};

function pick() {
  if (!props.disabled) picker.value?.click();
}
async function picked(ev: Event) {
  const input = ev.target as HTMLInputElement;
  const list = [...(input.files ?? [])];
  input.value = '';
  if (!list.length) return;
  const out = addChips(props.modelValue, list);
  emit('update:modelValue', out.chips);
  refused.value = out.refused.map((r) => ({
    name: r.name,
    text: t(`ownFiles.pick.${r.reason}`),
  }));
  said.value = out.again
    .map((name) => t('ownFiles.chosenAgain', { file: name }))
    .join(' ');
  if (refused.value.length) await focusOn('[data-test=picks-refused]');
}
async function remove(i: number) {
  const next = props.modelValue.filter((_, k) => k !== i);
  emit('update:modelValue', next);
  await nextTick();
  const buttons = [
    ...(root.value?.querySelectorAll<HTMLElement>('[data-test=pick-remove]') ??
      []),
  ];
  const to = buttons[i] ?? buttons[i - 1];
  if (to) to.focus();
  else await focusOn('[data-test=picks-attach]');
}
</script>

<template>
  <div ref="root" class="space-y-2" data-test="file-picks">
    <ul v-if="modelValue.length" class="space-y-1" data-test="pick-chips">
      <li
        v-for="(c, i) in modelValue"
        :key="c.fileName"
        class="
          flex flex-wrap
          items-center
          justify-between
          gap-2
          rounded-md
          border border-border
          px-3
          py-2
          min-w-0
        "
        data-test="pick-chip"
      >
        <span class="min-w-0"
          ><span class="font-semibold break-all">{{ c.fileName }}</span
          >{{ ' '
          }}<span class="text-sm text-text-muted">{{ size(c.file.size) }}</span
          ><span
            v-if="c.renamedFrom"
            class="block text-sm text-text-muted break-words"
            data-test="pick-renamed"
            >{{
              t('ownFiles.chipRenamed', { file: c.renamedFrom, as: c.fileName })
            }}</span
          ></span
        >
        <Button
          variant="ghost"
          size="sm"
          :disabled="disabled"
          :aria-label="t('ownFiles.removeNamed', { file: c.fileName })"
          data-test="pick-remove"
          @click="remove(i)"
          >{{ t('ownFiles.remove') }}</Button
        >
      </li>
    </ul>
    <input
      ref="picker"
      type="file"
      multiple
      class="sr-only"
      tabindex="-1"
      aria-hidden="true"
      :accept="ATTACH_ACCEPT"
      data-test="picks-input"
      @change="picked"
    />
    <Button
      variant="outline"
      :disabled="disabled"
      data-test="picks-attach"
      @click="pick"
      >{{ t('ownFiles.attach') }}</Button
    >
    <p class="text-sm text-text-muted" data-test="picks-types">
      {{ t('ownFiles.types') }}
    </p>
    <p v-if="said" class="text-sm" role="status" data-test="picks-again">
      {{ said }}
    </p>
    <Alert
      v-if="refused.length"
      tone="error"
      tabindex="-1"
      data-test="picks-refused"
    >
      <p>{{ t('ownFiles.notAttached') }}</p>
      <ul class="mt-1 list-disc pl-5">
        <li v-for="(r, i) in refused" :key="i" class="break-words">
          <span class="font-semibold">{{ r.name }}:</span>{{ ' ' }}{{ r.text }}
        </li>
      </ul>
    </Alert>
  </div>
</template>
