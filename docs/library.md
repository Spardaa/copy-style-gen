## 项目与语料

- `vivid`（显色风格）提炼自小红书账号「SAKURALENS隐形眼镜」的高赞文案。来源见 `styles/vivid.js` 文件头，根目录有 `SAKURALENS高赞文案_点赞20+_最近50篇_2026-10-13.md` 和 `SAKURALENS高赞文案整理版_50篇_2026-10-13.md`。
- `daily`（日常风格）提炼自小红书账号「SAKURALENS美瞳」的高赞文案。来源见 `styles/daily.js` 文件头，整理稿为根目录的 `SAKURALENS美瞳高赞文案整理版_35篇_2026-10-13.md`。
- 根目录的 `SAKURALENS*.md` 是语料文件，其中也有「SAKURALENS隐形眼镜」的最新笔记抓取稿。浏览器加载的是 `styles/` 下的运行时脚本。

## 风格键与数据文件

- 运行时风格键只有 `vivid` 和 `daily`。各风格用 `window.STYLES[<key>]` 注册，`label` 是供 `prompt.js` 的 `buildPrompt()` 使用的风格名称与副标题。
- `app.js` 的 `loadSettings()` 将旧 `style` 值 `sakura_blue`、`ssorcon` 迁为 `vivid`，将 `sakura_red` 迁为 `daily`，并写回迁移后的值。未知键在运行时回退到 `vivid`。
- `styles/vivid.js` 和 `styles/daily.js` 的顶层字段相同，依次是 `label`、`vibe`、`titlePatterns`、`formulas`、`signatures`、`palette`、`persona`、`praise`、`emojiCombos`、`fewShots`。`formulas` 的元素为 `{tpl, ex}`，`fewShots` 的元素为 `{title, lines}`。
- `window.COMMON` 的顶层键依次是 `role`、`structureRule`、`punctuationRule`、`sharedFormulas`、`sharedVocab`、`hooks`、`emojiRule`、`homophones`、`outputContract`。`hooks` 的元素为 `{when, say}`，`when` 是触发条件，`say` 是给出的话术，详见「提示词与事实授权」。
- **零事实约束。** 除 `hooks` 外，`styles/*.js` 里的任何字符串都不得命中 `FACT_PATTERNS`，`tests/library-clean.test.js` 守住这一点。往词库里加素材时不要带价格、直径、抛型、定轴、度数、促销和效果词。这类内容要加到 `hooks`，并把 `when` 写全，保证资料里没有对应信息时这条话术不会出现。
- 改了现有种子数组且要推送给已有用户时，提升 `evolve.js` 的 `VERSION`，见「自演化词库」。
- 改运行时风格请编辑对应的 `styles/*.js`。`styles/*.json` 是旧版词库提炼材料，`ssorcon/`、`sakura_blue/`、`sakura_red/` 保留原始参考文案，各品牌目录、JSON 和根目录语料均不参与页面加载。

## 自演化词库

- `evolve.js` 用 `evolve_lib_v4` 保存词库。首次 `load()` 按 `VERSION` 校验数据。版本一致时删除不在 `catConfigs()` 中的孤儿类别，为缺失或空类别播种，再保存。旧键 `evolve_lib_v1`、`evolve_lib_v2`、`evolve_lib_v3` 在 v4 成功写盘后删除。改了现有种子数组且要推送给已有用户时，提升 `VERSION`，版本不符会重建全库，已有权重、候选及黑名单随之重置。
- 事实守卫：`isCleanText()` 和 `isCleanPayload(payload, shape)` 在调用时读 `window.PromptEngine.FACT_PATTERNS`。`sample()` 只抽过程序判定干净的条目，`expandOne()` 用到的示例条目和写入的候选条目同样要过守卫。
- 抽样类别来自 `catConfigs()`，包括公共 `sharedFormulas`、`sharedVocab`、`homophones`，以及每档的 `formulas`、`signatures`、`titlePatterns`、`praise`、`persona`、`emojiCombos`、`fewShots`、`palette`。`prompt.js` 的 `pick()` 在抽样缺失、异常或为空时使用原数组。样例单独抽最多 6 条，回退时洗牌取最多 6 条。
- `sample()` 加权无放回地选取未拉黑条目，更新 `shown` 和 `lastShownEpoch`，返回原生形状的 `payload`。`weight()` 的基数为 `1 + 2 × copy`，`shown < 3` 加 4，有 `dislike` 时基数为 0.2。再按当前轮与上次出现轮的差值乘系数（差值 ≤ 0 时乘 0.1、等于 1 时乘 0.2、等于 2 时乘 0.5、其余乘 1），最后限制在 0.2～8。
- 复制与「少来点」用 `epochShown` 内本轮已抽样条目归因。`fragments()` 按非中英文或数字的字符切分，去重并保留至少 3 个字符的片段。`matchKeys()` 对字符串使用整句及片段，对句式先按 `X`／`Ｘ` 占位切片再逐片段做子串匹配，另可匹配完整示例 `ex`。谐音与整条样例不参与归因。
- `recordCopy()` 给命中项增加 `copy`、清零 `dislike`，随后调用 `curate()`。候选在 `shown ≥ 3` 且 `copy ≥ 1` 时转为 `active`。零复制时，`shown ≥ 5` 即淘汰，或在距创建超过 12 轮且已曝光至少 3 次时淘汰。每类非种子条目的软上限是 40，超限优先淘汰权重最低的转正项，自动整理保留种子。
- `banCard()` 只对最长命中的词项累计 `dislike`。一次将权重降至 0.2，同一项累计两次才把其规范文本加入黑名单。进入黑名单的候选被删除，种子和转正项被排除在词库抽样之外。
- 整批渲染后调用 `expand()`，同一页面内节流 60 秒。每次按 `epoch` 对轮换池大小取模，选当前风格的 `EXPAND_STYLE_FIELDS` 或公共 `sharedFormulas`、`sharedVocab` 中一个类别。风格池含句式、口头禅、标题模板、赞美、人设、emoji 组合和氛围色词。`expandOne()` 通过 `window.callLLM` 请求 8 条，再把通过去重、黑名单和事实守卫的条目写为 `candidate`。

## 与创作积累库的边界

「词库状态」仍对应工坊自演化词库。创作积累库里的标题、文案、句式、风格和颜色标签均不参与工坊抽样、扩库、降权、事实授权或模型上下文。查询图和匹配结果只用于库内试搭。两种工坊存入、查看回执和库内复制均不调用 `recordCopy()` 或 `banCard()`，标签合并只修改积累库自己的映射。
