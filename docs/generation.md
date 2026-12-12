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

## 热梗联网与缓存

- 只有 `shouldUseWebSearch()` 判定请求明确开启联网，且规范化 URL 的 `hostname` 恰好为 `api.deepseek.com` 时，`callLLMCore()` 才在 Chat Completions 请求体中附 `tools: [{ type: 'deepseek_web_search' }]`，由 DeepSeek 服务端执行搜索。
- `fetchMemes()` 用 20 秒超时、温度 `0.3`、`max_tokens` 为 `1200`；成功后将 `{fetchedAt, items}` 写入 `meme_cache_v1`。`loadMemeCache()` 读取时再次过滤，`isFreshMemeCache()` 以 24 小时为新鲜期。开关偏好键为 `meme`，`1` 开、`0` 关，默认关。
- `bindMemes()` 恢复开启偏好时，初始化仅展示新鲜缓存或提示生成时获取。开启开关、生成及单条重生成可通过 `ensureMemes()` 复用同一个在途请求。DeepSeek 官方地址通常复用新鲜缓存，手动刷新会绕过新鲜缓存与失败冷却。失联或过滤后没有可用条目时，显示取梗失败提示并继续生成，自动取梗冷却 5 分钟，修改接口配置清除冷却。
- 非官方接口走缓存降级，已有可用缓存时可使用，含超过 24 小时的缓存。无缓存时提示当前接口不支持联网取梗，文案生成继续。

## 工作台切换

- 切模块只切换可见性，不重新初始化工坊。进行中的生成仍渲染到原结果栏。积累库里的风格标签不改变生成风格，页头风格切换仍按原手改保护规则处理工坊图片。
- 工坊上传只保留在 `state.images`。积累库的选图、查询图和预览都不会写入这里或 `#imageElements`。工坊有图且元素未经手改时，切风格仍重新看图。

## 结果卡存入

- 工坊用 `data-action` 标识复制、换一条、少来点、直存、先改标签和查看。点击存入时按这张卡复制标题、正文行、生成时的 `state.resultStyle` 和事实提示。生成后切主题不改变卡片的生成风格。
- `describeIssues()` 从现有整批校验结果按序号提取七类未授权事实，保存在每张卡的 `factNotices`。条数、结构、重复标题和占位符仍显示原提示，不进入这个数组。换条重做整批校验，替换该卡并同步其他卡的数组。新卡没有旧卡的回执。
- 「存入积累库」打标成功即提交，只有读回核实后显示「已存入」与「查看」。「先改标签」在抽屉分别调整，两条一起保存。任一路径成功后，原卡隐藏「先改标签」并禁止再次存入。通过「查看」到库内详情改标签。暂离待确认的任务可从原卡「继续核对」返回，不重发打标或登记。失败或缺配置保留原卡和草稿。存入及库内复制均不写工坊词库反馈，复制文字共用 `copyText()`。
