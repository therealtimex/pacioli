/**
 * Pacioli (lead core2-task r12, agent-dev's till finding 1): no new cycle
 * of Link fields between document schemas.
 *
 * fyo's `Doc.load()` loads a document's links before `getDoc` caches it.
 * So when two records link each other (A → B and B → A), loading either
 * from an empty cache (a fresh process, or after a rolled-back
 * `withDbTransaction`) loads the other, which loads the first again, until
 * the heap runs out. That happened with `TillSession.closingEntry` ↔
 * `JournalEntry.tillSession`; `closingEntry` is now a Data field.
 *
 * A schema-level cycle only loops when the records point back at each
 * other, so this test finds every cycle between schemas (Link fields,
 * DynamicLink fields by their possible targets, and child tables' fields
 * as their parent's), and requires the set to be exactly the cycles named
 * below, each with why its records can't point back. A new back-link fails
 * here until it is named (or, better, made a Data field). A cycle that is
 * gone fails too, so the list stays true.
 */
import { getSchemas } from 'schemas';
import regionalSchemas from 'schemas/regional';
import { FieldTypeEnum, SchemaMap } from 'schemas/types';
import test from 'tape';

/**
 * Every country with regional schemas, and none. Read from the regional
 * map itself (lead r59: a hand list had missed `us`), so a new country's
 * schemas are walked without anyone remembering to add it.
 */
const COUNTRIES = ['-', ...Object.keys(regionalSchemas)];

/**
 * The cycles today, as their schemas sorted and joined by " ↔ " (a
 * self-link: the schema alone), and why each can't loop on load.
 */
const ALLOWED: Record<string, string> = {
  'PurchaseInvoice ↔ PurchaseReceipt':
    'backReference points at the document a draft was made from (#19 and upstream), which existed first; the two never point at each other.',
  'SalesInvoice ↔ Shipment':
    'backReference points at the document a draft was made from (#19 and upstream), which existed first; the two never point at each other.',
  'AllocationSchedule ↔ JournalEntry':
    "a schedule's sourceName is the document it spreads, posted before the schedule; the allocation entries' rows link the schedule. The link is on a child row (JournalEntryAccount), whose links Doc.load doesn't load.",
  'AccountingLedgerEntry ↔ StockLedgerEntry':
    "referenceName's type is free text (Data), so the test lets it name any document; it is always the document that posted the row (an invoice, payment, entry or stock transfer), never a ledger row.",
  StockLedgerEntry:
    "referenceName's type is free text (Data); it is always the stock document that posted the row, never a ledger row.",
  Account: 'parentAccount: a tree, a parent is never its own descendant.',
  CostCenter:
    "parentCostCenter: a tree (#42); a parent is a group and can't change once saved (CostCenter.validate), so a centre is never its own descendant.",
  AccountingLedgerEntry:
    'reverts: a reversal row points at the row it reverses, never the reverse.',
  PurchaseInvoice:
    'returnAgainst: a return points at the posted invoice it returns.',
  PurchaseReceipt:
    'returnAgainst: a return points at the posted receipt it returns.',
  SalesInvoice:
    'returnAgainst: a return points at the posted invoice it returns.',
  Shipment: 'returnAgainst: a return points at the posted shipment it returns.',
  JournalEntry:
    "yearMoveAfter (#301): a set's later entry points at its first, and the first follows none: JournalEntry.validate refuses an entry that follows itself or one that follows another (assertOneYearMove; testYearMoveEntries301).",
};

type Field = {
  fieldname: string;
  fieldtype: string;
  target?: string;
  references?: string;
  options?: ({ value: string } | string)[];
};

/** schema → the document schemas its fields (and its child rows') link. */
export function linkGraph(map: SchemaMap): Map<string, Set<string>> {
  const documents = Object.keys(map).filter((n) => !map[n]!.isChild);
  const edges = new Map<string, Set<string>>();
  const collect = (
    schemaName: string,
    into: Set<string>,
    seen: Set<string>
  ) => {
    const fields = map[schemaName]!.fields as unknown as Field[];
    for (const f of fields) {
      if (f.fieldtype === FieldTypeEnum.Link && f.target) {
        into.add(f.target);
      } else if (f.fieldtype === FieldTypeEnum.DynamicLink) {
        const ref = fields.find((x) => x.fieldname === f.references);
        const options = (ref?.options ?? []).map((o) =>
          typeof o === 'string' ? o : o.value
        );
        // A free reference type (Data) can name any document.
        for (const t of options.length ? options : documents) into.add(t);
      } else if (
        f.fieldtype === FieldTypeEnum.Table &&
        f.target &&
        !seen.has(f.target)
      ) {
        seen.add(f.target);
        collect(f.target, into, seen);
      }
    }
  };
  for (const name of documents) {
    const into = new Set<string>();
    collect(name, into, new Set());
    edges.set(
      name,
      new Set([...into].filter((t) => edges.has(t) || documents.includes(t)))
    );
  }
  return edges;
}

/** The cycles: each strongly connected set of 2+, and each self-link. */
export function linkCycles(edges: Map<string, Set<string>>): string[] {
  // Tarjan's strongly connected components.
  let index = 0;
  const idx = new Map<string, number>();
  const low = new Map<string, number>();
  const stack: string[] = [];
  const on = new Set<string>();
  const out: string[] = [];
  const visit = (v: string) => {
    idx.set(v, index);
    low.set(v, index++);
    stack.push(v);
    on.add(v);
    for (const w of edges.get(v) ?? []) {
      if (!idx.has(w)) {
        visit(w);
        low.set(v, Math.min(low.get(v)!, low.get(w)!));
      } else if (on.has(w)) {
        low.set(v, Math.min(low.get(v)!, idx.get(w)!));
      }
    }
    if (low.get(v) === idx.get(v)) {
      const scc: string[] = [];
      let w: string;
      do {
        w = stack.pop()!;
        on.delete(w);
        scc.push(w);
      } while (w !== v);
      if (scc.length > 1) out.push(scc.sort().join(' ↔ '));
    }
  };
  for (const v of edges.keys()) if (!idx.has(v)) visit(v);
  for (const [v, ws] of edges) if (ws.has(v)) out.push(v);
  return [...new Set(out)].sort();
}

test('no new cycle of Link fields between document schemas (lead r12)', (t) => {
  const found = new Set<string>();
  for (const country of COUNTRIES) {
    for (const c of linkCycles(linkGraph(getSchemas(country, [])))) {
      found.add(c);
    }
  }
  const unnamed = [...found].filter((c) => !(c in ALLOWED));
  const gone = Object.keys(ALLOWED).filter((c) => !found.has(c));
  t.deepEqual(
    unnamed,
    [],
    `every cycle is named with why it can't loop (new: ${
      unnamed.join('; ') || 'none'
    })`
  );
  t.deepEqual(
    gone,
    [],
    `every named cycle still exists (gone: ${gone.join('; ') || 'none'})`
  );
  t.notOk(
    [...found].some((c) => c.split(' ↔ ').includes('TillSession')),
    'none through TillSession: closingEntry is a Data field'
  );
  // #47 (lead r16): Invoice.order → Order → quote → SalesQuote, and
  // nothing links back (`order` is on the four concrete documents, not on
  // the abstract Invoice that SalesQuote extends).
  t.notOk(
    [...found].some((c) =>
      c.split(' ↔ ').some((n) => n === 'SalesOrder' || n === 'PurchaseOrder')
    ),
    'none through SalesOrder or PurchaseOrder'
  );
  t.end();
});

test('an order link on the abstract Invoice (so on SalesQuote too) is caught', (t) => {
  const map = JSON.parse(JSON.stringify(getSchemas('-', []))) as SchemaMap;
  (map.SalesQuote!.fields as unknown as Field[]).push({
    fieldname: 'order',
    label: 'Order',
    fieldtype: FieldTypeEnum.Link,
    target: 'SalesOrder',
  } as Field);
  const cycles = linkCycles(linkGraph(map));
  const orders = cycles.find((c) => c.split(' ↔ ').includes('SalesOrder'));
  t.ok(
    orders && !(orders in ALLOWED),
    `SalesQuote.order → SalesOrder against SalesOrder.quote → SalesQuote: found, not allowed (${String(
      orders
    )})`
  );
  t.end();
});

test('a back-link added to the till core is caught', (t) => {
  const map = JSON.parse(JSON.stringify(getSchemas('-', []))) as SchemaMap;
  const field = (map.TillSession!.fields as unknown as Field[]).find(
    (f) => f.fieldname === 'closingEntry'
  )!;
  field.fieldtype = FieldTypeEnum.Link;
  field.target = 'JournalEntry';
  const cycles = linkCycles(linkGraph(map));
  const till = cycles.find((c) => c.split(' ↔ ').includes('TillSession'));
  t.ok(
    till && !(till in ALLOWED),
    `TillSession.closingEntry as a Link to JournalEntry: found, not allowed (${String(
      till
    )})`
  );
  t.end();
});
