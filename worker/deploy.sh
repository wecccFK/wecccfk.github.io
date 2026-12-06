#!/usr/bin/env bash
# packmate 一键部署脚本（需要 CF_TOKEN + NVIDIA_KEY 两个环境变量）
set -euo pipefail
: "${CF_TOKEN:?未设置 CF_TOKEN}"
: "${NVIDIA_KEY:?未设置 NVIDIA_KEY}"
API="https://api.cloudflare.com/client/v4"
H="Authorization: Bearer $CF_TOKEN"
PY="python3 -c"

echo "── 1/6 验证 token ──"
if curl -sf "$API/user/tokens/verify" -H "$H" | grep -q '"status":"active"'; then
  echo "   user 级验证通过"
else
  curl -sf "$API/accounts" -H "$H" | grep -q '"id":' || { echo "❌ token 无法访问任何账户"; exit 1; }
  echo "   账户级 token，账户读取通过"
fi

echo "── 2/6 获取账户 ──"
ACCT=$(curl -sf "$API/accounts" -H "$H" | python3 -c "import json,sys;d=json.load(sys.stdin);r=d.get('result') or [];print(r[0]['id'] if r else '')")
[ -n "$ACCT" ] || { echo "❌ token 无账户作用域（需 Account → Workers Scripts → Edit）"; exit 1; }
echo "   账户: $ACCT"

echo "── 3/6 workers.dev 子域 ──"
SUB=$(curl -sf "$API/accounts/$ACCT/workers/subdomain" -H "$H" | python3 -c "import json,sys;print(json.load(sys.stdin).get('result',{}).get('subdomain','') or '')")
if [ -z "$SUB" ]; then
  for CAND in wecccfk wecccfk-mc luminless-mc; do
    R=$(curl -s -X PUT "$API/accounts/$ACCT/workers/subdomain" -H "$H" -H "Content-Type: application/json" -d "{\"subdomain\":\"$CAND\"}")
    echo "$R" | grep -q '"success":true' && { SUB=$CAND; break; }
  done
fi
[ -n "$SUB" ] || { echo "❌ 子域创建失败"; exit 1; }
echo "   子域: $SUB.workers.dev"

echo "── 4/6 上传 Worker ──"
curl -sf -X PUT "$API/accounts/$ACCT/workers/scripts/packmate" -H "$H" \
  -F 'metadata={"main_module":"worker.js","compatibility_date":"2026-01-01"};type=application/json' \
  -F 'file=@worker.js;type=application/javascript+module' | grep -q '"success":true' || { echo "❌ 上传失败（检查 Workers Scripts:Edit 权限）"; exit 1; }

echo "── 5/6 启用路由 + 注入 Secret ──"
curl -sf -X POST "$API/accounts/$ACCT/workers/scripts/packmate/subdomain" -H "$H" -H "Content-Type: application/json" -d '{"enabled":true}' >/dev/null
curl -sf -X PUT "$API/accounts/$ACCT/workers/scripts/packmate/secrets" -H "$H" -H "Content-Type: application/json" \
  -d "{\"name\":\"NVIDIA_API_KEY\",\"text\":\"$NVIDIA_KEY\",\"type\":\"secret_text\"}" | grep -q '"success":true' || { echo "❌ Secret 注入失败"; exit 1; }

echo "── 6/6 冒烟测试 ──"
sleep 5
URL="https://packmate.$SUB.workers.dev"
curl -sf "$URL/health" >/dev/null && echo "   health ✅"
curl -sf "$URL/api/chat" -X POST -H "Origin: https://wecccfk.github.io" -H "Content-Type: application/json" \
  -d '{"messages":[{"role":"user","content":"最新版本是什么？一句话回答"}]}' | head -c 300
echo
echo ""
echo "✅ 部署完成！聊天接口: $URL/api/chat"
echo "下一步: 把 main.js 中 CHAT_URL 的 CHANGEME 替换为 $SUB"
