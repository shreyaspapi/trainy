#!/usr/bin/env bash
# Build, install and launch the debug app on the running emulator; saves a screenshot.
#   tools/run.sh [shot-name]
set -e
cd "$(dirname "$0")/.."
ADB="$LOCALAPPDATA/Android/Sdk/platform-tools/adb.exe"
tools/gradle-locked.sh -q :app:assembleDebug 2>&1 | grep -E "^e:|FAILED" && exit 1
"$ADB" install -r app/build/outputs/apk/debug/app-debug.apk >/dev/null
"$ADB" logcat -c
"$ADB" shell am force-stop in.co.trainy.app
"$ADB" shell am start -n in.co.trainy.app/app.trainy.MainActivity >/dev/null
sleep 5
mkdir -p design/runs
"$ADB" exec-out screencap -p > "design/runs/${1:-shot}.png"
"$ADB" logcat -d -b crash | tail -25
