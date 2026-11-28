/**
 * Number series (issue #9): read and set the series a document type takes
 * its names from (prefix, next number).
 *
 * A document gets its name when it is first saved, as a draft, from its
 * series (core: fyo/model/naming.ts, fyo/models/NumberSeries.ts): the next
 * number is `current + 1` (or `start` before the first), zero-padded to
 * `padZeros` digits after the prefix. Names never change after that, so
 * setting a series renumbers nothing. What it must not do is hand out a
 * name again. The lowest next number allowed is one above both:
 * - the last number the series issued (`current`), even if that document
 *   was deleted since (a discarded draft's number is not reused);
 * - the highest number among the existing documents of the type whose name
 *   this series could produce (prefix + the number padded to `padZeros`).
 *   That also covers names made by another prefix: "SINV-1" + "0001" is
 *   "SINV-10001", which "SINV-" reaches at 10001.
 * A lower `nextNumber` is refused (`seriesCode: NUMBER_ALREADY_USED`, with
 * `minimumNextNumber`). The change is a recorded configuration change (no
 * approval: it posts nothing and changes no document): the AgentToolCall
 * row and an AuditRecord (NumberSeriesChanged) with before and after.
 * The read-only view is `/api/view/number-series` (viewHttp.ts).
 */
import { Fyo } from 'fyo';
import { numberSeriesDefaultsMap } from 'models/baseModels/Defaults/Defaults';
import { withDbTransaction } from 'models/dbTransaction';
import { ModelNameEnum } from 'models/types';
import { configAuditName, recordConfigAudit } from '../auditLog';
import { AgentToolError, fieldError } from '../errors';
import { InferShape, s, writeFields } from '../spec';
import { ReadTool, WriteTool } from '../types';

const NUMBER_SERIES = ModelNameEnum.NumberSeries;

/** Document types named from a series, with the Defaults field for each. */
export const SERIES_TYPES = Object.keys(numberSeriesDefaultsMap).filter(
  (k) => numberSeriesDefaultsMap[k]
) as readonly string[];

const INVALID_PREFIX = /[/\\=?&%]/;
const DEFAULT_PAD = 4;
const MAX_NUMBER = 1_000_000_000_000;

interface SeriesRow {
  prefix: string;
  referenceType: string;
  start: number;
  padZeros: number;
  current: number;
}

async function seriesRows(fyo: Fyo, filters: Record<string, unknown> = {}) {
  const rows = (await fyo.db.getAllRaw(NUMBER_SERIES, {
    fields: ['name', 'referenceType', 'start', 'padZeros', 'current'],
    filters: filters as never,
    orderBy: 'name',
    order: 'asc',
  })) as Record<string, unknown>[];
  return rows.map(
    (r): SeriesRow => ({
      prefix: r.name as string,
      referenceType: r.referenceType as string,
      start: Number(r.start ?? 0),
      padZeros:
        r.padZeros === null || r.padZeros === undefined
          ? DEFAULT_PAD
          : Number(r.padZeros),
      current: Number(r.current ?? 0),
    })
  );
}

const padded = (prefix: string, n: number, pad: number) =>
  prefix + String(n).padStart(pad, '0');

/**
 * The highest number among `schemaName`'s documents that `prefix` with
 * `pad` would produce (0 if none), and how many there are.
 */
async function usedNumbers(
  fyo: Fyo,
  schemaName: string,
  prefix: string,
  pad: number
): Promise<{ highest: number; count: number }> {
  const rows = (await fyo.db.getAllRaw(schemaName, {
    fields: ['name'],
    filters: { name: ['like', `${prefix}%`] } as never,
  })) as { name: string }[];
  let highest = 0;
  let count = 0;
  for (const { name } of rows) {
    if (!name.startsWith(prefix)) continue;
    const rest = name.slice(prefix.length);
    if (!/^\d+$/.test(rest)) continue;
    const n = Number(rest);
    if (!Number.isSafeInteger(n) || String(n).padStart(pad, '0') !== rest)
      continue;
    count += 1;
    if (n > highest) highest = n;
  }
  return { highest, count };
}

/** What the core's NumberSeries.next() would name the next document. */
async function coreNext(fyo: Fyo, schemaName: string, s: SeriesRow) {
  let n = s.current ? s.current + 1 : s.start;
  if (await fyo.db.exists(schemaName, padded(s.prefix, n, s.padZeros))) n += 1;
  return n;
}

async function describeSeries(fyo: Fyo, schemaName: string, s: SeriesRow) {
  const used = await usedNumbers(fyo, schemaName, s.prefix, s.padZeros);
  const nextNumber = await coreNext(fyo, schemaName, s);
  return {
    prefix: s.prefix,
    padZeros: s.padZeros,
    start: s.start,
    /** The last number issued (0: none yet). */
    lastIssued: s.current || 0,
    nextNumber,
    nextName: padded(s.prefix, nextNumber, s.padZeros),
    /** The lowest nextNumber set_number_series accepts for this series. */
    minimumNextNumber: Math.max(s.current || 0, used.highest) + 1,
    documents: used.count,
  };
}

function defaultPrefix(fyo: Fyo, schemaName: string): string | null {
  const key = numberSeriesDefaultsMap[schemaName]!;
  const value = fyo.singles.Defaults?.[key] as string | undefined;
  if (value) return value;
  const field = fyo.getField(schemaName, 'numberSeries');
  return (field?.default as string | undefined) ?? null;
}

export async function numberSeriesFor(fyo: Fyo, schemaName: string) {
  const series = await seriesRows(fyo, { referenceType: schemaName });
  return {
    schemaName,
    defaultPrefix: defaultPrefix(fyo, schemaName),
    series: await Promise.all(
      series.map((s) => describeSeries(fyo, schemaName, s))
    ),
  };
}

const schemaEnum = (description: string) => s.enum(SERIES_TYPES, description);

/* ------------------------------------------------------------------ */
/* get_number_series                                                   */
/* ------------------------------------------------------------------ */

const getInput = s.object({
  schemaName: s.optional(
    schemaEnum('One document type. Default: all of them.')
  ),
});

export const getNumberSeriesTool: ReadTool = {
  name: 'get_number_series',
  kind: 'read',
  description:
    'The number series documents are named from, per document type: `defaultPrefix` (the series a new document takes) and each series of the type with prefix, padZeros, start, lastIssued, nextNumber and nextName (what the next document will be called), minimumNextNumber (the lowest number set_number_series accepts: above every number already issued or used) and documents (how many existing documents carry a name of this series).',
  input: getInput,
  async run(ctx, input: InferShape<typeof getInput.shape>) {
    const types = input.schemaName ? [input.schemaName] : [...SERIES_TYPES];
    return {
      documentTypes: await Promise.all(
        types.map((t) => numberSeriesFor(ctx.fyo, t))
      ),
    };
  },
};

/* ------------------------------------------------------------------ */
/* set_number_series                                                   */
/* ------------------------------------------------------------------ */

const setInput = s.object({
  ...writeFields,
  schemaName: schemaEnum('The document type, e.g. "SalesInvoice".'),
  prefix: s.string({
    max: 50,
    description:
      'The series prefix, e.g. "INV-2027-". An existing series of this document type, or a new one. Not / \\ = ? & %.',
  }),
  nextNumber: s.optional(
    s.int({
      min: 1,
      max: MAX_NUMBER,
      description:
        'The number the next document of this series takes. Required for a new series. Must be above every number already issued or used (get_number_series: minimumNextNumber). Omitted for an existing series: unchanged.',
    })
  ),
  padZeros: s.optional(
    s.int({
      min: 0,
      max: 12,
      description: `Digits the number is zero-padded to (default ${DEFAULT_PAD}). Only for a new series: an existing series keeps its own.`,
    })
  ),
  setAsDefault: s.boolean(
    'true: new documents of this type take this series. false: only create or move the series.'
  ),
});

function seriesRefused(
  field: string,
  seriesCode: string,
  message: string,
  extra: Record<string, unknown> = {}
) {
  return new AgentToolError('VALIDATION_ERROR', `${field}: ${message}`, {
    field,
    issues: [{ field, message }],
    seriesCode,
    ...extra,
  });
}

export const setNumberSeriesTool: WriteTool = {
  name: 'set_number_series',
  kind: 'write',
  description:
    "Set a document type's number series: create a series or move an existing one's next number (`nextNumber`), and/or make it the type's default (`setAsDefault`). A recorded configuration change, no approval: it renames no document (names are fixed when a draft is first saved) and never hands out a number again. `nextNumber` below get_number_series' minimumNextNumber (the last number issued, or a document already named so) is refused (VALIDATION_ERROR on nextNumber, seriesCode NUMBER_ALREADY_USED); a prefix that belongs to another document type is refused (CONFLICT, SERIES_OTHER_TYPE); padZeros is fixed once a series exists (SERIES_PAD_FIXED). The same values again: changed false. Leaves an AuditRecord (NumberSeriesChanged). Returns the type's series as get_number_series does.",
  input: setInput,
  async run(
    ctx,
    input: InferShape<typeof setInput.shape> & {
      idempotencyKey: string;
      agentId: string;
      reason: string;
    },
    call
  ) {
    const { fyo } = ctx;
    const prefix = input.prefix;
    const { schemaName } = input;
    if (
      call.reference?.schemaName === NUMBER_SERIES &&
      (await fyo.db.exists(NUMBER_SERIES, call.reference.name))
    ) {
      const auditRecord = configAuditName(call.key, call.reference.name);
      const changed = await fyo.db.exists(
        ModelNameEnum.AuditRecord,
        auditRecord
      );
      return {
        result: {
          ...(await numberSeriesFor(fyo, schemaName)),
          changed,
          auditRecord: changed ? auditRecord : null,
        },
        reference: call.reference,
      };
    }
    if (!prefix.trim()) {
      throw fieldError('prefix', 'must not be empty');
    }
    if (INVALID_PREFIX.test(prefix)) {
      throw fieldError('prefix', 'must not contain / \\ = ? & %');
    }

    const [existing] = await seriesRows(fyo, { name: prefix });
    if (existing && existing.referenceType !== schemaName) {
      throw new AgentToolError(
        'CONFLICT',
        `prefix: series "${prefix}" belongs to ${existing.referenceType}; a series names one document type. Choose another prefix`,
        {
          field: 'prefix',
          issues: [
            {
              field: 'prefix',
              message: `belongs to ${existing.referenceType}`,
            },
          ],
          seriesCode: 'SERIES_OTHER_TYPE',
        }
      );
    }
    if (!existing && input.nextNumber === undefined) {
      throw seriesRefused(
        'nextNumber',
        'SERIES_NEEDS_NEXT_NUMBER',
        `series "${prefix}" does not exist yet; give the number its first document takes`
      );
    }
    if (
      existing &&
      input.padZeros !== undefined &&
      input.padZeros !== existing.padZeros
    ) {
      throw seriesRefused(
        'padZeros',
        'SERIES_PAD_FIXED',
        `series "${prefix}" pads to ${existing.padZeros} digits; that is fixed once it exists (create a new prefix for another width)`
      );
    }
    const pad = existing?.padZeros ?? input.padZeros ?? DEFAULT_PAD;
    const used = await usedNumbers(fyo, schemaName, prefix, pad);
    const lastIssued = existing?.current || 0;
    const minimum = Math.max(lastIssued, used.highest) + 1;
    if (input.nextNumber !== undefined && input.nextNumber < minimum) {
      throw seriesRefused(
        'nextNumber',
        'NUMBER_ALREADY_USED',
        `${
          input.nextNumber
        } would hand out a number again: series "${prefix}" ${
          used.highest >= lastIssued && used.highest
            ? `already has ${padded(prefix, used.highest, pad)}`
            : `last issued ${lastIssued}`
        }; the next number must be at least ${minimum}`,
        { minimumNextNumber: minimum, lastIssued, highestUsed: used.highest }
      );
    }

    const before = {
      defaultPrefix: defaultPrefix(fyo, schemaName),
      series: existing
        ? {
            start: existing.start,
            current: existing.current,
            padZeros: existing.padZeros,
          }
        : null,
    };
    let seriesChange: Record<string, number> | null = null;
    if (!existing) {
      seriesChange = { start: input.nextNumber!, current: 0, padZeros: pad };
    } else if (input.nextNumber !== undefined) {
      const next = await coreNext(fyo, schemaName, existing);
      if (next !== input.nextNumber) {
        seriesChange = existing.current
          ? { current: input.nextNumber - 1 }
          : { start: input.nextNumber };
      }
    }
    const defaultChange = input.setAsDefault && before.defaultPrefix !== prefix;
    if (!seriesChange && !defaultChange) {
      return {
        result: {
          ...(await numberSeriesFor(fyo, schemaName)),
          changed: false,
          auditRecord: null,
        },
        reference: { schemaName: NUMBER_SERIES, name: prefix },
      };
    }

    const auditRecord = await withDbTransaction(fyo, async () => {
      if (!existing) {
        const doc = fyo.doc.getNewDoc(NUMBER_SERIES, {
          name: prefix,
          referenceType: schemaName,
          ...seriesChange,
        });
        await doc.sync();
      } else if (seriesChange) {
        const doc = await fyo.doc.getDoc(NUMBER_SERIES, prefix, {
          skipDocumentCache: true,
        });
        await doc.setAndSync(seriesChange);
      }
      if (defaultChange) {
        const defaults = await fyo.doc.getDoc(ModelNameEnum.Defaults);
        await defaults.setAndSync(
          numberSeriesDefaultsMap[schemaName] as string,
          prefix
        );
      }
      const [now] = await seriesRows(fyo, { name: prefix });
      const record = await recordConfigAudit(fyo, {
        tool: 'set_number_series',
        kind: 'NumberSeriesChanged',
        key: call.key,
        agentId: input.agentId,
        reason: input.reason,
        targetType: NUMBER_SERIES,
        targetName: prefix,
        before,
        after: {
          defaultPrefix: defaultPrefix(fyo, schemaName),
          series: {
            start: now.start,
            current: now.current,
            padZeros: now.padZeros,
          },
        },
      });
      await call.attach(NUMBER_SERIES, prefix);
      return record;
    });

    return {
      result: {
        ...(await numberSeriesFor(fyo, schemaName)),
        changed: true,
        auditRecord,
      },
      reference: { schemaName: NUMBER_SERIES, name: prefix },
    };
  },
};
