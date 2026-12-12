/**
 * ui r180 (Product/UX r156 S3-3, agent r208): party names to suggest in the
 * S corporation's shareholder fields and the partnership's partner fields,
 * read from the company's parties as the owner types
 * (GET /api/approvals/settings?parties=<text>). A pause before each read;
 * an answer for older text is dropped. The card's own names come first.
 */
import { ref } from 'vue';

export const PARTY_SUGGEST_WAIT_MS = 300;

/** The card's own names first, then the company's, each once. */
export function mergeNames(own: string[], found: string[]): string[] {
  const out: string[] = [];
  for (const n of [...own, ...found]) if (n && !out.includes(n)) out.push(n);
  return out;
}

export function partySuggester(
  read: (text: string) => Promise<string[]>,
  wait = PARTY_SUGGEST_WAIT_MS
) {
  const names = ref<string[]>([]);
  let asked = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  async function run(text: string) {
    timer = null;
    const mine = ++asked;
    try {
      const out = await read(text);
      if (mine === asked) names.value = out;
    } catch {
      // No suggestions; typing still works.
      if (mine === asked) names.value = [];
    }
  }
  /** Ask for names matching `text`, after the pause. */
  function ask(text: string) {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => void run(text), wait);
  }
  /** Stop: no read pending, and a late answer is dropped. */
  function stop() {
    if (timer) clearTimeout(timer);
    timer = null;
    asked++;
  }
  return { names, ask, stop };
}
