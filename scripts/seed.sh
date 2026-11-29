#!/usr/bin/env bash
# 生成 PageMesh 的设计种子：72 位 [A-Za-z0-9]。
# 已存在则复用（保证视觉可复现）；`--force` 强制重新生成。
set -eu

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SEED_DIR="$ROOT/.design"
SEED_FILE="$SEED_DIR/seed.txt"

mkdir -p "$SEED_DIR"

if [ "${1:-}" = "--force" ]; then
  rm -f "$SEED_FILE"
fi

if [ ! -s "$SEED_FILE" ]; then
  # head 提前退出会让 tr 收到 SIGPIPE；用子 shell 忽略其退出码。
  ( LC_ALL=C tr -dc 'A-Za-z0-9' < /dev/urandom | head -c 72 > "$SEED_FILE" ) || true
fi

# 兜底：极少数环境没有 /dev/urandom
if [ ! -s "$SEED_FILE" ]; then
  node -e "process.stdout.write(Array.from({length:72},()=>'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'[Math.floor(Math.random()*62)]).join(''))" > "$SEED_FILE"
fi

cat "$SEED_FILE"
printf '\n'
