<script setup lang="ts">
/**
 * Task vn12 (Product/UX ask 2, S3-3): a sentence in which the documents it
 * names are links to them, each kept whole. The words are the caller's, in
 * any language: a name is found where the sentence puts it.
 */
import { computed } from 'vue';
import WholeText from './WholeText.vue';

const props = defineProps<{
  text: string;
  /** The documents the sentence may name; a request: AgentApproval; TillSession. */
  documents: { schemaName: string; name: string }[];
}>();
const parts = computed(() => {
  const out: { text: string; schemaName?: string }[] = [];
  // The longest first, so JV-10 isn't found inside JV-100.
  const docs = [...props.documents].sort(
    (a, b) => b.name.length - a.name.length
  );
  let rest = props.text;
  while (rest) {
    let at = rest.length;
    let hit: typeof docs[number] | null = null;
    for (const d of docs) {
      const i = rest.indexOf(d.name);
      if (i >= 0 && i < at) [at, hit] = [i, d];
    }
    if (at) out.push({ text: rest.slice(0, at) });
    if (!hit) break;
    out.push({ text: hit.name, schemaName: hit.schemaName });
    rest = rest.slice(at + hit.name.length);
  }
  return out;
});
</script>

<template>
  <span
    ><template v-for="(p, k) in parts" :key="k"
      ><router-link
        v-if="p.schemaName"
        :to="
          p.schemaName === 'AgentApproval'
            ? { name: 'detail', params: { id: p.text } }
            : p.schemaName === 'TillSession'
            ? { name: 'till-session', params: { name: p.text } }
            : {
                name: 'document',
                params: { schemaName: p.schemaName, name: p.text },
              }
        "
        class="link whitespace-nowrap"
        >{{ p.text }}</router-link
      ><WholeText v-else :text="p.text" /></template
  ></span>
</template>
