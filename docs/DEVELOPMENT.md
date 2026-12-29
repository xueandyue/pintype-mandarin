# Windows 开发与验证

macOS 13+ 的工具链、打包与验收见 [macOS 开发指南](MACOS.md)。

[项目结构](ARCHITECTURE.md) · [参与贡献](../CONTRIBUTING.md) · [发布流程](RELEASING.md)

## 环境

- Windows 10/11 x64，Microsoft Edge WebView2 Runtime。
- Microsoft C++ Build Tools，选择「使用 C++ 的桌面开发」并安装 Windows SDK。参照 [Tauri 的 Windows 环境说明](https://v2.tauri.app/start/prerequisites/#windows)。
- Rust stable，目标为 `x86_64-pc-windows-msvc`，通过 rustup 安装。
- Node.js 22.14.0 与 npm 是本版验证基线。测试使用 `node:sqlite`，词库重建使用 Node 的 TypeScript 类型剥离功能。
- 界面检查另需 Python 3.12、Google Chrome、Python Playwright。

## 从干净目录启动

在项目根目录打开 PowerShell。第一次下载 npm 包、Rust crate 和打包工具时需要网络。锁文件应随代码一起提交。

```powershell
npm ci
npm run tauri dev
```

只查看前端可运行 `npm run dev`。浏览器预览使用独立的 localStorage，桌面版使用 SQLite。开发版与安装版应用标识相同。需要测试迁移或恢复时，先另存备份并使用隔离的 Windows 用户环境。

## 验证

```powershell
npm test
npm run build
cargo test --locked --manifest-path src-tauri/Cargo.toml --lib
py -3.12 -m pip install playwright==1.65.3
py -3.12 -X utf8 scripts/check-ui.py
```

前端测试覆盖输入、听音、成长、词库、成绩、游戏、存档和读音。Rust 测试使用临时数据库。界面脚本在隔离的 Chrome 环境加载 `dist`，模拟语音回调。它不验证设备音色、麦克风或已安装程序的升级体验。

需要更新文档截图时，先构建前端，再执行 `py -3.12 -X utf8 scripts/screenshots.py`。该脚本只使用示例文章，会覆盖 `docs/screenshots/` 中的六张图片。提交前检查页面内容。

## 可选的分级题库重建

普通开发使用仓库自带 JSON。只读复验时，先在临时目录取得两份指定版本数据。

```powershell
$bank = New-Item -ItemType Directory -Path (Join-Path $env:TEMP ("pintype-" + [guid]::NewGuid()))
Push-Location $bank.FullName
try {
    npm pack --ignore-scripts @pinyin-pro/data@1.3.1 hanzi@4.1.2
    tar -xzf pinyin-pro-data-1.3.1.tgz package/json/modern.json
    tar -xzf hanzi-4.1.2.tgz package/lib/data/tongyong-guifan-2013.txt
} finally {
    Pop-Location
}
$words = Join-Path $bank.FullName 'package/json/modern.json'
$chars = Join-Path $bank.FullName 'package/lib/data/tongyong-guifan-2013.txt'
npm run bank:build -- $words $chars --check
```

成功应得到 3,500 个字和 5,200 个分级词，合并内置词与轻声词后的训练词库规模更大。去掉 `--check` 会覆盖 `src/bank/graded.json`。更新词库前先核对[来源说明](DATA_SOURCES.md)，查看差异并通过读音专项。该脚本不生成轻声表或文章。

## 打包

```powershell
npm run tauri -- build --bundles nsis -- --locked
```

安装程序在 `src-tauri/target/release/bundle/nsis/`。打包会包含 `resources/audio/` 下的资源，即使某个文件已被 Git 忽略。请用干净检出目录制作公开版本。
