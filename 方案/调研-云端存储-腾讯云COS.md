# 调研：腾讯云 COS 能否给「无服务器静态网页」当私有素材库

- 调研日期：2026-12-12。**本文所有来源 URL 的访问日期均为 2026-12-12。**
- 采信范围：仅腾讯云官方文档（cloud.tencent.com/document）。官方定价中心（buy.cloud.tencent.com/price/cos）是 JS 渲染页面，抓不到价格表格，因此单价取自官方文档计费案例中给出的刊例价（文档同时注明"实际费用以用户使用时腾讯云官网价格、购买页、控制台展示及实际账单为准"）。核实不到的项写「未核实」。
- 使用场景：GitHub Pages 上的零构建静态页，浏览器直连 COS 私有读写素材（小 JSON 索引、单张最大约 50MB 的图片、单个 1–2GB 的视频），用户一人多设备（Mac、另一台电脑、iPad、iPhone），中国大陆访问，总量按 10GB 估、最多 50GB。

## 总结论

**能用。** cos-js-sdk-v5 可以用 `<script>` 直接引入不经过构建；私有读取用预签名 URL，有效期用永久密钥签时官方未设上限。真正要权衡的是三件事：2024 年起新建桶的默认域名强制下载、不能在浏览器里内联预览（要内联预览必须绑已备案的自定义域名）；前端安全的临时密钥方案需要一个后端（云函数），云函数前三个月免费之后按量计费；外网下行流量 0.5 元/GB 是费用大头。

---

## 一、浏览器直传：SDK 引入与 CORS

**结论：支持。** 官方快速入门明确：在 `<script>` 标签引用 SDK 时，SDK 占用全局变量名 `COS`，通过构造函数创建实例，无需打包构建。

- 官方给出的引入地址（两条，建议下载到本地或用 jsDelivr）：
  - GitHub：`https://github.com/tencentyun/cos-js-sdk-v5/blob/master/dist/cos-js-sdk-v5.min.js`
  - CDN：`https://cdn.jsdelivr.net/npm/cos-js-sdk-v5/dist/cos-js-sdk-v5.min.js`
- 浏览器要求："JavaScript SDK 需浏览器支持基本的 HTML5 特性（支持 IE10 以上浏览器）"。
- SDK 上传相关默认值：`SliceSize` 默认 1MB（超过则走分块上传）、`ChunkSize` 默认 1MB、`FileParallelLimit` 默认 3、`ChunkParallelLimit` 默认 3。1–2GB 的视频交给 SDK 的分块上传即可。

**CORS 配置**（COS 控制台按桶设置）。官方字段说明和建议：

| 字段 | 官方说明 | 本场景建议值 |
| --- | --- | --- |
| 来源 Origin | 支持具体域名（如 `http://www.example.com`）、二级泛域名（`http://*.example.com`，每行一个 `*`）、`*` 表示全部允许但"不推荐" | 填 GitHub Pages 域名，如 `https://<用户名>.github.io`；每行一个 |
| 操作 Methods | 支持 GET、PUT、POST、DELETE、HEAD，可多选 | GET、PUT、POST、HEAD（需要删除对象再加 DELETE） |
| Allow-Headers | "Header 容易遗漏，没有特殊需求的情况下，建议设置为 `*`，表示允许所有" | `*` |
| Expose-Headers | 返回 COS 常用 Header，"默认推荐填写 ETag"；不允许通配符 | `ETag` |
| 超时 Max-Age | OPTIONS 预检结果缓存秒数，"数值必须为正整数，例如600" | `600` |

- 注意两点（官方原文）：AJAX 开了 `xhr.withCredentials = true` 时不允许配 `*`，要配具体域名；若同一域名既有 CORS 又有非 CORS 请求，可开启 `Vary: Origin`，但"可能会造成浏览器缓存或者 CDN 回源增加"。
- 本地开发用 `http://localhost:8000`（python http.server）时把 localhost 源也加进 Origin 即可；用 `file://` 直接打开时浏览器 Origin 为 `null`，官方文档未覆盖此场景（**未核实**），稳妥做法是本地也走 localhost。

来源：
- https://cloud.tencent.com/document/product/436/11459 （JavaScript SDK 快速入门）
- https://cloud.tencent.com/document/product/436/13318 （设置跨域访问）

## 二、凭据：永久密钥、临时密钥、最小权限子账号

**结论：浏览器里技术上可以直接用永久 SecretId/SecretKey 签名，官方明确反对，正式环境推荐临时密钥；临时密钥必须有后端（官方 STS SDK / 云 API），无自有服务器时可用腾讯云云函数承载。**

- 官方警告（快速入门原文）："由于固定密钥放在前端会有安全风险，正式部署时我们推荐使用临时密钥的方式"；"您可以使用腾讯云的永久密钥来进行开发阶段的本地调试。由于该方式存在泄露密钥的风险，请务必在上线前替换为临时密钥的方式。"（永久密钥方式在文档中标注"仅测试"）。
- 手写签名完全可行：官方「请求签名」给出完整算法，是基于 HMAC-SHA1 的自定义方案，伪代码为：
  ```
  KeyTime = [Now];[Expires]
  SignKey = HMAC-SHA1([SecretKey], KeyTime)
  HttpString = [HttpMethod]\n[HttpURI]\n[HttpParameters]\n[HttpHeaders]\n
  StringToSign = sha1\nKeyTime\nSHA1(HttpString)\n
  Signature = HMAC-SHA1(SignKey, StringToSign)
  ```
  最终 Authorization 由 `q-sign-algorithm`、`q-ak`(SecretId)、`q-sign-time`、`q-key-time`、`q-header-list`、`q-url-param-list`、`q-signature` 拼接。文档未规定签名有效期（KeyDuration）上限。这套 HMAC-SHA1 运算浏览器 WebCrypto（SubtleCrypto）原生支持，可以不用 SDK 手写。官方还提供在线签名工具 cos5.cloud.tencent.com/static/cos-sign/。
- 临时密钥（STS）：官方文档说明获取方式为 COS STS SDK 或 STS 云 API，流程是"用户服务器使用永久密钥身份，向 STS 服务器申请临时密钥"，再下发给客户端；**官方文档没有纯前端获取临时密钥的途径**。临时密钥有效期范围"30min - 36h"，可传 policy 参数进一步收紧权限。
  - 无自有服务器的替代：腾讯云云函数（SCF）。官方免费额度文档：开通使用云函数前三个月的用户每月免费"100万次调用、100万GBs 资源使用量、2GB 外网出流量"（个人高级版或个人标准版套餐包二选一，总价值最高 115.34 元/月）；"三个月后每月不再享受免费试用额度，采用按量计费模式"。第三个月之后的按量单价数字未在官方免费额度页列出（**未核实**，需查 SCF 定价页 buy.cloud.tencent.com/price/scf）。STS 取密钥是极轻量调用，但代价是多出一个要维护的云函数组件，与"以后也不加服务器"的前提冲突，需要拍板。
- **最小权限子账号策略**（CAM 自定义策略，JSON 格式；action 写法与 resource 六段式均出自官方文档）：

```json
{
  "version": "2.0",
  "statement": [
    {
      "effect": "allow",
      "action": [
        "name/cos:GetObject",
        "name/cos:HeadObject",
        "name/cos:PutObject",
        "name/cos:GetBucket",
        "name/cos:OptionsObject"
      ],
      "resource": [
        "qcs::cos:ap-guangzhou:uid/1250000000:examplebucket-1250000000/*"
      ]
    }
  ]
}
```

  - `resource` 六段式格式：`qcs::cos:<地域>:uid/<APPID>:<桶名-APPID>/*`，官方示例 `["qcs::cos:ap-guangzhou:uid/1250000000:examplebucket-1250000000/*"]`；可缩到前缀如 `examplebucket-1250000000/folder/*`，或按后缀 `/*.txt`。
  - 需要删除对象时加 `name/cos:DeleteObject`；SDK 走分块上传时还需要分块相关 action（如发起/上传分块等，官方文档只列了"部分操作"，完整清单在 CAM 操作列表，**未逐项核实**）。
  - 官方在策略语言文档开头警告：不要直接授予 `resource:*` 或 `action:*`，要按最小权限原则授权。

来源：
- https://cloud.tencent.com/document/product/436/11459 （快速入门：getAuthorization、永久密钥警告、SDK 默认参数）
- https://cloud.tencent.com/document/product/436/68283 （使用临时密钥访问 COS）
- https://cloud.tencent.com/document/product/583/12282 （云函数免费试用额度）
- https://cloud.tencent.com/document/product/436/7778 （请求签名）
- https://cloud.tencent.com/document/product/436/18023 （访问策略语言概述）
- https://cloud.tencent.com/document/product/436/11714 （授权子账号访问 COS）

## 三、私有读取：预签名 URL

**结论：浏览器端可生成，私有桶读取全部走预签名 URL。**

- 生成方式：JS SDK 对象级方法（getObjectUrl，`Sign: true` 时返回带签名的 URL）；或按「请求签名」算法手写（把 HTTP 方法、路径等按规则算 HMAC-SHA1 拼 query 参数即可，GET 下载可用）。
- 有效期（官方原文）："永久密钥不会过期，预签名 URL 的有效期取决于您设置的签名有效期。"文档未给出永久密钥方式的有效期上限；官方建议"所生成的签名有效时长设置为完成本次上传或下载操作所需的最短期限"。
- 用临时密钥签时："临时密钥最长为 36 小时，预签名 URL 的有效期会取您设置的签名有效期和临时密钥有效期的最小值"，即最长 36 小时。
- 官方建议："在前端直传的场景中，经常需要使用到临时密钥"；预签名场景"建议用户使用临时密钥生成预签名"。

来源：
- https://cloud.tencent.com/document/product/436/68284 （使用预签名 URL 访问 COS）
- https://cloud.tencent.com/document/product/436/7778 （请求签名）

## 四、价格（中国大陆、标准存储）与月费测算

**单价表**（除标注外均为官方文档计费案例给出的刊例价；完整阶梯表在 JS 渲染的定价中心，**未核实**到逐档数字）：

| 计费项 | 价格 | 备注 |
| --- | --- | --- |
| 标准存储容量 | 0.118 元/GB/月（广州刊例价） | 按日结算，日刊例价 = 月刊例价/30；各阶梯区间**未核实** |
| 外网上行流量 | 免费 | 官方流量费用表标注"免费" |
| 外网下行流量 | 0.5 元/GB（官方广州/国内案例） | 完整阶梯**未核实** |
| 内网上/下行流量 | 免费 | 同地域腾讯云产品之间 |
| CDN/EdgeOne 回源流量 | **未核实** | 官方称由 COS 收取、以定价中心为准；原计费示例文档已下线 |
| 请求费用（标准存储） | 0.01 元/万次（官方案例，读写混计） | 公式：每万次单价 × 日累计请求次数 / 10000 |
| 数据取回费用 | 标准存储不收 | 官方原文："低频和归档存储类型下载时会计算该项费用" |
| 免费额度 | 新用户（个人）50GB 标准存储容量包，有效期 6 个月（180 天），开通 COS 起自动发放 | "不可抵扣非标准存储容量计费项，例如低频存储容量、归档存储容量、请求次数、流量等" |
| 最低消费 | 官方计费文档未见最低消费条款 | **未核实**到明确的"无最低消费"声明 |

**月费测算**（按上面已核实单价；请求按每月 1 万次估算，网页单人使用通常远低于此）：

档一：存 10GB、每月下行 5GB
- 存储：0.118 × 10 = **1.18 元**
- 外网下行：0.5 × 5 = **2.50 元**
- 请求：0.01 ×（10000/10000）= **0.01 元**
- **合计 ≈ 3.69 元/月**；开通后前 6 个月有 50GB 免费容量包，期间存储费为 0，**≈ 2.51 元/月**。

档二：存 50GB、每月下行 10GB
- 存储：0.118 × 50 = **5.90 元**
- 外网下行：0.5 × 10 = **5.00 元**
- 请求：**0.01 元**（同上估算）
- **合计 ≈ 10.91 元/月**。

费用大头是外网下行流量（0.5 元/GB），视频素材反复下载会明显放大这一项；上传方向不收流量费。

来源：
- https://cloud.tencent.com/document/product/436/53863 （流量费用：上行免费、内网免费、0.5 元/GB 案例、0.118 元/GB/月 案例）
- https://cloud.tencent.com/document/product/436/53482 （存储容量费用：广州 0.118 元/GB/月刊例价）
- https://cloud.tencent.com/document/product/436/36522 （按量计费：请求公式、数据取回仅低频/归档）
- https://cloud.tencent.com/document/product/436/6240 （免费额度）
- https://cloud.tencent.com/document/product/436/16871 （计费概述：五类计费项、按日结算）

## 五、规格限制

| 项目 | 官方数值 |
| --- | --- |
| 单个对象上限 | 简单上传（PUT Object）5GB；分块上传 48.82TB（API/SDK）；控制台上传 512GB |
| 分块规格 | 块大小 1MB–5GB，最后一个块可小于 1MB，分块数 1–10000 |
| 对象键长度 | 1–850 字节 |
| 存储桶数量 | 每主账号默认上限 200 个 |
| List Objects（GET Bucket） | max-keys"默认值为1000，最小为0，最大为1000"；支持 prefix、delimiter 翻页（IsTruncated / NextMarker / marker） |
| 1–2GB 视频怎么传 | 简单上传在 5GB 之内可行；SDK 默认 SliceSize=1MB，超过即自动分块上传（分块并行、可重试），弱网更稳 |

来源：
- https://cloud.tencent.com/document/product/436/14518 （规格与限制）
- https://cloud.tencent.com/document/product/436/7734 （GET Bucket 列出对象）
- https://cloud.tencent.com/document/product/436/11459 （SDK 分块默认参数）

## 六、多设备同步：条件写入与版本控制

**结论：防"同名覆盖"有官方参数 `x-cos-forbid-overwrite`；按 ETag 匹配的条件写（If-Match / If-None-Match）在 PUT Object 的请求头清单里不存在，即不支持。版本控制支持，功能本身不收费，但历史版本照常占存储、收存储费。**

- `x-cos-forbid-overwrite: true`（PUT Object 专用请求头）："针对未开启版本控制的存储桶……表示禁止覆盖同名 Object"；官方案例显示同名冲突时返回 **409 Conflict，错误码 FileAlreadyExists**。两个关键限制：版本控制开启后该头部无效；它只防覆盖，不能做"内容没变才写"的乐观锁。
- If-Match / If-None-Match：PUT Object 官方请求头（常规、专用、ACL、SSE 四组）中均无此参数。若要 ETag 级乐观锁，目前官方接口没有直接支持（**未核实**其他接口是否有等价物）。
- 版本控制：支持开启/暂停；"一旦您对存储桶启用了版本控制，它将无法返回到未启用版本控制状态"；未指定版本删除时插入"删除标记"；"对象的历史版本的数量无限制"；计费原文："由于开启版本控制后，对象的历史版本会占用存储空间，因此这些历史版本的对象同样收取存储容量费用"（功能本身无单独费用）。官方建议配生命周期规则定期清理历史版本。
- 多设备防覆盖的可行组合（方案建议，供拍板）：
  1. 索引写「版本化文件名」（如 `index/20261212153000-xxxx.json`），读的时候 GET Bucket 按 prefix 取最新一条——无并发冲突，旧索引天然是备份；
  2. 未开版本控制的桶用 `x-cos-forbid-overwrite: true`，写失败即重读合并——实现最简单，但丢掉"最后写入者赢"以外的保护；
  3. 开版本控制 + 读最新版本——历史可回滚，代价是每次覆盖都累积存储费。

来源：
- https://cloud.tencent.com/document/product/436/7749 （PUT Object：x-cos-forbid-overwrite、409 案例、请求头清单无 If-Match）
- https://cloud.tencent.com/document/product/436/19884 （版本控制配置）

## 七、开通门槛

- **实名认证：必须。** 官方实名认证概述：腾讯云账号需完成实名认证才能购买和使用云产品（个人/企业两种类型）。
- **ICP 备案：用默认存储桶域名（`<桶名-APPID>.cos.<地域>.myqcloud.com`）不需要用户自己备案**（官方对默认域名访问无备案要求条款；备案要求出现在"自定义域名"路径上——存储桶概述写明绑定自定义域名至腾讯云国内 CDN 加速平台需要"已备案"的自定义域名）。**但有一个 2024 年新规直接影响使用体验**：自 2024-01-01 起，对新建存储桶——不支持 path-style 域名；"使用默认域名时任意类型文件不支持预览而是直接下载"（响应加 `x-cos-force-download: true` 和 `Content-Disposition: attachment`）；apk/ipa 直接 403（DownloadForbidden）。存量桶（2024-01-01 前创建）不受影响。也就是说：新桶里存的图片/视频，即使拿到预签名 URL，浏览器也不会内联显示，一律触发下载；要在网页内预览必须绑定自定义域名（自定义域名需注册、备案）。官方该通知页面未直接写"备案"字样，备案要求出自自定义域名相关文档（**默认域名 100% 免备案的官方逐字声明未核实到**，仅未见任何要求备案的条款）。
- **最低消费：未核实到官方最低消费条款**；计费概述仅说明按量计费（按日结算）与资源包两种方式，另有新用户 6 个月 50GB 免费容量包。

来源：
- https://cloud.tencent.com/document/product/378/3629 （实名认证概述）
- https://cloud.tencent.com/document/product/436/96243 （COS 存储桶域名使用安全管理通知，2024 年 1 月施行）
- https://cloud.tencent.com/document/product/436/13312 （存储桶概述：自定义域名需已备案）
- https://cloud.tencent.com/document/product/436/102509 （存储桶切换自定义域名）
- https://cloud.tencent.com/document/product/436/16871 （计费概述）

## 八、需要拍板的问题

1. **预览还是下载。** 新桶默认域名强制下载：做「点开即下载」的素材库可以完全免备案、免自定义域名；想要在网页里直接内联预览图片/视频，就必须买域名并完成 ICP 备案后绑定自定义域名——这与"不加服务器、不引入流程"的取舍需要用户定。
2. **凭据放哪。** 三选一：(a) 前端放最小权限子账号永久密钥（最简单，官方明说有泄露风险，建议密钥只授单个桶、泄露可随时在 CAM 换密钥）；(b) 云函数做 STS 临时密钥服务（最符合官方建议，但违背"无服务器"前提，且云函数三个月后按量计费）；(c) WebCrypto 手写永久密钥签名（同 a 的密钥泄露面，只是少引一个 SDK）。
3. **预签名有效期策略。** 永久密钥签的 URL 无官方上限，但官方建议"最短期限"；设多长（几分钟够下载一张图？几小时够拉一个 2GB 视频？）需要定。
4. **索引防覆盖机制。** 版本化文件名 / x-cos-forbid-overwrite / 版本控制三种路线（见第六节），影响多设备并发写索引的可靠性。
