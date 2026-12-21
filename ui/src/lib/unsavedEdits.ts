/**
 * Issue 247 (task st247): the forms on a page that aren't settings rows (the
 * shareholders' and partners' registers, the cooperative's charter: their
 * Record and withdrawal forms), so the page knows whether one holds
 * something not saved yet. Settings' Reload to update asks first when one
 * does, and "Go back to the change" puts focus in it.
 *
 * A page calls provideUnsavedEdits(); a form's component calls
 * useUnsavedEdits() with how to tell (an open form counts: it may hold
 * typing) and how to focus its first field. A component on a page without
 * one does nothing. Settings rows have their own (lib/settingsRows).
 */
import { inject, onBeforeUnmount, provide } from 'vue';
import type { InjectionKey } from 'vue';

export interface Editor {
  /** It holds something not saved yet. */
  dirty(): boolean;
  /** Focus it (its first field). */
  focus(): void;
}

export interface UnsavedEdits {
  register(e: Editor): () => void;
  /** Whether any of them is dirty. */
  dirty(): boolean;
  /** Focus the first dirty one, in the order they were drawn; whether one was. */
  focusDirty(): boolean;
}

export const UNSAVED_EDITS: InjectionKey<UnsavedEdits> =
  Symbol('unsaved-edits');

export function createUnsavedEdits(): UnsavedEdits {
  const editors: Editor[] = [];
  return {
    register(e) {
      editors.push(e);
      return () => {
        const i = editors.indexOf(e);
        if (i >= 0) editors.splice(i, 1);
      };
    },
    dirty: () => editors.some((e) => e.dirty()),
    focusDirty() {
      const e = editors.find((x) => x.dirty());
      e?.focus();
      return !!e;
    },
  };
}

/** For a page: its forms register here. */
export function provideUnsavedEdits(): UnsavedEdits {
  const edits = createUnsavedEdits();
  provide(UNSAVED_EDITS, edits);
  return edits;
}

/** For a form's component: registered while it is drawn. */
export function useUnsavedEdits(e: Editor): void {
  const edits = inject(UNSAVED_EDITS, null);
  if (!edits) return;
  const off = edits.register(e);
  onBeforeUnmount(off);
}
