# 小程序微信支付接入与验证

首期使用公司直连商户号，限一家指定的公司自营门店。自营商品、收费活动和收费课程共用一套支付流程。每次用户确认付款只打开一次收银台。免费报名和纯积分兑换沿用原流程。旧客户端和 H5 直接提交现金订单或收费报名会收到 HTTP 402，需改用新版微信小程序。

## 商户管理员操作

1. 确认小程序已完成微信认证。使用公司商户号的超级管理员登录[微信支付商户平台](https://pay.weixin.qq.com/)，在「产品中心 → JSAPI 支付」核对权限。未开通时按[小程序支付场景指引](https://pay.wechatpay.cn/doc/v3/merchant/4012791895)申请。小程序与 JSAPI 共用权限，小程序支付无需设置网页支付授权目录。
2. 核对公司商户号与拼宠宠小程序 AppID `wx0baf7b9e0883ba2f`。从「产品中心 → APPID 授权管理 → 关联 AppID」发起关联，小程序管理员到[微信公众平台](https://mp.weixin.qq.com/)「微信支付 → 商户号管理」确认。微信说明已建立的关联暂不支持解绑，提交前核对公司和小程序主体。参见[绑定说明](https://pay.wechatpay.cn/doc/v3/merchant/4013287010)。
3. 在商户平台「账户中心 → 账户设置 → API 安全」申请商户 API 证书，保留配套的 `apiclient_cert.pem` 和 `apiclient_key.pem`。进入「管理公钥」下载微信支付公钥 `pub_key.pem`，记录同一把公钥的 `PUB_KEY_ID_...`。参见[开发参数](https://pay.wechatpay.cn/doc/v3/merchant/4013070756)。
4. 在「API 安全」设置 [APIv3 密钥](https://pay.wechatpay.cn/doc/v3/merchant/4012072195)，用密码管理器生成 32 位随机大小写字母和数字，安全保存并原样写入单行文件 `apiv3.key`。设置后无法回看。已有其他系统在使用时，先协调密钥管理，不要直接重置。
5. 在拼宠宠后台核对自营店的 MD 编号、门店名称和实际经营主体。确认商品和项目均归属于该店。收款前确认该店的交易范围，检查[微信小程序支付接入要求](https://pay.wechatpay.cn/doc/v3/merchant/4015459512)。交易类小程序需按要求接入订单发货管理。项目目前未向微信同步发货，正式上线前需按实际履约场景补齐，并核实收费课程适用的支付规则。

## 服务端配置

使用 API v3 和微信支付公钥验签。保留现有的微信登录配置 `WECHAT_APP_ID`、`WECHAT_APP_SECRET`。开发环境可用 `server/.env`，Compose 部署保留项目根目录的 `.runtime.env`，另从密钥目录读取 `wechat-pay.env`。私钥、APIv3 密钥、操作密码和验证码均不要发到聊天里。

| 环境变量 | 内容 |
| --- | --- |
| `WECHAT_PAY_MCH_ID` | 微信支付商户号 |
| `WECHAT_PAY_STORE_ID` | 自营门店公开编号，格式为 MD 加至少 8 位数字。留空时禁止新收款，保留已发起交易的查单和退款能力 |
| `WECHAT_PAY_CERT_PATH` | 商户证书绝对路径，自动读取序列号并校验有效期、私钥配对 |
| `WECHAT_PAY_SERIAL_NO` | 提供证书文件后可留空。仅填序列号时无法检查证书 |
| `WECHAT_PAY_PRIVATE_KEY_PATH` | 与该证书对应的商户 RSA 私钥 PEM 文件绝对路径 |
| `WECHAT_PAY_PUBLIC_KEY_ID` | 微信支付公钥 ID |
| `WECHAT_PAY_PUBLIC_KEY_PATH` | 对应的微信支付 RSA 公钥 PEM 文件绝对路径 |
| `WECHAT_PAY_API_V3_KEY_PATH` | 单行 APIv3 密钥文件的绝对路径，用于解密通知。优先于旧环境变量 `WECHAT_PAY_API_V3_KEY` |
| `WECHAT_PAY_NOTIFY_URL` | `https://canyin.uniwork.top/petcloud/api/wechat-pay/notify` |

将四个文件 `apiclient_cert.pem`、`apiclient_key.pem`、`pub_key.pem`、`apiv3.key` 放在独立于仓库和网站的受限目录。只授权运维人员及 API 进程读文件，勿打包到镜像、小程序或 Git。优先在正式环境保管生产密钥。

本机可把四个文件和填好的 `wechat-pay.env` 放在同一私有目录。完成服务端构建后，在仓库根目录执行以下命令离线检查资料。该命令不联网，不改动文件，也不会启用收款。

```sh
node server/dist/check-wechat-pay.js wx0baf7b9e0883ba2f "$HOME/.config/petcloud/wechat-pay"
```

## 部署与验证

1. 备份数据库，检查是否有旧版在途支付。旧缓存中没有自营门店编号，先结清再升级。执行 `pnpm --dir server build`，部署新镜像和 `deploy/Caddyfile`。仓库镜像启动时会自动应用数据库迁移，包括第 094 号支付迁移。
2. 公网代理应去掉 `/petcloud` 前缀，保留小程序请求头。单独转发 `POST /api/wechat-pay/notify`，保留原始请求体和 `Wechatpay-*` 头，不要求小程序登录态。回调 URL 由后端在预下单时传给微信。迁移域名时同步修改小程序 API、合法域名和回调 URL，旧回调地址需保留至在途交易核清。
3. 在 fixagent 上，支付扩展配置 [compose.wechat-pay.yaml](../deploy/compose.wechat-pay.yaml) 默认把 `/srv/petcloud/config/wechat-pay/` 只读挂载到 API 容器，并设置四个文件路径。确认容器的 `node` 用户有读取权限。将[自营门店配置模板](../deploy/wechat-pay.env.example)复制为该目录下的 `wechat-pay.env`，补充商户号和微信支付公钥 ID。模板中的 `MD00000002` 对应测试环境的「小元智慧宠物」，切换数据库或域名时必须重新核实。构建新镜像后可先用一次性容器预检，不启动收款服务。

```sh
cd /srv/petcloud/current
sudo docker compose --env-file .env -f deploy/compose.yaml \
  -f /srv/petcloud/config/limits.yaml -f deploy/compose.wechat-pay.yaml \
  run --rm --no-deps api node server/dist/check-wechat-pay.js wx0baf7b9e0883ba2f
```

4. 预检只读本地文件，不产生交易。它会核对 AppID、配置格式、证书和密钥配对，无法证明门店实际归属、微信绑定结果或回调能否到账。启用时及后续每次更新 API 均需保留相同的 Compose 配置文件组合。暂停新增支付时，清空 `WECHAT_PAY_STORE_ID` 并更新容器，保留其余支付配置。
5. 体验版真机联调会发生真实资金交易。经授权后由测试人员用自营商品完成小额支付，核对微信商户账单、后台流水、订单金额和库存。测试取消收银台、付款后关闭小程序、重复确认及原路退款。确认非自营商品无法支付，免费报名和积分兑换正常。

## 订单与异常处理

- `POST /api/h5/payments/prepare` 在服务端核对每件商品或项目的实际门店、价格、折扣和名额。无归属、其他门店和跨店混合请求都会被拦截。按[小程序下单文档](https://pay.wechatpay.cn/doc/v3/merchant/4012791897)取得 `prepay_id`。本地只在 `h5_checkout_cache` 暂存核验和恢复所需信息，支付有效期为 5 分钟。此时不建业务订单、不扣库存、不占名额、不发入场码。
- 小程序支付后调用 `POST /api/h5/payments/confirm` 触发服务端查单。查单和[支付成功通知](https://pay.wechatpay.cn/doc/v3/merchant/4012791902)共用同一个事务。验签并核对商户、应用、交易号、付款人和金额后，才创建订单或报名记录，并将成功流水写入 `h5_wechat_receipts`。用户中途关闭小程序时，后台任务仍会查单。确认到账或已关闭交易后清除缓存，结果未明时保留并重试。
- 微信已付款的商品订单从「我的 → 我的订单 → 售后」申请整单退款。买家填写原因后，申请进入待审核，订单维持原状态，库存不变，暂停接单和完成履约。直接取消接口会拒绝已付款订单。普通售后留言只供客服跟进，不能作为退款授权。
- 管理员或已获财务权限的人员在「订单与售后 → 商品订单 → 只看退款待审核」打开申请。审核人不能审核本人的订单。拒绝时须填写原因，买家可查看原因和重新申请。通过前核对商品、退货情况和实付金额，二次确认后服务端核对微信流水、订单和申请版本，才会取消订单、恢复库存并排队[原路全额退款](https://pay.wechatpay.cn/doc/v3/merchant/4013071036)。订单与财务页面共用同一审核流程，处理记录可在详情中查看。
- 如果款项到账后因库存不足、名额已满、价格变化等原因无法创建订单，系统仍自动退回款项。活动开始前取消已付报名继续按活动规则处理。历史订单和积分兑换不会触发微信退款。
- 留意 `h5_wechat_receipts.refund_state`。依次为 `requested`、`processing`、`refunded`。出现 `exception` 或长时间未完成时，按 `trade_no` 和 `transaction_id` 与商户平台核对。请勿手工重建订单或重复退款。

## 本地回归

仅在已迁移的独立测试数据库执行 `cd server && node --import tsx --test test/wechat-pay*.test.ts test/admin-commerce.test.ts`。测试使用 OpenSSL 及临时密钥，模拟微信返回及加密回调。回到仓库根目录，执行 `pnpm --dir miniapp build:mp-weixin` 和 `node scripts/check-miniapp-checkout.cjs` 可检查编译后的分包和收银台调用。以上测试均不会真实扣款。
