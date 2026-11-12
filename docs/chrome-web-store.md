# Chrome Web Store 发布材料（Metalet 3.5.0）

> 新开发者账号重新发布，复用扩展 ID `lbjapbcmmceacocpimbpbidpgmlmoaao`（manifest 已内置 key）。
> 上传包：`metalet-3.5.0.zip`（由 `dist/` 打包，manifest 位于 zip 根）。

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
- [x] 版本 3.5.0 ≥ 老版任意已发布版本
- [ ] 新开发者账号注册（$5 注册费）+ 邮箱验证
- [ ] 上传 metalet-3.5.0.zip
- [ ] 填写商店信息（上文 1/2/3/4）+ 隐私政策 URL（第 5 节需先托管）
- [ ] 截图（1280×800 或 640×400，建议 3-5 张：主界面/资产页/转账页/授权弹窗/设置页）
- [ ] 小图标 128×128（repo 已有 logo128.png）
- [ ] 提交审核（钱包类目审核通常较久，做好 1-2 周预期；被拒则按反馈修改后重提）

## 7. 老用户升级说明（发布后公告用）

- 老版本用户将自动收到 3.5.0 更新，钱包数据（加密助记词、连接授权、设置）全部保留，无需任何操作
- 安全增强：临时密码不再写盘（锁定/重启浏览器后需重新解锁）；dApp 小额自动支付（仅手续费、收款地址锁定为本人）改为默认关闭，如需使用请到 设置 → Small Payment Auto Approve 开启或重新授权
- 建议：升级后检查一遍"已连接站点"列表，移除不再使用的站点
