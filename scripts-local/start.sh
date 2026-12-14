#!/bin/zsh
# Starts the Cronix Trade Journal on http://127.0.0.1:3001 and opens it in the browser.
#   ./start.sh         daily use: production build (fast pages, low memory)
#   ./start.sh --dev   only while developing: dev server (compiles every page on first visit)
# Both modes share apps/web/.next, so never run the two at the same time.
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
cd "$(dirname "$0")/.." || exit 1
export NEXT_TELEMETRY_DISABLED=1
URL=http://127.0.0.1:3001

# Only the journal answers /api/health with "db":true; anything else on 3001 is a foreign service.
journal_running() { curl -s --max-time 2 "$URL/api/health" | grep -q '"db":true'; }
port_busy() { lsof -nP -iTCP:3001 -sTCP:LISTEN >/dev/null 2>&1; }

if journal_running; then
  open "$URL"
  exit 0
fi
if port_busy; then
  echo "Port 3001 ist belegt, aber dort laeuft das Journal nicht. Beende den anderen Dienst und starte neu."
  lsof -nP -iTCP:3001 -sTCP:LISTEN
  exit 1
fi

# pnpm: use the installed one, else corepack, and only then download the pinned version.
if command -v pnpm >/dev/null 2>&1; then PNPM=(pnpm)
elif command -v corepack >/dev/null 2>&1; then PNPM=(corepack pnpm)
else PNPM=(npx --yes pnpm@11.0.8)
fi

# Log file that survives closing the window: ~/Library/Logs, rotated at 5 MB, five kept.
LOG_DIR="$HOME/Library/Logs/CronixTradeJournal"
LOG="$LOG_DIR/server.log"
mkdir -p "$LOG_DIR"
if [[ -f "$LOG" && $(stat -f %z "$LOG") -gt 5242880 ]]; then
  for n in 4 3 2 1; do [[ -f "$LOG.$n" ]] && mv "$LOG.$n" "$LOG.$((n + 1))"; done
  mv "$LOG" "$LOG.1"
fi

( for i in {1..120}; do
    journal_running && open "$URL" && break
    sleep 1
  done ) &

if [[ "$1" == "--dev" ]]; then
  echo "Cronix Trade Journal (dev) startet... Log: $LOG"
  "${PNPM[@]}" dev 2>&1 | tee -a "$LOG"
else
  # Rebuild only when there is no build yet or a source file is newer than the last one.
  BUILD_ID=apps/web/.next/BUILD_ID
  if [[ ! -f "$BUILD_ID" || -n "$(find apps/web/src apps/web/package.json apps/web/next.config.ts -newer "$BUILD_ID" -type f 2>/dev/null | head -1)" ]]; then
    echo "Baue das Journal (dauert etwa eine Minute)..." | tee -a "$LOG"
    "${PNPM[@]}" build 2>&1 | tee -a "$LOG" || { echo "Build fehlgeschlagen, siehe $LOG"; exit 1; }
  fi
  echo "Cronix Trade Journal startet... Log: $LOG (Fenster schliessen oder Ctrl+C zum Beenden)"
  "${PNPM[@]}" start 2>&1 | tee -a "$LOG"
fi
