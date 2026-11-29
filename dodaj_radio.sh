#!/bin/bash
# Dodaje Twoje piosenki do stacji "Radio Parodia" w GTA VII (tylko na tym komputerze).
# Uzycie: bash dodaj_radio.sh [folder z plikami mp4/mp3]   (domyslnie ~/Pobrane)
SRC="${1:-$HOME/Pobrane}"
GRA="$(cd "$(dirname "$0")" && pwd)"
OUT="$GRA/radio/parodia"
command -v ffmpeg >/dev/null || { echo "Instaluje ffmpeg..."; sudo apt-get install -y ffmpeg || exit 1; }
mkdir -p "$OUT"
shopt -s nullglob nocaseglob
n=0
for f in "$SRC"/*.mp4 "$SRC"/*.mp3 "$SRC"/*.m4a "$SRC"/*.webm; do
  nazwa="$(basename "${f%.*}" | sed 's/[^A-Za-z0-9ĄĆĘŁŃÓŚŹŻąćęłńóśźż_-]/_/g' | cut -c1-60)"
  [ -f "$OUT/$nazwa.mp3" ] && continue
  echo "Konwertuje: $(basename "$f")"
  ffmpeg -nostdin -loglevel error -y -i "$f" -vn -ac 2 -ar 44100 -b:a 128k "$OUT/$nazwa.mp3" && n=$((n+1))
done
# lista utworow dla gry
python3 - "$OUT" <<'PY'
import json, os, sys
d = sys.argv[1]; L = sorted(f[:-4] for f in os.listdir(d) if f.endswith('.mp3'))
json.dump(L, open(os.path.join(d, 'lista.json'), 'w'), ensure_ascii=False)
print(f'Radio Parodia: {len(L)} utworow')
PY
echo "Gotowe (nowe: $n). Odswiez gre i przelacz radio klawiszem R."
