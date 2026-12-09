/**
 * #95 r139 (Product/UX S4 3): "Drafted for" names the person. r94's server
 * sends the name (`draftedForName`, core-dev's contract A). An older one
 * sends the id only: then the owner's pages look the name up in the
 * sign-ins list, which only the owner reads; a viewer and a named approver
 * see the id.
 *
 * The page passes its own loader (its `api`), so this file imports no API
 * client of its own.
 */
import { computed, ref, watch } from 'vue';
import type { ComputedRef } from 'vue';
import { draftedForText } from './credentials';
import type { Credential } from './credentials';
import { isNamedApprover, session } from './session';

type Drafted = {
  draftedBy?: string | null;
  draftedFor?: string | null;
  draftedForName?: string | null;
};

/** The id to look up, or null: a named approver's, with no name sent. */
export function idToLookUp(r: Drafted | null): string | null {
  if (!r || r.draftedBy || !r.draftedFor || r.draftedFor === 'owner')
    return null;
  return r.draftedForName === undefined ? r.draftedFor : null;
}

export function useDraftedFor(
  row: () => Drafted | null,
  credentials: () => Promise<{ credentials: Credential[] }>
): ComputedRef<{ key: string; params: Record<string, string> } | null> {
  const lookedUp = ref<{ id: string; name: string } | null>(null);
  watch(
    () => idToLookUp(row()),
    async (id) => {
      if (!id || lookedUp.value?.id === id) return;
      if (session.role !== 'approver' || isNamedApprover()) return;
      try {
        const { credentials: list } = await credentials();
        const name = list.find((c) => c.id === id)?.fullName;
        if (name && idToLookUp(row()) === id) lookedUp.value = { id, name };
      } catch {
        // Not found or refused: the id, as before.
      }
    },
    { immediate: true }
  );
  return computed(() => {
    const r = row();
    if (!r) return null;
    const id = idToLookUp(r);
    return draftedForText(
      r,
      id && lookedUp.value?.id === id ? lookedUp.value.name : null
    );
  });
}
