import { readJsonFile, writeJsonFile } from '../jsonFile.js';
import type { BudgetState, BudgetStore } from './RequestBudget.js';

/** Keeps the counter in memory only. For tests and for providers without a quota. */
export class MemoryBudgetStore implements BudgetStore {
  constructor(private state: BudgetState | null = null) {}

  load(): BudgetState | null {
    return this.state ? { ...this.state } : null;
  }

  save(state: BudgetState): void {
    this.state = { ...state };
  }
}

function isBudgetState(value: unknown): value is BudgetState {
  if (typeof value !== 'object' || value === null) return false;
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.month === 'string' &&
    /^\d{4}-\d{2}$/.test(candidate.month) &&
    typeof candidate.used === 'number' &&
    Number.isFinite(candidate.used) &&
    candidate.used >= 0
  );
}

/** Persists the counter as a small JSON file, e.g. `data/budget.json`. */
export class JsonFileBudgetStore implements BudgetStore {
  constructor(private readonly filePath: string) {}

  load(): BudgetState | null {
    const value = readJsonFile(this.filePath);
    return isBudgetState(value) ? { month: value.month, used: value.used } : null;
  }

  save(state: BudgetState): void {
    writeJsonFile(this.filePath, state);
  }
}
