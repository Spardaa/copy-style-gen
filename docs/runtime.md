## 运行与首次配置

- 直接用浏览器打开 `index.html`，或在仓库根目录运行 `python3 -m http.server`，访问终端显示的本地地址。复制逻辑见 `app.js` 的 `copyText()`，优先使用安全上下文中的 Clipboard API，失败后尝试旧式复制。缺少旧式复制接口、调用抛错或返回失败时，函数返回失败。无论结果如何，都会移除含原文的临时输入框。浏览器直连接口需要服务端允许跨域，见 `index.html` 的「模型接口」说明。
- 首次放行密码门时，`openInitialSetup()` 检测到缺 API Key 会自动打开「设置 → 模型接口」。管理维度和手动录入不需要密钥，首开时点页头「创作积累库」即可关闭设置并切页，也可点「稍后配置」回到默认工坊。未配置时重载仍会提示。`loadSettings()` 默认使用 `DEFAULT_BASE_URL`（`https://api.deepseek.com/v1`）和 `deepseek-chat`，看图模型默认 `deepseek-flash`（DeepSeek 目前只有它支持看图），两个风格的固定卖点默认为空。使用默认接口时只需填 API Key。`bindSettingsInputs()` 自动保存修改。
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
10. `workspace/sync.js` 提供目录版本、读回核对和保存状态，将文件核实与目录登记串联。
11. `workspace/tagging.js` 管理文字与图片打标的草稿、手改和过期回复。
12. `workspace/views.js` 生成列表、组合与抽屉内容，用户文字只按文本显示。
13. `workspace/media-view.js` 负责媒体显示、临时地址释放、复制、下载与文件入口。
14. `workspace/editor.js` 提供 `Workspace.createEditor()`，每次打开录入、详情或标签编辑时保留独立的编辑状态和操作编号。
15. `workspace/submission.js` 提供 `Workspace.createSubmission()`，处理提交、进度、保存结果和重试。
16. `workspace/reference.js` 管理查询图、选标、分组命中和试搭素材的释放。
17. `workspace/pairs.js` 绑定工坊卡片的两个存入入口，处理同卡锁定、两份标签和同一笔回执。
18. `workspace/browse.js` 提供 `Workspace.createBrowse()`，管理分类筛选、分批绘制、组合预览、查询试搭与返回时的浏览状态。
19. `workspace/ui.js` 提供 `Workspace.mount()`，绑定页头、浏览操作和抽屉，保存暂离的编辑会话。
20. `app.js` 检查 `window.PromptEngine` 后绑定界面、发请求、渲染结果，向扩库逻辑提供 `window.callLLM`。工坊初始化后向 `Workspace.mount()` 传入图标、复制函数与专用打标请求函数。

GitHub Pages 直接发布 main 根目录。改运行时后，`index.html` 的 20 个地址与 `media-lab/index.html` 的 2 个地址都改为同一个实际发布日版本 `?v=YYYYMMDD`，同日再发加 `-2` 等。发布前检查仓库子路径、首次访问和旧缓存回访。回退时整套页面与脚本一起回退。

`evolve.js` 的事实守卫在调用时才读 `window.PromptEngine.FACT_PATTERNS`，所以 `prompt.js` 的正则是全项目唯一的一套事实规则。

## 请求参数与本地存储

- `app.js` 的 `readCount()` 默认 5 条，范围 1～10。`readTemperature()` 默认 `0.95`，范围 0～1.5，`index.html` 滑杆步长为 `0.05`。`callLLM()` 的 `max_tokens` 为 `Math.min(8000, count * 600 + 200)`。`callLLMCore(messages, temperature, maxTokens, options)` 用非流式请求，默认每次超时 90 秒。`options.model` 存在且非空时，用它代替「模型名」输入框的值，请求体、「模型名为空」的检查和关闭思考的判断都按它来。`options.webSearch` 为真时才带联网工具。看图请求的温度是 `0.2`、`max_tokens` 为 `900`、超时 30 秒。
- `DEFAULT_BASE_URL` 为 `https://api.deepseek.com/v1`。`buildUrl()` 去掉首尾空白和末尾斜线，空值使用默认地址。已有 `/chat/completions` 后缀时直接使用，以 `/v` 加数字结尾时追加 `/chat/completions`，其余追加 `/v1/chat/completions`。
- `callLLMCore()` 对模型名用 `/^deepseek-(?:v4-)?(?:flash|pro)$/i` 匹配，命中则带 `thinking: { type: 'disabled' }`。`httpStatusHint()` 为 401／403（Key 或权限）、402（余额）、404（地址或模型）、429（频率或额度）、5xx（服务暂时不可用）补充中文提示。
- 手录文字和工坊成对打标沿用设置中的模型名。查询图、图片与图版模版用看图模型，未填时回退到工坊默认看图模型。视频、封面与短片不打标。两种请求均为温度 0.2、最多 900 tokens、超时 30 秒。`tagging` 分支禁用搜索，响应错误只给固定类别。试用库在页面内存中，刷新清空，不新增本地存储项，也没有云工具包、桶配置或云密钥。云端存储安排在第 4 步。独立的 `media-lab/index.html` 只加载目录基础脚本与媒体脚本，禁止联网请求，正式页不引用它。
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
