/** Tiny synchronous JSON-file persistence shared by the budget counter and the share records. */
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

/** Parsed content of the file, or `null` when it is missing or not valid JSON. */
export function readJsonFile(filePath: string): unknown {
  try {
    return JSON.parse(readFileSync(filePath, 'utf8'));
  } catch {
    return null;
  }
}

/**
 * Writes via a temporary file and a rename, so a crash never leaves a
 * half-written file. Indented unless `compact` (for large files).
 */
export function writeJsonFile(filePath: string, value: unknown, options: { compact?: boolean } = {}): void {
  mkdirSync(dirname(filePath), { recursive: true });
  const temporary = `${filePath}.tmp`;
  writeFileSync(temporary, `${JSON.stringify(value, null, options.compact ? undefined : 2)}\n`, 'utf8');
  renameSync(temporary, filePath);
}
