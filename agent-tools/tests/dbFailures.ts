/**
 * lead r72: a save the database itself refuses, for pinning that its text
 * (knex puts the statement and its bound values in front of the driver's
 * message) never reaches an answer or the tool-call log.
 *
 * `withUpdateBlocked` adds a trigger that aborts an UPDATE of one table's
 * row, runs `fn`, and drops the trigger again, whatever `fn` does.
 */
import { DatabaseManager } from 'backend/database/manager';
import type { Fyo } from 'fyo';
import { ValidationError } from 'fyo/utils/errors';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

/** The database manager's knex, to run SQL the models cannot (a trigger). */
export async function knexOf(fyo: Fyo): Promise<Any> {
  const proto = DatabaseManager.prototype;
  const call = proto.call;
  let manager: Any;
  proto.call = function (this: Any, ...args: Any[]) {
    manager = this;
    return (call as Any).apply(this, args);
  };
  try {
    await fyo.db.exists('Account', 'none');
  } finally {
    proto.call = call;
  }
  return manager.db.knex;
}

export async function withUpdateBlocked<T>(
  fyo: Fyo,
  table: string,
  name: string,
  fn: () => Promise<T>
): Promise<T> {
  const knex = await knexOf(fyo);
  const trigger = `zz_block_update_${table}`;
  await knex.raw(
    `CREATE TRIGGER ${trigger} BEFORE UPDATE ON "${table}"
     WHEN old.name = ?
     BEGIN SELECT RAISE(ABORT, 'update blocked by a test trigger'); END`.replace(
      '?',
      `'${name.replace(/'/g, "''")}'`
    )
  );
  try {
    return await fn();
  } finally {
    await knex.raw(`DROP TRIGGER ${trigger}`);
  }
}

/** The tool-call log's stored error for a key, as text. */
export async function storedError(fyo: Fyo, key: string): Promise<string> {
  const rows = (await fyo.db.getAllRaw('AgentToolCall', {
    fields: ['error'],
    filters: { name: key },
  })) as { error?: unknown }[];
  return String(rows[0]?.error ?? '');
}

/**
 * verifier-2 r71 note 2: the core refusing the save itself (a
 * ValidationError from the model's beforeSync, once), for pinning that a
 * tool still turns the core's own refusal into a field error.
 */
export async function withSaveRefused<T>(
  fyo: Fyo,
  schemaName: string,
  message: string,
  fn: () => Promise<T>
): Promise<T> {
  const proto = (fyo.doc.models[schemaName] as Any).prototype;
  const own = Object.prototype.hasOwnProperty.call(proto, 'beforeSync');
  const before = proto.beforeSync;
  proto.beforeSync = async function () {
    throw new ValidationError(message);
  };
  try {
    return await fn();
  } finally {
    if (own) proto.beforeSync = before;
    else delete proto.beforeSync;
  }
}
