#!/usr/bin/env bash
# English Path 数据库备份脚本（SQLite 在线备份）
# 用法：sudo -u englishpath ./deploy/backup.sh
# 建议由 systemd timer 或 cron 每日执行；恢复步骤见 docs/后端部署与运维手册.md

set -euo pipefail

DB_PATH="${DB_PATH:-/opt/english-path/server/data/english-path.sqlite}"
BACKUP_DIR="${BACKUP_DIR:-/var/backups/english-path}"
KEEP="${KEEP:-14}"

if [ ! -f "$DB_PATH" ]; then
  echo "database not found: $DB_PATH" >&2
  exit 1
fi

mkdir -p "$BACKUP_DIR"
STAMP="$(date +%F-%H%M%S)"
TARGET="$BACKUP_DIR/ep-$STAMP.sqlite"

# .backup 是 SQLite 官方在线备份方式，不要用 cp 复制正在写入的库
sqlite3 "$DB_PATH" ".backup '$TARGET'"
chmod 600 "$TARGET"

# 只保留最近 N 份
ls -1t "$BACKUP_DIR"/ep-*.sqlite 2>/dev/null | tail -n "+$((KEEP + 1))" | xargs -r rm -f

echo "backup written: $TARGET"
