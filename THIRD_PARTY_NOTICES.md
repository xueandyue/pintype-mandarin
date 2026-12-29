# 第三方声明

PinType 项目代码采用 [MIT](LICENSE)。以下第三方内容沿用各自许可，分发时请保留相关声明。

- [词库来源、处理和 ISC 许可](resources/notices/bank.txt) · [Hanzi MIT](resources/notices/hanzi-MIT.txt) · [Unicode License v3](resources/notices/Unicode.txt) · [pinyin-pro MIT](resources/notices/pinyin-pro-MIT.txt)
- [软件依赖及许可文本](resources/notices/dependencies.txt)包括 React、React DOM、Scheduler、Tauri API、pinyin-pro，以及 Windows x64 对应 Cargo 依赖图中的构建与运行依赖。同一许可文本按组件分组，原有多许可选择保持不变。
- 具体版本以 [package-lock.json](package-lock.json) 和 [Cargo.lock](src-tauri/Cargo.lock) 为准。清单中的 crates.io 包链接提供相应版本的源代码。项目使用未修改的上游 crate。webview2-com 系列采用[上游 MIT 声明](https://github.com/wravery/webview2-rs/blob/main/LICENSE)。
- SQLite 通过 rusqlite 的 bundled 功能构建。Windows 系统组件及本机语音受其供应方条款约束。未附带第三方录音。

应用安装目录的 `notices/` 包含项目许可与第三方声明。依赖升级或变更构建目标后请复核许可文本。详见[数据来源](docs/DATA_SOURCES.md)。
