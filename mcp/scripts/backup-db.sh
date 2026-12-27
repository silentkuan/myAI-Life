#!/bin/sh
# Postgres backup (run on the host from the repository folder, e.g. from a daily timer).
# Keeps the last 30 dumps in $BACKUP_DIR. Data inside is the same client-side encrypted payloads the apps write.
set -eu
BACKUP_DIR="${BACKUP_DIR:-./backups}"
KEEP="${KEEP:-30}"
mkdir -p "$BACKUP_DIR"
chmod 700 "$BACKUP_DIR"
out="$BACKUP_DIR/myai-life-$(date -u +%Y%m%d-%H%M%S).sql.gz"
docker compose exec -T db pg_dump -U myailife -d myailife --no-owner | gzip -9 > "$out.tmp"
mv "$out.tmp" "$out"
chmod 600 "$out"
ls -1t "$BACKUP_DIR"/myai-life-*.sql.gz | tail -n +$((KEEP + 1)) | xargs -r rm -f
echo "backup ok: $out ($(du -h "$out" | cut -f1))"
