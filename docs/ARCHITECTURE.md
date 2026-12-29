# 代码导览

## 从题库到答案

1. `src/data.ts` 合并分级字词、轻声词和校对项。`src/articles.ts` 处理分词、读音和原文位置，`src/flow.ts` 将文章转换成连打单元。
2. `src/pinyinCore.ts` 独立处理拼音解析、规范化、判分和提示，可供离线词库生成器直接加载。`src/pinyin.ts` 导出这些函数，并使用项目词库验证用户输入中的轻声。
3. `src/Practice.tsx` 展示题目，控制听音完成后才可作答。`src/App.tsx` 管理题目、首次提交、重试与模式切换。
4. `src/storage.ts` 在桌面端调用 Tauri 命令。入口位于 `src-tauri/src/lib.rs`，SQLite 读写及事务集中在 `db.rs`。修改表结构时同步检查 `migrations/`、快照读取和 `backup.rs` 的表清单。

## 复习和进度

- `practiceReadings.ts` 区分可练习的错题与需要退出复习的旧答案。自定义词、收藏和保存过的文章都可能有独立的有效读音。
- `flowStorage.ts` 处理连打待写与进度冲突。`arcadeStorage.ts` 管理街机答题和结算的独立事件，校验失败时保存原文。避免清空全部本地存储。
- `arcadeEngine.ts` 管理三种街机玩法。`survival.ts` 和 `endless.ts` 分别处理星夜列车和云海远航。
- `audio.ts` 查找个人或安装资源中的录音，缺失时尝试系统本机语音。`SpeakingPractice.tsx` 管理临时跟读。

## 修改时的检查重点

不要仅凭相同汉字覆盖不同词义的答案。文章校对需要保持原文位置与儿化音节对应。新旧存档要同时验证续练和已完成成绩，重试不能重复累计首答。详细命令见[开发指南](DEVELOPMENT.md)。
