# packmate 部署手册

## 前置条件
- Cloudflare API Token，权限必须包含：**Account → Workers Scripts → Edit**（建议直接用「编辑 Cloudflare Workers」模板创建，作用域选你的账户）
- NVIDIA API Key（`nvapi-...`，只通过 Secret 注入，绝不写进代码/仓库）

## 一键部署（在本目录执行）
```bash
export CF_TOKEN=cfut_xxx        # Cloudflare token（权限修好后）
export NVIDIA_KEY=nvapi-xxx     # NVIDIA key
bash deploy.sh
```
脚本会：验证 token → 建 workers.dev 子域 → 上传 worker.js → 启用路由 → 注入 NVIDIA Secret → 输出聊天接口地址。

## 部署后
1. 把输出的地址填进 `public/assets/js/chat.js` 的 `CHAT_URL`
2. 推送网站仓库上线（GitHub Actions 自动发布 `public/`）
3. 验证：站点打开 → 右下角 🤖 → 状态「✅ 已连接」→ 提问

## 安全规则
- key 只存在于：Cloudflare Secret + 你自己的密码管理器
- 任何 key 泄露（贴进聊天/截图/仓库）后必须立刻轮换
- 轮换：`curl -X PUT api.cf.../accounts/<id>/workers/scripts/packmate/secrets -H "Authorization: Bearer <CF_TOKEN>" -d '{"name":"NVIDIA_API_KEY","text":"<新key>","type":"secret_text"}'`

## 限流 / 防滥用（已内置）
- Origin 白名单：仅 `https://wecccfk.github.io`
- 每 IP 每小时 20 条（超出返回 429 + 友好提示）
- 消息历史 ≤8 轮、单条 ≤600 字、输出 ≤1024 token

---

# mcserver 部署手册（服务器页 / 在线地图 API）

- 地址：`https://mcapi.web-tools.top`（Workers 自定义域名）
- 代码：`worker/mcserver.js`；部署：`worker/deploy-mcserver.sh`
- 接口：
  - `GET /api/status`：运行状态、CPU、内存、硬盘、网络累计流量、在线玩家（Server List Ping）
  - `GET /api/history?hours=1..72`：每分钟采样（cron 写 D1 `mcserver`，保留 3 天）
  - `POST /api/start`：一键启动。只在服务器「已关闭」时才发启动指令；全站 90 秒冷却，每 IP 30 分钟最多 3 次。**不提供关服 / 重启 / 控制台**
  - `GET /api/map`、`/api/map/regions?d=`、`/api/map/live?d=`：转发麦块公开地图 API（对方没开 CORS），瓦片浏览器直连
- 麦块面板密钥只作为 Worker Secret `MKC_KEY` 注入，不进仓库

```bash
export CF_EMAIL=...  CF_GLOBAL_KEY=...  MKC_KEY=mkc_...
bash worker/deploy-mcserver.sh
```

换了面板密钥后重新跑一次部署脚本即可（会覆盖 Secret）。
