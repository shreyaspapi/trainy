#!/usr/bin/env node
// Folds localization/sources/*.json (keys found per area of the code) into
// localization/keys.json and notes.json, which tools/l10n/build.mjs reads.
//
//   node tools/l10n/merge-sources.mjs
//
// A source file is a JSON array of {key, note?, platforms?}. Files named
// ios-*.json are iOS, android-*.json Android; others say per key.

import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const dir = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "localization");
const keysPath = join(dir, "keys.json");
const notesPath = join(dir, "notes.json");
const keys = JSON.parse(readFileSync(keysPath, "utf8"));
const notes = existsSync(notesPath) ? JSON.parse(readFileSync(notesPath, "utf8")) : {};
const ios = new Set();
const android = new Set();

for (const file of readdirSync(join(dir, "sources")).filter((f) => f.endsWith(".json")).sort()) {
  const entries = JSON.parse(readFileSync(join(dir, "sources", file), "utf8"));
  for (const entry of entries) {
    const key = typeof entry === "string" ? entry : entry.key;
    if (!key || !/[A-Za-z]/.test(key)) continue;
    const platforms = file.startsWith("ios-") ? ["ios"] : file.startsWith("android-") ? ["android"] : (entry.platforms ?? ["ios", "android"]);
    if (platforms.includes("ios")) ios.add(key);
    if (platforms.includes("android")) android.add(key);
    if (entry.note && !notes[key]) notes[key] = entry.note;
  }
}

keys.ios = [...ios].sort();
keys.android = [...android].sort();
writeFileSync(keysPath, JSON.stringify(keys, null, 2) + "\n");
const used = new Set([...ios, ...android]);
const kept = Object.fromEntries(Object.entries(notes).filter(([k]) => used.has(k)).sort(([a], [b]) => a.localeCompare(b)));
writeFileSync(notesPath, JSON.stringify(kept, null, 2) + "\n");
console.log(`${ios.size} iOS keys, ${android.size} Android keys, ${used.size} in all, ${Object.keys(kept).length} notes`);
