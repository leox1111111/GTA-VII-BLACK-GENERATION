#!/bin/bash
# Uruchamia GTA VII przez lokalny serwer (przegladarka nie wczyta gry z file://)
cd "$(dirname "$0")"
PORT=8000
( sleep 1; xdg-open "http://localhost:$PORT/index.html" >/dev/null 2>&1 ) &
echo "Gra działa pod adresem http://localhost:$PORT  (zamknij to okno albo Ctrl+C, żeby wyłączyć)"
python3 -m http.server $PORT
