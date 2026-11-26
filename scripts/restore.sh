#!/usr/bin/env bash
# Restaure une sauvegarde : ./scripts/restore.sh ~/backups/clocktime/clocktime_AAAA-MM-JJ_HHMMSS.sql.gz
# ATTENTION : remplace le contenu actuel de la base.
set -euo pipefail

cd "$(dirname "$0")/.."
COMPOSE_FILE="${COMPOSE_FILE:-docker-compose.apache.yml}"
file="${1:-}"
[ -f "$file" ] || { echo "Usage : $0 <sauvegarde.sql.gz>" >&2; exit 1; }
gzip -t "$file"

read -r -p "Remplacer la base actuelle par $(basename "$file") ? [oui/N] " ok
[ "$ok" = "oui" ] || { echo "Annulé."; exit 1; }

zcat "$file" | docker compose -f "$COMPOSE_FILE" exec -T db sh -c \
  'MYSQL_PWD="$MYSQL_PASSWORD" exec mysql -u"$MYSQL_USER" "$MYSQL_DATABASE"'
echo "Restauration terminée. Relance l'app si besoin : docker compose -f $COMPOSE_FILE restart app"
