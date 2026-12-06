# 小红书创作工具箱 XHS Tool v0.1.0

<p align="center">
  <strong>选题与素材 · RAG 辅助写作 · 图文卡片 · 发布准备 · 内容复盘</strong>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Platform-Chrome%20Extension-4285F4?style=flat-square" alt="Platform: Chrome Extension">
  <img src="https://img.shields.io/badge/Version-v0.1.0-00897B?style=flat-square" alt="Version: v0.1.0">
  <img src="https://img.shields.io/badge/Frontend-React%20%2B%20TypeScript-3178C6?style=flat-square" alt="Frontend: React + TypeScript">
  <img src="https://img.shields.io/badge/Backend-FastAPI%20%2B%20Python-009688?style=flat-square" alt="Backend: FastAPI + Python">
  <img src="https://img.shields.io/badge/Database-PostgreSQL%2016-4169E1?style=flat-square" alt="Database: PostgreSQL 16">
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-Apache--2.0-78A22F?style=flat-square" alt="License: Apache-2.0"></a>
</p>

---

**快速导航：** [项目简介](#项目简介) · [界面预览](#界面预览) · [已实现](#已实现) · [本地启动](#本地启动) · [使用流程](#使用流程) · [数据与恢复](#数据与恢复) · [验证](#验证) · [许可证](#许可证)

## 项目简介

XHS Tool 是面向个人小红书内容创作的 Chrome 扩展，将「网页采集 → 素材整理 → AI 辅助写作 → 草稿保存 → 发布准备与记录」串成一条创作流程，帮助你从收集灵感到完成图文内容。

项目采用 React + TypeScript 构建扩展界面，FastAPI + Python 提供后端服务。素材与草稿正文在浏览器端加密后保存到 PostgreSQL，图片可存放于 Cloudflare R2 或后端本地磁盘。AI 写作调用你配置的 Anthropic 兼容接口。可选接入独立的 RAGFlow，启用后所选素材的明文副本会进入知识库，用于带来源的写作建议。

## 界面预览

截图来自当前扩展界面，素材、AI 响应和发布结果均为演示数据。点击截图可查看原图。

### 图文卡片

滑动查看模板和配色，点选封面配图，再生成标题卡片和正文卡片。每页可单独下载 1080 × 1440 PNG。

<table>
  <thead>
    <tr>
      <th align="center">卡片模板</th>
      <th align="center">卡片配色</th>
      <th align="center">封面选图</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td align="center" valign="top"><a href="docs/previews/card-studio.png"><img src="docs/previews/card-studio.png" alt="卡片模板缩略图和左右切换按钮" width="223"></a></td>
      <td align="center" valign="top"><a href="docs/previews/card-studio-palette.png"><img src="docs/previews/card-studio-palette.png" alt="卡片配色缩略图和左右切换按钮" width="223"></a></td>
      <td align="center" valign="top"><a href="docs/previews/card-studio-cover-picker.png"><img src="docs/previews/card-studio-cover-picker.png" alt="封面配图缩略图、无配图选项和生成预览按钮" width="223"></a></td>
    </tr>
  </tbody>
</table>

<table>
  <thead>
    <tr>
      <th align="center">标题卡片</th>
      <th align="center">正文卡片</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td align="center" valign="top"><a href="docs/previews/card-studio-cover.png"><img src="docs/previews/card-studio-cover.png" alt="标题卡片的配图、标题及下载按钮" width="348"></a></td>
      <td align="center" valign="top"><a href="docs/previews/card-studio-body.png"><img src="docs/previews/card-studio-body.png" alt="正文卡片的分段排版和下载按钮" width="348"></a></td>
    </tr>
  </tbody>
</table>

### 发布流程

保存草稿后进入发布准备，可一键填入创作中心，也可复制文案或导出 ZIP。你在创作中心确认发布后，扩展核对回执并登记链接和时间。信息不足时可手动补录。

<table>
  <thead>
    <tr>
      <th align="center">一键填入创作中心</th>
      <th align="center">发布后自动登记</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td align="center" valign="top"><a href="docs/previews/publish-prepare.png"><img src="docs/previews/publish-prepare.png" alt="草稿预览中的一键填入创作中心与 ZIP 导出按钮" width="348"></a></td>
      <td align="center" valign="top"><a href="docs/previews/publish-recorded.png"><img src="docs/previews/publish-recorded.png" alt="发布已自动登记提示，以及生成的发布记录和笔记链接" width="348"></a></td>
    </tr>
  </tbody>
</table>

### 草稿与素材采集

<table>
  <thead>
    <tr>
      <th align="center">草稿标题与正文</th>
      <th align="center">三个采集入口</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td align="center" valign="top"><a href="docs/previews/editor.png"><img src="docs/previews/editor.png" alt="草稿编辑器的标题和正文输入区" width="348"></a></td>
      <td align="center" valign="top"><a href="docs/previews/collection.png"><img src="docs/previews/collection.png" alt="抓取当前页面内容、采集选中文字和手动粘贴三个入口" width="348"></a></td>
    </tr>
  </tbody>
</table>

### RAG 引用写作

检索素材并核对来源片段，生成带引用编号的写作建议，再决定是否采用。

<table>
  <thead>
    <tr>
      <th align="center">检索到的素材片段</th>
      <th align="center">带引用编号的正文建议</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td align="center" valign="top"><a href="docs/previews/rag-sources.png"><img src="docs/previews/rag-sources.png" alt="检索到的素材片段及其来源编号" width="348"></a></td>
      <td align="center" valign="top"><a href="docs/previews/rag-cited-suggestion.png"><img src="docs/previews/rag-cited-suggestion.png" alt="带引用编号的正文建议和采用按钮" width="348"></a></td>
    </tr>
  </tbody>
</table>

## 已实现

- 采集完整网页正文或手动粘贴；保存来源、标签、摘要，按内容去重。
- 文字/图片素材库，分页、标签筛选、客户端解密全文搜索、多素材生成提纲与一键生成小红书文案。
- 草稿读取与更新、自动保存、加密本机恢复、版本冲突保护；AI 结果先展示建议，再由用户采用或撤销。
- 草稿兼作选题，支持计划日期、主题标签、单篇简报及加密个人风格档案。
- 可选 RAGFlow 索引、检索片段与引用快照；支持补建索引、撤销及失败清理重试。
- R2 或本地磁盘存储、私有图片预览、上传校验、配图选择与排序。
- 八套图文模板、十种配色，支持演示图选样、分页配图和 PNG／ZIP 导出。
- 发布排期列表、版本核对、加密发布快照；手动或 CSV 录入指标，按主题和模板复盘并转为新选题。
- 连接/账号检测，密码加密备份 v2 与旧 v1 读取、事务合并恢复及引用修复重试。

一期功能、知识库配置与指标导入说明见 [创作工作台使用指南](docs/creator-workbench.md)。RAGFlow 需要单独部署和配置；未配置时仍可使用原有创作功能。

自动发布、Cookie 托管与自动采集指标尚未提供，相关接口明确返回 501。

## 本地启动

需要 Node.js/npm、Python 3.9+ 和 PostgreSQL 16。AI 功能需要 Anthropic 兼容接口，图片存储配置见下文。

### 1. 获取项目并安装依赖

以下命令从项目根目录执行：

```sh
git clone https://github.com/yang0228/xhs_tool.git
cd xhs_tool
npm ci
python3 -m venv backend/.venv
backend/.venv/bin/pip install -e './backend[dev]'
cp .env.example .env
```

### 2. 配置服务并启动数据库

编辑根目录 `.env`：设置 `DATABASE_URL`，将 `SECRET_KEY` 替换为自己的随机字符串，按需填写 AI 和 R2 配置。后端从固定的项目根目录读取 `.env`，也可以用环境变量覆盖。

使用已有 PostgreSQL 时，创建 `xhs_tool` 数据库并配置相应连接账户；如需 Docker 提供数据库：

```sh
docker compose up -d postgres
```

### 3. 迁移数据库并启动后端

**已有数据库先备份，再迁移。** 新建的空数据库可跳过备份命令；新旧数据库都需要执行迁移。

如需备份已有数据库，在项目根目录执行：

```sh
# 使用与你的 DATABASE_URL 对应的连接参数；备份文件需妥善保存
pg_dump -h localhost -U xhs -d xhs_tool -Fc -f /tmp/xhs-tool-before-upgrade.dump
```

随后在项目根目录启动后端，保持该终端运行：

```sh
cd backend
.venv/bin/alembic upgrade head
.venv/bin/uvicorn app.main:app --reload --port 8000
```

### 4. 构建并加载 Chrome 扩展

另开终端，在项目根目录执行：

```sh
npm run build:extension
```

在 Chrome 的 `chrome://extensions` 开启开发者模式，选择“加载已解压的扩展程序”，打开 `extension/dist`。点击扩展图标打开侧边栏；右上角也可打开独立标签页。

### 5. 配置账号与连接

打开扩展右上角的设置，填写后端地址 `http://localhost:8000/api`：

- **首次使用空数据库：** 保持 API Key 为空，点击「初始化新账号」，创建个人账号并保存返回的 API Key。
- **连接已有实例：** 填写原账号的 API Key，点击「测试连接与身份」，成功后点击「保存设置」。

已初始化的个人实例不允许重复匿名注册。API Key 只在初始化时返回一次，请另行妥善保存；初始化新账号不能找回旧数据。

## 使用流程

| 步骤 | 入口 | 操作 |
| --- | --- | --- |
| 1. 收集灵感 | 采集 | 抓取当前网页、采集选中文字或手动粘贴，保存来源和标签。 |
| 2. 整理素材 | 素材库 | 搜索和筛选素材，从「更多」选择原文创作或生成 AI 提纲。 |
| 3. 完成草稿 | 创作 | 保存选题与简报，选用个人风格；按需检索素材、采用 AI 建议，生成并核对图文卡片。 |
| 4. 准备与记录发布 | 发布 | 查看排期、一键填入创作中心或导出 ZIP。在创作中心确认发布后登记链接和时间，再补录指标和复盘。 |

AI 功能需要先配置 AI 服务。发布步骤由你在小红书创作中心完成，扩展负责准备内容和记录结果。

## 数据与恢复

- PostgreSQL 保存加密素材、草稿、创作档案和发布快照，以及图片位置、日期、标签和发布链接等元数据。
- 浏览器 `chrome.storage.local` 保存加密主密钥、连接设置和加密恢复草稿。恢复草稿按后端地址及 API Key 隔离。
- 新草稿使用加密格式 v2，标题与正文独立 IV；旧数据保持原样。旧版若已丢失正文 IV，迁移无法补回，界面明确提示恢复失败。
- 设置页可导出密码加密 JSON（PBKDF2 + AES-GCM），包含数据库记录、浏览器加密密钥和本机恢复草稿。图片文件和 API Key 需分别备份。密码至少 10 个字符。
- 恢复需要相同后端地址和原账号 API Key。会校验记录归属及关联，并保留已有服务器记录及本机编辑。浏览器已有不同主密钥时拒绝覆盖；请在新的浏览器配置中恢复。
- AI 操作会将当前所需明文发送到配置的 AI 服务，常规数据库持久化使用密文。
- 开启 RAG 同步后，素材明文副本保存在配置的 RAGFlow 中；关闭同步不会自动删除已有副本。撤销索引会立即排除检索，远端清理失败需重试。应用加密备份不包含 RAGFlow 数据和服务密钥，新实例需要重建索引。
- 发布快照保留发布时文字、引用和卡片参数，草稿后续修改或删除不改变历史内容；被发布记录引用的图片不能直接删除。

### 图片存储

- **本地磁盘**是默认选项。图片存到项目的 `.local/images`，也可以用 `IMAGE_LOCAL_DIR` 指定后端机器上的私有绝对路径。容器部署时应把该目录挂载到持久卷。图片按账号权限从后端读取，文件以原始图片格式存放。
- **R2** 可在项目根目录 `.env` 设置 `IMAGE_STORAGE_BACKEND=r2` 后启用。配置 `R2_ACCESS_KEY`、`R2_SECRET_KEY`、`R2_ENDPOINT` 和 `R2_BUCKET`，然后重启后端。`R2_PUBLIC_URL` 可留空，预览使用签名 URL。桶的 CORS 需允许扩展发起 GET、PUT 请求及发送 Content-Type 头。

两种方式均支持 JPEG、PNG、WebP、GIF，单张最大 20 MiB。切换设置只影响新上传，已有图片继续从原来的位置读取，草稿可以混用两种图片。保留旧 R2 桶配置以及本地图片目录。使用加密 JSON 恢复本地图片记录前，先把图片目录备份恢复到后端配置的位置。

## 验证

```sh
npm test --workspace=extension
npm run build:extension
cd backend
DEBUG=false .venv/bin/python -m unittest discover -s tests -v
```

后端集成测试默认连接本机 `postgres` 维护数据库，在每个用例独立的随机 schema 中操作并清理，拒绝使用应用数据库 `xhs_tool`。可通过 `TEST_DATABASE_URL` 指定专用测试数据库。

浏览器测试用临时 Chrome 配置加载真正构建的扩展，拦截测试 API 和文章页面，不操作真实账号、AI 或 R2：

```sh
cd extension
npx playwright install chromium
npm run test:e2e
```

测试覆盖采集到素材库、草稿创建/重开/更新、AI 建议采用、发布记录、设置验证，以及加密/账户切换/网络失败/冲突和恢复场景。真实第三方服务与平台页面需使用自己的配置另行验证。

## 许可证

Copyright 2026 JasonH (yang0228).

本项目的自有代码采用 [Apache License 2.0](LICENSE) 许可，版权声明见 [NOTICE](NOTICE)。
允许商业使用、修改和分发，具体条件以许可证全文为准。
第三方依赖和组件仍遵循各自的许可证；本项目的许可不替代其原有版权和许可声明。
