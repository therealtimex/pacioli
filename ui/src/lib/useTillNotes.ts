/**
 * ui r140 (task 77 v2): a till's notes (its denominations), read by the
 * page that shows its session's section. TillSectionCard reads nothing
 * itself, so the gallery can draw it; it tells a count by total from a
 * count by note with what it's given (lib/till.ts countLines).
 */
import { ref, watch } from 'vue';
import type { Ref } from 'vue';
import type { Till } from './till';
import { api, token } from './useApi';

/** The notes of the till named; null while unread, or unreadable. */
export function useTillNotes(
  till: () => string | null | undefined
): Ref<string[] | null> {
  const notes = ref<string[] | null>(null);
  watch(
    till,
    async (name) => {
      notes.value = null;
      if (!name) return;
      try {
        const tills = (await api.view<{ tills: Till[] }>(token(), 'tills'))
          .tills;
        if (till() === name)
          notes.value =
            tills.find((x) => x.name === name)?.denominations ?? null;
      } catch {
        // Not readable here: countLines' rule without the notes.
      }
    },
    { immediate: true }
  );
  return notes;
}
