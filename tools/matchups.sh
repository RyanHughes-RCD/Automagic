#!/bin/sh
# Runs every kit at once, one process per CPU. Arguments go to tools/matchups.ts.
cd "$(dirname "$0")/.." || exit 1
node -e "console.log(require('./data/test-kits.json').map(k => k.id).join('\n'))" | xargs -P "$(nproc)" -I{} npx tsx tools/matchups.ts --kit {} "$@" | sort -r | awk '!/skill points/ || !seen++'
