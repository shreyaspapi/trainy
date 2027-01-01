import { readFileSync } from 'node:fs';

/** The push templates the apps translate (`localization/sources/core-push.json`). */
export const PUSH_CATALOG: ReadonlySet<string> = new Set(
  (JSON.parse(readFileSync(new URL('../../../localization/sources/core-push.json', import.meta.url), 'utf8')) as Array<{ key: string }>).map(
    (entry) => entry.key,
  ),
);
