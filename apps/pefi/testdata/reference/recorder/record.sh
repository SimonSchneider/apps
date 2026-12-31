#!/usr/bin/env bash
# Records the pefi reference again from pefigo's own code.
#
#   record.sh <clone of pefigo at dba9ec1> [where to write the reference]
#
# The clone is only read: it is copied, and the copy is patched and run. Without a second argument
# the reference this script is part of is written again, in the directory above it.
# Needs Go, git and network access for Go modules that are not downloaded yet.
set -euo pipefail

commit=dba9ec1520646ba56c932e9c414397eca4a5a96b
goslu=github.com/SimonSchneider/goslu@v0.1.6
# The day pefigo's own tests are recorded on. The generated households each have their own day.
today=2026-12-31

here=$(cd "$(dirname "$0")" && pwd)
clone=${1:?usage: record.sh <clone of pefigo at dba9ec1> [where to write the reference]}
out=${2:-$here/..}
mkdir -p "$out"
out=$(cd "$out" && pwd)

if [ "$(git -C "$clone" rev-parse HEAD)" != "$commit" ]; then
	echo "record.sh: $clone is not at $commit" >&2
	exit 1
fi
if [ -n "$(git -C "$clone" status --porcelain)" ]; then
	echo "record.sh: $clone has changes. It must be a clean clone." >&2
	exit 1
fi

work=$(mktemp -d)
trap 'chmod -R u+w "$work" 2>/dev/null; rm -rf "$work"' EXIT

# pefigo: a copy of the clone, with the clock substituted (pefigo.patch) and the recorder added.
git clone --quiet "$clone" "$work/pefigo"
git -C "$work/pefigo" checkout --quiet --detach "$commit"
git -C "$work/pefigo" apply "$here/pefigo.patch"
cp -R "$here/overlay/." "$work/pefigo/"

# goslu: a copy whose date.Today and IDs read the same clock, which pefigo's go.mod now points to.
goslu_dir=$(cd "$work/pefigo" && go mod download -json "$goslu" | sed -n 's/^[[:space:]]*"Dir": "\(.*\)",\{0,1\}$/\1/p')
cp -R "$goslu_dir" "$work/goslu"
chmod -R u+w "$work/goslu"
(cd "$work/goslu" && git init --quiet . && git apply "$here/goslu.patch")
cp -R "$here/goslu-overlay/." "$work/goslu/"

# Record: pefigo's own tests, the generated households and the vectors, on a fixed clock in UTC.
# -parallel 1 runs one test at a time, so that the fixed clock gives every test the same times and IDs.
raw="$work/raw"
mkdir -p "$raw"
echo "record.sh: running pefigo's tests on $today" >&2
if ! (cd "$work/pefigo" && TZ=UTC PEFI_REFERENCE_TODAY=$today PEFI_REFERENCE_OUT="$raw" \
	go test -json -count=1 -parallel 1 ./... >"$raw/test.log" 2>"$raw/test.err"); then
	echo "record.sh: pefigo's tests failed:" >&2
	cat "$raw/test.err" >&2
	grep -E '"Action":"fail"|"Action":"output".*(FAIL|panic|Error)' "$raw/test.log" | head -50 >&2 || true
	exit 1
fi

# Pack: every file of cases, vectors and refdata is written again.
rm -rf "$out/cases" "$out/vectors" "$out/refdata" "$out/summary.json"
(cd "$work/pefigo" && go run ./cmd/refpack -raw "$raw" -out "$out" -testlog "$raw/test.log" -commit "$commit" -today "$today")

# Check: the plain entry point gives every recorded case again, with no database.
echo "record.sh: checking the plain entry point" >&2
(cd "$work/pefigo" && TZ=UTC PEFI_REFERENCE_CASES="$out/cases" \
	go test -count=1 ./internal/model -run 'TestPlainEntryPointReproducesEveryRecordedCase$' -v | grep -E '^(---|ok|FAIL|PASS)|reference_plain_test' >&2)

echo "record.sh: wrote $out" >&2
