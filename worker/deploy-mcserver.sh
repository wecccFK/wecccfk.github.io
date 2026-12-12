#!/usr/bin/env bash
# mcserver 一键部署（服务器状态 / 一键启动 API → mcapi.web-tools.top）
# 需要环境变量：
#   CF_EMAIL + CF_GLOBAL_KEY   Cloudflare 账户邮箱 + Global API Key（要建 D1、绑自定义域名）
#   MKC_KEY                    麦块面板 client-api 密钥（只注入为 Worker Secret，绝不写进仓库）
# 可选：MKC_SERVER（默认 89d1fdf7）
set -euo pipefail
: "${CF_EMAIL:?未设置 CF_EMAIL}"; : "${CF_GLOBAL_KEY:?未设置 CF_GLOBAL_KEY}"; : "${MKC_KEY:?未设置 MKC_KEY}"
cd "$(dirname "$0")"
API=https://api.cloudflare.com/client/v4
ACCT=8fb2838196569e6638943688eb82b6ef
ZONE=f40686ed6e00bb91373b50d79b0f70a3
HOST=mcapi.web-tools.top
NAME=mcserver
H=(-s -H "X-Auth-Email: $CF_EMAIL" -H "X-Auth-Key: $CF_GLOBAL_KEY")
j() { python3 -c "import json,sys;d=json.load(sys.stdin);$1"; }

echo "── 1/5 D1 数据库 ──"
DB=$(curl "${H[@]}" "$API/accounts/$ACCT/d1/database?name=$NAME" | j "r=[x for x in d['result'] if x['name']=='$NAME'];print(r[0]['uuid'] if r else '')")
if [ -z "$DB" ]; then
  DB=$(curl "${H[@]}" -X POST "$API/accounts/$ACCT/d1/database" -H "Content-Type: application/json" -d "{\"name\":\"$NAME\"}" | j "print(d['result']['uuid'])")
fi
echo "   D1: $DB"

echo "── 2/5 上传 Worker（D1 绑定 + Secret） ──"
META=$(python3 - "$DB" "$MKC_KEY" "${MKC_SERVER:-89d1fdf7}" <<'E'
import json,sys
print(json.dumps({"main_module":"mcserver.js","compatibility_date":"2026-01-01",
 "bindings":[{"type":"d1","name":"DB","id":sys.argv[1]},
             {"type":"secret_text","name":"MKC_KEY","text":sys.argv[2]},
             {"type":"plain_text","name":"MKC_SERVER","text":sys.argv[3]}]}))
E
)
curl "${H[@]}" -X PUT "$API/accounts/$ACCT/workers/scripts/$NAME" \
  -F "metadata=$META;type=application/json" \
  -F "mcserver.js=@mcserver.js;type=application/javascript+module" | j "print('   ok' if d['success'] else d['errors'])"

echo "── 3/5 每分钟采样（cron） ──"
curl "${H[@]}" -X PUT "$API/accounts/$ACCT/workers/scripts/$NAME/schedules" -H "Content-Type: application/json" \
  -d '[{"cron":"* * * * *"}]' | j "print('   ok' if d['success'] else d['errors'])"

echo "── 4/5 自定义域名 $HOST ──"
curl "${H[@]}" -X PUT "$API/accounts/$ACCT/workers/domains" -H "Content-Type: application/json" \
  -d "{\"environment\":\"production\",\"hostname\":\"$HOST\",\"service\":\"$NAME\",\"zone_id\":\"$ZONE\"}" | j "print('   ok' if d['success'] else d['errors'])"

echo "── 5/5 验证 ──"
sleep 5
curl -s "https://$HOST/health"; echo
