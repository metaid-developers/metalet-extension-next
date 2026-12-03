# Chrome Web Store 发布材料（Metalet 3.5.1）

> 扩展 ID：`lbjapbcmmceacocpimbpbidpgmlmoaao`（manifest 已内置 key）。
> 上传包：`metalet-3.5.1.zip`（由 `yarn bm && yarn pack:cws` 从 `dist/` 打包，manifest 位于 zip 根）。

## 1. 商店基本信息

| 项 | 内容 |
|---|---|
| Name | Metalet |
| Summary（≤132 字符） | MetaID wallet for MVC & BTC — manage SPACE, Bitcoin, DOGE, MRC20/BRC20 tokens, inscriptions, Pins and NFTs |
| Category | Wallet（备选：Productivity → Tools） |
| Language | English (en) |
| Regions | All regions |

## 2. Detailed Description（商店详情页）

```
Metalet is the official browser extension wallet for the MetaID ecosystem, built on MVC
(MicrovisionChain / SPACE) with full Bitcoin and Dogecoin support.

KEY FEATURES
• MetaID identity — create and manage your MetaID (on-chain decentralized identity) on MVC
• Multi-chain assets — MVC (SPACE), Bitcoin (native SegWit & Taproot), Dogecoin
• Token support — MRC20, BRC20, Runes, MVC FT tokens, with inscriptions carried safely
• Inscriptions & Pins — create MetaID Pins, inscribe text/images, transfer NFTs
• dApp integration — connect to MetaID dApps with explicit permission prompts; every
  signing and payment request requires your confirmation in a dedicated popup
• Security-first — encrypted key storage, screen-lock, granular per-site connection
  management, and optional micro-payment authorization with daily limits

SECURITY NOTES
• Your seed phrase is encrypted locally and never leaves your device
• dApps can never access your keys; they can only request signatures you approve
• Small "auto-payment" (fee-only, receiver-locked to your own wallet) is disabled by
  default and can be enabled per-site with an explicit authorization
• You can review and revoke any site's connection at any time in Settings

Metalet supports testnet for development. Use the built-in network switcher in Settings.
```

## 3. Single Purpose（单一用途声明）

```
Metalet is a multi-chain crypto wallet for the MetaID ecosystem: it manages the user's
keys and on-chain assets (MVC/BTC/DOGE, tokens, inscriptions, NFTs) and enables MetaID
dApps to request address access, signatures and payments through user-confirmed prompts.
```

## 4. 权限说明（Permission Justifications）

| 权限 | 用途 |
|---|---|
| `storage` | 存储加密后的钱包数据（助记词密文、账户配置）、站点连接授权、用户设置。**不存明文密码**（临时密码仅存内存级 session storage） |
| `tabs` / `activeTab` | 将授权弹窗的用户决定回传给发起请求的 dApp 标签页（tabs.sendMessage），并读取当前标签页 favicon 用于授权界面展示站点身份 |
| `content_scripts: <all_urls>` | 在所有网页注入 `window.metaidwallet` dApp SDK（与 MetaMask 注入 provider 同模式），使 MetaID 生态 dApp 无需额外安装即可请求签名/支付；所有敏感操作均需用户在弹窗中确认 |
| `web_accessible_resources: content.js` | 注入页面的 dApp SDK 脚本本体 |
| `externally_connectable` | 允许 Metalet 官方站点（metalet.space）与 MVCswap 直接与扩展通信 |

审核备注（如被问询）：本扩展**不含远程代码**（no remote code），所有脚本均随包分发；不收集任何用户数据，无 analytics 上报（Sentry 崩溃上报仅在打包配置启用时用于错误诊断，可提供配置说明）。

## 5. Privacy Policy（隐私政策草稿，需托管到可公开访问的 URL，如 metalet.space/privacy）

```
Metalet Privacy Policy

Last updated: 2026-11-13

Metalet ("the Extension") is a self-custody crypto wallet. We designed it so that your
data stays with you.

1. Data we do NOT collect
   We do not collect, transmit, sell, or share: your seed phrase, private keys,
   passwords/PINs, wallet addresses, balances, transaction history, or browsing history.

2. Data stored locally
   All wallet data is stored locally in your browser (chrome.storage), encrypted with
   your password. A temporary copy of your password is kept only in memory-level session
   storage that is cleared when you lock the wallet or close the browser.

3. Network requests
   The Extension contacts public blockchain indexers and price services (operated by the
   Metalet/MetaID team and public mempool APIs) solely to query chain data (balances,
   UTXOs, fee rates) and to broadcast transactions you explicitly approve. Requests
   contain only the data necessary for these operations (e.g., your public address).

4. Third-party dApps
   dApps you connect to may receive the wallet address and public key you approve, and
   the results of signature/payment requests you confirm. You can revoke any connection
   at any time in Extension Settings.

5. Crash diagnostics
   Error reports (Sentry) may be enabled to diagnose crashes. They contain no wallet
   data or seed material.

6. Contact
   For privacy questions, contact: <your-email or metalet.space contact page>
```

## 6. 审核自查清单

- [x] manifest 内置 key → ID 与老版一致（老用户自动升级）
- [x] 版本 3.5.1 > 3.5.0（且未新增任何权限）
- [x] 构建并通过全量测试与类型检查，打包 `metalet-3.5.1.zip`（manifest 位于 zip 根）
- [ ] 上传 `metalet-3.5.1.zip` 并提交审核（支持开发者后台网页上传或下文第 8 节 API v2 命令行上传）

## 7. v3.5.1 更新日志（Release Notes / 公告用）

### 中文
- 新增完整 MVC 链 MRC721 NFT 支持：支持合集/藏品列表与详情查看、多 CDN 图片回退、`All / MVC / BTC` 链筛选、统一 BTC/MVC 链角标以及 MVC MRC721 链上转移（支持 `1 sat` UTXO 与 MVC v10 交易）。
- 加固 MRC721 Web 市场（metaid.market）签名体验：超大合约载荷改由 `chrome.storage.session` 安全传递，授权弹窗支持原始 `txHex` / `scriptHex` 合约交易明细与 SigHash 预览。
- 简化首页资产操作栏：隐藏 `Swap` 与 `Bridge`，居中显示 `Send` 与 `Receive`。
- 优化 BTC 转账体验：新增精确 Max 最大额转出、保护非 BTC 资产 UTXO（铭文/符文/小额载体）并修复 BIP141 手续费估算与活动记录网络参数。

### English
- Full MVC-chain MRC721 NFT support: collection/item browsing, detail view, multi-CDN cover fallback, `All / MVC / BTC` chain filters, BTC/MVC chain badges, and MVC v10 on-chain transfer (including 1-sat UTXOs).
- Hardened MRC721 web marketplace signing: `chrome.storage.session` handoff for large contract payloads and decoded raw `txHex` / `scriptHex` contract previews in authorize popups.
- Simplified wallet balance header: removed `Swap` and `Bridge`, centered `Send` and `Receive`.
- Improved BTC transfers: exact Max transfer calculation, protected UTXO filtering, BIP141 fee estimation fixes, and BTC activity network parameter fixes.

## 8. Chrome Web Store API v2 命令行自动上传

> 注意：Chrome Web Store API v1.1 已于 2026-10-15 停止支持，仓库内置脚本 `scripts/publish-cws.mjs` 直接对接 **Chrome Web Store API v2**，支持 **Service Account（推荐）** 和 **OAuth 2.0 Refresh Token** 两种鉴权方式。
> 前提：扩展首次创建条目及填写 Store listing / Privacy 必须在 Developer Dashboard 完成，之后即可使用 API 上传与提交后续版本。

### 8.1 配置本地凭据（不会被提交到 git）

```bash
cp .env.cws.example .env.cws.local
```

在 `.env.cws.local` 填入：
1. `CWS_PUBLISHER_ID`：在 [Chrome Web Store Developer Dashboard](https://chrome.google.com/webstore/devconsole) → **Publisher → Settings** 中复制 Publisher ID。
2. 鉴权二选一：
   - **推荐（Service Account）**：在 Google Cloud Console 启用 **Chrome Web Store API** → 创建服务账号并下载 JSON 密钥 → 在 Developer Dashboard **Account → API access** 添加该服务账号邮箱 → 在 `.env.cws.local` 中设置 `CWS_SERVICE_ACCOUNT_KEY_PATH=/绝对路径/xxx.json`。
   - **OAuth 2.0**：填写 `CWS_CLIENT_ID`、`CWS_CLIENT_SECRET`、`CWS_REFRESH_TOKEN`（scope：`https://www.googleapis.com/auth/chromewebstore`）。

### 8.2 常用命令

```bash
# 1. 构建并打商店上传包（生成 metalet-3.5.1.zip）
yarn bm && yarn pack:cws

# 2. 校验本地配置与 zip 包（不发网络请求）
node scripts/publish-cws.mjs --dry-run

# 3. 查询当前商店与审核状态
yarn cws:status

# 4. 仅上传草稿包（暂不提审）
yarn cws:upload

# 5. 上传并提交审核（审核通过后自动发布；加 --staged 可改为过审后手动点发布）
yarn cws:publish
```
