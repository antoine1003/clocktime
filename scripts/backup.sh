#!/usr/bin/env bash
# Sauvegarde de la base Clocktime (mysqldump compressé) avec rotation.
# À lancer depuis cron sur le VPS, voir README.md ("Sauvegardes").
#
# Variables facultatives :
#   COMPOSE_FILE  fichier compose utilisé       (défaut : docker-compose.apache.yml)
#   BACKUP_DIR    dossier des sauvegardes       (défaut : $HOME/backups/clocktime, hors du dépôt)
#   KEEP_DAYS     durée de conservation en jours (défaut : 14)
set -euo pipefail

cd "$(dirname "$0")/.."
COMPOSE_FILE="${COMPOSE_FILE:-docker-compose.apache.yml}"
BACKUP_DIR="${BACKUP_DIR:-$HOME/backups/clocktime}"
KEEP_DAYS="${KEEP_DAYS:-14}"

# En cas d'échec : message Telegram si le rappel Telegram est configuré dans .env (lecture seule, sans "source")
notify_failure() {
  local token chat
  token=$(grep -E '^TELEGRAM_BOT_TOKEN=' .env 2>/dev/null | head -1 | cut -d= -f2- | tr -d "\"' " || true)
  chat=$(grep -E '^TELEGRAM_CHAT_ID=' .env 2>/dev/null | head -1 | cut -d= -f2- | tr -d "\"' " || true)
  [ -n "$token" ] && [ -n "$chat" ] || return 0
  curl -fsS -m 15 "https://api.telegram.org/bot${token}/sendMessage" \
    --data-urlencode "chat_id=${chat}" \
    --data-urlencode "text=⚠️ Clocktime : la sauvegarde de la base a échoué ($(hostname), $(date '+%F %H:%M'))." >/dev/null || true
}
tmp=""
trap 'rc=$?; [ -z "$tmp" ] || rm -f "$tmp"; [ $rc -eq 0 ] || { echo "$(date -Is) ÉCHEC de la sauvegarde (code $rc)" >&2; notify_failure; }' EXIT

umask 077
mkdir -p "$BACKUP_DIR"
stamp=$(date +%Y-%m-%d_%H%M%S)
tmp="$BACKUP_DIR/.clocktime_$stamp.sql.gz.part"
out="$BACKUP_DIR/clocktime_$stamp.sql.gz"

# Le mot de passe reste dans le conteneur (variables MYSQL_* de la base), il n'apparaît ni dans cette commande ni dans le dépôt.
docker compose -f "$COMPOSE_FILE" exec -T db sh -c \
  'MYSQL_PWD="$MYSQL_PASSWORD" exec mysqldump -u"$MYSQL_USER" --single-transaction --no-tablespaces --routines "$MYSQL_DATABASE"' \
  | gzip > "$tmp"

# Vérifications : archive valide et dump complet
gzip -t "$tmp"
zcat "$tmp" | tail -n 5 | grep -q 'Dump completed' || { echo "Dump incomplet" >&2; rm -f "$tmp"; exit 1; }
mv "$tmp" "$out"; tmp=""

# Rotation
find "$BACKUP_DIR" -maxdepth 1 -name 'clocktime_*.sql.gz' -mtime +"$KEEP_DAYS" -delete

echo "$(date -Is) OK : $out ($(du -h "$out" | cut -f1))"
