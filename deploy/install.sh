#!/usr/bin/env bash
# Nuo 线上更新脚本：只换前端 dist 和后端 .mjs，不动数据库和 .env。
#
# 用法（在服务器上，root）：
#   bash install.sh --check                      # 只体检，不改任何东西
#   bash install.sh /root/xinqing-1.1.0-xxx.tar  # 正式更新
#
# 可用环境变量覆盖自动探测结果：
#   SERVICE=nuo-account APP_DIR=/opt/nuo STATIC_DIR=/opt/nuo/dist
set -euo pipefail

SERVICE="${SERVICE:-nuo-account}"
APP_DIR="${APP_DIR:-/opt/nuo}"
TAR="${1:-}"
MODE="${1:-}"

say() { printf '\n\033[1m== %s ==\033[0m\n' "$*"; }
die() { printf '\033[31m错误：%s\033[0m\n' "$*" >&2; exit 1; }

[[ $EUID -eq 0 ]] || die "请用 root 运行（sudo -i 之后再执行）。"

say "1/8 环境检查"
command -v systemctl >/dev/null || die "没有 systemd，本脚本不适用。"
systemctl cat "$SERVICE" >/dev/null 2>&1 || die "找不到服务 $SERVICE，先用 systemctl cat 确认服务名。"
[[ -d $APP_DIR ]] || die "找不到站点目录 $APP_DIR。"
NODE_BIN=$(systemctl show "$SERVICE" -p ExecStart --value | grep -oE '/[^ ]*node' | head -1 || true)
echo "服务：      $SERVICE"
echo "目录：      $APP_DIR"
echo "node：      ${NODE_BIN:-未识别}（$( [[ -n ${NODE_BIN:-} ]] && "$NODE_BIN" -v 2>/dev/null || echo '?')）"
echo "运行状态：  $(systemctl is-active "$SERVICE")"

# 从服务环境里读出 STATIC_DIR / DB_PATH / PORT
ENV_LINE=$(systemctl show "$SERVICE" -p Environment --value)
pick() { echo "$ENV_LINE" | tr ' ' '\n' | sed -n "s/^$1=//p" | head -1; }
STATIC_DIR="${STATIC_DIR:-$(pick STATIC_DIR)}"
DB_PATH="${DB_PATH:-$(pick DB_PATH)}"
PORT="${PORT:-$(pick PORT)}"
DATA_PATH="${DATA_PATH:-$(pick DATA_PATH)}"
[[ -n $DB_PATH ]] || DB_PATH="${DATA_PATH:+$(dirname "$DATA_PATH")/nuo.db}"
[[ -n $DB_PATH ]] || DB_PATH="$APP_DIR/account-service/data/nuo.db"
PORT="${PORT:-80}"
echo "STATIC_DIR：${STATIC_DIR:-（未设置，可能由 nginx 提供前端）}"
echo "DB_PATH：   $DB_PATH"
echo "PORT：      $PORT"

if [[ -z $STATIC_DIR ]]; then
  echo
  echo "注意：服务没有设置 STATIC_DIR，说明前端可能由 nginx 或别的方式提供。"
  echo "      这种情况下本脚本只更新 $APP_DIR/dist，请确认线上前端确实读这个目录。"
fi
if [[ -n $STATIC_DIR && $STATIC_DIR != "$APP_DIR/dist" ]]; then
  echo "注意：STATIC_DIR 不是 $APP_DIR/dist，脚本会改写成检测到的路径。"
  DIST_DIR="$STATIC_DIR"
else
  DIST_DIR="$APP_DIR/dist"
fi
echo "前端目录：  $DIST_DIR"

if [[ $MODE == "--check" ]]; then
  say "体检完成（--check 模式，未做任何改动）"
  echo "账号库：   $( [[ -f $DB_PATH ]] && du -h "$DB_PATH" | cut -f1 || echo '不存在')"
  echo "前端文件： $( [[ -d $DIST_DIR ]] && find "$DIST_DIR" -type f | wc -l || echo 0) 个"
  echo "磁盘剩余： $(df -h "$APP_DIR" | awk 'NR==2{print $4}')"
  exit 0
fi

[[ -n $TAR && -f $TAR ]] || die "用法：bash install.sh <发布包.tar>  或  bash install.sh --check"

say "2/8 校验发布包"
VERSION=$(tar -xOf "$TAR" ./VERSION 2>/dev/null || tar -xOf "$TAR" VERSION 2>/dev/null) || die "包内没有 VERSION，不像是本项目的发布包。"
VERSION=$(echo "$VERSION" | tr -d '[:space:]')
echo "版本：$VERSION  大小：$(du -h "$TAR" | cut -f1)"
tar -tf "$TAR" | grep -qE '^\.?/?dist/index\.html$' || die "包内缺少 dist/index.html。"
tar -tf "$TAR" | grep -qE '^\.?/?account-service/server\.mjs$' || die "包内缺少 account-service/server.mjs。"

RELEASE_DIR="$APP_DIR/releases/$VERSION"
say "3/8 解包到 $RELEASE_DIR"
mkdir -p "$RELEASE_DIR"
tar -xf "$TAR" -C "$RELEASE_DIR"
[[ -f $RELEASE_DIR/dist/index.html ]] || die "解包后仍找不到 dist/index.html。"

say "4/8 停服务"
systemctl stop "$SERVICE"
sleep 1
systemctl is-active --quiet "$SERVICE" && die "服务没停下来，先手动处理。" || echo "已停止。"

STAMP=$(date +%Y%m%d-%H%M%S)
say "5/8 备份数据库"
if [[ -f $DB_PATH ]]; then
  cp -a "$DB_PATH" "$DB_PATH.bak-$STAMP"
  for ext in -wal -shm; do [[ -f "$DB_PATH$ext" ]] && cp -a "$DB_PATH$ext" "$DB_PATH$ext.bak-$STAMP"; done
  echo "已备份：$DB_PATH.bak-$STAMP（$(du -h "$DB_PATH.bak-$STAMP" | cut -f1)）"
else
  echo "没有找到数据库文件 $DB_PATH，跳过（首次部署可忽略）。"
fi

say "6/8 替换前端 $DIST_DIR"
if [[ -d $DIST_DIR ]]; then mv "$DIST_DIR" "$APP_DIR/dist.old-$STAMP"; fi
cp -a "$RELEASE_DIR/dist" "$DIST_DIR"
echo "已替换（$(find "$DIST_DIR" -type f | wc -l) 个文件），旧版本在 $APP_DIR/dist.old-$STAMP"

say "7/8 替换后端 .mjs"
mkdir -p "$APP_DIR/account-service"
COUNT=0
for f in "$RELEASE_DIR"/account-service/*.mjs "$RELEASE_DIR"/account-service/*.mts; do
  [[ -e $f ]] || continue
  cp -a "$f" "$APP_DIR/account-service/"; COUNT=$((COUNT+1))
done
# .env 与 data/ 一律不动；只有全新机器才从示例补一份
if [[ ! -f $APP_DIR/account-service/.env && -f $RELEASE_DIR/account-service/.env.example ]]; then
  cp "$RELEASE_DIR/account-service/.env.example" "$APP_DIR/account-service/.env"
  echo "注意：服务器原来没有 .env，已从示例新建，请补上 AI_API_KEY 和 ADMIN_PASSWORD 后重启。"
fi
echo "已更新 $COUNT 个后端文件，data/ 和 .env 未改动"

if [[ -f $APP_DIR/VERSION ]]; then cp "$APP_DIR/VERSION" "$APP_DIR/VERSION.old-$STAMP"; fi
echo "$VERSION" > "$APP_DIR/VERSION"

say "8/8 启动并验证"
systemctl start "$SERVICE"
sleep 3
if ! systemctl is-active --quiet "$SERVICE"; then
  echo
  systemctl status "$SERVICE" --no-pager -l | tail -30
  die "服务启动失败。回滚：mv $APP_DIR/dist.old-$STAMP $DIST_DIR && systemctl start $SERVICE"
fi
echo "服务：$(systemctl is-active "$SERVICE")"

CODE=$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:$PORT/" 2>/dev/null || wget -q -O /dev/null --server-response "http://127.0.0.1:$PORT/" 2>&1 | awk '/HTTP\//{c=$2} END{print c}' || true)
echo "首页 HTTP：$CODE"
INDEX_VER=$(curl -s "http://127.0.0.1:$PORT/" | grep -oE 'Nuo v[0-9]+\.[0-9]+\.[0-9]+' | head -1 || true)
[[ $CODE == 200 ]] || echo "警告：首页不是 200，检查端口/STATIC_DIR。"

cat <<EOF

────────────────────────────────────────
更新完成：$VERSION
数据库备份：$DB_PATH.bak-$STAMP
旧前端：  $APP_DIR/dist.old-$STAMP
旧后端：  新 .mjs 已覆盖（同名文件），如需回滚用 git 或上一版发布包
────────────────────────────────────────
如果页面打不开，一条命令回滚：
  systemctl stop $SERVICE && rm -rf "$DIST_DIR" && mv "$APP_DIR/dist.old-$STAMP" "$DIST_DIR" && systemctl start $SERVICE
磁盘占用偏大时可删旧目录：
  rm -rf "$APP_DIR"/dist.old-* "$APP_DIR"/releases/*
────────────────────────────────────────
EOF
