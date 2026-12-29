# PinType 拼练

**练全拼、辨声调、复习容易读错的字词。** 安装后可离线使用，无需账号。练习记录、文章和个人录音留在本机。

[安装与升级](#安装与升级) · [使用指南](docs/USER_GUIDE.md) · [读音约定](docs/PRONUNCIATION.md) · [开发指南](docs/DEVELOPMENT.md) · [English](README_EN.md)

![连续打字演示，早上的上应输入 shang5，误输 shang4 后显示纠正提示](docs/screenshots/typing.png)

## 先试一句

打开 **连续打字 → 深圳的一天**，切换到英文输入，按字输入拼音。遇到「早上，我坐地铁去上班」时，同一个「上」有两种读法。

| 练习内容 | 输入 | 练习重点 |
| --- | --- | --- |
| 早上 | `zao3 shang5` | 轻声也可用 0 |
| 上班 | `shang4 ban1` | 第四声 |
| 银行 / 行走 | `yin2 hang2` / `xing2 zou3` | 多音字随词义变化 |
| 一会儿 | `yi1 huir4` | 儿化在声调数字前加 r |

想先练打字速度，可以切换到无声调全拼。练习声调时再切回带调模式。发现判分有疑问，请在仓库 **Issues → New issue → 读音纠错** 提供脱敏例句。

## 安装与升级

1.1.0 新增 macOS 构建，实机验收待完成。Mac 用户请看[安装、权限与源码构建](docs/MACOS.md)。以下步骤适用于 Windows。

1. 在本仓库 **Releases** 中选择已发布的稳定版，下载 `PinType-版本号-x64-setup.exe`。若尚无发行版，可按[源码构建步骤](docs/DEVELOPMENT.md)运行。
2. 使用 Windows 10/11 x64，确认已安装 WebView2 运行时。首次准备运行环境可能需要联网。听音需本机简体中文语音包或自备录音。
3. 升级前在 **备份与恢复** 创建备份并另存，关闭所有拼练窗口，再运行安装包。已保存的个人文章保留原注音。[旧版进度说明](docs/USER_GUIDE.md#升级和恢复)

## 练什么

| 想解决的问题 | 从这里开始 |
| --- | --- |
| 不知道哪些音容易错 | 能力测评、今日计划、易混音对比 |
| 平翘舌、前后鼻音或声调常混淆 | 3,500 个常用字、5,600 多个词语、594 项必读轻声练习 |
| 想练习自己的材料 | 60 篇内置文章、自定义文章、拼音预览校对、CSV 生词导入 |
| 练过很快又忘了 | 错音库按间隔安排复习，统计首答正确率和打字速度 |
| 想换种练法 | 拼音雨、极速冲刺、弱点 Boss、星夜列车、云海远航 |

| 今日计划 | 错音复习 |
| --- | --- |
| ![首页](docs/screenshots/home.png) | ![错音库](docs/screenshots/review.png) |
| **拼音雨** | **弱点 Boss** |
| ![拼音雨实战](docs/screenshots/rain.png) | ![弱点 Boss 实战](docs/screenshots/boss.png) |

截图来自用示例文章实际练习的隔离浏览器环境。[查看学习统计](docs/screenshots/stats.png)

## 准确性与隐私

复杂语境、人名、地名仍可能误判。导入后可手动校对。系统合成语音可能与标注不同，跟读功能供自己回听。软件不提供普通话等级认证或口语自动评分。

本机备份含个人内容和导入的示范录音，**未加密**。请勿在公开反馈中附上备份或数据库。[数据与隐私](PRIVACY.md) · [常见问题](docs/FAQ.md)

## 参与开发

Windows 开发环境需要 Node.js 22.14+、Rust stable MSVC、C++ Build Tools 和 WebView2。安装步骤见[开发指南](docs/DEVELOPMENT.md)。

```powershell
npm ci
npm run tauri dev
```

[贡献指南](CONTRIBUTING.md) · [代码结构](docs/ARCHITECTURE.md) · [版本记录](CHANGELOG.md) · [发布指南](docs/RELEASING.md) · [安全反馈](SECURITY.md)

## 许可与来源

项目代码采用 [MIT 许可](LICENSE)。项目使用 AI 辅助创作练习材料和图标。第三方词库与依赖各自保留原许可，详见[数据来源](docs/DATA_SOURCES.md)与[第三方声明](THIRD_PARTY_NOTICES.md)。
