# PinType · 拼练

Offline Mandarin Pinyin typing practice for Windows 10/11 x64. Version 1.1.0 adds [macOS builds](docs/MACOS.md) for Apple Silicon and Intel, pending hardware validation. The interface is in Simplified Chinese. No account is required.

[中文说明](README.md) · [License](LICENSE) · [Data sources](docs/DATA_SOURCES.md) · [Privacy](PRIVACY.md)

![Practice tone numbers and correct a neutral tone in context](docs/screenshots/typing.png)

## Get started

Download the x64 setup executable from this repository’s **Releases** when available. Install WebView2 and a local Simplified Chinese voice for speech synthesis. No recorded speech is bundled. Back up your data under **备份与恢复** before upgrading, then close all app windows. Backups include personal material and are unencrypted.

Select **连续打字** and open **深圳的一天**. Use an English keyboard layout. Type `zao3 shang5` for 早上 and `shang4 ban1` for 上班. Use 0 or 5 for a neutral tone, v for ü, and r before the tone number for erhua. Tone-free practice is also available.

Practice words, dictation, contrast pairs, articles and five games. Review mistakes on a spaced schedule. Check generated readings before saving an imported text. Context rules and system speech can make mistakes. The app does not grade your spoken pronunciation.

## Build and contribute

Install Node.js 22.14 or later, Rust stable MSVC, Microsoft C++ Build Tools and WebView2. Run `npm ci` and `npm run tauri dev`. Use `npm test`, `npm run build` and `cargo test --locked --manifest-path src-tauri/Cargo.toml --lib` before contributing.

For reading corrections, include a short anonymized sentence, the highlighted word, actual and expected readings, and a reference. Never attach your database, voice files or backups to a public issue.

[Development](docs/DEVELOPMENT.md) · [Contributing](CONTRIBUTING.md) · [Notices](THIRD_PARTY_NOTICES.md) · [Changelog](CHANGELOG.md)
