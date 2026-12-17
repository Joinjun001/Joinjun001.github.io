#!/usr/bin/env bash
# 이미 install.sh 로 설치한 채팅 서버를 새 버전으로 바꿉니다. nginx·인증서·방화벽은 건드리지 않아요.
# 사용법: curl -fsSL https://raw.githubusercontent.com/Joinjun001/Joinjun001.github.io/main/liar-game/chat-server/update.sh | sudo bash
# 하는 일: server.js 를 받아 바꾸고, 짧은 초대 코드를 저장할 폴더(/var/lib/liar-chat)를 쓰게 설정한 뒤 다시 켜요.
set -euo pipefail
SRC="https://raw.githubusercontent.com/Joinjun001/Joinjun001.github.io/main/liar-game/chat-server"
DIR=/opt/liar-chat
[ "$(id -u)" = 0 ] || { echo "!! sudo 를 붙여서 실행해 주세요."; exit 1; }
[ -f /etc/systemd/system/liar-chat.service ] || { echo "!! 아직 설치가 안 돼 있어요. install.sh 를 먼저 실행해 주세요."; exit 1; }
rm -f "$DIR/server.js.new"
NEW="$DIR/server.new.js"
curl -fsSL "$SRC/server.js" -o "$NEW"
node --check "$NEW" || { rm -f "$NEW"; echo "!! 받은 파일에 문제가 있어서 아무것도 바꾸지 않았어요."; exit 1; }
[ -f "$DIR/server.js" ] && cp "$DIR/server.js" "$DIR/server.js.old"
mv "$NEW" "$DIR/server.js"
mkdir -p /etc/systemd/system/liar-chat.service.d
printf '[Service]\nStateDirectory=liar-chat\n' > /etc/systemd/system/liar-chat.service.d/state.conf
systemctl daemon-reload
systemctl restart liar-chat
for i in 1 2 3 4 5; do sleep 1; curl -fsS http://127.0.0.1:8787/chat/health >/dev/null 2>&1 && break; done
if curl -fsS http://127.0.0.1:8787/chat/health >/dev/null 2>&1; then
  echo "완료! 채팅 서버를 새 버전으로 바꿨어요. 이제 짧은 초대 코드가 나와요."
else
  echo "!! 새 버전이 켜지지 않아서 이전 버전으로 되돌릴게요."
  [ -f "$DIR/server.js.old" ] && cp "$DIR/server.js.old" "$DIR/server.js" && systemctl restart liar-chat
  echo "!! 'sudo journalctl -u liar-chat -n 30' 결과를 Claude 에게 보내 주세요."
  exit 1
fi
