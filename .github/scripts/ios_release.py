#!/usr/bin/env python3
"""Helpers for .github/workflows/testflight.yml.

Everything here works from xtool's own configuration (xtool.yml, converted to
JSON by the workflow) and from the files xtool generates, so the app and every
extension listed under `extensions:` in xtool.yml are handled the same way.
Nothing in this file needs a Mac, so it can be tried on Linux too.

Subcommands:
  get            print one top-level string from xtool.yml
  min-ios       print the iOS deployment target from `swift package dump-package`
  bundles        print one line per bundle: kind, bundle ID, entitlements file
  ci-config      write the CI copy of xtool.yml (compiled icon instead of iconPath)
  set-versions   stamp versions (and icon keys) into the generated Info.plists
  entitlements   turn an .entitlements file into the one the release is signed with
  verify-bundle  check a signed bundle from the exported .ipa
"""

import argparse
import json
import os
import plistlib
import re
import sys

# Variables Xcode would expand in an .entitlements file. Signing happens outside
# Xcode in this workflow, so they are expanded here.
VARIABLE = re.compile(r"\$\(([A-Za-z_][A-Za-z0-9_]*)\)|\$\{([A-Za-z_][A-Za-z0-9_]*)\}")


def fail(message):
    # GitHub turns "::error::" lines into annotations on the run.
    print(f"::error::{message}", file=sys.stderr)
    sys.exit(1)


def load_json(path):
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def load_plist(path):
    with open(path, "rb") as f:
        return plistlib.load(f)


def save_plist(path, data):
    with open(path, "wb") as f:
        plistlib.dump(data, f, fmt=plistlib.FMT_XML, sort_keys=True)


def bundles_from_config(config, root):
    """The app and its extensions as xtool builds them.

    Mirrors xtool's planner: an extension without its own bundleID gets
    "<app bundle ID>.<product>".
    """
    app_id = config.get("bundleID")
    if not app_id:
        org = config.get("orgID")
        product = config.get("product")
        if not (org and product):
            fail("xtool.yml needs bundleID (or orgID plus product)")
        app_id = f"{org}.{product}"

    def entitlements(path):
        if not path:
            return "-"
        return os.path.abspath(os.path.join(root, path))

    result = [("app", app_id, entitlements(config.get("entitlementsPath")), config.get("product", ""))]
    for ext in config.get("extensions") or []:
        ext_id = ext.get("bundleID") or f"{app_id}.{ext['product']}"
        result.append(("appex", ext_id, entitlements(ext.get("entitlementsPath")), ext["product"]))
    return result


def cmd_get(args):
    value = load_json(args.config).get(args.key)
    if not isinstance(value, str) or not value:
        fail(f"xtool.yml has no {args.key}")
    print(value)


def cmd_min_ios(args):
    dump = load_json(args.package_dump)
    for platform in dump.get("platforms") or []:
        if platform.get("platformName") == "ios":
            print(platform["version"])
            return
    fail("Package.swift does not declare an iOS platform version")


def cmd_bundles(args):
    for kind, bundle_id, entitlements, product in bundles_from_config(load_json(args.config), args.root):
        print(f"{kind}\t{bundle_id}\t{entitlements}\t{product}")


def cmd_ci_config(args):
    config = load_json(args.config)
    config.pop("iconPath", None)
    resources = list(config.get("resources") or [])
    resources += [os.path.abspath(p) for p in args.resource]
    config["resources"] = resources
    # JSON is valid YAML, so xtool reads this file as it is.
    with open(args.out, "w", encoding="utf-8") as f:
        json.dump(config, f, indent=2)
        f.write("\n")


def cmd_set_versions(args):
    plists = sorted(
        os.path.join(args.generated, name, "Info.plist")
        for name in os.listdir(args.generated)
        if os.path.isfile(os.path.join(args.generated, name, "Info.plist"))
    )
    if not plists:
        fail(f"No generated Info.plist files under {args.generated}")

    icon_keys = load_plist(args.icon_plist) if args.icon_plist else {}
    apps = 0
    for path in plists:
        info = load_plist(path)
        # App Store Connect needs the app and every extension to carry the same
        # version and build number.
        info["CFBundleShortVersionString"] = args.version
        info["CFBundleVersion"] = args.build
        if info.get("CFBundlePackageType") == "APPL":
            apps += 1
            if icon_keys:
                info.pop("CFBundleIconFile", None)
                info.update(icon_keys)
                info.setdefault("CFBundleIconName", args.icon_name)
        save_plist(path, info)
        print(f"{path}: {info['CFBundleIdentifier']} {args.version} ({args.build})")
    if apps != 1:
        fail(f"Expected exactly one app Info.plist under {args.generated}, found {apps}")


def expand(value, variables, problems):
    if isinstance(value, str):
        def sub(match):
            name = match.group(1) or match.group(2)
            if name in variables:
                return variables[name]
            problems.add(name)
            return match.group(0)
        return VARIABLE.sub(sub, value)
    if isinstance(value, list):
        return [expand(v, variables, problems) for v in value]
    if isinstance(value, dict):
        return {k: expand(v, variables, problems) for k, v in value.items()}
    return value


def cmd_entitlements(args):
    source = load_plist(args.source)
    team = args.team
    variables = {
        "AppIdentifierPrefix": f"{team}.",
        "TeamIdentifierPrefix": f"{team}.",
        "DEVELOPMENT_TEAM": team,
        "PRODUCT_BUNDLE_IDENTIFIER": args.bundle_id,
    }
    problems = set()
    result = expand(source, variables, problems)
    if problems:
        fail(f"{args.source}: cannot expand {', '.join(sorted(problems))}")

    # Release builds talk to the production push service. Local xtool builds
    # keep "development" in the file; only this signed copy changes.
    if "aps-environment" in result:
        result["aps-environment"] = "production"
    # Export decides this one (false for App Store builds).
    result.pop("get-task-allow", None)

    save_plist(args.out, result)
    print(f"{args.bundle_id}: {', '.join(sorted(result)) or '(no entitlements)'}")


def cmd_verify_bundle(args):
    errors = []
    info = load_plist(os.path.join(args.bundle, "Info.plist"))
    name = info.get("CFBundleIdentifier", args.bundle)

    for key, want in (("CFBundleShortVersionString", args.version), ("CFBundleVersion", args.build)):
        if info.get(key) != want:
            errors.append(f"{key} is {info.get(key)!r}, expected {want!r}")

    if info.get("CFBundlePackageType") == "APPL":
        primary = (info.get("CFBundleIcons") or {}).get("CFBundlePrimaryIcon") or {}
        if not primary.get("CFBundleIconName"):
            errors.append("CFBundleIcons > CFBundlePrimaryIcon > CFBundleIconName is missing (App Store needs an asset-catalog icon)")
        if not os.path.isfile(os.path.join(args.bundle, "Assets.car")):
            errors.append("Assets.car is missing (App Store needs an asset-catalog icon)")

    signed = load_plist(args.signed) if os.path.getsize(args.signed) else {}
    expected = load_plist(args.expected) if args.expected != "-" else {}
    for key, value in expected.items():
        if key not in signed:
            errors.append(f"entitlement {key} is missing from the signed bundle")
        elif signed[key] != value:
            errors.append(f"entitlement {key} is {signed[key]!r}, expected {value!r}")
    if "aps-environment" in signed and signed["aps-environment"] != "production":
        errors.append(f"aps-environment is {signed['aps-environment']!r}, expected 'production'")
    if signed.get("get-task-allow"):
        errors.append("get-task-allow is true (a development signature, not an App Store one)")
    want_app_id = f"{args.team}.{info.get('CFBundleIdentifier')}"
    if signed.get("application-identifier") != want_app_id:
        errors.append(f"application-identifier is {signed.get('application-identifier')!r}, expected {want_app_id!r}")

    if errors:
        for e in errors:
            print(f"::error::{name}: {e}", file=sys.stderr)
        sys.exit(1)
    print(f"{name}: OK ({', '.join(sorted(k for k in signed if k not in ('application-identifier', 'com.apple.developer.team-identifier')))})")


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = parser.add_subparsers(dest="command", required=True)

    p = sub.add_parser("get")
    p.add_argument("--config", required=True, help="xtool.yml as JSON")
    p.add_argument("key")
    p.set_defaults(func=cmd_get)

    p = sub.add_parser("min-ios")
    p.add_argument("package_dump")
    p.set_defaults(func=cmd_min_ios)

    p = sub.add_parser("bundles")
    p.add_argument("--config", required=True, help="xtool.yml as JSON")
    p.add_argument("--root", default=".", help="directory xtool.yml paths are relative to")
    p.set_defaults(func=cmd_bundles)

    p = sub.add_parser("ci-config")
    p.add_argument("--config", required=True, help="xtool.yml as JSON")
    p.add_argument("--out", required=True)
    p.add_argument("resource", nargs="*", help="extra files to copy into the app bundle")
    p.set_defaults(func=cmd_ci_config)

    p = sub.add_parser("set-versions")
    p.add_argument("--generated", required=True, help="xtool/.xtool-tmp")
    p.add_argument("--version", required=True)
    p.add_argument("--build", required=True)
    p.add_argument("--icon-plist", help="partial Info.plist written by actool")
    p.add_argument("--icon-name", default="AppIcon")
    p.set_defaults(func=cmd_set_versions)

    p = sub.add_parser("entitlements")
    p.add_argument("source")
    p.add_argument("out")
    p.add_argument("--team", required=True)
    p.add_argument("--bundle-id", required=True)
    p.set_defaults(func=cmd_entitlements)

    p = sub.add_parser("verify-bundle")
    p.add_argument("bundle")
    p.add_argument("--signed", required=True, help="entitlements read back with codesign")
    p.add_argument("--expected", required=True, help="entitlements the bundle was meant to get, or -")
    p.add_argument("--version", required=True)
    p.add_argument("--build", required=True)
    p.add_argument("--team", required=True)
    p.set_defaults(func=cmd_verify_bundle)

    args = parser.parse_args()
    args.func(args)


if __name__ == "__main__":
    main()
