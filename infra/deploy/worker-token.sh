#!/bin/sh
# Keeps a remote PDF worker's token in a file (infra/deploy/README.md, "Remote PDF workers"): the
# token there is kept while the app says it's valid; otherwise the worker is registered again
# (--rotate, revoking the old token) and the new token written. Safe to run on every deploy.
#
#   worker-token.sh "node dist/workers/cli.js"     (in the API image)
#
# Environment: WORKER_NAME, TOKEN_FILE, optionally TOKEN_OWNER (uid:gid to give the file), and
# the API's DATABASE_URL, WORKER_TOKEN_SECRET and AUTH_URL. Tries registering every 5 s for up
# to 5 minutes (until the database has its table, after the migrations), then fails.
set -u
cli="$1"
if [ -s "$TOKEN_FILE" ]; then
  $cli verify < "$TOKEN_FILE"
  case $? in
    0) exit 0 ;;
    3) ;; # not valid: register again (any other code is an error, never a reason to rotate)
    *) echo "worker-token: couldn't check the token" >&2; exit 1 ;;
  esac
fi
tries=0
until $cli register --name "$WORKER_NAME" --rotate > "$TOKEN_FILE.new"; do
  tries=$((tries + 1))
  if [ "$tries" -ge 60 ]; then echo "worker-token: couldn't register $WORKER_NAME" >&2; exit 1; fi
  sleep 5
done
chmod 600 "$TOKEN_FILE.new"
if [ -n "${TOKEN_OWNER:-}" ]; then chown "$TOKEN_OWNER" "$TOKEN_FILE.new"; fi
mv "$TOKEN_FILE.new" "$TOKEN_FILE"
