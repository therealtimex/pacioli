<script setup lang="ts">
/**
 * G3 S7 Screen: Settings as D4 puts it, from the real parts: PageHeader,
 * then SettingsGroup and SettingsRow in the settings audit's order, one
 * row open at a time across the page (provideSettingsRows), and the last
 * approver actions. Each Change works here on sample data: Save waits a
 * moment, then says "Saved" (or, for `failRow`, why not). The real page
 * (ui/src/pages/Settings.vue) moves onto these parts in its own change.
 */
import { reactive, toRef } from 'vue';
import Input from '../../src/components/ui/Input.vue';
import Label from '../../src/components/ui/Label.vue';
import PageHeader from '../../src/components/ui/PageHeader.vue';
import Select from '../../src/components/ui/Select.vue';
import SettingsGroup from '../../src/components/ui/SettingsGroup.vue';
import SettingsRow from '../../src/components/ui/SettingsRow.vue';
import { t } from '../../src/lib/session';
import { provideSettingsRows } from '../../src/lib/settingsRows';
import { SAMPLE_LOG, sampleSettings } from '../sample/settings';
import type { SampleCompanyKind } from '../sample/settings';

const props = withDefaults(
  defineProps<{
    company?: SampleCompanyKind;
    /** A viewer: every row read only. */
    readOnly?: boolean;
    /** A change row open when the page shows. */
    openRow?: string;
    /** A change row whose save fails, with these words. */
    failRow?: string;
    failWords?: string;
  }>(),
  {
    company: 'vn-coop',
    readOnly: false,
    openRow: '',
    failRow: '',
    failWords: '',
  }
);

provideSettingsRows();
const groups = sampleSettings(props.company);
const rowId = (g: string, r: string) => `set-${g}-${r}`;

/** Each change row's saved value, its field, and how its save went. */
const now = reactive<Record<string, string>>({});
const edit = reactive<Record<string, string>>({});
const saving = reactive<Record<string, boolean>>({});
const saved = reactive<Record<string, string>>({});
const error = reactive<Record<string, string>>({});
const failWords = toRef(props, 'failWords');
let recorded = 142;
for (const g of groups)
  for (const r of g.rows)
    if (r.kind === 'change') {
      now[r.id] = edit[r.id] = r.value;
      // Shown open after a save that failed: an edit, and why not.
      if (r.id === props.failRow && r.id === props.openRow) {
        edit[r.id] = r.field?.choices?.find((c) => c !== r.value) ?? r.value;
        error[r.id] = failWords.value;
      }
    }

function opened(id: string) {
  edit[id] = now[id];
  saved[id] = '';
  error[id] = '';
}
function save(id: string) {
  saving[id] = true;
  error[id] = '';
  setTimeout(() => {
    if (id === props.failRow) error[id] = failWords.value;
    else {
      now[id] = edit[id];
      recorded += 1;
      saved[id] = `Saved. Recorded as AA-${String(recorded).padStart(4, '0')}.`;
    }
    saving[id] = false;
  }, 600);
}
</script>

<template>
  <main class="mx-auto max-w-3xl p-3 sm:p-6 space-y-6">
    <PageHeader :title="t('settings.title')" />
    <SettingsGroup
      v-for="g in groups"
      :key="g.id"
      :id-base="`set-${g.id}`"
      :title="g.title"
    >
      <SettingsRow
        v-for="r in g.rows"
        :key="r.id"
        :kind="r.kind"
        :id-base="rowId(g.id, r.id)"
        :label="r.label"
        :value="r.kind === 'change' ? now[r.id] : r.value"
        :help="r.help"
        :why="r.why"
        :to="r.to"
        :link-label="r.linkLabel"
        :dirty="r.kind === 'change' && edit[r.id] !== now[r.id]"
        :saving="saving[r.id]"
        :saved="saved[r.id]"
        :error="error[r.id]"
        :read-only="readOnly"
        :start-open="r.id === openRow"
        @open="opened(r.id)"
        @save="save(r.id)"
      >
        <div v-if="r.field" class="space-y-1">
          <Label :for="`${rowId(g.id, r.id)}-field`">{{ r.field.label }}</Label>
          <Select
            v-if="r.field.choices"
            :id="`${rowId(g.id, r.id)}-field`"
            v-model="edit[r.id]"
          >
            <option v-for="c in r.field.choices" :key="c" :value="c">
              {{ c }}
            </option>
          </Select>
          <Input
            v-else
            :id="`${rowId(g.id, r.id)}-field`"
            v-model="edit[r.id]"
          />
        </div>
      </SettingsRow>
    </SettingsGroup>
    <SettingsGroup id-base="set-log" :title="t('settings.log.title')">
      <ol class="settings-log" data-test="settings-log">
        <li v-for="l in SAMPLE_LOG" :key="l.when" class="settings-log-line">
          <p class="font-semibold">{{ l.what }}</p>
          <p class="settings-log-meta">
            <span class="tnum">{{ l.when }}</span
            >{{ ' · ' }}{{ l.who }}{{ ' · ' }}{{ l.why }}
          </p>
        </li>
      </ol>
    </SettingsGroup>
  </main>
</template>

<style>
.settings-log {
  list-style: none;
  margin: 0;
  padding: 0;
}
.settings-log-line {
  padding: 0.75rem 1rem;
  overflow-wrap: anywhere;
}
.settings-log-line + .settings-log-line {
  border-top: 1px solid var(--color-border-subtle);
}
.settings-log-meta {
  font-size: var(--type-control);
  color: var(--color-text-muted);
}
</style>
