# 小程序微信支付接入与验证

商品现金结算、收费活动和收费课程共用一套支付流程。每次用户确认付款只打开一次收银台。免费报名和纯积分兑换沿用原流程。旧客户端和 H5 直接提交现金订单或收费报名会收到 HTTP 402，需改用新版微信小程序。

## 收款前的配置

使用直连商户的 API v3 与微信支付公钥模式。确认商户号已关联当前微信小程序的 `WECHAT_APP_ID`。以下配置仅放在服务端，开发环境可用 `server/.env`，现有 Compose 部署通过根目录的 `.runtime.env` 注入。

| 环境变量 | 内容 |
| --- | --- |
| `WECHAT_PAY_MCH_ID` | 微信支付商户号 |
| `WECHAT_PAY_SERIAL_NO` | 商户 API 证书序列号 |
| `WECHAT_PAY_PRIVATE_KEY_PATH` | 与该证书对应的商户 RSA 私钥 PEM 文件绝对路径 |
| `WECHAT_PAY_PUBLIC_KEY_ID` | 微信支付公钥 ID |
| `WECHAT_PAY_PUBLIC_KEY_PATH` | 对应的微信支付 RSA 公钥 PEM 文件绝对路径 |
| `WECHAT_PAY_API_V3_KEY` | 32 字节的 API v3 密钥，用于解密通知 |
| `WECHAT_PAY_NOTIFY_URL` | `https://canyin.uniwork.top/petcloud/api/wechat-pay/notify` |

密钥文件放在代码仓库和网站目录之外。容器部署时将密钥目录以只读方式挂载到 API 容器，路径使用容器内的绝对路径，并确保运行服务的 `node` 用户可读。不要把密钥写进小程序、镜像或 Git。

1. 备份数据库，执行 `pnpm --dir server db:migrate` 应用第 094 号迁移。使用仓库自带 Docker 镜像时，启动脚本会自动迁移。
2. 运行 `pnpm --dir server build`，更新后端及 `deploy/Caddyfile`。公网代理应去掉 `/petcloud` 前缀，保留小程序请求头。微信回调需单独转发到 `POST /api/wechat-pay/notify`，保留原始请求体和 `Wechatpay-*` 头，不要求小程序登录态。
3. 构建新版小程序，先在体验环境核对下单、取消、重复通知和退款，再对外发布。未配置收款参数时，收费操作会中止，不能用客户端成功提示代替到账。

## 订单与异常处理

- `POST /api/h5/payments/prepare` 在服务端核算价格、折扣和名额，按[小程序下单文档](https://pay.wechatpay.cn/doc/v3/merchant/4012791897)取得 `prepay_id`。本地只在 `h5_checkout_cache` 暂存核验和恢复所需信息，支付有效期为 5 分钟。此时不建业务订单、不扣库存、不占名额、不发入场码。
- 小程序支付后调用 `POST /api/h5/payments/confirm` 触发服务端查单。查单和[支付成功通知](https://pay.wechatpay.cn/doc/v3/merchant/4012791902)共用同一个事务。验签并核对商户、应用、交易号、付款人和金额后，才创建订单或报名记录，并将成功流水写入 `h5_wechat_receipts`。用户中途关闭小程序时，后台任务仍会查单。确认到账或已关闭交易后清除缓存，结果未明时保留并重试。
- 到账后库存不足、名额已满、价格变化等情况会排队[原路全额退款](https://pay.wechatpay.cn/doc/v3/merchant/4013071036)。用户取消待确认的已付商品订单或在活动开始前取消已付报名也会发起退款。未关联微信流水的历史记录不会补扣或触发微信退款。
- 留意 `h5_wechat_receipts.refund_state`。依次为 `requested`、`processing`、`refunded`。出现 `exception` 或长时间未完成时，按 `trade_no` 和 `transaction_id` 与商户平台核对。请勿手工重建订单或重复退款。

## 本地回归

仅在已迁移的独立测试数据库执行 `cd server && node --import tsx --test test/wechat-pay.test.ts`。该测试生成临时密钥并模拟微信返回及加密回调。回到仓库根目录，执行 `pnpm --dir miniapp build:mp-weixin` 和 `node scripts/check-miniapp-checkout.cjs` 可检查编译后的分包和收银台调用。两项测试均不会真实扣款。
