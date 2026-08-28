import { PlatformDomainError } from './errors';

/** JSON-compatible values used by platform contracts and audit payloads. */
export type JsonPrimitive = string | number | boolean | null;
export type JsonValue = JsonPrimitive | JsonValue[] | { [key: string]: JsonValue };
export type JsonObject = { [key: string]: JsonValue };

/**
 * Reject values that cannot survive a JSON boundary. In particular, dates,
 * functions, undefined, non-finite numbers, and circular structures are not
 * accepted as contract metadata.
 */
export function isJsonValue(value: unknown): value is JsonValue {
  return isJsonValueInternal(value, new WeakSet<object>());
}

export function assertJsonObject(value: unknown, fieldName: string): asserts value is JsonObject {
  if (!isJsonValue(value) || value === null || Array.isArray(value)) {
    throw new PlatformDomainError('INVALID_TASK_INPUT', `${fieldName} 必须是可 JSON 序列化的对象。`);
  }
}

/** Return an ownership-safe copy without retaining caller-owned references. */
export function cloneSerializable<T>(value: T): T {
  if (!isJsonValue(value)) {
    throw new PlatformDomainError('INVALID_TASK_INPUT', '平台合同必须只包含可 JSON 序列化的数据。');
  }
  return JSON.parse(JSON.stringify(value)) as T;
}

function isJsonValueInternal(value: unknown, ancestors: WeakSet<object>): value is JsonValue {
  if (value === null) return true;
  if (typeof value === 'string' || typeof value === 'boolean') return true;
  if (typeof value === 'number') return Number.isFinite(value);
  if (typeof value !== 'object') return false;

  if (ancestors.has(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null && !Array.isArray(value)) return false;

  ancestors.add(value);
  const values = Array.isArray(value) ? value : Object.values(value);
  const isValid = values.every((entry) => isJsonValueInternal(entry, ancestors));
  ancestors.delete(value);
  return isValid;
}
