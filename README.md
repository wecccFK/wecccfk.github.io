# 重生之搞机之王 · 官网（本地部署版）

以机械动力（Create）为核心的 Minecraft 1.21.1 / NeoForge 整合包宣传站。
数据**全部实时读取**自整合包仓库 `benshaokkkkk/MC-CODE`，没有写死的版本号和模组清单。

## 启动

```bash
# 1. 配置 Token（可选；不配也能跑，GitHub API 匿名限流 60 次/小时）
cp .env.example .env      # 填入 GITHUB_TOKEN=ghp_xxx

# 2. 启动
node server.mjs           # 默认 http://127.0.0.1:8787/
PORT=9000 node server.mjs # 换端口
```

需要 Node 18+（用到内置 `fetch`），无第三方依赖。

## 结构

```
server.mjs              静态托管 + GitHub/Modrinth 数据代理（内存 + 磁盘缓存、过期兜底）
public/
  index.html            首页：Hero、统计、特性、安装、版本、画廊、贡献者、FAQ
  mods.html             模组图鉴：搜索 / 分类 / 排序 / 网格列表 / 分支对比 / 详情抽屉
  changelog.html        更新日志：完整 Release Markdown、渠道筛选、SHA1
  download.html         下载：正式版 / 测试版、文件信息、SHA1 校验、安装步骤
  assets/css/style.css  设计令牌 + 组件样式（深浅双主题）
  assets/js/data.js     数据层：代理优先、直连兜底、分类与名称清洗、格式化、Markdown
  assets/js/core.js     主题 / 导航 / 抽屉 / 全局搜索 / 提示 / 复制 / 滚动动效
  assets/js/home.js mods.js changelog.js download.js chat.js
```

## 数据来源

| 内容 | 来源 |
|---|---|
| 模组清单（名称 / 版本 / 体积 / SHA1 / 来源） | `source/mods.manifest.json`（可切换分支） |
| 整合包版本、MC / NeoForge 版本 | `source/pack.json` |
| 版本列表、更新说明、下载直链、SHA1 | GitHub Releases API |
| 贡献者 | GitHub Contributors API |
| 模组项目信息（简介 / 下载量 / 图标） | Modrinth API |

代理接口：`/api/manifest?branch=`、`/api/pack?branch=`、`/api/releases`、`/api/branches`、
`/api/contributors`、`/api/repo`、`/api/modrinth/<id>`、`/api/health`。
缓存 TTL：Releases 2 分钟、清单 5 分钟、贡献者 30 分钟、Modrinth 项目 24 小时；
上游挂掉时自动返回过期缓存并在页面上标记「缓存数据」。

## 安全

- Token 只在服务端进程里使用，浏览器拿不到；不要把 `.env` 提交到仓库（已在 `.gitignore`）。
- 前端在代理不可用时（纯静态托管）会直连 GitHub 公开接口，功能不受影响。

## 纯静态部署

把 `public/` 整个目录丢到任意静态托管（GitHub Pages / Cloudflare Pages）即可，
数据层会自动切换为直连 GitHub 公开接口。
