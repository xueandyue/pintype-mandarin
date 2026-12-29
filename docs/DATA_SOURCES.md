# 题库、文章与图标来源

| 项目 | 来源与处理 | 许可与记录 |
| --- | --- | --- |
| 常用字 | 从 hanzi 4.1.2 的 `lib/data/tongyong-guifan-2013.txt` 选取前 3,500 字，再按频次等信息组织 | [Hanzi](https://github.com/nieldlr/Hanzi) · [MIT](../resources/notices/hanzi-MIT.txt) · [Unicode](../resources/notices/Unicode.txt) |
| 分级词语 | 使用 @pinyin-pro/data 1.3.1 的 `json/modern.json`，筛选 5,200 个词及例词 | [上游数据](https://github.com/chinese-data/pinyin-pro-data) · [ISC 声明与加工说明](../resources/notices/bank.txt) |
| 拼音处理 | pinyin-pro 3.29.5 提供离线读音，项目规则另外处理词义、轻声和儿化 | [MIT](../resources/notices/pinyin-pro-MIT.txt) |
| 轻声专项 | 项目作者说明使用 AI 辅助编写标注和语境。594 项涉及 591 个词形，同形异义项用例句区分 | [标注文件](../src/bank/neutral.json) · [校对依据](PRONUNCIATION.md) |
| 文章 | 58 篇在 `src/bank/readings.json`，另两篇在 `src/data.ts`。项目作者说明均由 AI 辅助创作 | 按项目许可提供作者有权授权的部分 |
| 图标与截图 | 作者说明图标由 AI 生成。截图由项目界面运行生成，使用独立演示数据 | 同上 |

轻声标注参考[闽南师范大学公布的词表](https://zwx.mnnu.edu.cn/info/1661/45143.htm)等公开资料。引用这些资料用于说明校对依据。外部参考资料本身不纳入项目 MIT 授权，项目不代表任何考试机构。AI 生成内容和自动注音仍可能有误。

[生成脚本](../scripts/build-bank.mjs)按版本固定的输入重建分级库。它读取独立的拼音解析模块，无需先有分级库。详见[可复现步骤](DEVELOPMENT.md)。

不内置真人录音。提交新材料时说明来源、版本、处理方法和授权，确保示例不含个人资料。
