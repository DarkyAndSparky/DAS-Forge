#!/bin/bash -eu
# A small separate project: only the CSV module (it has no imports) and the fuzz target, so nothing of the repository's
# dependencies has to be installed in the fuzzing image (its Node is older than the one the repository needs).
mkdir -p "$SRC/csv-fuzz"
cp "$SRC/das-forge/packages/core/src/csv/index.js" "$SRC/csv-fuzz/csv.mjs"
cp "$SRC/das-forge/fuzz/csv.fuzz.cjs" "$SRC/csv-fuzz/csv.fuzz.cjs"
cd "$SRC/csv-fuzz"
npm init -y > /dev/null
compile_javascript_fuzzer csv-fuzz csv.fuzz.cjs
