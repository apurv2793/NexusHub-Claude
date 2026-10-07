import fs from 'fs';
import path from 'path';
import { ROOT_DIR } from './config.ts';

// ---------------------------------------------------------------
// Model registry + role locks (docs/MODEL-PLATFORM.md §6).
// A role-locked model may only serve the use cases it lists; NexusHub refuses
// any other job loudly instead of quietly repurposing a live model.
// ---------------------------------------------------------------

export interface ModelRegistry {
  models: Record<string, { label?: string; roleLock?: string[]; owner_note?: string }>;
  useCases: Record<string, { product: string; description: string; kind?: string }>;
}

const REGISTRY_PATH = process.env.NEXUSHUB_MODEL_REGISTRY || path.join(ROOT_DIR, 'config', 'model-registry.json');

let cache: { mtimeMs: number; data: ModelRegistry } | null = null;

/** Read the registry (re-read when the file changes, so edits need no restart). */
export function modelRegistry(): ModelRegistry {
  try {
    const { mtimeMs } = fs.statSync(REGISTRY_PATH);
    if (!cache || cache.mtimeMs !== mtimeMs) {
      const raw = JSON.parse(fs.readFileSync(REGISTRY_PATH, 'utf8'));
      cache = { mtimeMs, data: { models: raw.models ?? {}, useCases: raw.useCases ?? {} } };
    }
    return cache.data;
  } catch {
    return { models: {}, useCases: {} };
  }
}

/** Strip tag/quant suffixes so "qwen3-koinon-t1:latest" matches "qwen3-koinon-t1". */
function baseName(modelId: string): string {
  return modelId.trim().toLowerCase().split(':')[0];
}

/** Throws when `modelId` is role-locked and `useCase` is not one of its jobs. */
export function assertModelAllowed(modelId: string | undefined, useCase: string): void {
  if (!modelId) return;
  const entry = Object.entries(modelRegistry().models).find(([id]) => baseName(id) === baseName(modelId));
  if (!entry) return;
  const [id, m] = entry;
  if (m.roleLock && !m.roleLock.includes(useCase)) {
    throw new Error(
      `Model "${modelId}" is role-locked to ${m.roleLock.join(', ')} (${m.label ?? id}) and may not be used for "${useCase}". Pick another model for this agent.`,
    );
  }
}
