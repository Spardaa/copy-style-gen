## 界面、主题与设计稿

- `index.html` 的内联 `<style>` 集中定义设计令牌。公共字体与尺度、间距、状态色、动效在 `:root`，主题用 `:root[data-theme="y2k"]` 和 `:root[data-theme="luxe"]` 覆盖。运行时由 `app.js` 的 `applyStyle()` 读取 `THEME`，把 `vivid` 映射到 `y2k`、`daily` 映射到 `luxe`，同时更新开关选中态、风格说明和 favicon（`daily` 用 `assets/ssorcon-icon-blue-64.png`）。`luxe` 是蓝调轻奢：瓷白底、墨蓝文字、天蓝细线，配色取自蓝色标志；点睛色 `--line-accent` / `--line-accent-text` 只在 `luxe` 里定义，用来画细线和编号。
- 「蝶归」只由风格单选项触发。初始化、切模块、筛选都不播。`switchStyle()` 先收上一段，再用 `applyStyle()` 立即切真实主题、风格说明与 favicon，看图规则不变。动画由 Web Animations API 驱动，`--theme-wave-duration` 桌面 900ms，宽度不超过 560px 时 680ms。节奏沿用 `--theme-wave-ease`，蝶翼与轨迹颜色沿用 `--theme-wave-ring`。`--theme-wave-feather` 是旧遮罩的柔边宽度，蝶归不读取它。本步约定只改时长令牌，因此保留原定义和两档取值。
- 内联 SVG `#flight` 不接收指针事件。起点取选中图标中心，图标不可见时取选项中心。终点取页头字标宽 46%、高 40% 的位置。按页头单排、双排和手机短距离计算曲线，显色四次振翅，日常三次。路径采样同步驱动蝴蝶、尾迹和星芒。页头滚出视口后用键盘切风格，飞行层高度最小为 0，避免向 SVG 写入负值。旧字标绝对定位，前 69% 保持原色，接近落点时切到新色，不挤动标题。
- 每段维护自己的动画、监听与兜底定时器。`stopWave()` 只收当前段，旧回调不能干扰新段。按下、点击、滚动、调整大小、旋转、页面隐藏或离开时立即落定，原生事件继续到达目标，不补发点击。系统减少动效、缺少动画或 SVG 路径能力、执行异常时直接切换。
- 标志有三处（密码门 `.auth-logo`、页头 `.brand-logo`、关于面板 `.pane-logo`），每处放粉色、蓝色两张（`.logo-pink` / `.logo-blue`），由 CSS 按主题只显示一张，`luxe` 显示蓝色。两张都常驻页面，切换时不用等图片加载。
- 页头 `.masthead` 包含品牌字标、模块、风格切换和接口状态／设置入口。桌面单排，940px 及以下模块和风格在第二排，610px 及以下两者分行。密码门 `#authMask` 与 `#appWrap` 是同级节点。放行后显示 `#appWrap`，其中 `#main` 下的 `#studio` 与 `#library` 切换 hidden，默认工坊。工作台 `.columns` 左侧填素材、右侧看结果，桌面列宽为 `7fr / 9fr`。视口宽度不超过 999px 时变为单列。
- 工坊和积累库都沿用页面根滚动。预览和手机底栏用 `position: sticky` 跟随视口，无需把 `body` 设为独立滚动容器。切模块时用 `document.scrollingElement` 回到页首，缺失时回退至根节点。开抽屉时临时锁背景滚动，关闭或暂离时恢复。
- 积累库左侧列表、右侧常驻组合预览。宽度不足 780px 时，打开底栏「组合预览」把同一个 `#composition` 移入 `#sheet`，「继续挑选」回原位。窄屏在抽屉里选标签。应用后，页内摘要右侧显示「清除筛选」，长摘要截断，按钮保留完整。旋转回宽屏归还预览节点，组合和已生效筛选不丢。库抽屉与设置互斥，方向键按各自标签组处理，Tab 在抽屉里循环，Escape 关闭并归还焦点。待确认时点「先离开」、关闭按钮、遮罩或按 Escape 都保留本页的操作和草稿。从库状态栏或工坊原卡点「继续核对」打开原抽屉，点「重新核对」才查该次提交。
- 「以图找参考」在抽屉里选图、确认标签。查询时 `.match-box` 显示缩略图、可调整的当前标签和返回入口，取代普通分类与筛选。`.match-group` 分成品模版、标题、文案显示数量与命中项，卡片可加入同一组试搭。底栏与桌面沿用同一份组合预览。
- 不足 780px 时，积累库列表的保存、复制等提示在底栏 `#barNote` 暂时代替摘要，保留已选数量与预览按钮。抽屉内的「已复制」、保存提示和错误信息在标题栏下方的 `#sheetNote` 单独占一行。关闭或切换抽屉清除提示。工坊抽屉关闭后的提示和宽屏提示在视口底部用 `#notice` 显示，避开页头按钮。提示持续 2.4 秒，浮层不接收指针事件。
- 「存入素材」的五个类型均可用。文件区支持点选、拖放和换文件，选图前说明模型费用。媒体卡用小图或封面，详情显示复制和原件下载。组合里的图片与视频共用原片位，切换原片与模版只替换画面。预览中视频主动点播，窄屏底栏用小图及已选数量，收起或旋转不会启动第二个播放器。大视频未配短片时须勾选确认，详情只保留可用封面与下载。
- 状态行的「未登记文件」仅检查本页模拟存储。上传显示进度、暂停与取消。中断可补传，已完成的原件可继续登记或稍后处理。
- 积累库首页已移除「添加维度」按钮，窄屏筛选抽屉也不提供该入口。小屏幕保留「标签管理」的按钮边框。空维度显示名称和添加值提示。
- 「标签管理」抽屉顶部的 `.dim-tools` 保留「添加维度」主按钮，每个维度行保留「编辑维度」和带加号的「添加值」按钮。读屏名称包含所属维度。打开表单直接聚焦名称框，空白和同名提示就在框下方。添加时支持回车，忽略输入法组合中、键码 229 和长按重复事件。保存后回到管理列表，定位到新维度的「添加值」或刚添加的值。点「完成」返回积累库。「返回」放弃未保存的名称。两端撞名时抽屉保留输入并显示「用最新版」「按新版重做」。
- 「产品关键词」字段的标签行右侧是 `#imagePick`（上传美瞳图）。字段内依次是 `#keywords`、隐藏的文件输入 `#imageFile`、`#imageStrip.image-strip`（初始 `hidden`，内含 `#imageThumbs`、`#imageElementsBox.image-elements`（`#imageElementsLabel` 与 `#imageElements`）、`#imageRedo`）和 `#imageStatus`（`sr-only image-status`，`role="status"`）。`#imageStatus` 平时只给读屏软件读；上传被拒，或者加了图、减了图却没有自动重新看图，而原因没法用占位符显示时，才直接显示 3 秒。错误用错误色，提醒加 `is-note` 用警示色。左栏面板 `.panel-input` 是拖拽投放的目标，拖入文件时加 `is-dropping`。视口宽度不超过 560px 时缩略图占一行，元素框和重新看图按钮折到下一行。有图时生成按钮仍要留在 1440×900 的首屏内。
- `#actionRow.action-row` 的直接子元素依次是 `#memeBox`（`.meme-head` 里并排两个开关：`#memeToggle`「融入热梗」、`#sceneToggle`「实用场景」）、`#genBtn`、`#memeHint`（行首 `#memeMeta` 显示状态，末尾是刷新按钮 `#memeRefresh`）、`#memeChips`、`#sceneHint`。三种状态类 `is-off`、`is-hiding`、`is-scene` 都挂在 `#actionRow`，保持 `.action-row.is-off > .meme-hint`、`.action-row.is-hiding > .meme-chips`、`.action-row.is-scene > .scene-hint` 等直接子元素选择器。`bindMemes()` 关闭时先淡出，150ms 后收起提示与标签。`renderMemes()` 渲染可点击移除的梗。`bindScene()` 只管 `is-scene`，和热梗的状态类互不影响。
- `#sheet` 与 `#settingsModal` 是同级抽屉，各自包含 `.drawer-backdrop` 和位于其后的面板。关闭时父节点的 `hidden` 使整棵子树不参与布局和命中。打开时抽屉覆盖视口，面板宽度取 540px 与视口宽度的较小值。排查遮挡时先查命中元素所属的抽屉，再看该抽屉的隐藏状态。
- 缺少密钥时自动打开模型设置，首开提示可点「稍后配置」。仅自动打开时，模块页签位于遮罩上方并参与 Tab 循环。若面板会遮住页签，面板上沿移到页签下方。点击页签同时关闭设置并切换模块。手动打开时仍为模态抽屉。关闭按钮和 Escape 也可关闭，面板占满视口时不依赖点外侧。
- `#settingsModal` 是右侧设置抽屉，含「模型接口」「词库状态」「关于」。「模型接口」页签依次是 Base URL、API Key、模型名、看图模型、跨域说明、固定卖点。`#model` 和 `#visionModel` 都不带 `value` 属性，默认值由 `app.js` 填。固定卖点用 `.field-pair` 并排放 `#fixedVivid` 和 `#fixedDaily`。`bindSettingsDrawer()` 绑定入口和标签页方向键切换，`handleDrawerKeydown()` 处理 Escape 和抽屉内的 Tab 焦点循环，`closeSettings()` 恢复焦点。
- `#results` 初始渲染静态 `.empty` 引导。等待时 `generate()` 显示 `.status` 和 `.spin`，主生成阶段开始后约 45 秒更新提醒，约 60 秒暂停转圈。请求失败显示 `.error`。解析不到文案时 `renderResults()` 显示重试提示。结果用 `article.copy-card` 渲染，包含编号与标题、分行正文、可选 `.card-issues` 校验提示，以及「复制」「换一条」「少来点」。结果栏另有「复制全部」。卡片下方的 `.pair-actions` 并排放「存入积累库」「先改标签」和费用说明，窄屏说明换行。两种存法成功后均禁用「已存入」、隐藏「先改标签」，焦点移到原卡的「查看」。换条后的旧回执不移动新卡焦点。待确认时点「先离开」，主按钮改为「继续核对」，焦点回到该按钮。编辑抽屉按标题、正文分区，保存与取消放在固定底部。飞行中按下两个入口仍由原生点击各执行一次。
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
