/**
 * A deliberately small input-spec DSL. One definition both validates a
 * request (collecting every issue with its JSON path) and emits the JSON
 * Schema served from `GET /api/agent-tools`, so the two never drift.
 *
 * Design rules for an LLM caller:
 * - unknown fields are rejected (a typo must not be silently ignored);
 * - money is a decimal *string*; JSON numbers are refused so no float ever
 *   reaches the ledger;
 * - nothing that moves money has a default;
 * - text is composed (Unicode NFC) and trimmed here, once, for every tool
 *   (lead r49, #45 NFC): a name typed decomposed (NFD), as macOS and some
 *   keyboards send Vietnamese, is stored and looked up composed. File
 *   contents whose rows are keyed by their text opt out (`compose: false`).
 */
import { FieldIssue, FieldRule } from './errors';

type JsonSchema = Record<string, unknown>;

/** Text as stored and looked up: composed (NFC). Trimming is the caller's. */
export const composeText = (text: string) => text.normalize('NFC');

/**
 * A JSON body with no spec (the till routes): every string composed and
 * trimmed, as StringSpec does for the tools.
 */
export function composeBody(value: unknown): unknown {
  if (typeof value === 'string') return composeText(value).trim();
  if (Array.isArray(value)) return value.map(composeBody);
  if (value && typeof value === 'object')
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([k, v]) => [
        k,
        composeBody(v),
      ])
    );
  return value;
}

export interface Spec<T> {
  readonly optional: boolean;
  parse(value: unknown, path: string, issues: FieldIssue[]): T | undefined;
  schema(): JsonSchema;
  /** Issue 471: its amounts and quantities that were sent as text. */
  amounts?(
    value: unknown,
    path: string,
    out: TypedAmount[],
    beside?: Record<string, unknown>
  ): void;
}

export interface TypedAmount {
  path: string;
  text: string;
  of: 'money' | 'number';
  /** An exchange rate: the books' currency for one unit of another. */
  bookRate?: boolean;
  /** Where it is, of one that a message must not repeat. */
  isPrivate?: string;
}

abstract class BaseSpec<T> implements Spec<T> {
  optional = false;
  description?: string;

  abstract parse(value: unknown, path: string, issues: FieldIssue[]): T | undefined;
  abstract schema(): JsonSchema;
  amounts?(
    value: unknown,
    path: string,
    out: TypedAmount[],
    beside?: Record<string, unknown>
  ): void;

  protected withDescription(schema: JsonSchema): JsonSchema {
    return this.description
      ? { ...schema, description: this.description }
      : schema;
  }
}

function describeType(value: unknown) {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  return typeof value;
}

/**
 * Task vf1 (issue 153): an issue with its machine rule and bounds beside
 * the agent's sentence, for a page to say it in the owner's language.
 */
function issue(
  field: string,
  message: string,
  rule: FieldRule,
  params?: Record<string, string | number | null>
): FieldIssue {
  return params ? { field, message, rule, params } : { field, message, rule };
}

/** The bounds a spec has, each only when it has it. */
function bounds(min?: number, max?: number) {
  const out: Record<string, number> = {};
  if (min !== undefined) out.min = min;
  if (max !== undefined) out.max = max;
  return Object.keys(out).length ? out : undefined;
}

class StringSpec extends BaseSpec<string> {
  constructor(
    private opts: {
      min?: number;
      max?: number;
      pattern?: RegExp;
      patternHint?: string;
      description?: string;
      /** false: keep the text as sent (a file's content); default true. */
      compose?: boolean;
      /** Task vf1: the pattern's form, for a page's words (e.g. 'year'). */
      format?: string;
      /**
       * Issue 471: an amount or a price, checked by the tool itself; or
       * whether it is one, by the fields beside it.
       */
      isAmount?: boolean | ((beside: Record<string, unknown>) => boolean);
    } = {}
  ) {
    super();
    this.description = opts.description;
  }

  parse(value: unknown, path: string, issues: FieldIssue[]) {
    if (typeof value !== 'string') {
      issues.push(
        issue(path, `must be a string, got ${describeType(value)}`, 'type', {
          expected: 'string',
        })
      );
      return;
    }

    const trimmed = (
      this.opts.compose === false ? value : composeText(value)
    ).trim();
    const min = this.opts.min ?? 1;
    if (trimmed.length < min) {
      issues.push(
        min === 1
          ? issue(path, 'must not be empty', 'empty')
          : issue(path, `must be at least ${min} characters`, 'minLength', { min })
      );
      return;
    }

    if (this.opts.max !== undefined && trimmed.length > this.opts.max) {
      issues.push(
        issue(path, `must be at most ${this.opts.max} characters`, 'maxLength', {
          max: this.opts.max,
        })
      );
      return;
    }

    if (this.opts.pattern && !this.opts.pattern.test(trimmed)) {
      issues.push(
        issue(
          path,
          this.opts.patternHint ?? `must match ${String(this.opts.pattern)}`,
          'pattern',
          this.opts.format ? { format: this.opts.format } : undefined
        )
      );
      return;
    }

    return trimmed;
  }

  schema() {
    const s: JsonSchema = { type: 'string', minLength: this.opts.min ?? 1 };
    if (this.opts.max !== undefined) s.maxLength = this.opts.max;
    if (this.opts.pattern) s.pattern = this.opts.pattern.source;
    return this.withDescription(s);
  }

  amounts(
    value: unknown,
    path: string,
    out: TypedAmount[],
    beside: Record<string, unknown> = {}
  ) {
    const { isAmount } = this.opts;
    if (typeof value !== 'string') return;
    if (typeof isAmount === 'function' ? isAmount(beside) : isAmount)
      out.push({ path, text: value, of: 'money' });
  }
}

const MONEY_PATTERN = /^\d{1,15}(\.\d{1,6})?$/;
const SIGNED_MONEY_PATTERN = /^-?\d{1,15}(\.\d{1,6})?$/;

/**
 * Money: a decimal string with at most 6 decimals; non-negative unless
 * `signed` (e.g. a bank balance, which may be overdrawn). `percent`: not an
 * amount, so "33.335" is read as it is (issue 471).
 */
class MoneySpec extends BaseSpec<string> {
  constructor(
    private opts: {
      positive?: boolean;
      signed?: boolean;
      percent?: boolean;
      /** Issue 471: the books' currency for one unit of another. */
      bookRate?: boolean;
      description?: string;
    } = {}
  ) {
    super();
    this.description = opts.description;
  }

  private get pattern() {
    return this.opts.signed ? SIGNED_MONEY_PATTERN : MONEY_PATTERN;
  }

  parse(value: unknown, path: string, issues: FieldIssue[]) {
    if (typeof value === 'number') {
      issues.push(
        issue(
          path,
          `must be a decimal string such as "${value}" (JSON numbers are rejected for money to avoid float rounding)`,
          'money',
          { signed: this.opts.signed ? 1 : 0 }
        )
      );
      return;
    }

    if (typeof value !== 'string' || !this.pattern.test(value.trim())) {
      issues.push(
        issue(
          path,
          `must be a ${this.opts.signed ? '' : 'non-negative '}decimal string with at most 6 decimals, such as "${this.opts.signed ? '-1250.00' : '1250.00'}"; got ${JSON.stringify(value)}`,
          'money',
          { signed: this.opts.signed ? 1 : 0 }
        )
      );
      return;
    }

    const str = value.trim();
    if (this.opts.positive && /^0+(\.0+)?$/.test(str)) {
      issues.push(issue(path, 'must be greater than zero', 'positive'));
      return;
    }

    return str;
  }

  schema() {
    return this.withDescription({
      type: 'string',
      pattern: this.pattern.source,
      examples: [this.opts.signed ? '-1250.00' : '1250.00'],
      'x-pacioli-type': 'money',
    });
  }

  amounts(value: unknown, path: string, out: TypedAmount[]) {
    const { percent, bookRate } = this.opts;
    if (!percent && typeof value === 'string')
      out.push({ path, text: value, of: 'money', bookRate });
  }
}

/** A CSV column: a header name (case-insensitive) or a 0-based index. */
class ColumnSpec extends BaseSpec<string | number> {
  constructor(description?: string) {
    super();
    this.description = description;
  }

  parse(value: unknown, path: string, issues: FieldIssue[]) {
    if (typeof value === 'number') {
      if (!Number.isInteger(value) || value < 0 || value > 1000) {
        issues.push(
          issue(path, `a column index must be an integer from 0 to 1000; got ${value}`, 'column')
        );
        return;
      }
      return value;
    }

    const text = typeof value === 'string' ? composeText(value).trim() : '';
    if (text && text.length <= 200) {
      return text;
    }

    issues.push(
      issue(
        path,
        `must be a header name (string, 1-200 characters) or a 0-based column index; got ${JSON.stringify(value)}`,
        'column'
      )
    );
  }

  schema() {
    return this.withDescription({
      oneOf: [
        { type: 'string', minLength: 1, maxLength: 200 },
        { type: 'integer', minimum: 0, maximum: 1000 },
      ],
    });
  }
}

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/** Calendar date, YYYY-MM-DD, validated as a real date. */
class DateSpec extends BaseSpec<string> {
  constructor(description?: string) {
    super();
    this.description = description;
  }

  parse(value: unknown, path: string, issues: FieldIssue[]) {
    if (typeof value !== 'string' || !DATE_PATTERN.test(value)) {
      issues.push(
        issue(path, `must be a date string YYYY-MM-DD; got ${JSON.stringify(value)}`, 'date')
      );
      return;
    }

    const [y, m, d] = value.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    if (
      dt.getUTCFullYear() !== y ||
      dt.getUTCMonth() !== m - 1 ||
      dt.getUTCDate() !== d
    ) {
      issues.push(issue(path, `is not a valid calendar date: ${value}`, 'calendarDate'));
      return;
    }

    return value;
  }

  schema() {
    return this.withDescription({ type: 'string', format: 'date' });
  }
}

/** Quantity-like decimal: a JSON number or numeric string, > 0. */
class QuantitySpec extends BaseSpec<number> {
  /** `orZero`: an answer that may be none, as "how many of them". */
  constructor(description?: string, private orZero = false) {
    super();
    this.description = description;
  }

  parse(value: unknown, path: string, issues: FieldIssue[]) {
    let num: number | undefined;
    if (typeof value === 'number') {
      num = value;
    } else if (typeof value === 'string' && /^\d+(\.\d{1,6})?$/.test(value.trim())) {
      num = Number(value.trim());
    }

    if (num === undefined || !Number.isFinite(num)) {
      issues.push(
        issue(
          path,
          `must be ${this.orZero ? '0 or ' : ''}a positive number such as 2 or 1.5; got ${JSON.stringify(value)}`,
          'number'
        )
      );
      return;
    }

    if (num < 0 || (num === 0 && !this.orZero)) {
      issues.push(
        issue(path, this.orZero ? 'must be 0 or more' : 'must be greater than zero', 'positive')
      );
      return;
    }

    if (Math.round(num * 1e6) / 1e6 !== num) {
      issues.push(issue(path, 'must have at most 6 decimals', 'decimals', { max: 6 }));
      return;
    }

    return num;
  }

  schema() {
    return this.withDescription({
      oneOf: [
        { type: 'number', ...(this.orZero ? { minimum: 0 } : { exclusiveMinimum: 0 }) },
        { type: 'string', pattern: '^\\d+(\\.\\d{1,6})?$' },
      ],
    });
  }

  amounts(value: unknown, path: string, out: TypedAmount[]) {
    if (typeof value === 'string')
      out.push({ path, text: value, of: 'number' });
  }
}

class IntSpec extends BaseSpec<number> {
  constructor(private opts: { min?: number; max?: number; description?: string }) {
    super();
    this.description = opts.description;
  }

  parse(value: unknown, path: string, issues: FieldIssue[]) {
    if (typeof value !== 'number' || !Number.isInteger(value)) {
      issues.push(
        issue(
          path,
          `must be an integer; got ${JSON.stringify(value)}`,
          'integer',
          bounds(this.opts.min, this.opts.max)
        )
      );
      return;
    }

    if (this.opts.min !== undefined && value < this.opts.min) {
      issues.push(
        issue(path, `must be >= ${this.opts.min}`, 'min', bounds(this.opts.min, this.opts.max))
      );
      return;
    }

    if (this.opts.max !== undefined && value > this.opts.max) {
      issues.push(
        issue(path, `must be <= ${this.opts.max}`, 'max', bounds(this.opts.min, this.opts.max))
      );
      return;
    }

    return value;
  }

  schema() {
    const s: JsonSchema = { type: 'integer' };
    if (this.opts.min !== undefined) s.minimum = this.opts.min;
    if (this.opts.max !== undefined) s.maximum = this.opts.max;
    return this.withDescription(s);
  }
}

class BooleanSpec extends BaseSpec<boolean> {
  constructor(description?: string) {
    super();
    this.description = description;
  }

  parse(value: unknown, path: string, issues: FieldIssue[]) {
    if (typeof value !== 'boolean') {
      issues.push(
        issue(path, `must be true or false; got ${JSON.stringify(value)}`, 'boolean')
      );
      return;
    }
    return value;
  }

  schema() {
    return this.withDescription({ type: 'boolean' });
  }
}

class EnumSpec<T extends string> extends BaseSpec<T> {
  constructor(private values: readonly T[], description?: string) {
    super();
    this.description = description;
  }

  parse(value: unknown, path: string, issues: FieldIssue[]) {
    if (typeof value !== 'string' || !this.values.includes(value as T)) {
      issues.push(
        issue(
          path,
          `must be one of ${this.values.map((v) => JSON.stringify(v)).join(', ')}; got ${JSON.stringify(value)}`,
          'enum'
        )
      );
      return;
    }
    return value as T;
  }

  schema() {
    return this.withDescription({ type: 'string', enum: [...this.values] });
  }
}

class NullableSpec<T> extends BaseSpec<T | null> {
  constructor(private inner: Spec<T>, description?: string) {
    super();
    this.description = description;
  }

  parse(value: unknown, path: string, issues: FieldIssue[]) {
    if (value === null) {
      return null;
    }
    return this.inner.parse(value, path, issues);
  }

  schema() {
    return this.withDescription({ anyOf: [this.inner.schema(), { type: 'null' }] });
  }

  amounts(value: unknown, path: string, out: TypedAmount[]) {
    if (value !== null) this.inner.amounts?.(value, path, out);
  }
}

class ArraySpec<T> extends BaseSpec<T[]> {
  constructor(
    private item: Spec<T>,
    private opts: { min?: number; max?: number; description?: string } = {}
  ) {
    super();
    this.description = opts.description;
  }

  parse(value: unknown, path: string, issues: FieldIssue[]) {
    if (!Array.isArray(value)) {
      issues.push(
        issue(path, `must be an array, got ${describeType(value)}`, 'type', {
          expected: 'array',
        })
      );
      return;
    }

    if (this.opts.min !== undefined && value.length < this.opts.min) {
      issues.push(
        issue(
          path,
          `must contain at least ${this.opts.min} entr${this.opts.min === 1 ? 'y' : 'ies'}`,
          'minItems',
          { min: this.opts.min }
        )
      );
      return;
    }

    if (this.opts.max !== undefined && value.length > this.opts.max) {
      issues.push(
        issue(path, `must contain at most ${this.opts.max} entries`, 'maxItems', {
          max: this.opts.max,
        })
      );
      return;
    }

    const before = issues.length;
    const out = value.map((v, i) => this.item.parse(v, `${path}[${i}]`, issues));
    return issues.length === before ? (out as T[]) : undefined;
  }

  schema() {
    const s: JsonSchema = { type: 'array', items: this.item.schema() };
    if (this.opts.min !== undefined) s.minItems = this.opts.min;
    if (this.opts.max !== undefined) s.maxItems = this.opts.max;
    return this.withDescription(s);
  }

  amounts(value: unknown, path: string, out: TypedAmount[]) {
    if (Array.isArray(value))
      value.forEach((v, i) => this.item.amounts?.(v, `${path}[${i}]`, out));
  }
}

type Shape = Record<string, Spec<unknown>>;
type Infer<S> = S extends Spec<infer T> ? T : never;
type RequiredKeys<S extends Shape> = {
  [K in keyof S]: S[K]['optional'] extends true ? never : K;
}[keyof S];
type OptionalKeys<S extends Shape> = Exclude<keyof S, RequiredKeys<S>>;
export type InferShape<S extends Shape> = {
  [K in RequiredKeys<S>]: Infer<S[K]>;
} & { [K in OptionalKeys<S>]?: Infer<S[K]> };

export class ObjectSpec<S extends Shape> extends BaseSpec<InferShape<S>> {
  constructor(public readonly shape: S, description?: string) {
    super();
    this.description = description;
  }

  parse(value: unknown, path: string, issues: FieldIssue[]) {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
      issues.push(
        issue(path || '(body)', `must be a JSON object, got ${describeType(value)}`, 'type', {
          expected: 'object',
        })
      );
      return;
    }

    const before = issues.length;
    const input = value as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    const join = (key: string) => (path ? `${path}.${key}` : key);

    for (const key of Object.keys(input)) {
      if (!(key in this.shape)) {
        issues.push(
          issue(
            join(key),
            `unknown field; allowed fields are ${Object.keys(this.shape).join(', ')}`,
            'unknownField'
          )
        );
      }
    }

    for (const [key, spec] of Object.entries(this.shape)) {
      const v = input[key];
      if (v === undefined) {
        if (!spec.optional) {
          issues.push(issue(join(key), 'is required', 'required'));
        }
        continue;
      }

      const parsed = spec.parse(v, join(key), issues);
      if (parsed !== undefined) {
        out[key] = parsed;
      }
    }

    return issues.length === before ? (out as InferShape<S>) : undefined;
  }

  schema() {
    const properties: Record<string, JsonSchema> = {};
    const required: string[] = [];
    for (const [key, spec] of Object.entries(this.shape)) {
      properties[key] = spec.schema();
      if (!spec.optional) required.push(key);
    }

    return this.withDescription({
      type: 'object',
      properties,
      required,
      additionalProperties: false,
    });
  }

  amounts(value: unknown, path: string, out: TypedAmount[]) {
    if (typeof value !== 'object' || value === null || Array.isArray(value))
      return;
    const input = value as Record<string, unknown>;
    for (const [key, spec] of Object.entries(this.shape))
      if (input[key] !== undefined)
        spec.amounts?.(input[key], path ? `${path}.${key}` : key, out, input);
  }
}

/** A nested tool input; the chosen tool validates its own fields next. */
class JsonObjectSpec extends BaseSpec<Record<string, unknown>> {
  constructor(description?: string) {
    super();
    this.description = description;
  }

  parse(value: unknown, path: string, issues: FieldIssue[]) {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
      issues.push(issue(path || '(body)', `must be a JSON object, got ${describeType(value)}`, 'type', { expected: 'object' }));
      return;
    }
    return value as Record<string, unknown>;
  }

  schema() {
    return this.withDescription({ type: 'object', additionalProperties: true });
  }
}

function optional<T>(spec: Spec<T>): Spec<T> & { optional: true } {
  const wrapped = Object.create(spec) as Spec<T> & { optional: true };
  Object.defineProperty(wrapped, 'optional', { value: true });
  return wrapped;
}

export const s = {
  jsonObject: (description?: string) => new JsonObjectSpec(description),
  string: (opts?: ConstructorParameters<typeof StringSpec>[0]) => new StringSpec(opts),
  money: (opts?: ConstructorParameters<typeof MoneySpec>[0]) => new MoneySpec(opts),
  date: (description?: string) => new DateSpec(description),
  column: (description?: string) => new ColumnSpec(description),
  quantity: (description?: string, orZero?: boolean) => new QuantitySpec(description, orZero),
  int: (opts: ConstructorParameters<typeof IntSpec>[0]) => new IntSpec(opts),
  boolean: (description?: string) => new BooleanSpec(description),
  enum: <T extends string>(values: readonly T[], description?: string) =>
    new EnumSpec<T>(values, description),
  nullable: <T>(inner: Spec<T>, description?: string) => new NullableSpec<T>(inner, description),
  array: <T>(item: Spec<T>, opts?: ConstructorParameters<typeof ArraySpec>[1]) =>
    new ArraySpec<T>(item, opts),
  object: <S extends Shape>(shape: S, description?: string) => new ObjectSpec<S>(shape, description),
  optional,
};

/** Fields every write tool takes. */
export const writeFields = {
  idempotencyKey: s.string({
    min: 8,
    max: 200,
    pattern: /^[A-Za-z0-9][A-Za-z0-9._:\-/]*$/,
    patternHint:
      'must be 8-200 characters of letters, digits and . _ : - / (no spaces), starting with a letter or digit',
    description:
      'Caller-chosen key, unique per intended write. Repeating a call with the same key and identical input returns the original result and creates nothing. Reusing a key with different input is refused (IDEMPOTENCY_KEY_REUSED).',
  }),
  agentId: s.string({
    max: 200,
    description: 'Identifier of the agent or caller making this write. Stored with the write.',
  }),
  reason: s.string({
    max: 2000,
    description: 'Why this write is being made, in plain language. Stored with the write and queryable via list_agent_actions.',
  }),
};
