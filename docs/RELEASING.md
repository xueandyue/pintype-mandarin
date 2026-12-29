# 发布维护指南

建议仓库名为 `pintype-mandarin`，默认分支为 `main`。

**GitHub 简介**　拼练 PinType，一款离线的 Windows 拼音打字与普通话练习工具。支持声调判分、易混音复习、文章连打与游戏挑战。

**Topics**　`pinyin` `mandarin` `chinese-learning` `typing-practice` `offline` `windows` `tauri` `rust` `react` `typescript`

## 首次公开前

- 核对 Git 提交中的署名和邮箱。确认只包含准备公开的历史。检查根目录许可证及[第三方声明](../THIRD_PARTY_NOTICES.md)。
- 检查 `git ls-files`，不得包含个人备份、数据库、密钥、录音和调试输出。截图应由示例数据生成。
- 在 GitHub 建立空仓库，不要重复初始化 README 或许可证。启用 Issues、Actions 和私密漏洞报告，检查默认分支和发布权限。
- 仅在确定要公开时推送主分支。首次发布前让 Windows 检查通过。

## 准备版本

1. 同步更新 npm 清单、锁文件、Cargo 清单与锁文件、Tauri 配置和界面版本。核对词库来源与依赖许可。增加 `docs/releases/版本号.md`，更新 [CHANGELOG](../CHANGELOG.md)。
2. 在干净目录按照[开发指南](DEVELOPMENT.md)复验。特别检查安装资源中没有个人音频。用测试账户验证安装、关闭重开、备份恢复、离线启动和旧版升级。
3. 本地可用 PowerShell 执行 `./scripts/package-release.ps1 -Tag v1.0.2`。生成的安装包、校验值和发布说明在 `release/` 中。该目录不提交。
4. 在通过验证的提交上创建与版本一致的标签，例如 `v1.0.2`。把标签推送到 GitHub 会触发发布工作流。它复用 Windows 检查，并在独立任务中创建 **Draft**。
5. 核对草稿对应的提交、安装包名、SHA-256 和已知限制。下载该草稿的实际附件，在 Windows 测试环境检查后再手动公开。不同构建的校验值可能不同。

```powershell
Get-FileHash -Algorithm SHA256 -LiteralPath .\release\PinType-1.0.2-x64-setup.exe
Get-Content -LiteralPath .\release\PinType-1.0.2-x64-setup.exe.sha256
```

当前脚本没有配置代码签名。校验值用于比对文件内容。若同名草稿或标签已存在，先检查来源和状态，避免覆盖已发布的版本。
