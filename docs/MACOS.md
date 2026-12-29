# macOS 安装与开发

1.1.0 的目标系统为 macOS 13 及以上。实机录音、朗读、安装和升级仍需验收。

## 安装与使用

1. 在「关于本机」查看芯片。Apple 芯片选 aarch64，Intel 选 x64。发布后从 Releases 下载对应 DMG 和同名 .sha256，在下载目录运行 `shasum -a 256 -c PinType-1.1.0-aarch64.dmg.sha256`，Intel 用户替换文件名。
2. 核对通过后打开磁盘映像，将应用拖到「应用程序」，推出映像后启动。PR 和手动演练的测试包未使用 Developer ID 签名，若系统阻止打开，请等待已公证的版本或自行从源码构建。
3. 在「系统设置 → 辅助功能 → 朗读内容」下载普通话系统声音，重启拼练。若 WebView 没有提供本地中文声音，可使用自备录音。不会选择标为在线的语音。没有本机普通话时，可在「听音与跟读」手动选择本机台湾国语，仅本次运行有效，读音可能与判分标准不同。
4. 首次跟读时允许麦克风访问。若曾拒绝，在「系统设置 → 隐私与安全性 → 麦克风」授权后重启。练习时切换到英文输入源。技能键为 Shift + 空格，也可点击技能。
5. 换机前在原电脑创建备份并另存 .pintype。目标电脑先备份现有数据，再导入文件、预览并确认恢复。核对词库、学习记录、文章进度和录音。

迁移录音时建议使用 WAV 或 MP3。录音管理会按本机的播放能力列出可导入的格式，并在保存前进行解码检查。即使当前系统无法解码 OGG，跨平台恢复也会保留原文件。听音页分别统计已有录音和本机支持的录音。「只用本地录音」会排除本机不支持的格式，录音管理仍可查看、替换或移除个人录音。普通练习会尝试使用本机语音，试听已有录音和「只用本地录音」模式会提示解码失败。

## 本地开发

安装 Xcode Command Line Tools、Node.js 22.14+ 和 Rust stable。在仓库根目录运行以下命令，开发模式可用 `npm run tauri -- dev`。

```sh
npm ci
npm test
npm run build
cargo test --locked --manifest-path src-tauri/Cargo.toml --lib
rustup target add aarch64-apple-darwin x86_64-apple-darwin
bash scripts/package-macos.sh v1.1.0
```

脚本在临时目录完成两个 DMG 的构建后验证和校验值检查，全部通过后才更新 release/。更新失败时会尝试恢复上一套文件。标签构建只创建 GitHub 草稿。CI 使用合成数据在 Windows 和 macOS 间双向恢复备份，并交叉检查 Intel 编译。发布前需在两种硬件上复核干净安装、升级、离线朗读、录音授权与拒绝、回放、五种游戏、中文路径、取消选取、重名保护、备份迁移及 CSV 和 JSON 导出。分发前用全新用户环境复核 Gatekeeper 首次启动。

## 自动构建和正式发布

Windows 和 macOS 并行测试，各自生成合成备份，随后分别恢复对方的文件。macOS 还用 Playwright WebKit 验证前端。PR 实际打包两种 DMG。手动演练时从 GitHub Actions 的 Desktop checks 选择 Run workflow，勾选 installer，生成三个测试包。演练无需 Apple 凭据。

正式版本标签须与 package.json 一致。发布前在 GitHub Actions Secrets 中配置以下各项，仅对受信任的发布标签启用签名。不要提交证书或密码。

| Secret | 用途 |
| --- | --- |
| `APPLE_CERTIFICATE` | Base64 编码的 Developer ID Application 证书及私钥（.p12） |
| `APPLE_CERTIFICATE_PASSWORD` | 证书导出密码 |
| `APPLE_SIGNING_IDENTITY` | Developer ID Application 完整签名身份 |
| `APPLE_ID` | Apple 开发者账号 |
| `APPLE_PASSWORD` | Apple 专用密码 |
| `APPLE_TEAM_ID` | 开发者团队 ID |

标签构建由 Tauri 签名和公证应用，再验证签名、公证票据和 Gatekeeper 结果。脚本另行提交 DMG 公证、附加并验证票据，最后计算 SHA-256。任一步失败均不创建发布草稿。

图标源文件为 `src-tauri/icons/pintype.svg`。运行 `npm run tauri -- icon src-tauri/icons/pintype.svg -o dist/generated-icons` 后将 icon.ico、icon.icns 和 32x32.png 复制回 src-tauri/icons/。
