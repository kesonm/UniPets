# PetCloud API

基础地址为 `/api`。请求和错误使用 JSON，错误格式为 `{ "error": "可显示的错误描述" }`。资源 ID 使用 UUID。网页通过 HttpOnly Cookie 鉴权，写请求需来自 `FRONTEND_ORIGINS` 中的来源。

注册、登录向所有访客开放。个人宠物、素材和记忆查询均限制为当前用户。访问别人的资源统一返回 404。素材文件通过鉴权接口读取。

微信小程序通过 `uni.login` 获取临时凭证，携带 `X-PetCloud-Client: miniprogram` 向 `/auth/wechat` 提交 JSON。服务端调用微信 `code2Session`，按 AppID 与 OpenID 匹配账号，签发有效期 7 天的宠云令牌。小程序读写私有资料或下载图片时使用 `Authorization: Bearer <token>`。`/h5/` 路径下的社区和业务接口同样向小程序提供 JSON。

| 方法 | 路径 | 用途 / 请求字段 |
|---|---|---|
| GET | /health | MySQL 连通性 |
| POST | /auth/register | username, password, displayName? |
| POST | /auth/login | username, password |
| POST | /auth/wechat | 小程序发送一次性 `code` 和 `mode: "login"`。已有账号返回 200 和 `{ user, token }`，新用户返回 200 和 `{ needsRegistration: true }`。用户确认后，使用新的 `code` 和 `mode: "register"` 提交可选的 `displayName`、`avatarImage`。创建成功返回 201 和 `{ user, token }`。若账号已存在则返回 200，沿用已保存的资料。旧客户端可省略 `mode`，自动登录或注册。 |
| GET | /auth/me | 当前账号，`publicId` 为固定的 6 位用户 ID |
| POST | /auth/logout | 撤销当前会话 |
| PATCH / PUT | /auth/profile | displayName |
| PUT | /auth/profile/avatar | avatarImage（JPG/PNG/WebP data URL，解码后不超过 8 MB），displayName?，返回更新后的账号 |
| GET | /auth/profile/avatar | 下载本人头像，响应为 WebP。未设置头像时返回 404 |
| POST | /auth/password | currentPassword, newPassword；撤销所有会话 |
| GET | /dashboard | 当前账号的档案、素材、记忆统计，`generationEnabled` 为 `false` |
| GET / POST | /pets | 列出本人档案 / 新建普通档案，必填 `name`、`species`，每个账号最多 3 份 |
| GET | /pets/identity | 返回已启用的 `species`、`scanVersion: 2` 和本人待补录的 `legacyPetIds` |
| POST | /pets/identity/scans | 提交 `species`（dog 或 cat）与 `mode`。enroll 登记、upgrade 补录、verify 核验须传本人 `petId`，identify 查找本人宠物须省略。返回 `scanId`、`requiredFrames`、`expiresAt` |
| POST | /pets/identity/scans/:scanId/frames | 逐张提交 `nosePrintImage`（JPG/PNG/WebP data URL，解码后最多 8 MB）。返回 `accepted`、`requiredFrames`、`ready` 和可选的 `feedback`，不合格的照片不计数 |
| POST | /pets/identity/scans/:scanId/finish | 收齐后发送 `{}`。成功为 enrolled、upgraded、verified 或 identified，并返回本人 `pet` 的 id、name、identityNumber。duplicate、ambiguous、no_match、recapture 只返回状态和提示 |
| DELETE | /pets/identity/scans/:scanId | 发送 `{}` 取消未完成的扫描，成功返回 204。每个账号在同一进程只保留一次扫描，5 分钟过期 |
| POST | /pets/identity 或 /pets/:id/identity | 旧单图入口返回 410。新建时先 POST /pets 保存档案，再[扫描登记](pet-identity.md) |
| GET | /pets/:id/identity/codes/:kind | 下载已签发的本人宠物身份证号编码图片。`kind` 为 `barcode` 或 `qrcode`，响应为 PNG |
| PUT 或 PATCH / DELETE | /pets/:id | 编辑完整档案 / 删除档案及关联素材、任务、记忆 |
| GET | /assets?petId=&kind= | 本人资产列表，最多 500 个 |
| POST | /assets | petId, name, image（JPG/PNG/WebP data URL，解码后不超过 8MB） |
| GET | /assets/:id/file | 受保护图片；`?download=1` 下载 |
| GET | /assets/:id/video | 受保护原 MP4，支持 Range；`?download=1` 下载 |
| PATCH / DELETE | /assets/:id | name / 删除图片、原视频及引用 |
| GET | /motions/:petId | 读取当前宠物已有的姿势锚图和动作素材 |
| GET / POST | /memories | 最近 500 条 / 新建：petId, title, content, happenedOn, assetId? |
| DELETE | /memories/:id | 删除记忆 |

`/jobs`、`/motions/:petId/batch-plan`（含单图入口）、`PUT /motions/:petId/poses/:key` 和 `POST /motions/:petId/generate` 的路由已暂停挂载。登录用户直接请求这些路径时，API 服务返回 404。已有动作可通过 `GET /motions/:petId` 预览。

宠物字段：`name`、`species`（dog/cat/other）、`breed`、`birthday`（YYYY-MM-DD 或 null）、`gender`（unknown/male/female）、`notes`、`avatarAssetId`（同一宠物的 photo 素材 ID 或 null）。

动作资产包含 `frames`、`columns`、`rows`、`fps`、`duration`、`hasVideo`、`width`、`height`、`action` 和 `jobId`。`backgroundRemoved=1` 表示 PNG 动作帧已去背景。后端重新处理已有素材时沿用原 ID。新视频素材每帧 256 × 256，12 帧/秒，最多 8 列。播放器按从左到右、从上到下读取前 `frames` 个格子。默认 3 秒对应 36 帧、8 列、5 行和 2048 × 1280 PNG。`byteSize` 包含帧图与原视频大小。历史图片素材为 4 列、1 行，约 4.167 帧/秒，`hasVideo=false`。

`sleepLoop=1` 表示睡觉帧图已整理为呼吸循环，播放和下载使用这份帧图。`imageVersion` 在帧图替换时更新，客户端可以用它刷新素材缓存。

连续动作片段记录 `motionFromAssetId` 和 `motionToAssetId`，用这两个锚图 ID 匹配同一套流程。`motionJoinable=1` 表示片段通过接缝检查，可与同一背景格式的片段连播。需要进一步检查的片段仍可单独预览。

初始迁移建立 users、sessions、pets、assets、generation_jobs、memories、desktop_profiles 表，以及 schema_migrations 迁移记录。`002_video_actions.sql` 增加视频动作明细与帧图元数据，`003_video_background.sql` 增加去背景标记，均保留历史素材。scrypt 密码使用独立随机盐，数据库只保存随机会话令牌的 SHA-256 摘要，会话有效期 7 天。

<details>
<summary>历史生成接口与任务数据结构（已停用）</summary>

| 方法 | 历史路径 | 用途 / 请求字段 |
|---|---|---|
| GET | /jobs | 最近 50 个生成任务，整批生成只展示汇总任务 |
| POST | /jobs | petId, referenceAssetId, mode?（默认 video）, duration?（2/3/4，默认 3）；返回 202 和 job |
| GET | /motions/:petId/batch-plan | 按宠物资产列表顺序选取最多 5 张原始上传照片，返回 `references` 及 `poses`、`clips`、`local`、`jump`、`total` |
| GET | /motions/:petId/batch-plan/:photoId | 旧版入口，按指定单张照片预估 |
| PUT | /motions/:petId/poses/:key | 选择该宠物的照片作为锚图，`assetId=null` 取消选择 |
| POST | /motions/:petId/generate | `{kind:"batch", referenceAssetIds, approved:{poses,clips}}` 生成整批动作，旧客户端仍可传单数 `referenceAssetId`。`{kind:"pose", key, referenceAssetId}` 生成一张锚图，`{kind:"clip", key}` 按当前起止锚图生成一个片段 |

任务状态为 `queued → running → completed / partial / failed`。`completed` 和 `total` 记录已就绪与总项目数。`mode` 支持 `video`、`image`、`motion_batch` 和内部合成任务 `motion_render`。`phase` 显示当前动作及阶段。历史客户端通过 `GET /jobs` 轮询进度。

整批包含姿势锚图、视频动作和本地合成的片段，`total` 记录整批素材数，`poses`、`clips` 和 `local` 记录尚需处理的数量。猫档案的 `jump=true` 表示本批将用侧身站姿合成跳跃帧图。跳跃合成使用本地处理。

将预估接口 `references` 中的 ID 依序提交为 `referenceAssetIds`，将 `poses` 和 `clips` 提交为 `approved`。后端重新选取当前宠物最近上传的 1–5 张照片并锁定本次输入，参考组变化或所需调用次数增加时返回 409。原照用于外观建模，动作由生成的首尾姿势图控制。相同参考组可复用已有锚图和动作。旧版库首次扩展时会采用已启用的动作锚图，复用锚图一致的旧行走与过渡素材。切换参考图后会保留当前可用的动作库，直到新动作库就绪。

`steps` 逐段返回 `action`、`status`、`progress`、`retrying`、`error` 和 `assetId`。`progress=null` 表示上游暂无数字进度。有原片但接缝需检查的动作仍会提供 `assetId`，供工作台单段预览。

视频动作明细保存在 `generation_actions`，状态为 queued / submitting / generating / processing / completed / failed。保存供应商任务 ID 后，查询与下载可重试；重启后继续查询原 ID，不会重新生成。提交失败或结果未知不自动重试；不确定的收费任务需在供应商侧核查。原视频只对所属账号开放，不向客户端暴露供应商临时 URL。显式 `mode: image` 保留旧图片生成流程。

</details>

## 小程序定位、服务帖与推荐

| 方法 | 路径 | 用途 |
|---|---|---|
| GET | /h5/catalog/district-boundaries | 按整度网格 `x`、`y` 获取区县边界，端上识别当前区县 |
| POST | /h5/catalog/map-location | 将地图选点的 GCJ-02 经纬度转换为 WGS84，返回坐标和所属区县 |
| GET | /h5/catalog/service-categories | 获取后台维护的服务分类编号和名称 |
| GET | /h5/catalog/service-posts | 按 `region`（省市代码）、`category`、`q`、`page` 筛选服务帖，兼容旧版 `district` |
| POST | /h5/catalog/service-posts/search | 查询同一列表，按距离排序时在 JSON 里提交 `location`（`latitude` 和 `longitude`） |
| GET | /h5/catalog/service-posts/:id | 服务详情、门店电话及互动计数 |
| POST | /h5/catalog/service-posts | 已绑定门店的登录用户提交 `storeId`、`category`、`title`、`description` 与可选的 `priceCents`，发布服务帖 |
| PUT | /h5/catalog/service-posts/:id/like | 为当前账号设置点赞，提交 `{ active }` |
| GET / POST | /h5/catalog/service-posts/:id/comments | 读取评论，或登录后提交 `{ body }` |
| GET | /h5/catalog/stores/mine | 读取当前账号绑定的门店及其发布条件 |
| POST | /h5/catalog/stores/binding-code/check | 验证绑定码可用性 |
| POST | /h5/catalog/stores/location | 根据小程序地图选点识别区县和服务城市 |
| POST | /h5/catalog/stores/bind | 提交 `code`、`name`、`address`、`phone`、`location`，创建门店并绑定当前账号 |
| PUT | /h5/catalog/stores/mine/:id | 修改自己已绑定门店的资料和位置 |
| GET | /h5/posts | 交友使用 `sort=latest`，可组合 `petType`、`breed`、`q` 和 `page` |
| GET | /h5/posts/mine/counts | 当前账号的发布、主动点赞、收藏和获赞数（`receivedLikes`） |
| GET | /h5/posts/mine | 按 `tab=published`、`likes`、`favorites` 或 `receivedLikes` 分页读取对应内容 |
| GET | /h5/posts/breeds | 获取公开帖子使用的品种，可按 `petType` 筛选 |
| GET | /h5/posts/recommendations | 混排服务帖与动态，支持区县 `district` 和访客随机种子 `seed` |

首页推荐会参考登录用户的宠物类型、品种和近 30 天的公开求助，并加入按用户区分的随机排序。周边服务通过小程序「我的门店」发布，预约入口为门店电话。

小程序的门店选点使用 GCJ-02 经纬度。服务端识别城市和区县后以 WGS84 保存坐标。边界数据无法识别城市时，绑定和修改接口允许提交手动选择的 `cityCode`。

`GET /admin/stores/bound` 分页读取已绑定门店，支持按门店名称、地址或电话搜索，并按营业状态筛选。

管理员在「首页推荐」维护今日特惠（`deal`）和今日爆品（`hot`）。`GET /admin/home-promotions?placement=deal` 读取已选项目，`GET /admin/home-promotions/candidates?kind=service&q=关键词` 搜索可选服务，将 `kind` 改为 `product` 可搜索商品。向 `POST /admin/home-promotions` 提交 `{ placement, itemId }` 即可添加，带上原项目的 `replaceId` 会在原位置替换。使用 `DELETE /admin/home-promotions/:id?placement=deal` 移除。

小程序从 `GET /h5/catalog/home-promotions?placement=deal` 分页读取同一份清单。推荐长期有效。下架或门店停用期间暂停公开展示，恢复上架或营业后沿用原配置。

`GET /admin/stores/binding-codes` 返回当前 10 个绑定码和对应的二维码 `qrCode`。`GET /admin/stores/binding-codes/:slot/qr` 可单独读取一条。二维码包含 `petcloud:store:` 前缀及绑定码。商户成功绑定后会自动补发对应位置的新码，一个账号可以通过多个码登记多家门店。

管理员可用 `POST /admin/stores/binding-codes/:slot/refresh` 提交当前 `code`，原子地作废这一位置的旧码并返回新码和二维码。页面提交的码已更换时返回 `409`。

发布记录包括动态、已发布的宠物故事和用户发出的门店服务帖。点赞列表包括三种内容，收藏列表包括动态和宠物故事。点赞和收藏只统计当前可打开的公开内容。

获赞统计其他用户给本账号公开动态、创作和门店服务帖留下的有效点赞。获赞列表按每条内容收到的赞数降序排列，同一条内容展示一次。

周边服务的 `sort` 默认是 `recommended`，根据用户宠物档案和近 30 天公开求助排序。还支持 `likes-desc`、`likes-asc`、`distance-asc` 和 `distance-desc`。距离使用设备取整后的 WGS84 坐标和门店坐标计算，响应中的 `distanceMeters` 是直线距离。无坐标的门店排在最后。未选择地区时查询全国。

管理员可以通过 `GET /admin/service-categories` 查看分类，`POST /admin/service-categories` 新建，或 `PUT /admin/service-categories/:id` 修改名称。新建和改名都提交 2～4 字的 `label`。门店编辑支持可选的 `cityCode` 和 `coordinates`，后者同时包含 WGS84 经纬度。

## H5 赛事与培训

| 方法 | 路径 | 用途 |
|---|---|---|
| GET | /h5/events | 公开赛程、城市、参赛种类和报名状态 |
| GET | /h5/events/:id | 赛场、主办方、规则与报名时间 |
| GET | /h5/events/:id/registrations | 当前账号已提交的宠物报名 |
| POST | /h5/events/:id/registrations | 提交当前账号名下的 `petId`。同一场赛事同一只宠物重复提交返回原记录 |
| GET | /h5/training | 公开课程、学习方式、开课时间、考期、考点、报考条件和发证机构 |

发布赛事时填写 `h5_events` 的 `id`（UUID）、`title`、`organizer`、`city`、`venue`、`starts_at`、`registration_opens_at`、`registration_closes_at` 和 `rules`。如有种类要求填写 `species`。如有对应商圈，在 `area` 填写 `shared/h5-areas.mjs` 中的商圈 ID，赛事详情会展示该商圈的商城入口。

发布课程时填写 `h5_training_courses` 的 `id`（UUID）、`title`、`learning_format`、`exam_location`、`eligibility`、`credential`（证书名称）和 `issuer`。已确认的开课和考试时间写入 `starts_at` 和 `exam_at`。日期为空时页面显示「待公布」。两个表的 `published` 默认关闭，核对后设为 `TRUE`。

## 桌宠生成

| 方法 | 路径 | 用途 |
|---|---|---|
| GET / PUT | /desktop/miniapp | 当前桌宠设置、会员和名额。PUT 仅接受 `enabled` 和 `petId`，只改开关时保留原桌宠选择 |
| GET | /desktop/miniapp/pets | 宠物档案、各宠物的可用桌宠或生成进度、会员和提交额度 |
| GET | /desktop/miniapp/pet/:petId | 已生成的两套动作、素材 ID 与 3×2×6 帧参数 |
| POST | /desktop/miniapp/generations | 入队生成，提交 `petId` 和可选 `assetId`（必须是该宠物的照片）；返回 202 和 `generation` |
| GET | /desktop/miniapp/generations/:id | 查询 `status`、`stage`、`error`；完成后返回 `actions` |
| DELETE | /desktop/miniapp/generations/:id | 删除该宠物整套桌宠及生成记录，保留照片和已用名额。过期也允许清理 |
| GET | /admin/members/users/:id | 返回 `deskPetMembership`、`canManageDeskPet` 和仅管理员可见的开通流水 `deskPetGrants` |
| POST | /admin/members/users/:id/desk-pet/grants | 管理员核款后提交 `months`（1 或 12）、`amountCents`（正整数）、`paymentRef`、`confirmed:true`。同一流水重复提交不延长有效期 |
| POST | /admin/members/users/:id/desk-pet/grants/:grantId/revoke | 管理员填写 `reason` 撤销最后一笔未到期权益，不发起退款 |

`capabilities.membership` 含 `status`（trial、paid、expired）、`active`、`trialEndsAt`、`paidUntil`、`expiresAt`、`serverTime`。时间均为 UTC ISO 字符串。试用和付费均按北京时间的自然月计算，试用期内续费可通过 `paidUntil` 查看顺延后的截止时间。服务端在到期时立即限制自定义桌宠、动作图下载和新任务，返回默认橘猫。

`capabilities.generated / generationLimit` 为账号累计成功次数和上限（3），跨试用和付费期共用，删除、续费不重置。仅列表另含滚动 24 小时入队次数 `used`，由 `dailyLimit` 限制（默认 2）。客户端应同时判断 `generate` 和当日剩余次数。成功记录可按相同封面复用，不重复扣减。未开通权益、总名额用尽、短期提交超限、服务关闭分别返回 403、409、429、503。

生成状态为 `queued → running → completed / failed`，阶段为 `anchor`（正面坐姿）、`actions`（呼吸和舔爪或抬爪）、`compose`（去背景与基线对齐）。通常每个任务调用生图接口 3 次，每次调用前重新核验会员。生成失败保留原桌宠，不自动重试。

## 桌宠陪伴

| 方法 | 路径 | 用途 |
|---|---|---|
| POST | /companion/next | 读取下一句陪伴话术；提交 `petId`、`scene`（open/interval）、`recent` 消息 ID 数组和可选 `cityCode`，返回 `message`、`weather` 和下一次建议间隔 |

`message` 包含 `id`、`text`、`action`（`breathe` 或 `lick_paw`）和 `durationMs`。服务端按猫/狗、打开/浏览、早晚时段、生日、认识天数和最近消息去重选句；`recent` 由客户端保存最近 12 条。猫狗语料在 `shared/companion.mjs`，接口不可用时小程序使用同一份语料本地兜底。

`weather` 目前始终为 `null`。天气提醒规则和 `WEATHER_PROVIDER` / `WEATHER_API_KEY` 接口已预留，未配置或请求失败时不会编造天气。关闭小程序后不发送订阅消息，陪伴只在小程序打开期间发生。

## 旧版客户端兼容

旧版本地客户端可通过 `X-PetCloud-Client: desktop` 登录，以 `Authorization: Bearer <token>` 鉴权。`/desktop` 保留历史配置读写，`/desktop/action` 和 `/desktop/action/:id` 保留旧版指令协议。
