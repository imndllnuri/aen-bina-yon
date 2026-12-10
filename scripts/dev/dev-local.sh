#!/usr/bin/env bash
# Starts the dev server (port 5199, or PORT=5173) against the LOCAL Supabase stack (never the live project).
# The invite function only accepts the origins http://localhost:5173 and the live site, so the invite checks use PORT=5173.
# Needs `npx supabase start` to be running. The keys are read from the local stack at run time.
set -euo pipefail
cd "$(dirname "$0")/../.."
KEY=$(npx supabase status -o env 2>/dev/null | sed -n 's/^PUBLISHABLE_KEY="\(.*\)"$/\1/p')
URL=$(npx supabase status -o env 2>/dev/null | sed -n 's/^API_URL="\(.*\)"$/\1/p')
[ -n "$KEY" ] && [ -n "$URL" ] || { echo "The local stack is not running."; exit 1; }

# Stopping the server on purpose is a normal end, not a failure. A process ended by SIGTERM reports exit code 143
# (128 + 15) and by Ctrl+C (SIGINT) 130, so tools that start this script in the background used to show "failed"
# after every planned stop. Now: a stop request (to this script OR to vite itself) ends with code 0; a real crash
# keeps its own code. vite is started directly (not through npx) so the signal reaches it without a middle process.
set +e
VITE_SUPABASE_URL="$URL" VITE_SUPABASE_ANON_KEY="$KEY" ./node_modules/.bin/vite --port "${PORT:-5199}" --strictPort &
VITE_PID=$!
trap 'kill -TERM "$VITE_PID" 2>/dev/null' TERM INT
wait "$VITE_PID"
CODE=$?
# `wait` returns early when the trap runs: wait once more for vite to finish closing.
if kill -0 "$VITE_PID" 2>/dev/null; then
  wait "$VITE_PID"
  CODE=$?
fi
case "$CODE" in
  0 | 130 | 143) exit 0 ;; # stopped on purpose (Ctrl+C or SIGTERM)
  *) exit "$CODE" ;;
esac
