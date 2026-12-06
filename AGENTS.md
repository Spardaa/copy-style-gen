# AGENTS.md

## 项目与语料

Ssorcon 文案工坊（美瞳种草文案生成器）是零构建的静态前端，用 `index.html` 加载普通脚本，由 `app.js` 的 `callLLMCore()` 在浏览器里直接 POST 到 OpenAI 兼容的 Chat Completions 接口，生成小红书种草文案。品牌名是 Ssorcon，字标和图标在 `assets/`。

- `vivid`（显色风格）提炼自小红书账号「SAKURALENS隐形眼镜」的高赞文案。来源见 `styles/vivid.js` 文件头，根目录有 `SAKURALENS高赞文案_点赞20+_最近50篇_2026-10-13.md` 和 `SAKURALENS高赞文案整理版_50篇_2026-10-13.md`。
- `daily`（日常风格）提炼自小红书账号「SAKURALENS美瞳」的高赞文案。来源见 `styles/daily.js` 文件头，整理稿为根目录的 `SAKURALENS美瞳高赞文案整理版_35篇_2026-10-13.md`。
- 根目录的 `SAKURALENS*.md` 是语料文件，其中也有「SAKURALENS隐形眼镜」的最新笔记抓取稿。浏览器加载的是 `styles/` 下的运行时脚本。
- **风格归风格，事实归资料。** 运行时词库（`styles/*.js`）只放句式、口头禅、色感词、人设、赞美、emoji 组合和样例，不含任何价格、参数、促销或效果声明。和资料有关的说法只在 `COMMON.hooks` 里，按资料条件出现。

## 运行与首次配置

- 直接用浏览器打开 `index.html`，或在仓库根目录运行 `python3 -m http.server`，访问终端显示的本地地址。复制逻辑见 `app.js` 的 `copyText()`，优先使用安全上下文中的 Clipboard API，失败后尝试旧式复制。浏览器直连接口需要服务端允许跨域，见 `index.html` 的「模型接口」说明。
- 首次放行密码门时，`openInitialSetup()` 检测到缺 API Key 会自动打开「设置 → 模型接口」。`loadSettings()` 默认使用 `DEFAULT_BASE_URL`（`https://api.deepseek.com/v1`）和 `deepseek-chat`，看图模型默认 `deepseek-flash`（DeepSeek 目前只有它支持看图），两个风格的固定卖点默认为空。使用默认接口时只需填 API Key。`bindSettingsInputs()` 自动保存修改。
- 上传美瞳图是可选的，见「上传美瞳图与看图」。
- `assets/` 提供正式页面使用的品牌字标和 favicon：粉色标志 `ssorcon-logo.png`（835×550）、蓝色标志 `ssorcon-logo-blue.png`（622×420），各配一个 64px 图标。`原型/` 保存独立的设计稿和本地 PNG 资源。原型 HTML 自带主题切换和示例状态的演示脚本，正式页面的请求、热梗、看图与词库由运行时脚本实现。
- 部署方式是 GitHub Pages 直接发布 `main` 分支的根目录。`index.html` 里 7 个脚本地址都带 `?v=日期`。**改了任何运行时脚本，就把这个日期改成当天；当天已经发布过一版时，在日期后加序号**（如 `20261206-4`），否则回访用户的浏览器可能沿用旧缓存，新旧脚本混用会直接报错。

## 脚本加载顺序

`index.html` 的 `<head>` 中有一段内联脚本，先从 `localStorage` 读取 `style` 来设置根节点的 `data-theme`。`daily` 或旧值 `sakura_red` 使用 `luxe`，其他值使用 `y2k`。读取失败时沿用 HTML 根节点的 `y2k`。

保持页面底部脚本顺序，依赖通过 `window` 传递。

1. `styles/common.js` 初始化 `window.STYLES`，并定义 `window.COMMON`。
2. `styles/vivid.js` 注册 `window.STYLES["vivid"]`。
3. `styles/daily.js` 注册 `window.STYLES["daily"]`。
4. `evolve.js` 初始化时用 `window.COMMON` 和完整的 `window.STYLES` 载入或播种词库，挂载 `window.EVOLVE`。
5. `prompt.js` 挂载 `window.PromptEngine`，组装提示词时通过 `window.EVOLVE.sample()` 取样。
6. `auth.js` 根据本地登录状态控制密码门和工作台的显示。
7. `app.js` 检查 `window.PromptEngine` 后绑定界面、发请求、渲染结果，向扩库逻辑提供 `window.callLLM`。

`evolve.js` 的事实守卫在调用时才读 `window.PromptEngine.FACT_PATTERNS`，所以 `prompt.js` 的正则是全项目唯一的一套事实规则。

## 风格键与数据文件

- 运行时风格键只有 `vivid` 和 `daily`。各风格用 `window.STYLES[<key>]` 注册，`label` 是供 `prompt.js` 的 `buildPrompt()` 使用的风格名称与副标题。
- `app.js` 的 `loadSettings()` 将旧 `style` 值 `sakura_blue`、`ssorcon` 迁为 `vivid`，将 `sakura_red` 迁为 `daily`，并写回迁移后的值。未知键在运行时回退到 `vivid`。
- `styles/vivid.js` 和 `styles/daily.js` 的顶层字段相同，依次是 `label`、`vibe`、`titlePatterns`、`formulas`、`signatures`、`palette`、`persona`、`praise`、`emojiCombos`、`fewShots`。`formulas` 的元素为 `{tpl, ex}`，`fewShots` 的元素为 `{title, lines}`。
- `window.COMMON` 的顶层键依次是 `role`、`structureRule`、`punctuationRule`、`sharedFormulas`、`sharedVocab`、`hooks`、`emojiRule`、`homophones`、`outputContract`。`hooks` 的元素为 `{when, say}`，`when` 是触发条件，`say` 是给出的话术，详见「提示词与事实授权」。
- **零事实约束。** 除 `hooks` 外，`styles/*.js` 里的任何字符串都不得命中 `FACT_PATTERNS`，`tests/library-clean.test.js` 守住这一点。往词库里加素材时不要带价格、直径、抛型、定轴、度数、促销和效果词。这类内容要加到 `hooks`，并把 `when` 写全，保证资料里没有对应信息时这条话术不会出现。
- 改了现有种子数组且要推送给已有用户时，提升 `evolve.js` 的 `VERSION`，见「自演化词库」。
- 改运行时风格请编辑对应的 `styles/*.js`。`styles/*.json` 是旧版词库提炼材料，`ssorcon/`、`sakura_blue/`、`sakura_red/` 保留原始参考文案，各品牌目录、JSON 和根目录语料均不参与页面加载。

## 界面、主题与设计稿

- `index.html` 的内联 `<style>` 集中定义设计令牌。公共字体与尺度、间距、状态色、动效在 `:root`，主题用 `:root[data-theme="y2k"]` 和 `:root[data-theme="luxe"]` 覆盖。运行时由 `app.js` 的 `applyStyle()` 读取 `THEME`，把 `vivid` 映射到 `y2k`、`daily` 映射到 `luxe`，同时更新开关选中态、风格说明和 favicon（`daily` 用 `assets/ssorcon-icon-blue-64.png`）。`luxe` 是蓝调轻奢：瓷白底、墨蓝文字、天蓝细线，配色取自蓝色标志；点睛色 `--line-accent` / `--line-accent-text` 只在 `luxe` 里定义，用来画细线和编号。
- 用户点风格切换项时走 `switchStyle()`：用 View Transitions API 让新主题从被点项的中心晕开、盖过旧主题（旧主题不单独淡出，一直留到圆走过去），外沿带一圈跟着扩散的光环。参数是 `:root` 上的三个令牌，调快慢、节奏、边的软硬只改原型里的这三个值：`--theme-wave-duration`（桌面 1300ms，560px 以下 950ms）、`--theme-wave-ease`（`cubic-bezier(0.42, 0, 0.58, 1)`，两头缓、中段匀速）、`--theme-wave-feather`（柔边宽度，桌面 48px，窄屏 36px）。柔边靠样式里给 `::view-transition-new(root)` 加的径向渐变遮罩；脚本同时给一个裁剪圆作兜底，遮罩不起作用的浏览器里是硬边的圆。浏览器不支持 View Transitions 或系统开了「减少动态效果」时直接 `applyStyle()`；初始化那一次不播动画。
- 光环是页面里一个看不见的圆环 `.theme-wave`（放在脚本之前，带 `view-transition-name: theme-wave`）。过渡前脚本把它摆成柔边那么大的小圆，过渡的新状态里摆到长到四角的大圆，浏览器在这两个尺寸之间补间，所以环的粗细不随大小变；样式只画它所在组 `::view-transition-group(theme-wave)` 的边框和外发光，它自己的快照 `display: none`。颜色 `--theme-wave-ring`、`--theme-wave-ring-glow` 跟主题走，取新风格的颜色：显色风格粉色，日常风格天蓝（即 `--line-accent`）。光环在后 22% 淡出，收尾时不会在四个角上突然消失。
- 过渡期间浏览器内核会拦住点击：事件落在根节点上，样式里改 `pointer-events` 不起作用。所以 `switchStyle()` 在过渡期间挂一个捕获阶段的点击监听：点击落在根节点就调 `skipTransition()` 把动画直接走到头，等 `finished` 后用 `elementFromPoint()` 找到那个位置上真正的元素并 `click()`（是输入框就再补上焦点），用户不用点第二下；点击真的到了页面元素上就不转发。过渡结束或被打断时摘掉监听、把光环归零。
- **上一段过渡里脚本挂的动画，必须在开始下一段之前收掉**：`switchStyle()` 开头调 `stopWave()`，收掉的是最近一段的动画列表 `waveAnims`。上一段的动画还在跑就开始下一段，Chrome 159 内核会整页崩溃（2026-12-06 实测）。已上线的 `2873875` 版本也有这个问题（动画 0.46 秒，期间鼠标点不进去，要用键盘连切才碰得到）；这一版动画更长、又允许点击打断，不收掉的话鼠标一点就能触发。
- 每一段的收尾只动自己那一段的东西。过渡的动画记在它自己的列表里（`anims`，就是 `stopWave()` 清空后的那个 `waveAnims`），`done` 只收这个列表、只摘自己的点击监听；光环只在「自己还是最新的一段」（`waveOwner === transition`）时才归零。原因：用键盘连着切两次时，上一段的 `done` 会赶在下一段截图之前执行，它如果去动光环，下一段的光环就从 0 长出来，而不是从柔边那么大的小圆开始。
- 标志有三处（密码门 `.auth-logo`、页头 `.brand-logo`、关于面板 `.pane-logo`），每处放粉色、蓝色两张（`.logo-pink` / `.logo-blue`），由 CSS 按主题只显示一张，`luxe` 显示蓝色。两张都常驻页面，切换时不用等图片加载。
- 页头 `.masthead` 包含品牌字标、风格切换和接口状态／设置入口。工作台 `.columns` 左侧填素材、右侧看结果，桌面列宽为 `7fr / 9fr`。视口宽度不超过 999px 时变为单列。
- 「产品关键词」字段的标签行右侧是 `#imagePick`（上传美瞳图）。字段内依次是 `#keywords`、隐藏的文件输入 `#imageFile`、`#imageStrip.image-strip`（初始 `hidden`，内含 `#imageThumbs`、`#imageElementsBox.image-elements`（`#imageElementsLabel` 与 `#imageElements`）、`#imageRedo`）和 `#imageStatus`（`sr-only image-status`，`role="status"`）。`#imageStatus` 平时只给读屏软件读；上传被拒，或者加了图、减了图却没有自动重新看图，而原因没法用占位符显示时，才直接显示 3 秒。错误用错误色，提醒加 `is-note` 用警示色。左栏面板 `.panel-input` 是拖拽投放的目标，拖入文件时加 `is-dropping`。视口宽度不超过 560px 时缩略图占一行，元素框和重新看图按钮折到下一行。有图时生成按钮仍要留在 1440×900 的首屏内。
- `#actionRow.action-row` 的直接子元素依次是 `#memeBox`（`.meme-head` 里并排两个开关：`#memeToggle`「融入热梗」、`#sceneToggle`「实用场景」）、`#genBtn`、`#memeHint`（行首 `#memeMeta` 显示状态，末尾是刷新按钮 `#memeRefresh`）、`#memeChips`、`#sceneHint`。三种状态类 `is-off`、`is-hiding`、`is-scene` 都挂在 `#actionRow`，保持 `.action-row.is-off > .meme-hint`、`.action-row.is-hiding > .meme-chips`、`.action-row.is-scene > .scene-hint` 等直接子元素选择器。`bindMemes()` 关闭时先淡出，150ms 后收起提示与标签。`renderMemes()` 渲染可点击移除的梗。`bindScene()` 只管 `is-scene`，和热梗的状态类互不影响。
- `#settingsModal` 是右侧设置抽屉，含「模型接口」「词库状态」「关于」。「模型接口」页签依次是 Base URL、API Key、模型名、看图模型、跨域说明、固定卖点。`#model` 和 `#visionModel` 都不带 `value` 属性，默认值由 `app.js` 填。固定卖点用 `.field-pair` 并排放 `#fixedVivid` 和 `#fixedDaily`。`bindSettingsDrawer()` 绑定入口和标签页方向键切换，`handleDrawerKeydown()` 处理 Escape 和抽屉内的 Tab 焦点循环，`closeSettings()` 恢复焦点。
- `#results` 初始渲染静态 `.empty` 引导。等待时 `generate()` 显示 `.status` 和 `.spin`，主生成阶段开始后约 45 秒更新提醒，约 60 秒暂停转圈。请求失败显示 `.error`。解析不到文案时 `renderResults()` 显示重试提示。结果用 `article.copy-card` 渲染，包含编号与标题、分行正文、可选 `.card-issues` 校验提示，以及「复制」「换一条」「少来点」。结果栏另有「复制全部」。
- 界面图标统一用内联 SVG。静态图标直接写在 `index.html`，动态卡片和热梗标签图标用 `app.js` 的 `ICONS`。界面文案禁用 emoji，生成结果里的 emoji 由提示词和风格数据决定。
- **`原型/文案工坊-重设计.html` 是界面设计稿与唯一视觉依据。** 改界面先改原型，再把整个 `<style>…</style>` 逐字同步到 `index.html`。样式令牌的值不得随意调整。同步后从仓库根目录运行以下命令。

```sh
python3 - <<'PY'
from pathlib import Path

blocks = []
for name in ("原型/文案工坊-重设计.html", "index.html"):
    content = Path(name).read_bytes()
    start = content.index(b"<style>")
    end = content.index(b"</style>", start) + len(b"</style>")
    blocks.append(content[start:end])
if blocks[0] != blocks[1]:
    raise SystemExit("两份 <style> 内容不同")
print("两份 <style> 逐字一致")
PY
```

## 生成、修复与反馈

1. `app.js` 的 `generate()` 先检查 API Key 和模型名。缺任一项时，`updateApiStatus()` 显示「接口未配置」并露出素材栏的配置提示。点击生成时，`showSetupError()` 给出缺哪个字段的错误及「去配置」，点击后打开「模型接口」并聚焦对应输入框。该次生成在联网取梗和发模型请求前返回。
2. 配置齐全后进入等待态，读取本轮风格和条数。`selectedMemes()` 在开关打开时等待 `ensureMemes()`，把仍可用的梗传进 `buildPrompt()`。取梗之后，如果图片还在压缩或看图结果还没回来，`generate()` 先等它，结果区显示「正在看图，看完就开始生成…」。看图请求最长 30 秒，失败也照常生成。随后把固定卖点、过往文案、关键词和「图中元素」的当前值交给 `buildPrompt()`，先调用 `EVOLVE.bumpEpoch()`，由 `callLLM()` 发出主请求。
3. `callLLMCore()` 取得成功响应时，用 `extractResponseText()` 兼容正文字符串、内容数组及其他常见正文位置。提取不到可见正文时抛出 `EMPTY_LLM_RESPONSE`。整批生成用 `buildEmptyRecoveryMessages()` 在原消息上追加恢复指令，只重试一次，温度上限为 `0.4`。再次为空时用 `emptyFailureAdvice()` 显示原因和处理建议。HTTP 错误、接口错误和已有正文的格式问题有各自的处理路径。
4. `parseCopies()` 将模型输出解析为 `{title, lines}`，兼容漏分隔线时连续出现的 Markdown 标题。`formatIssues()` 从 `validateCopies()` 和 `classifyIssues()` 取格式问题。实际条数与预期不同、缺标题或正文少于 3 行／多于 5 行时，调用一次 `buildFormatRepairMessages()` 和 `callFormatRepair()`，再解析返回文本。格式修复只整理已有草稿的结构，温度为 `0`，预算为 `Math.min(5000, count * 450 + 200)`。
5. `describeIssues()` 对最终解析的整批结果只调用一次 `validateCopies()`，由 `describeIssue()` 转成人能看懂的提示：以「第 N 条」开头的问题归到第 N 张卡，其余问题（目前只有条数不符）作为整批提示，由 `renderResults()` 在卡片之前渲染成 `.callout`。标题重复的提示落在后出现的那张卡上。未授权事实和参考占位符以卡片提示呈现，卡片仍可展示与复制。未授权价格的提示写成「X 不是你资料里写的价格，发布前删掉或改成你填的价格。」，其余类别写成「资料里没有的…」。任一卡片或整批有提示时计数后缀「 · 有提示」。整批生成用 `renderResults()` 渲染后，通过零延迟定时器异步调用 `EVOLVE.expand(style)`。
6. 「换一条」由 `regenerate()` 使用 `state.resultInputs` 里保存的风格、过往文案、关键词、固定卖点、图中元素，以及实用场景的开关状态和场景偏移（之后改了开关，「换一条」仍按生成时的来），结合当前可用热梗，用 `buildRegenerateMessages()` 请求一条。保留该位置的主角度，向模型提供原标题及其他结果标题以减少重复。温度上限为 `0.9`。解析后按需做一次格式修复，并复查条数、标题和正文行数。合格时仅替换目标卡，并由 `updateCardIssues()` 按新的整批校验结果同步其它卡片的提示；失败时在原卡显示错误。
7. 「少来点」由 `reduceCard()` 调 `EVOLVE.banCard()`。单条与全部复制分别走 `copyOne()` 和 `copyAll()`，剪贴板写入成功后才调 `EVOLVE.recordCopy()`。复制用 `toText()` 输出标题、空行和正文的纯文本。

## 上传美瞳图与看图

- 上限：最多 3 张，JPEG / PNG / WebP / GIF，原图不超过 15 MB、4000 万像素。图片在本地压到最长边 1280px、JPEG 质量 0.85，遵守 EXIF 方向，透明底铺白，动图取第一帧。三张合计超过 1.2 MB 时全部重压到 1024px、质量 0.7，仍超出的从本次新选的末张起舍弃，已上传的保留。
- `state.images` 是 `[{dataUrl, name}]`，只存在内存里，不写 `localStorage`。
- 入口有三个：点 `#imagePick` 触发 `#imageFile.click()`；`#imageFile` 的 `change` 把文件交给 `addImageFiles()`，它用串行队列 `imageUploadQueue` 逐张处理；把文件拖到 `.panel-input` 上（不带文件的拖拽不拦截）。`validateImageFile(file, count, width, height)` 和 `fitSize(w, h, max)` 是纯函数，挂在 `window.ImageTools` 上。被拒的文件把原因写进 `#imageStatus`，并临时换成 `#imageElements` 的 `placeholder`，3 秒后还原，不弹窗。这两处都由 `reportImageNotice(reason, isNote)` 写。
- `renderThumbs()` 每张图渲染一个 `.image-thumb`，右上角 `.thumb-remove` 移除该张。一张不剩时隐藏 `#imageStrip`、清空 `#imageElements`。
- `analyzeImages()` 用 `buildImageAnalysisMessages(dataUrls, styleKey)` 组消息，调 `callLLMCore(messages, 0.2, 900, {model: 看图模型, timeoutMs: 30000})`，结果过 `parseImageElements()` 后用空格连接填进 `#imageElements`。请求期间元素框保持可编辑，为空时 `placeholder` 是「正在看图…」。
- 并发用 `imageAnalysisVersion` 约束。图片集合变化、切换风格、修改 Base URL / API Key / 看图模型都会让版本号加一。发请求时记下版本号，响应回来时版本号已变就直接丢弃。被作废请求的加载态（`#imageStrip` 的 `is-loading`、`#imageRedo` 的禁用、状态文字）由 `invalidateImageAnalysis()` 复原。`analyzeImages()` 返回的 Promise 在看图结束（成功、失败或过期）后兑现，`generate()` 用它等待。
- 手改保护：请求期间元素框收到 `input` 事件就记为手改，响应回来后不覆盖。全局标记 `imageElementsEdited` 记录元素框是不是用户手改的内容。手改之后加图、减图、切风格都不再自动重新看图，直到点「重新看图」成功回填；加图和减图时会显示一句提醒。
- 成功时 `placeholder` 是「可以手动填图中元素」，一个元素都没得到时是「没看出可用的元素，可以手动填」，`#imageStatus` 写「看图完成，得到 N 个元素，可以修改」。失败时 `placeholder` 是「看图失败，点右侧按钮重试（也可以手动填）」，失败原因的前 80 个字写进 `#imageRedo` 的 `title`。失败不往结果区写任何东西，也不影响生成。
- 重新看图的时机：元素框不是手改内容时，新增图片、移除图片、切换风格之后都会自动重新看图，两个风格的候选色感词不同；点 `#imageRedo` 任何时候都会重新提取并回填。没有图片时 `analyzeImages()` 不发请求。

## 提示词与事实授权

- `prompt.js` 的 `FACT_PATTERNS` 有七类可机械识别的事实：`prices` 价格（`19r`、`19元`、`29.9米`、`19一副`、`29三副任选`、`三副29`、`一副只要29`、`二十九块`、`九块九`）、`diameters` 直径、`cycles` 抛型、`axis` 定轴／定位高光等规格、`degrees` 度数、`promotions` 促销／库存状态、`claims` 效果／拍摄声明。`normalizeFact()` 比较时去空白、忽略大小写，并把 `🈚`、`🈚️` 归为 `无`。
- `extractProductFacts(pastCopies, keywords, fixedFacts, imageElements)` 返回 `facts`。每一类事实按「关键词 > 同款过往文案 > 固定卖点」取第一个非空的层作为授权。前面紧跟否定词的匹配项（`NEGATED_PREFIX`，如「不要清仓」「不是定轴」「暂无现货」「毫无舒适感」）记入 `negated`，不算授权。「无感」「无损」「无痕」是完整的词，不算否定。`hasColor` 和 `colorSource` 由四项资料里的颜色词得出，用来筛选色感词和 emoji 组合，`显白`、`白搭` 这类词不算颜色。
- `pastForPrompt` 是删掉未授权事实之后的过往文案。`stripUnauthorized()` 直接删，不留占位符。删过事实、删完只剩标点的行整行去掉；原有的空行和本来只有 emoji 或标点的装饰行照常保留。
- 价格按「金额 + 数量」判等价（`priceKey()`）。`29三副任选`、`三副任选29`、`29元3副` 是同一个价格，`29r`、`29元`、`29米`、`💰29` 同理。金额或数量不同才算未授权，比如给了 `29三副` 再写 `29r` 或 `三副59`。按「一副」计的价格和裸价格算等价：`19一副`、`19r`、`💰19` 是同一个价格。只有 token 里的数字刚好是一个金额加可选数量时才做等价比对：中文数字的价格（`二十九块`）、`9块9`、包装规格（`5片装`）都只按原样比对，宁可多提示也不放行。
- `inputModeOf()` 处理四种模式。只有过往文案时是 `past_only`；过往文案加关键词、固定卖点或图中元素的任意一项是 `past_and_keywords`；没有过往文案而有任一项资料是 `keywords_only`；什么都没有是 `empty`，照样生成，只写人设、氛围和上眼情绪。
- `buildPrompt(opts)` 的 `opts` 是 `{style, count, intensity, pastCopies, keywords, fixedFacts, imageElements, memes, scene, sceneOffset}`，后七项都可省略。它返回 `messages`、`facts`、`count`、`inputMode`、`memeOffset`、`scene` 和 `sceneOffset`。
  - system 消息依次是：角色、笔记结构、标点与 emoji、通用句式与网感词、本次风格档（氛围定位、偏好句式、口头禅、可用素材、标题参考模板、真实样例）、可用话术钩（只在有命中时出现）、写作要求、本次内容角度、可选热梗素材、输出契约。
  - `# 写作要求` 固定三句：资料里有的放心写、写足；语气笃定、敢夸，不写免责和「以实物为准」；样例里的角色名、品牌名、系列名只是语气参考。另外按资料情况追加：没有颜色也没有任何卖点时不替产品起色名、编花纹；有多个价格时按资料原样写，不自己组套餐；有过往文案或固定卖点时以关键词为准；有图中元素时和关键词冲突以关键词为准。
  - user 消息是 `# 本次产品资料`：固定卖点、关键词、图中元素三行，有才出现；过往文案放在 `<past_copy_data>` 里；最后一行是按 `inputMode` 选的生成指令。
- `selectHooks(facts, hooks)` 选用 `when` 每一项都满足的话术。`price` 表示资料里有价格，其余是事实词，按 `factGiven()` 判断是否已授权。`say` 里的 `{price}` 换成资料里的第一个价格。
- 运行时不做词库净化，提示词里也没有参考占位符。输出契约要求每条一行 `# 标题`、3～5 行 `> 正文`，条间用单独一行 `---`，恰好 `count` 条。带了非空 `memes` 时（用户打开「融入热梗」），`# 本次内容角度` 的每一行末尾给那条文案指定一个梗「（这条必须融入的热梗：X）」，从 `opts.memeOffset` 开始按顺序轮着分，不指定就随机，这样多次生成能把取到的梗轮着用完。提示词里还有 `# 本次要融入的热梗` 一节，要求每条文案的标题或正文里出现指定梗的原词，最多带 2 个；用法示例不照抄；不得借梗编造价格、促销、规格、功效或佩戴感受。没有例句的梗只列梗名和含义。这样写是因为实测让模型自己挑着用时，只有约四成文案会带梗。
- **实用场景模式。** `opts.scene` 为真时只有四处变化：`# 本次内容角度` 的标题行变成「每条文案写指定的这个场景」；每一行换成 `prompt.js` 里 `SCENES` 的十条戴用场景之一（早八通勤、上课、约会、拍照出片、妆容搭配、穿搭、谁最适合、连赶几个场合、什么情况值得入、特定场合），第 i 条取第 `(firstIndex + i + sceneOffset) % 10` 项，热梗照旧追加在行末；清单后面加一行「按序号一一对应：第 1 条文案写第 1 个场景…」，因为实测不带梗时有一批 5 条整体串了位；`# 写作要求` 里插入三行：围绕指定场景写谁、什么时候、做什么、解决了什么；像分享用法，好看点到为止；佩戴感受只写资料里给了的，场景和梗带出来的身体感受不往眼睛和佩戴上落。`sceneOffset` 没给时每批随机取，给了就向下取整后归一到 0～9；开关关着时不取随机数，返回 0。关闭或没传 `scene` 时，两条消息与不加这个选项时逐字相同。场景清单和这三行要求不得命中 `FACT_PATTERNS`；场景里的颜色、肤色只是提问，不产生授权。
- `validateCopies()` 检查每张卡标题及正文中的七类未授权事实和未替换的占位符，也检查条数、标题、正文行数和重复标题。其余六类按完整 token 比对，`半年抛` 不授权 `年抛`，`129r` 不授权 `29r`。给了 `29元一副` 再写 `29元三副` 会被提示。机械校验的覆盖范围由正则决定，颜色授权仍由提示词约束。逐卡提示来自整批校验：跨卡的标题重复标在后出现的那张卡上，条数不符显示为整批提示。格式修复只在格式类问题出现时触发。
- `buildRegenerateMessages(opts)` 复用 `buildPrompt()`，指定一条和原序号的创作角度，并附加替换要求。场景模式下沿用整批生成时的 `scene` 和 `sceneOffset`，换出来的仍是同一个场景，要求里写「场景保持为：X（换一种切入和措辞，不要换场景）」。带着梗时会给这条换一个梗：跳过被替换那条和其余几条文案里已经出现过的梗（全都用过才重复），并在替换要求里写明「这条融入的热梗换成：X」。被替换的原标题和其余标题都先经 `stripUnauthorized()` 去掉未授权事实，删空的标题跳过。
- 看图用 `buildImageAnalysisMessages(dataUrls, styleKey)`，返回 system 和 user 两条消息。user 的 `content` 是内容块数组：一个 `text` 块，带当前风格的候选色感词；每张图一个 `{type: 'image_url', image_url: {url}}` 块。`parseImageElements(raw)` 取第一个 `{` 到最后一个 `}` 之间的 JSON，读 `colorWords`、`pattern`、`light`、`vibe` 四个数组，去掉命中 `FACT_PATTERNS` 或 `IMAGE_BLOCK`（材质、舒适度、度数、品牌等看不出来或不该写的词）的词、超过 12 个字的词和重复项，最多 16 个。
- 热梗用 `buildMemeFetchMessages()` 请求最近 30 天的热梗，要求返回 12 条、含 `meme`、`meaning`、`usage` 的 JSON 数组。`usage` 是把这个梗用在一句美瞳文案里的例句，只借语气说场合、心情或状态，不写戴上之后的感受。`parseMemes()` 截取 JSON 数组、去空白和重复梗，梗名最多 12 个字符，最多收录 12 条。用 `HIGH_RISK_MEME` 和 `containsProductParam()` 检查三个字段，剔除命中高风险词、七类事实模式或着色、度数、基弧、透氧、含水量等参数词的条目。另用 `WEARING_FEEL`（舒服、不干、眼干、硬撑这类佩戴感受词；「不干」后面跟「了、活、事」的是讲心情，不算）检查：梗名或含义命中的整条不要，只有 `usage` 命中的把 `usage` 清空、梗保留。原因是实测取回的「不舒服文学」例句写着「戴上这副确实舒服，眼睛没在硬撑」，模型会照着写：带着这个梗时 60 条里有 21 条出现资料没给的佩戴感受，只在提示词里加禁令挡不住，过滤后是 0 条。缓存读取时过同一道过滤。

## 硬约束

- **产品参数红线优先于文风、词库和热梗。** 所有可验证的产品事实只能来自用户给的资料，按「关键词 > 同款过往文案 > 固定卖点」取值。真实色名、直径、价格、款式、高光、抛型、着色、度数、促销和效果等都受此限制。氛围色词只用于与资料相符的色系，资料没给颜色时不设具体色名。词库不提供任何事实，样例和参考模板里的描述不产生授权。
- 第二层在 `validateCopies()`，发现未授权事实只给提示，卡片照常展示和复制。自演化词库的抽样和扩库都过事实守卫。
- **文案不写防御性的话。** 提示词里不放免责、提示核对、「以实物为准」这类要求。资料没给的内容直接不提，不解释为什么没提。
- 热梗是语气和氛围的条件素材。即使取梗成功，`parseMemes()` 仍会过滤产品参数和带佩戴感受的梗，`buildPrompt()` 仍约束模型按用户资料写产品事实和佩戴感受，不得借梗编造。
- 保持运行时脚本对浏览器内核的兼容性，沿用现有 `var`、`function` 和 IIFE 写法。禁用 `??` 和 `?.`。新 API（如 `createImageBitmap`）用前先判断存在。
- `auth.js` 只有前端密码门，访问密码的 Base64 值写在源码的 `PASSWORD_B64`。改密码时在浏览器控制台用 `btoa()` 编码新密码，把结果替换到该常量。新密码须使用 `btoa()` 支持的字符。放行标志为 `auth_ok=1`，实际 API Key 从设置读取。
- 上传的图片只存在内存里，不写 `localStorage`。
- 界面图标使用内联 SVG，界面文案禁用 emoji，设计令牌以原型为准，禁止随意改值。
- Web Search 的 `tools` 只允许在明确请求联网且 Base URL 主机是 `api.deepseek.com` 时附带，见 `app.js` 的 `shouldUseWebSearch()` 和 `callLLMCore()`。不要发送 `tool_choice` 或 `web_search_options`。

## 自演化词库

- `evolve.js` 用 `evolve_lib_v4` 保存词库。首次 `load()` 按 `VERSION` 校验数据。版本一致时删除不在 `catConfigs()` 中的孤儿类别，为缺失或空类别播种，再保存。旧键 `evolve_lib_v1`、`evolve_lib_v2`、`evolve_lib_v3` 在 v4 成功写盘后删除。改了现有种子数组且要推送给已有用户时，提升 `VERSION`，版本不符会重建全库，已有权重、候选及黑名单随之重置。
- 事实守卫：`isCleanText()` 和 `isCleanPayload(payload, shape)` 在调用时读 `window.PromptEngine.FACT_PATTERNS`。`sample()` 只抽过程序判定干净的条目，`expandOne()` 用到的示例条目和写入的候选条目同样要过守卫。
- 抽样类别来自 `catConfigs()`，包括公共 `sharedFormulas`、`sharedVocab`、`homophones`，以及每档的 `formulas`、`signatures`、`titlePatterns`、`praise`、`persona`、`emojiCombos`、`fewShots`、`palette`。`prompt.js` 的 `pick()` 在抽样缺失、异常或为空时使用原数组。样例单独抽最多 6 条，回退时洗牌取最多 6 条。
- `sample()` 加权无放回地选取未拉黑条目，更新 `shown` 和 `lastShownEpoch`，返回原生形状的 `payload`。`weight()` 的基数为 `1 + 2 × copy`，`shown < 3` 加 4，有 `dislike` 时基数为 0.2。再按当前轮与上次出现轮的差值乘系数（差值 ≤ 0 时乘 0.1、等于 1 时乘 0.2、等于 2 时乘 0.5、其余乘 1），最后限制在 0.2～8。
- 复制与「少来点」用 `epochShown` 内本轮已抽样条目归因。`fragments()` 按非中英文或数字的字符切分，去重并保留至少 3 个字符的片段。`matchKeys()` 对字符串使用整句及片段，对句式先按 `X`／`Ｘ` 占位切片再逐片段做子串匹配，另可匹配完整示例 `ex`。谐音与整条样例不参与归因。
- `recordCopy()` 给命中项增加 `copy`、清零 `dislike`，随后调用 `curate()`。候选在 `shown ≥ 3` 且 `copy ≥ 1` 时转为 `active`。零复制时，`shown ≥ 5` 即淘汰，或在距创建超过 12 轮且已曝光至少 3 次时淘汰。每类非种子条目的软上限是 40，超限优先淘汰权重最低的转正项，自动整理保留种子。
- `banCard()` 只对最长命中的词项累计 `dislike`。一次将权重降至 0.2，同一项累计两次才把其规范文本加入黑名单。进入黑名单的候选被删除，种子和转正项被排除在词库抽样之外。
- 整批渲染后调用 `expand()`，同一页面内节流 60 秒。每次按 `epoch` 对轮换池大小取模，选当前风格的 `EXPAND_STYLE_FIELDS` 或公共 `sharedFormulas`、`sharedVocab` 中一个类别。风格池含句式、口头禅、标题模板、赞美、人设、emoji 组合和氛围色词。`expandOne()` 通过 `window.callLLM` 请求 8 条，再把通过去重、黑名单和事实守卫的条目写为 `candidate`。

## 热梗联网与缓存

- 只有 `shouldUseWebSearch()` 判定请求明确开启联网，且规范化 URL 的 `hostname` 恰好为 `api.deepseek.com` 时，`callLLMCore()` 才在 Chat Completions 请求体中附 `tools: [{ type: 'deepseek_web_search' }]`，由 DeepSeek 服务端执行搜索。
- `fetchMemes()` 用 20 秒超时、温度 `0.3`、`max_tokens` 为 `1200`；成功后将 `{fetchedAt, items}` 写入 `meme_cache_v1`。`loadMemeCache()` 读取时再次过滤，`isFreshMemeCache()` 以 24 小时为新鲜期。开关偏好键为 `meme`，`1` 开、`0` 关，默认关。
- `bindMemes()` 恢复开启偏好时，初始化仅展示新鲜缓存或提示生成时获取。开启开关、生成及单条重生成可通过 `ensureMemes()` 复用同一个在途请求。DeepSeek 官方地址通常复用新鲜缓存，手动刷新会绕过新鲜缓存与失败冷却。失联或过滤后没有可用条目时，显示取梗失败提示并继续生成，自动取梗冷却 5 分钟，修改接口配置清除冷却。
- 非官方接口走缓存降级，已有可用缓存时可使用，含超过 24 小时的缓存。无缓存时提示当前接口不支持联网取梗，文案生成继续。

## 请求参数与本地存储

- `app.js` 的 `readCount()` 默认 5 条，范围 1～10。`readTemperature()` 默认 `0.95`，范围 0～1.5，`index.html` 滑杆步长为 `0.05`。`callLLM()` 的 `max_tokens` 为 `Math.min(8000, count * 600 + 200)`。`callLLMCore(messages, temperature, maxTokens, options)` 用非流式请求，默认每次超时 90 秒。`options.model` 存在且非空时，用它代替「模型名」输入框的值，请求体、「模型名为空」的检查和关闭思考的判断都按它来。`options.webSearch` 为真时才带联网工具。看图请求的温度是 `0.2`、`max_tokens` 为 `900`、超时 30 秒。
- `DEFAULT_BASE_URL` 为 `https://api.deepseek.com/v1`。`buildUrl()` 去掉首尾空白和末尾斜线，空值使用默认地址。已有 `/chat/completions` 后缀时直接使用，以 `/v` 加数字结尾时追加 `/chat/completions`，其余追加 `/v1/chat/completions`。
- `callLLMCore()` 对模型名用 `/^deepseek-(?:v4-)?(?:flash|pro)$/i` 匹配，命中则带 `thinking: { type: 'disabled' }`。`httpStatusHint()` 为 401／403（Key 或权限）、402（余额）、404（地址或模型）、429（频率或额度）、5xx（服务暂时不可用）补充中文提示。
- 当前读写的全部 `localStorage` 键如下。

  | 键 | 读写入口 |
  | --- | --- |
  | `baseUrl`、`apiKey`、`model`、`visionModel`、`fixedVivid`、`fixedDaily` | `app.js` 的 `loadSettings()`、`bindSettingsInputs()` |
  | `style` | `index.html` 的初始主题脚本，`app.js` 的 `loadSettings()`、`initStyleRadios()` |
  | `count`、`temperature` | `app.js` 的 `loadSettings()`、`bindSettingsInputs()` |
  | `auth_ok` | `auth.js` 初始化时读取，`tryLogin()` 成功后写入 |
  | `evolve_lib_v4` | `evolve.js` 的 `load()`、`save()` |
  | `meme` | `app.js` 的 `bindMemes()` |
| `scene` | `app.js` 的 `bindScene()`（`'1'` 开，默认关） |
  | `meme_cache_v1` | `app.js` 的 `loadMemeCache()`、`fetchMemes()` |

## 测试

从仓库根目录用 Node 运行全部测试。新增功能必须补测试，不得弱化现有断言。测试里没有 Canvas，图片的压缩、EXIF 方向和真实拖拽只能在浏览器里手动验证。

```sh
for t in tests/*.test.js; do node "$t" || exit 1; done
```

| 测试文件 | 覆盖范围 |
| --- | --- |
| `tests/app-flow.test.js` | 主请求、卡片保留未授权参数提示且可复制、扩库晚于渲染、关闭思考请求字段、官方主机判断、默认 URL、HTTP 提示和接口错误处理 |
| `tests/empty-response.test.js` | 空正文只恢复一次、内容数组里的正文可渲染、连续为空时展示诊断及建议 |
| `tests/evolve.test.js` | v4 词库的两风格种子与类别、保留有效旧词项并清理孤儿类别、句式与标点片段的复制／降权归因、两次拉黑、清理 v1 到 v3 存储、抽样和候选的事实守卫 |
| `tests/image-flow.test.js` | `fitSize` 与 `validateImageFile`、看图模型的默认值与保存、看图请求的形状和成功回填、看图失败不阻断生成、生成时等在途看图、快照用于「换一条」、乱序响应丢弃、手改保护、切换风格和修改设置使请求失效、被拒上传与非文件拖拽 |
| `tests/library-clean.test.js` | 词库零事实、话术钩自检、样例正文行数、两档风格与 `COMMON` 的字段 |
| `tests/meme-flow.test.js` | 取梗、缓存、移除、开关恢复和状态类、非官方接口降级、失败冷却和超时后继续生成、共用在途请求、单条替换及格式修复、标题重复与条数不符的提示、换一条后同步其它卡片的提示、缺配置时打开抽屉并聚焦、实用场景开关的保存与状态类、开关改动后「换一条」仍用原批次的场景、梗名或例句带佩戴感受的过滤（联网取回与旧缓存两条路径） |
| `tests/prompt.test.js` | 事实 token 识别（含新增的价格写法与不该识别的写法）、四种输入模式、无资料时两条消息都干净、提示词结构、资料分层与否定（含「无」）、价格等价比对（75 组人工标注的价格对，改价格规则先看这张表）、固定卖点与图中元素、话术钩、单条替换、看图消息与解析、精确授权、热梗三个字段拒绝事实、Markdown 条目分隔、实用场景模式的轮换与归一、关闭时与固定样本逐字相同、热梗叠加、换一条保持场景、取梗提示词不写佩戴感受、没有例句的梗怎么列 |
| `tests/settings-drawer.test.js` | 旧风格迁移及主题、登录后缺 Key 自动开抽屉、设置保存与状态更新、标签键盘切换、焦点循环（含新增输入框）与归还、风格切换动画（圆心、柔边与遮罩的范围、时长和令牌读取、光环的摆放与淡出、过渡中点击的截断与转发、动画的收尾、上一段还在播就开始下一段、减少动态效果、不支持时直接切换、初始化不播）与图标切换 |
