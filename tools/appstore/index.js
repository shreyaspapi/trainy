#!/usr/bin/env node
// Trainy App Store Connect setup. See README.md in this folder.
//
//   node tools/appstore/index.js <command> [--dry-run] [options]

import { parseArgs } from "node:util";
import { AscError, createClient } from "./lib/client.js";
import { ConfigError, tokenProviderFromEnv } from "./lib/auth.js";
import { UserError } from "./lib/app.js";
import { DEFAULT_VERSION } from "./lib/config.js";
import { createLogger } from "./lib/log.js";
import { check } from "./commands/check.js";
import { bundleIds } from "./commands/bundle-ids.js";
import { iap } from "./commands/iap.js";
import { metadata } from "./commands/metadata.js";
import { screenshots } from "./commands/screenshots.js";
import { submit } from "./commands/submit.js";
import { status } from "./commands/status.js";

const COMMANDS = {
  check: { run: check, readOnly: true, help: "Show the app record, versions, purchases and review submissions" },
  "bundle-ids": { run: bundleIds, help: "Ensure the app and widget bundle IDs and their capabilities" },
  iap: { run: iap, help: "Ensure Journey Pass, Lifetime and the Season Ticket subscription [--review-shot <png>]" },
  metadata: { run: metadata, help: "App info, age rating, listing text, review details, price and availability" },
  screenshots: { run: screenshots, help: "Upload screenshots --dir <folder> [--header <png>] [--search <png>]" },
  submit: { run: submit, help: "Attach the build and submit for review [--build <number>] [--version-only] [--draft]" },
  status: { run: status, readOnly: true, help: "Build processing and review state" },
};

const USAGE = `Usage: node tools/appstore/index.js <command> [options]

Commands:
${Object.entries(COMMANDS)
  .map(([k, v]) => `  ${k.padEnd(12)} ${v.help}`)
  .join("\n")}

Options:
  --dry-run            Read everything, print the changes, write nothing
  --version <string>   App Store version to work on (default ${DEFAULT_VERSION})
  --review-shot <png>  iap: App Review screenshot for each purchase
  --dir <folder>       screenshots: the export folder with the device subfolders
  --header <png>       screenshots: product page header artwork (iOS 27+)
  --search <png>       screenshots: search results artwork (iOS 27+)
  --build <number>     submit: build number (CFBundleVersion); default newest VALID
  --version-only       submit: leave the purchases out of the submission
  --draft              submit: prepare the review submission but don't submit it

Environment: ASC_KEY_ID, ASC_ISSUER_ID, ASC_KEY_PATH (AuthKey_XXXX.p8), and ASC_CONTACT_PHONE for metadata.`;

async function main(argv) {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      "dry-run": { type: "boolean", default: false },
      version: { type: "string", default: DEFAULT_VERSION },
      "review-shot": { type: "string" },
      dir: { type: "string" },
      header: { type: "string" },
      search: { type: "string" },
      build: { type: "string" },
      "version-only": { type: "boolean", default: false },
      draft: { type: "boolean", default: false },
      help: { type: "boolean", short: "h", default: false },
    },
  });
  const name = positionals[0];
  const logger = createLogger();
  if (values.help || !name) {
    logger.log(USAGE);
    return 0;
  }
  const cmd = COMMANDS[name];
  if (!cmd) {
    logger.error(`Unknown command "${name}".\n\n${USAGE}`);
    return 1;
  }

  const dryRun = values["dry-run"] || !!cmd.readOnly;
  const token = await tokenProviderFromEnv(process.env);
  const api = createClient({ token, dryRun, log: logger.log });
  if (values["dry-run"]) logger.log("Dry run: reading only; planned changes are marked [dry-run].\n");

  const code = (await cmd.run({ api, log: logger.log, warn: logger.warn, opts: values, env: process.env })) ?? 0;

  if (logger.warnings.length) logger.log(`\n${logger.warnings.length} warning(s); see above.`);
  logger.log(`\n${name}: ${code ? "stopped" : "done"}${dryRun && !cmd.readOnly ? " (dry run, nothing changed)" : ""}.`);
  return code;
}

main(process.argv.slice(2)).then(
  (code) => {
    process.exitCode = code;
  },
  (e) => {
    const logger = createLogger();
    if (e instanceof AscError) {
      logger.error(`\nApp Store Connect refused a request:\n${e.message}`);
      if (e.isAgreementProblem) logger.error("\nAccept the pending agreements in App Store Connect > Business, then run again.");
      if (e.status === 401) logger.error("\nHTTP 401: check ASC_KEY_ID, ASC_ISSUER_ID and that the key is active (Users and Access > Integrations).");
      if (e.status === 403 && !e.isAgreementProblem) logger.error("\nHTTP 403: the key's role may be too low. Use an Admin or App Manager key.");
    } else if (e instanceof UserError || e instanceof ConfigError) {
      logger.error(`\n${e.message}`);
    } else if (e?.code === "ERR_PARSE_ARGS_UNKNOWN_OPTION" || e?.code === "ERR_PARSE_ARGS_INVALID_OPTION_VALUE") {
      logger.error(`${e.message}\n\n${USAGE}`);
    } else {
      logger.error(`\n${e?.stack ?? e}`);
    }
    process.exitCode = 1;
  },
);
