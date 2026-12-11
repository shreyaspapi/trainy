#!/usr/bin/env bash
# Runs ./gradlew with a machine-wide lock so parallel agents build one at a
# time and reuse one Gradle daemon (this machine has little free memory).
#   tools/gradle-locked.sh :app:compileDebugKotlin
cd "$(dirname "$0")/.."
LOCK="$(pwd)/.gradle-build-lock"
waited=0
until mkdir "$LOCK" 2>/dev/null; do
  # A lock older than 15 minutes is from a build that died.
  if [ -n "$(find "$LOCK" -maxdepth 0 -mmin +15 2>/dev/null)" ]; then rmdir "$LOCK" 2>/dev/null; continue; fi
  sleep 3; waited=$((waited+3))
  [ $((waited % 60)) -eq 0 ] && echo "waiting for another build... ${waited}s" >&2
done
trap 'rmdir "$LOCK" 2>/dev/null' EXIT
./gradlew --console=plain "$@"
