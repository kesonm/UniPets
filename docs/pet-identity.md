# 宠物身份登记与复扫

## 使用方法

在小程序「宠物证」新建或选择本人的猫狗档案，点击「自动扫描登记」，同意后自动拍照。网页端也先保存档案，再开始扫描。中断或重拍时继续使用已保存的档案。每个账号最多保留 3 份档案。

| 用途 | 采集要求 | 比对范围 |
| --- | --- | --- |
| 狗狗登记或补录 | 5 张清晰近照，鼻尖和两侧鼻孔完整入镜 | 所有已登记的犬鼻纹 |
| 猫咪登记或补录 | 3 张正面近照，每一张都须拍到双眼和鼻部 | 所有已登记的猫，分别比对鼻部和眼周、额头 |
| 核验身份 | 2 张 | 当前选中的一份本人档案 |
| 识别我的宠物 | 2 张 | 本账号内该物种已完成多张登记的档案 |

建议保持均匀光线，等镜头对焦后小幅调整角度。每次只拍一只宠物。模糊、曝光异常、重复或与前面照片不一致的画面不计入进度。采集最多尝试 24 次。详细请求和返回值见[接口文档](api.md)。

## 身份与查重规则

- 首次签发先查重。遇到完全相同的鼻部摘要、强匹配或疑似冲突时，暂停签发。其他账号的姓名、宠物资料、证号和分数均不返回。核验和识别不修改档案。多个候选无法区分时不自动选取。
- 旧版单张鼻纹记录继续亮证，使用「补录特征」采集新样本，与原鼻纹匹配并排除其他冲突后才替换特征。保留原证号、条形码、二维码和关联业务。无法核对时保留原记录。
- 档案与签发分两步。签发、样本写入和同物种比对版本更新在一次 MySQL 事务中完成。若比对时另有登记提交，重新查重一次。删除档案级联删除特征，号码不回收。猫狗共用号码池，从 `000000` 到 `999999` 随机分配，用完进入七位数。证号是字符串，亮证码只编码证号。
- 扫描照片仅供当次处理，不写入相册或数据库。API 在内存中暂存特征，完成、取消或 5 分钟后释放。单进程最多同时保留 128 个会话。当前部署需要同一次扫描的请求路由到同一进程。进程重启后需重新采集。
- 首张特征保存在 `pet_dog_noseprints` 或 `pet_cat_noseprints`，其余在 `pet_identity_samples`，证号在 `pet_identities`。管理后台只展示登记方式、版本与证件信息，不展示特征或摘要。

## 本地算法与限制

`scan.py` 使用现有的本地定位模型和 OpenCV。每张图提取 ORB 描述子和关键点坐标。猫脸以双眼对齐，面部与鼻部区域分开。新版匹配由 `match.py` 进行双向近邻筛选、几何一致性与分布检查。猫取两个区域中较低的分数。旧版仅有鼻部描述子，只参与查重和原证补录确认。

当前 0.70 为强匹配阈值，0.48 起视为疑似。至少 60% 的有效照片且至少两张要得到强匹配，命中至少两份登记样本，旧版只有一份的情况除外。分数表示当前算法的匹配证据强度，不能当作概率。服务端按物种分批遍历查重，适合小规模试用。样本量增长时要压测时延并考虑检索索引。

本地测试覆盖同图变换、部分不同宠物样本与业务流程。实际误识率和漏识率需用多只宠物在不同日期、角度、光线和机型下的独立采集结果验证。当前不具备活体检测能力。不可仅凭识别结果交付宠物、放款或变更所有权。

## 部署与验证

1. 在 Python 虚拟环境安装 `server/noseprint/requirements.txt`。部署时同时带上 `server/noseprint/scan.py` 和 `server/noseprint/match.py`。
2. 模型目录放置犬鼻检测权重 `dog-nose.onnx`，猫脸必需 `cat-face-landmarks.onnx` 和 `cat-face-cascade.xml` 两个文件。仅有猫鼻框模型时不开启猫身份扫描。
3. 在 `.env.local` 或服务环境设置 `PET_NOSEPRINT_MODEL_DIR` 和 `PET_NOSEPRINT_PYTHON` 为模型目录和 Python 解释器的绝对路径。Docker Compose 默认只读挂载 `noseprint-models/`。
4. 先执行 `pnpm db:migrate` 应用 106 迁移，更新 API 并确认 `GET /api/pets/identity` 的版本与物种，再更新小程序及网页。Docker 镜像启动时自动运行迁移。新版服务端不再受理单图签发。
5. 执行 `python -B server/test/test_noseprint.py` 和 `node --test miniapp/test/identity-scan.test.mjs`。后端回归需在本机已迁移的独立库（库名以 `petcloud_test_` 开头）中运行 `DB_NAME=实际测试库名 pnpm --dir server exec node --import tsx --test test/pet-identity.test.ts`。完整实图测试还会查找 `.local/noseprint` 下的模型、解释器和验证照片。

## 预留接入

第三方算法实现 `server/src/pet-identity.ts` 中的 `BiometricProvider` 后注入 `identityRouter`。提供算法版本、物种、特征提取和批量分数矩阵。服务端保留身份归属、查重、签发和冲突处理。新算法需要先验证历史模板兼容性和阈值，不能把不兼容的模板视作未匹配。

线下设备使用 `server/src/pet-identity-device.ts` 的 `createDeviceVerifier`。接入方实现 `authorizeOnce`，验证设备和用户授权，将一次性凭证绑定到具体设备、业务记录、账号、物种和可选的宠物。仅支持核验和本人范围内识别。匹配成功后返回给业务服务的只有状态和设备、业务、宠物的标识。业务仍需核对授权与记录才能关联。当前没有开放匿名设备接口，也没有调用第三方。

## 模型输入

鼻部检测模型输入为 `float32[1,3,640,640]` RGB 图像，等比缩放并以 114 居中补边，像素除以 255。输出为 `float32[1,5,N]`，依次为模型输入像素坐标下的中心点、宽高和鼻部置信度。YOLOv5 的置信度取目标置信度与鼻部分类概率的乘积。猫脸关键点模型输入为经过同样归一化的 `float32[1,3,224,224]` RGB 猫脸裁剪图，输出是 `float32[1,18]` 的 9 个归一化坐标点，前 3 点是双眼和鼻部。

### 本地权重来源

犬鼻权重由公开的 YOLOv5n 检测模型导出，原仓库未声明商用授权。 [犬鼻模型](https://github.com/DI-LEE/dognose_recognition_management_service/blob/main/crop_dognose_yoloV5/runs/train/dog_nose_yolov5n_14/weights/best.pt)

猫脸关键点使用模型卡标注为 MIT 的权重，猫脸检测使用 OpenCV 的 frontalcatface_extended。 [猫脸关键点](https://huggingface.co/Isa0/cat-detection) · [OpenCV 猫脸检测](https://github.com/opencv/opencv/blob/4.12.0/data/haarcascades/haarcascade_frontalcatface_extended.xml)
