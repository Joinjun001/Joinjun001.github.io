#!/usr/bin/env bash
# 우리끼리 라이어 게임 채팅 서버 설치 스크립트 (Ubuntu, OCI)
# 사용법: curl -fsSL https://raw.githubusercontent.com/Joinjun001/Joinjun001.github.io/main/liar-game/chat-server/install.sh | sudo bash -s 도메인
# 예:     ... | sudo bash -s injun-liar.duckdns.org
#
# 하는 일
#  1. 80/443 포트를 지금 누가 쓰는지 먼저 확인합니다. 모르는 프로그램이 쓰고 있으면 아무것도 바꾸지 않고 멈춰요.
#  2. 채팅 서버(server.js)를 /opt/liar-chat 에 넣고 systemd 서비스 liar-chat 으로 켭니다. 127.0.0.1:8787 에서만 받아요.
#  3. 인스턴스 방화벽(iptables 또는 ufw)에 80/443 을 엽니다.
#  4. HTTPS 인증서(Let's Encrypt, 무료)를 받아 도메인/chat/ 만 채팅 서버로 넘깁니다.
#     이미 nginx 를 쓰고 있으면 nginx 에 사이트 하나만 추가하고, 아니면 Caddy 를 씁니다.
#     인증서를 받으면 Let's Encrypt 이용 약관에 동의하는 것이 됩니다.
# 지우려면: sudo systemctl disable --now liar-chat 후 아래에서 만든 설정 파일을 지우면 돼요.
set -euo pipefail

DOMAIN="${1:-}"
PORT=8787
SRC="https://raw.githubusercontent.com/Joinjun001/Joinjun001.github.io/main/liar-game/chat-server"
DIR=/opt/liar-chat

say(){ echo; echo "== $*"; }
die(){ echo; echo "!! $*"; exit 1; }

[ "$(id -u)" = 0 ] || die "sudo 를 붙여서 실행해 주세요."
[[ "$DOMAIN" =~ ^[a-z0-9.-]+\.[a-z]{2,}$ ]] || die "도메인을 붙여 주세요. 예: ... | sudo bash -s injun-liar.duckdns.org"

say "1/5 도메인이 이 서버를 가리키는지 확인"
MYIP="$(curl -fsS -4 --max-time 8 https://ifconfig.me || true)"
DNSIP="$(getent ahostsv4 "$DOMAIN" | awk 'NR==1{print $1}' || true)"
echo "이 서버 공인 IP: ${MYIP:-알 수 없음} / $DOMAIN -> ${DNSIP:-찾지 못함}"
if [ -n "$MYIP" ] && [ "$MYIP" != "$DNSIP" ]; then
  die "$DOMAIN 이 이 서버($MYIP)를 가리키지 않아요. DuckDNS 에서 IP 를 $MYIP 로 맞춘 뒤 1~2분 기다렸다 다시 실행해 주세요."
fi

say "2/5 80/443/$PORT 포트 사용 현황"
L="$(ss -ltnpH 2>/dev/null | awk '$4 ~ /:(80|443)$/' || true)"
echo "${L:-80/443 을 쓰는 프로그램 없음}"
if [ -z "$L" ]; then MODE=caddy
elif echo "$L" | grep -q '"caddy"'; then MODE=caddy
elif echo "$L" | grep -q '"nginx"'; then MODE=nginx
else die "80/443 을 nginx 나 Caddy 가 아닌 프로그램이 쓰고 있어요. 위 줄을 그대로 Claude 에게 보내 주세요. 아무것도 바꾸지 않았어요."
fi
P8787="$(ss -ltnpH 2>/dev/null | awk -v p=":$PORT" '$4 ~ p"$"' || true)"
if [ -n "$P8787" ] && ! systemctl is-active --quiet liar-chat; then
  die "$PORT 포트를 다른 프로그램이 쓰고 있어요: $P8787  — Claude 에게 보내 주세요. 아무것도 바꾸지 않았어요."
fi
echo "방식: $MODE"

say "3/5 채팅 서버 설치"
command -v node >/dev/null || { apt-get update -qq; apt-get install -y -qq nodejs; }
echo "node $(node -v)"
id liarchat >/dev/null 2>&1 || useradd --system --no-create-home --shell /usr/sbin/nologin liarchat
mkdir -p "$DIR"
curl -fsSL "$SRC/server.js" -o "$DIR/server.js.new" && mv "$DIR/server.js.new" "$DIR/server.js"
cat > /etc/systemd/system/liar-chat.service <<UNIT
[Unit]
Description=Liar game chat relay
After=network.target

[Service]
User=liarchat
Environment=PORT=$PORT
ExecStart=$(command -v node) $DIR/server.js
Restart=always
RestartSec=3
NoNewPrivileges=true
ProtectSystem=strict
ProtectHome=true
PrivateTmp=true
MemoryMax=128M
StateDirectory=liar-chat

[Install]
WantedBy=multi-user.target
UNIT
systemctl daemon-reload
systemctl enable --now liar-chat >/dev/null
systemctl restart liar-chat
sleep 1
curl -fsS "http://127.0.0.1:$PORT/chat/health" >/dev/null || die "채팅 서버가 켜지지 않았어요. 'sudo journalctl -u liar-chat -n 30' 결과를 Claude 에게 보내 주세요."
echo "채팅 서버 켜짐 (127.0.0.1:$PORT)"

say "4/5 인스턴스 방화벽에 80/443 열기"
if command -v ufw >/dev/null && ufw status | grep -q "Status: active"; then
  ufw allow 80/tcp >/dev/null; ufw allow 443/tcp >/dev/null; echo "ufw 에 80, 443 허용"
else
  for p in 80 443; do
    if iptables -C INPUT -p tcp -m state --state NEW --dport $p -j ACCEPT 2>/dev/null; then echo "$p 이미 열려 있음"; continue; fi
    n="$(iptables -L INPUT --line-numbers -n | awk '$2=="REJECT"{print $1; exit}')"
    if [ -n "$n" ]; then iptables -I INPUT "$n" -p tcp -m state --state NEW --dport $p -j ACCEPT; echo "$p 열었음"
    else echo "$p 막는 규칙 없음"; fi
  done
  if command -v netfilter-persistent >/dev/null; then netfilter-persistent save >/dev/null 2>&1 && echo "재부팅 후에도 유지되게 저장"; fi
fi

say "5/5 HTTPS 연결 ($MODE)"
if [ "$MODE" = nginx ]; then
  if [ -d /etc/nginx/sites-enabled ]; then CONF=/etc/nginx/sites-available/liar-chat; else CONF=/etc/nginx/conf.d/liar-chat.conf; fi
  if [ ! -f "$CONF" ]; then
    cat > "$CONF" <<NGX
server {
  listen 80;
  server_name $DOMAIN;
  location /chat/ {
    proxy_pass http://127.0.0.1:$PORT;
    proxy_http_version 1.1;
    proxy_set_header Connection "";
    proxy_set_header X-Forwarded-For \$remote_addr;
    proxy_buffering off;
    proxy_read_timeout 1h;
  }
  location / { return 404; }
}
NGX
    [ -d /etc/nginx/sites-enabled ] && ln -sf "$CONF" /etc/nginx/sites-enabled/liar-chat
  fi
  nginx -t || die "nginx 설정 검사에 실패했어요. 기존 사이트는 그대로예요. 위 오류를 Claude 에게 보내 주세요."
  systemctl reload nginx
  command -v certbot >/dev/null || apt-get install -y -qq certbot python3-certbot-nginx
  certbot --nginx -d "$DOMAIN" --non-interactive --agree-tos --register-unsafely-without-email --redirect \
    || die "인증서를 받지 못했어요. OCI 콘솔 보안 목록에서 80, 443 이 열려 있는지 확인해 주세요."
else
  if ! command -v caddy >/dev/null; then
    apt-get install -y -qq caddy 2>/dev/null || {
      apt-get install -y -qq debian-keyring debian-archive-keyring apt-transport-https gnupg
      curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor --yes -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
      curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' > /etc/apt/sources.list.d/caddy-stable.list
      apt-get update -qq; apt-get install -y -qq caddy; }
    FRESH=1
  fi
  CF=/etc/caddy/Caddyfile
  BLOCK="$DOMAIN {
	handle /chat/* {
		reverse_proxy 127.0.0.1:$PORT
	}
	respond 404
}"
  if [ "${FRESH:-0}" = 1 ]; then
    [ -f "$CF" ] && cp "$CF" "$CF.orig"
    printf '%s\n' "$BLOCK" > "$CF"
  elif ! grep -q "^$DOMAIN" "$CF" 2>/dev/null; then
    cp "$CF" "$CF.bak.$(date +%s)"; printf '\n%s\n' "$BLOCK" >> "$CF"
  fi
  caddy validate --config "$CF" --adapter caddyfile >/dev/null || die "Caddy 설정 검사에 실패했어요. 위 오류를 Claude 에게 보내 주세요."
  systemctl enable caddy >/dev/null 2>&1 || true
  systemctl reload caddy 2>/dev/null || systemctl restart caddy
fi

say "마지막 확인"
for i in $(seq 1 20); do
  if curl -fsS --max-time 5 "https://$DOMAIN/chat/health" >/dev/null 2>&1; then
    echo; echo "완료! https://$DOMAIN/chat/health 가 열려요. Claude 에게 '완료'라고 보내 주세요."; exit 0
  fi
  sleep 3
done
die "https://$DOMAIN 에 아직 연결이 안 돼요. OCI 콘솔 보안 목록에서 80, 443 이 열려 있는지 확인해 주세요. 열려 있다면 이 화면 끝부분을 Claude 에게 보내 주세요."
