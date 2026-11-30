#!/bin/bash
# Agenda 1 Reel por hora no Mac (LaunchAgent) com o roteiro fixo.
# Os vídeos vão para uma pasta do iCloud Drive, que aparece no app Arquivos do iPhone.
# Uso: bash scripts/agendar-mac.sh            (instala/atualiza; escolhe Google Drive > iCloud > Mesa)
#      bash scripts/agendar-mac.sh --pasta="/caminho"   (pasta de entrega específica)
#      KEEP=5 bash scripts/agendar-mac.sh     (quantos vídeos manter na pasta; padrão 10)
#      bash scripts/agendar-mac.sh remover    (desliga)
set -euo pipefail
LABEL="com.anaguingo.reels"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
REPO="$(cd "$(dirname "$0")/.." && pwd)"

if [ "${1:-}" = "remover" ]; then
  launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
  rm -f "$PLIST"; echo "Agendamento removido."; exit 0
fi

# Destino: argumento --pasta=CAMINHO, senão Google Drive (se instalado), senão iCloud Drive, senão Mesa.
DEST=""
for a in "$@"; do case "$a" in --pasta=*) DEST="${a#--pasta=}";; esac; done
if [ -z "$DEST" ]; then
  GD="$(ls -d "$HOME"/Library/CloudStorage/GoogleDrive-*/"My Drive" "$HOME"/Library/CloudStorage/GoogleDrive-*/"Meu Drive" 2>/dev/null | head -1 || true)"
  ICLOUD="$HOME/Library/Mobile Documents/com~apple~CloudDocs"
  if [ -n "$GD" ]; then DEST="$GD/Reels Instagram"
  elif [ -d "$ICLOUD" ]; then DEST="$ICLOUD/Reels Instagram"
  else DEST="$HOME/Desktop/Reels Instagram"; fi
fi
mkdir -p "$DEST" "$REPO/output"
NODE="$(command -v node)"
PATHS="/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin"

cat > "$PLIST" <<PL
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>$LABEL</string>
  <key>WorkingDirectory</key><string>$REPO</string>
  <key>ProgramArguments</key><array>
    <string>$NODE</string><string>src/cli/reel-fundo.js</string><string>--roteiro=config/roteiro-fixo.json</string>
  </array>
  <key>EnvironmentVariables</key><dict>
    <key>PATH</key><string>$PATHS</string>
    <key>REELS_DELIVERY_DIR</key><string>$DEST</string>
    <key>REELS_DELIVERY_KEEP</key><string>${KEEP:-10}</string>
  </dict>
  <key>StartInterval</key><integer>3600</integer>
  <key>RunAtLoad</key><true/>
  <key>StandardOutPath</key><string>$REPO/output/agendamento.log</string>
  <key>StandardErrorPath</key><string>$REPO/output/agendamento.log</string>
</dict></plist>
PL

launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
launchctl bootstrap "gui/$(id -u)" "$PLIST"
echo "Agendado: 1 Reel por hora. Vídeos em: $DEST"
echo "Log: $REPO/output/agendamento.log"
