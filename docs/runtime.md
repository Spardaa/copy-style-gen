## 运行与首次配置

- 直接用浏览器打开 `index.html`，或在仓库根目录运行 `python3 -m http.server`，访问终端显示的本地地址。复制逻辑见 `app.js` 的 `copyText()`，优先使用安全上下文中的 Clipboard API，失败后尝试旧式复制。缺少旧式复制接口、调用抛错或返回失败时，函数返回失败。无论结果如何，都会移除含原文的临时输入框。浏览器直连接口需要服务端允许跨域，见 `index.html` 的「模型接口」说明。
- 标签页首次放行密码门时，`openInitialSetup()` 检测到缺 API Key 会自动打开「设置 → 模型接口」。管理维度和手动录入不需要密钥，首开时点页头「创作积累库」即可关闭设置并切页，也可点「稍后配置」回到默认工坊。同一标签页重载后回到上次的模块，不自动再弹设置。`loadSettings()` 默认使用 `DEFAULT_BASE_URL`（`https://api.deepseek.com/v1`）和 `deepseek-chat`，看图模型默认 `deepseek-flash`（DeepSeek 目前只有它支持看图），两个风格的固定卖点默认为空。使用默认接口时只需填 API Key。`bindSettingsInputs()` 自动保存修改。
- 上传美瞳图是可选的，见「上传美瞳图与看图」。
- `assets/` 提供正式页面使用的品牌字标和 favicon：粉色标志 `ssorcon-logo.png`（835×550）、蓝色标志 `ssorcon-logo-blue.png`（622×420），各配一个 64px 图标。`原型/` 保存独立的设计稿和本地 PNG 资源。原型 HTML 自带主题切换和示例状态的演示脚本，正式页面的请求、热梗、看图与词库由运行时脚本实现。

## 脚本加载顺序

`index.html` 的 `<head>` 中有一段内联脚本，先从 `localStorage` 读取 `style` 来设置根节点的 `data-theme`。`daily` 或旧值 `sakura_red` 使用 `luxe`，其他值使用 `y2k`。读取失败时沿用 HTML 根节点的 `y2k`。

保持页面底部脚本顺序，依赖通过 `window` 传递。

1. `styles/common.js` 初始化 `window.STYLES`，并定义 `window.COMMON`。
2. `styles/vivid.js` 注册 `window.STYLES["vivid"]`。
3. `styles/daily.js` 注册 `window.STYLES["daily"]`。
4. `evolve.js` 初始化时用 `window.COMMON` 和完整的 `window.STYLES` 载入或播种词库，挂载 `window.EVOLVE`。
5. `prompt.js` 挂载 `window.PromptEngine`，组装提示词时通过 `window.EVOLVE.sample()` 取样。
6. `auth.js` 根据本地登录状态控制密码门和工作台的显示。
7. `workspace/catalog.js` 建立 `window.Workspace`，提供随机编号、目录、标签迁移和编辑差异。
8. `workspace/media.js` 做文件检查、缩图、本机取封面、短预览和分块读取。
9. `workspace/files.js` 提供模拟分块存储、校验、补传与盘点，按文件编号保存 Blob 引用。
10. `workspace/sync.js` 提供目录版本、读回核对和保存状态，处理列表延迟，将文件核实与目录登记串联。
11. `workspace/tagging.js` 管理文字与图片打标的草稿、手改和过期回复。
12. `workspace/views.js` 生成卡片、标记按钮与抽屉内容，用户文字只按文本显示。
13. `workspace/media-view.js` 负责媒体显示、临时地址释放、复制、下载与文件入口。
14. `workspace/editor.js` 提供 `Workspace.createEditor()`，每次打开录入、详情或标签编辑时保留独立的编辑状态和操作编号。
15. `workspace/submission.js` 提供 `Workspace.createSubmission()`，处理提交、进度、保存结果和重试。
16. `workspace/reference.js` 管理查询图、选标、分组命中和临时图的释放。
17. `workspace/pairs.js` 绑定工坊卡片的两个存入入口，处理同卡锁定、两份标签和同一笔回执。
18. `workspace/marks.js` 管理标记的本机记录、目录核对、分段展示、清空确认和文字拼接。
19. `workspace/browse.js` 提供 `Workspace.createBrowse()`，管理分类筛选、分批绘制、标记面板、找参考与返回时的浏览状态。
20. `assets/cos/cos-js-sdk-v5.min.js` 提供 `window.COS`。脚本加载失败只停云连接。
21. `workspace/cos.js` 封装低层 SDK、签名、网络边界与固定错误类别。
22. `workspace/cos-files.js` 处理分块、核验、媒体盘点、取回和原件下载。
23. `workspace/cos-store.js` 处理目录列表、格式检查、首次建库和隔离测试。
24. `workspace/cloud.js` 管理配置草稿、测试、保存、断开和各标签页失效。
25. `workspace/cloud-history.js` 管理恢复预览、抢写、核对和第二台设备复查。
26. `workspace/ui.js` 提供 `Workspace.mount()`，绑定页头、浏览操作和抽屉，保存暂离的编辑会话。
27. `app.js` 检查 `window.PromptEngine` 后绑定界面、发请求、渲染结果，向扩库逻辑提供 `window.callLLM`。工坊初始化后向 `Workspace.mount()` 传入图标、复制函数与专用打标请求函数。

GitHub Pages 直接发布 main 根目录。改运行时后，`index.html` 的 27 个地址与 `media-lab/index.html` 的 2 个地址都改为同一个实际发布日版本 `?v=YYYYMMDD`，同日再发加 `-2` 等。发布前检查仓库子路径、首次访问和旧缓存回访。回退时整套页面与脚本一起回退。

`evolve.js` 的事实守卫在调用时才读 `window.PromptEngine.FACT_PATTERNS`，所以 `prompt.js` 的正则是全项目唯一的一套事实规则。

## 请求参数与本地存储

- `app.js` 的 `readCount()` 默认 5 条，范围 1～10。`readTemperature()` 默认 `0.95`，范围 0～1.5，`index.html` 滑杆步长为 `0.05`。`callLLM()` 的 `max_tokens` 为 `Math.min(8000, count * 600 + 200)`。`callLLMCore(messages, temperature, maxTokens, options)` 用非流式请求，默认每次超时 90 秒。`options.model` 存在且非空时，用它代替「模型名」输入框的值，请求体、「模型名为空」的检查和关闭思考的判断都按它来。`options.webSearch` 为真时才带联网工具。看图请求的温度是 `0.2`、`max_tokens` 为 `900`、超时 30 秒。
- `DEFAULT_BASE_URL` 为 `https://api.deepseek.com/v1`。`buildUrl()` 去掉首尾空白和末尾斜线，空值使用默认地址。已有 `/chat/completions` 后缀时直接使用，以 `/v` 加数字结尾时追加 `/chat/completions`，其余追加 `/v1/chat/completions`。
- `callLLMCore()` 对模型名用 `/^deepseek-(?:v4-)?(?:flash|pro)$/i` 匹配，命中则带 `thinking: { type: 'disabled' }`。`httpStatusHint()` 为 401／403（Key 或权限）、402（余额）、404（地址或模型）、429（频率或额度）、5xx（服务暂时不可用）补充中文提示。
- 手录文字和工坊成对打标沿用设置中的模型名。查询图、图片与图版模版用看图模型，未填时回退到工坊默认看图模型。视频、封面与短片不打标。两种请求均为温度 0.2、最多 900 tokens、超时 30 秒。`tagging` 分支禁用搜索，响应错误只给固定类别。无云配置时积累库在页面内存中，刷新清空。独立的 `media-lab/index.html` 只加载目录基础脚本与媒体脚本，禁止联网请求，正式页不引用它。
- `sessionStorage` 只记录 `ssorcon.module`（`studio` 或 `library`）和 `ssorcon.settingsClosed`（关闭过设置记为 `1`）。放行后记下初始模块，切页时更新。恢复积累库沿用进库查新，已连云端时重新读目录。标签页存储不可读写时仍可使用当前页面，重载后可能无法恢复位置。素材、草稿、标记和预览不会写入这两项。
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
  | `ssorcon.marks` | `app.js` 仅向工作台提供本项读写，`workspace/marks.js` 仅保存条目编号和标记时间，清理规则见[本机标记](workspace.md#本机标记) |
  | `ssorcon.cos.config` | `app.js` 仅向云设置提供本项读写，`workspace/cloud.js` 按整套配置读写和核验 |
  | `meme_cache_v1` | `app.js` 的 `loadMemeCache()`、`fetchMemes()` |

## 云端存储

- 在可信设备使用专用子账号。站点本地存储未加密，同一 Pages 主机的其他脚本也可能访问。按[开通清单](cos-setup.md)填写完整桶名、地域、SecretId、SecretKey，测试先读，经确认后才在 `ssorcon/test/` 写入并读回。通过后点保存，整套替换并读回验证。配置的 JSON 只有 `Bucket`、`Region`、`SecretId`、`SecretKey` 四项。密钥不经 COS 同步。重新打开可用已存值，模型设置、密码门和自演化词库都独立。
- 断开后可重新连接，忘记密钥会断开并清除两项密钥，保留桶名、地域、模型设置和云文件。读取或写入失败不显示成功。切库前先核对未完成任务。页面通过 storage 事件及从前进后退缓存恢复时重读配置，立即撤销旧连接。另一页有草稿或待确认任务时会先询问，取消切换可保留当前页内容，稍后到云端存储点「应用当前配置」。本机云配置损坏时先点「忘记密钥」，再填写、测试和保存。不同设备与浏览器要分别处理。
- 换钥先创建同一子账号的新密钥，逐台测试并保存，确认读写正常后禁用旧密钥。怀疑泄露先禁用、核查记录和费用，再逐台更新。超过 90 天未用会被自动禁用，授权报错先核查这项。
- 固定使用 [npm 发布包 cos-js-sdk-v5 1.10.1](https://registry.npmjs.org/cos-js-sdk-v5/-/cos-js-sdk-v5-1.10.1.tgz) 的 `dist/cos-js-sdk-v5.min.js`，160241 字节，SHA-256 为 `16a5fa25ad090647e9e5e928fb260e5a9d8ddf8a063cedb5a3a7cbc2105a66e7`。npm 标为 ISC，随包 LICENSE 正文为 MIT，原文随脚本放在 `assets/cos/`。禁止临时加载外站脚本。
- 关闭日志、上报、切备用域名和自动校时。仅允许由桶名和地域拼成的默认 HTTPS 主机，fetch 禁止跳转、缓存和浏览器凭据。低层分块与简单上传绕开任务缓存，续传状态只留本页。读请求与单块上传可由 SDK 有限重试，模拟 503 最多共 4 次。目录、发起分块和合并不叠加重试，丢回信精读目标。页面报错不含响应正文、文件名、密钥或签名网址。
- 目录首次读取依据列表。最高版号只在当前连接的内存中保留。普通查新连续两次列不到已知版本时，直接按已知最高版号下载并核验。写前查新遇到列表落后，最多额外列 4 次，本轮主动等待上限 2.2 秒，含 409 后重新比较时的等待。网络请求耗时另计。超时暂停并提示「云端目录还没更新，请稍后重试。」重试仍比较差异、禁止覆盖并读回核对。见[云端读写与找回](workspace.md#云端读写与找回)。
- **网络失败时浏览器自身可能在控制台打印取回用的签名地址，其中含 SecretId，页面代码无法拦截。** 不要分享网络记录、控制台截图或带签名的链接。
- 单次请求等待响应或连续 90 秒没有收到新数据会中止，收到非空数据就重计，每次请求总计最多 30 分钟。无法逐段观察响应体的旧浏览器在收到响应头后只受总时限约束。关闭预览或切换画面会中止对应原图、视频或短片的取回。
- 恢复历史目录的复查码只用于两次独立读取的核对。同一台设备的第二个标签页也能通过，页面无法证明设备独立，实际验收仍要由本人使用另一台设备。
- 使用从未开启版本控制的私有桶。2026-12-13 控制台实测 CAM 自定义策略和桶策略都用实际地域和 `uid/<APPID>`。桶策略采用 `appid/` 会报参数错误，改用 `uid/` 后成功解析允许和禁止两条。按清单限制 `cos:prefix`，桶策略强制 PutObject、InitiateMultipartUpload、CompleteMultipartUpload 的 `cos:x-cos-forbid-overwrite` 为字符串 `true`。UploadPart 单块上传不带防覆盖头。网页不调用复制或删除成品接口。只授予取消未完成分块所需的 AbortMultipartUpload。
- 2026-12-13 真桶观察到已有目录前缀的列表可能落后写入约 2 秒。本次修复仅离线模拟，真桶需复验写后立即移除、改另一条标签、刷新及双端抢写。其余项目见[首日清单](tests.md#接云首日待验清单)。发布前独立只读复核新目录格式、影响及回退方案。异常先停库写入，整体回退同一版本的页面与脚本，保留全部云文件。
