import type { RuntimeModel, SimulationResult } from './types';

/** Result metadata format. It is independent from the open-model schema version. */
export const SIMULATION_RESULT_VERSION = '1.1.0' as const;

let runSequence = 0;

/**
 * A result without a complete identity must never drive a numeric chart.
 * Persisted legacy fixtures may omit these fields, so callers can render a
 * diagnostic instead of treating them as a current run.
 */
export function hasCompleteSimulationLineage(result: SimulationResult): boolean {
  const configuration = result.runConfiguration;
  return result.resultVersion === SIMULATION_RESULT_VERSION
    && typeof result.runId === 'string'
    && result.runId.trim().length > 0
    && typeof result.modelHash === 'string'
    && /^fnv1a64:[0-9a-f]{16}$/.test(result.modelHash)
    && typeof result.createdAt === 'string'
    && !Number.isNaN(Date.parse(result.createdAt))
    && configuration !== undefined
    && configuration.requestedTrials === result.requestedTrials
    && configuration.seed === result.seed
    && configuration.samplingMethod === result.samplingMethod
    && configuration.percentileDirection === (result.percentileDirection ?? 'below')
    && typeof configuration.useSameRandomNumbers === 'boolean';
}

/**
 * Stable, synchronous hash for the model definition consumed by the browser
 * engine. The evaluator function is deliberately excluded because functions
 * are not serializable; model inputs and object definitions are included.
 */
export function hashRuntimeModel(model: RuntimeModel): string {
  const payload = {
    id: model.id,
    name: model.name,
    assumptions: model.assumptions.map((item) => ({
      id: item.id,
      name: item.name,
      address: item.address,
      distribution: item.distribution,
    })),
    forecasts: model.forecasts.map((item) => ({
      id: item.id,
      name: item.name,
      address: item.address,
      ...(item.unit === undefined ? {} : { unit: item.unit }),
    })),
    ...(model.sourceIdentity === undefined ? {} : {
      sourceIdentity: {
        sheets: model.sourceIdentity.sheets,
        activeSheet: model.sourceIdentity.activeSheet,
        sheetCells: normalizeLineageSheetCells(model.sourceIdentity.sheetCells),
        definedNames: model.sourceIdentity.definedNames,
        objects: model.sourceIdentity.objects,
      },
    }),
  };
  return `fnv1a64:${fnv1a64(stableSerialize(payload))}`;
}

/** Identity for the complete immutable document, separate from calculation lineage. */
export function hashModelDocument(document: unknown): string {
  return `fnv1a64:${fnv1a64(stableSerialize(document))}`;
}

export function createSimulationRunId(
  modelHash: string,
  createdAt: string,
  seed: number,
  requestedTrials: number,
  samplingMethod: string,
): string {
  runSequence += 1;
  const sequence = runSequence.toString(36).padStart(4, '0');
  const entropy = fnv1a64(`${modelHash}\u0000${createdAt}\u0000${seed}\u0000${requestedTrials}\u0000${samplingMethod}\u0000${sequence}`);
  return `run-${entropy}-${sequence}`;
}

function normalizeLineageSheetCells(
  sheetCells: NonNullable<RuntimeModel['sourceIdentity']>['sheetCells'],
) {
  return Object.fromEntries(Object.entries(sheetCells).map(([sheet, cells]) => [
    sheet,
    Object.fromEntries(Object.entries(cells).map(([address, cell]) => {
      const value = cell.value as string | number | boolean;
      return [address, typeof value === 'boolean' ? { ...cell, value: value ? 1 : 0 } : cell];
    })),
  ]));
}

function stableSerialize(value: unknown): string {
  if (value === undefined) return 'null';
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableSerialize).join(',')}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, entry]) => entry !== undefined)
    .sort(([left], [right]) => left.localeCompare(right, 'en-US'));
  return `{${entries.map(([key, entry]) => `${JSON.stringify(key)}:${stableSerialize(entry)}`).join(',')}}`;
}

function fnv1a64(value: string): string {
  let hash = 0xcbf29ce484222325n;
  for (const character of value) {
    const codePoint = character.codePointAt(0) ?? 0;
    const encoded = codePoint <= 0x7f
      ? [codePoint]
      : new TextEncoder().encode(character);
    for (const byte of encoded) {
      hash ^= BigInt(byte);
      hash = BigInt.asUintN(64, hash * 0x100000001b3n);
    }
  }
  return hash.toString(16).padStart(16, '0');
}
