import {homeSettingsRouter} from './admin-home.js'
import { membersRouter,publicUserIdSql } from './admin-members.js'
import { commerceRouter } from './admin-commerce.js'
import { checkAdmin,adminSystem } from './admin-system.js'
import { event as recordDecision } from './review-core.js'
import { reviewAdmin,legacyDecision } from './admin-reviews.js'
import { resolvePublication } from './store-permissions.js'
import { institutionContent } from '../../shared/institutions.mjs'
import { adminPermissionRouter } from './permission-routes.js'
import { logStoreEvent,refreshStoreGrants } from './store-permissions.js'
import { randomBytes, randomUUID } from 'node:crypto'
import { Router, type RequestHandler } from 'express'
import type { ResultSetHeader, RowDataPacket } from 'mysql2/promise'
import { z } from 'zod'
import { photoThumbnail } from './assets.js'
import { readPostImage } from './post-images.js'
import { adminLogin, authLimiter, requireAuth } from './auth.js'
import { adminSupportRouter } from './support.js'
import { managePromotions } from './home-promotions.js'
import { partnerReviewRouter } from './partners.js'
import { catalogStore, catalogValues, catalogVisible, createCatalogItem, managedCatalogInput, managedCatalogUpdate } from './catalog.js'
import { db, rows, transaction } from './db.js'
import { HttpError } from './errors.js'
import { getStoreJobImage, jobEmployerAddress, jobEmployerName, reviewStoreJob, storeJobFields, storeJobsFrom } from './h5-jobs.js'
import { storePublicId } from './store-identity.js'
import { hasStoreContact, type StoreContact } from './h5-store-binding.js'
import { institutionReviewRouter } from './h5-institutions.js'
import { getRecommendationLabelSettings, updateRecommendationLabelSettings } from './recommendation-labels.js'
import { petSchema, updatePetRecord } from './routes.js'
import { checkServiceCategory, getServiceCategories, serviceCategoryId, serviceCategoryJoin, serviceCategoryLabel, serviceCategoryName } from './service-categories.js'

export const adminRouter = Router()
const uuid = z.string().uuid()
const enabledInput = z.object({enabled:z.boolean()}).strict()
const publishedInput = z.object({published:z.boolean()}).strict()
const hiddenInput = z.object({hidden:z.boolean()}).strict()
const pageInput = z.object({
  q:z.string().trim().max(120).default(''),
  page:z.coerce.number().int().min(1).max(100000).default(1),
  state:z.string().max(20).optional(),
}).strict()
const pageSize = 20

interface ListQuery {
  select: string
  from: string
  search: string
  order: string
  scope?: string
  states: Record<string,string>
}
function listWhere(query: ListQuery, state?: string) {
  if (state && !Object.hasOwn(query.states,state)) throw new HttpError(400,'筛选条件不正确')
  const status = state ? query.states[state] : 'TRUE'
  return `WHERE (${query.scope ?? 'TRUE'}) AND (${status}) AND (?='' OR LOCATE(?,CONCAT_WS(' ',${query.search}))>0)`
}

function list(query: ListQuery): RequestHandler {
  return async (req,res) => {
    const {q,page,state} = pageInput.parse(req.query)
    const records = await rows(`SELECT ${query.select} FROM ${query.from}
      ${listWhere(query,state)}
      ORDER BY ${query.order} LIMIT ? OFFSET ?`, [q,q,pageSize+1,(page-1)*pageSize])
    res.json({items:records.slice(0,pageSize),hasMore:records.length>pageSize})
  }
}

async function update(sql: string, values: Array<string|number|boolean|Date|null>, message: string, status = 404) {
  const [result] = await db.execute<ResultSetHeader>(sql,values)
  if (!result.affectedRows) throw new HttpError(status,message)
}

adminRouter.post('/login',authLimiter,adminLogin)
adminRouter.use(requireAuth,checkAdmin)
adminRouter.get('/me',(req,res) => res.json({user:req.user,role:res.locals.level}))
adminRouter.use(adminSystem)
adminRouter.use('/home-settings',homeSettingsRouter)
adminRouter.use('/reviews',reviewAdmin)
adminRouter.use('/commerce',commerceRouter)
adminRouter.use('/members',membersRouter)
adminRouter.use(adminPermissionRouter)
adminRouter.use('/support', adminSupportRouter)
adminRouter.use('/home-promotions', managePromotions)
adminRouter.use('/partners', partnerReviewRouter)
adminRouter.use('/stores/institutions',institutionReviewRouter)
adminRouter.get('/recommendation-labels',async (_req,res) => res.json(await getRecommendationLabelSettings()))
adminRouter.put('/recommendation-labels',async (req,res) => res.json(await updateRecommendationLabelSettings(req.body)))

adminRouter.get('/users',list({
  select:`u.id,u.username,${publicUserIdSql("u.public_number")} AS publicId,u.display_name AS displayName,u.created_at AS createdAt,u.is_admin AS isAdmin,
    (u.wechat_appid IS NOT NULL) AS wechat,(u.disabled_at IS NULL) AS enabled,
    (SELECT COUNT(*) FROM pets p WHERE p.user_id=u.id) AS petCount`,
  from:'users u', search:`u.username,u.display_name,u.id,${publicUserIdSql('u.public_number')}`, order:'u.created_at DESC,u.id DESC',
  states:{enabled:'u.disabled_at IS NULL',disabled:'u.disabled_at IS NOT NULL'},
}))
adminRouter.patch('/users/:id',async (req,res) => {
  const id = uuid.parse(req.params.id)
  const changes = z.object({displayName:z.string().trim().min(1,'请填写昵称').max(40).optional(),
    enabled:z.boolean().optional()}).strict().refine(value => Object.keys(value).length>0,'请填写变更内容').parse(req.body)

  await transaction(async conn => {
    const [[user]] = await conn.execute<RowDataPacket[]>('SELECT is_admin AS isAdmin FROM users WHERE id=? FOR UPDATE',[id])
    if (!user) throw new HttpError(404,'用户不存在')
    if (changes.enabled === false && user.isAdmin) throw new HttpError(409,'请先移除该账号的管理员权限')
    if (changes.displayName !== undefined) await conn.execute('UPDATE users SET display_name=? WHERE id=?',[changes.displayName,id])
    if (changes.enabled !== undefined) {
      await conn.execute('UPDATE users SET disabled_at=IF(?,NULL,COALESCE(disabled_at,UTC_TIMESTAMP(3))) WHERE id=?',
        [changes.enabled,id])
      if (!changes.enabled) await conn.execute('DELETE FROM sessions WHERE user_id=?',[id])
    }
  })
  res.json({ok:true})
})

const storeList: ListQuery = {
  select:`s.id,${storePublicId('s.public_number')} AS publicId,u.display_name AS ownerName,${publicUserIdSql('u.public_number')} AS ownerCode,s.name,s.area,district_code AS districtCode,city_code AS cityCode,
    address,phone,enabled,(owner_user_id IS NOT NULL) AS bound,s.created_at AS createdAt`,
  from:'h5_stores s LEFT JOIN users u ON s.owner_user_id=u.id', search:`s.name,s.address,s.phone,s.id,u.display_name,${publicUserIdSql('u.public_number')},${storePublicId('s.public_number')}`, order:'s.created_at DESC,s.id DESC',
  states:{enabled:'enabled=TRUE',disabled:'enabled=FALSE',bound:'owner_user_id IS NOT NULL',unbound:'owner_user_id IS NULL'},
}
adminRouter.get('/stores',list(storeList))
adminRouter.get('/stores/bound',list({...storeList,scope:'owner_user_id IS NOT NULL'}))
adminRouter.get('/stores/jobs',list({
  select:storeJobFields, from:storeJobsFrom, search:`j.title,j.custom_category,${jobEmployerName},${jobEmployerAddress}`, order:"(j.status='pending') DESC,j.created_at DESC,j.id DESC",
  states:{pending:"j.status='pending'",published:"j.status='published'",rejected:"j.status='rejected'",closed:"j.status='closed'"},
}))
adminRouter.get('/stores/jobs/:id/images/:position', async (req,res) => {
  res.type('webp').send(await getStoreJobImage(req.params.id,req.params.position))
})
adminRouter.patch('/stores/jobs/:id',async (req,res) => {
  const {status,reason} = z.object({status:z.enum(['published','rejected','closed']),reason:z.string().trim().max(500).default('')}).strict().parse(req.body)
  const id=uuid.parse(req.params.id)
  if(!await legacyDecision('job',id,status==='published'?'approved':status==='closed'?'blocked':'rejected',req.user.id,reason))
    await reviewStoreJob(id,status)
  res.json({ok:true})
})
adminRouter.patch('/stores/:id',async (req,res) => {
  const {enabled} = enabledInput.parse(req.body)
  const storeId=uuid.parse(req.params.id)
  await transaction(async conn=>{
    const [result]=await conn.execute<ResultSetHeader>('UPDATE h5_stores SET enabled=? WHERE id=?',[enabled,storeId])
    if(!result.affectedRows) throw new HttpError(404,'门店不存在')
    if(enabled) await refreshStoreGrants(conn,storeId)
    await logStoreEvent(conn,{storeId,operatorId:req.user.id,action:enabled?'启用门店':'停用门店'})
  })
  res.json({ok:true})
})

async function checkStore(id: string|null, localService = false) {
  if (!id) {
    if (localService) throw new HttpError(400,'发布周边服务帖前请选择关联门店')
    return
  }
  const [store] = await rows<StoreContact>(
    'SELECT phone,area,district_code AS districtCode,city_code AS cityCode FROM h5_stores WHERE id=?',[id])
  if (!store) throw new HttpError(400,'关联门店不存在，请重新选择')
  if (localService && !hasStoreContact(store)) {
    throw new HttpError(400,'请联系门店负责人补齐地区和联系电话')
  }
}

const serviceCategoryForm = z.object({label:serviceCategoryName}).strict()
adminRouter.get('/service-categories', async (_req,res) => {
  res.json({items:await getServiceCategories()})
})
adminRouter.post('/service-categories', async (req,res) => {
  const {label} = serviceCategoryForm.parse(req.body)
  const id = 'custom-'+randomBytes(10).toString('hex')
  try {
    await db.execute('INSERT INTO h5_service_categories (id,label) VALUES (?,?)',[id,label])
  } catch (error) {
    if ((error as {code?:string}).code === 'ER_DUP_ENTRY') throw new HttpError(409,'该分类已存在')
    throw error
  }
  res.status(201).json({id,label})
})
adminRouter.put('/service-categories/:id', async (req,res) => {
  const id = serviceCategoryId.parse(req.params.id)
  const {label} = serviceCategoryForm.parse(req.body)
  try {
    await update('UPDATE h5_service_categories SET label=? WHERE id=?',[label,id],'服务分类不存在')
  } catch (error) {
    if ((error as {code?:string}).code === 'ER_DUP_ENTRY') throw new HttpError(409,'该分类已存在')
    throw error
  }
  res.json({id,label})
})

const catalogSections = [
  {path:'/products',name:'商品',scope:"i.kind='product'"},
  {path:'/services',name:'服务',scope:"i.kind NOT IN ('product','group')"},
] as const
for (const section of catalogSections) {
  const isProduct = section.path === '/products'
  const detail = section.path + '/:id'
  adminRouter.get(section.path,list({
    select:`i.id,i.module,i.category,i.kind,i.title,i.provider,i.description,i.area,i.venue,
      i.starts_at AS startsAt,i.closes_at AS closesAt,i.price_cents AS priceCents,i.stock,
      i.external_url AS externalUrl,i.published,i.updated_at AS updatedAt,i.store_id AS storeId,
      store.name AS storeName,store.enabled AS storeEnabled,(${catalogVisible}) AS visible,
      IF(i.module='services' AND i.kind<>'product',${serviceCategoryLabel},NULL) AS categoryLabel`,
    from:`h5_catalog_items i ${catalogStore} ${serviceCategoryJoin}`, scope:section.scope,
    search:'i.title,i.description,i.provider,store.name,i.id', order:'i.updated_at DESC,i.id DESC',
    states:{published:catalogVisible,unpublished:'i.published=FALSE',paused:'i.published=TRUE AND store.enabled=FALSE'},
  }))
  adminRouter.post(section.path,async (req,res) => {
    const item = managedCatalogInput.parse(req.body)
    if ((item.kind === 'product') !== isProduct || item.kind === 'group') throw new HttpError(400,'项目类型不匹配')
    if (!isProduct && item.module==='services') throw new HttpError(400,'请由门店绑定账号在小程序发布周边服务帖')
    await checkStore(item.storeId)
    const id=await transaction(async conn=>{
      if(!item.storeId) return createCatalogItem(item,conn)
      const [[store]]=await conn.execute<RowDataPacket[]>('SELECT owner_user_id AS owner FROM h5_stores WHERE id=? FOR UPDATE',[item.storeId])
      const candidates=Object.entries(institutionContent).filter(([,t])=>t.module===item.module&&t.kind===item.kind&&t.category===item.category)
      const action=isProduct?'goods':candidates.length===1?candidates[0][0]:null
      if(!action||!store?.owner)throw new HttpError(400,'无法确定授权类型，请由店主在小程序提交')
      const {qualificationId}=await resolvePublication(conn,store.owner,action,{storeId:item.storeId})
      if(['medical','charity','immortality'].includes(item.module))throw new HttpError(400,'该类业务请由门店在小程序提交')
      const id=await createCatalogItem({...item,publisherId:store.owner},conn)
      await conn.execute('UPDATE h5_catalog_items SET institution_application_id=?,original_qualification_id=?,institution_content=? WHERE id=?',[qualificationId,qualificationId,isProduct?null:action,id])
      const [created]=await conn.execute<ResultSetHeader>("INSERT INTO publication_reviews(kind,source_id,action,user_id,store_id,title,state,reviewer_id,reviewed_at,rule_note) VALUES('catalog',?,?,?,?,?,?,?,UTC_TIMESTAMP(3),'后台录入')",
        [id,action,store.owner,item.storeId,item.title,item.published?'approved':'blocked',req.user.id])
      await recordDecision(conn,created.insertId,req.user.id,item.published?'approved':'blocked','后台录入')
      return id
    })
    res.status(201).json({id})
  })
  adminRouter.put(detail,async (req,res) => {
    const id = uuid.parse(req.params.id)
    const item = managedCatalogUpdate.parse(req.body)
    if ((item.kind === 'product') !== isProduct || item.kind === 'group') throw new HttpError(400,'项目类型不匹配')
    if (!isProduct && item.module==='services') await checkServiceCategory(item.category)
    await checkStore(item.storeId, !isProduct && item.module==='services' && item.published)
    const keepStore = isProduct ? '' : "AND IF(i.module='services', ?='services' AND i.store_id<=>?, ?<>'services')"
    await transaction(async conn=>{
      const [[review]]=await conn.execute<RowDataPacket[]>(
        "SELECT id FROM publication_reviews WHERE kind='catalog' AND source_id=? FOR UPDATE",[id])
      const [result] = await conn.execute<ResultSetHeader>(`UPDATE h5_catalog_items i SET module=?,category=?,kind=?,title=?,provider=?,description=?,area=?,
        venue=?,starts_at=?,closes_at=?,price_cents=?,stock=?,external_url=?,published=?,store_id=?
        WHERE id=? AND updated_at=? AND stock<=>? AND ${section.scope} ${keepStore}
          AND i.published=? AND i.store_id<=>?
          AND NOT EXISTS (SELECT 1 FROM publication_reviews pr WHERE pr.kind='catalog' AND pr.source_id=i.id AND pr.state<>'approved')
          AND (i.institution_application_id IS NULL OR
            (i.module=? AND i.kind=? AND i.category=? AND i.store_id<=>? AND i.provider=? AND i.venue<=>?))`,
      [...catalogValues(item),id,new Date(item.updatedAt),item.expectedStock,
        ...(isProduct ? [] : [item.module,item.storeId,item.module]),
        item.published,item.storeId,item.module,item.kind,item.category,item.storeId,item.provider,item.venue])
      if (!result.affectedRows) throw new HttpError(409,'记录已变化，或修改了机构认证限定的类型、署名或地点')
      if (review) {
        await conn.execute("UPDATE publication_reviews SET title=?,revision=revision+1,reviewer_id=?,reviewed_at=UTC_TIMESTAMP(3) WHERE id=?",[item.title,req.user.id,review.id])
        await recordDecision(conn,review.id,req.user.id,'approved','后台编辑已上架内容')
      }
    })
    res.json({ok:true})
  })
  adminRouter.patch(detail,async (req,res) => {
    const id = uuid.parse(req.params.id)
    const {published,reason}=publishedInput.extend({reason:z.string().trim().max(500).default('')}).parse(req.body)
    const [actual]=await rows(`SELECT id,store_id FROM h5_catalog_items i WHERE i.id=? AND ${section.scope}`,[id])
    if(!actual)throw new HttpError(404,'项目不存在')
    if(await legacyDecision('catalog',id,published?'pending':'blocked',req.user.id,reason))return res.json({ok:true})
    if(actual.store_id)throw new HttpError(409,'商品资料尚未提交审核')
    if (!isProduct && published) {
      const [item] = await rows<{ module:string; storeId:string|null }>(
        `SELECT i.module,i.store_id AS storeId FROM h5_catalog_items i WHERE i.id=? AND ${section.scope}`, [id])
      if (item?.module==='services') await checkStore(item.storeId, true)
    }
    await update(`UPDATE h5_catalog_items i SET published=? WHERE id=? AND ${section.scope}`,
      [published,id],section.name+'不存在')
    res.json({ok:true})
  })
}

// P0-2: 后台商品主图(1-5)、详情图(1-10)与多规格 SKU 管理
const adminImageLimit = 4 * Math.ceil((2 * 1024 * 1024) / 3) + 64
const adminSkuSchema = z
  .object({
    id: uuid.optional(),
    name: z.string().trim().min(1, '请填写规格名称').max(80),
    priceCents: z.number().int().min(1, '规格价格须大于 0').max(10_000_000),
    originalPriceCents: z.number().int().min(1, '原价须大于 0').max(10_000_000).nullable().optional(),
    stock: z.number().int().min(0, '规格库存不能为负').max(100_000),
    keepImage: z.boolean().optional(),
    image: z.string().max(adminImageLimit).nullable().optional(),
  })
  .strict()

adminRouter.get('/products/:id/media', async (req, res) => {
  const id = uuid.parse(req.params.id)
  const [item] = await rows("SELECT id FROM h5_catalog_items WHERE id=? AND kind='product'", [id])
  if (!item) throw new HttpError(404, '商品不存在')
  const [imgs, skus] = await Promise.all([
    rows<{ slot: 'main' | 'detail'; position: number }>(
      'SELECT slot,position FROM h5_product_images WHERE item_id=? ORDER BY slot,position',
      [id],
    ),
    rows<{ id: string; name: string; priceCents: number; originalPriceCents: number | null; stock: number; position: number; hasImage: number }>(
      'SELECT id,name,price_cents AS priceCents,original_price_cents AS originalPriceCents,stock,position,(image IS NOT NULL) AS hasImage FROM h5_product_skus WHERE item_id=? ORDER BY position,created_at',
      [id],
    ),
  ])
  res.json({
    mainPositions: imgs.filter((i) => i.slot === 'main').map((i) => i.position),
    detailPositions: imgs.filter((i) => i.slot === 'detail').map((i) => i.position),
    skus: skus.map((s) => ({ ...s, hasImage: Boolean(s.hasImage) })),
  })
})

adminRouter.get('/products/:id/images/:slot/:position', async (req, res) => {
  const id = uuid.parse(req.params.id)
  const slot = z.enum(['main', 'detail']).parse(req.params.slot)
  const pos = z.coerce.number().int().min(1).max(10).parse(req.params.position)
  const [row] = await rows<{ image: Buffer }>('SELECT image FROM h5_product_images WHERE item_id=? AND slot=? AND position=?', [id, slot, pos])
  if (!row) throw new HttpError(404, '商品图片不存在')
  res.set('Cache-Control', 'private, no-store').type('webp').send(row.image)
})

adminRouter.get('/products/:id/skus/:skuId/image', async (req, res) => {
  const id = uuid.parse(req.params.id)
  const skuId = uuid.parse(req.params.skuId)
  const [row] = await rows<{ image: Buffer | null }>('SELECT image FROM h5_product_skus WHERE id=? AND item_id=?', [skuId, id])
  if (!row?.image) throw new HttpError(404, '规格图片不存在')
  res.set('Cache-Control', 'private, no-store').type('webp').send(row.image)
})

adminRouter.put('/products/:id/media', async (req, res) => {
  const id = uuid.parse(req.params.id)
  const body = z
    .object({
      mainImages: z
        .array(z.union([z.object({ keepPosition: z.number().int().min(1).max(5) }).strict(), z.object({ dataUrl: z.string().max(adminImageLimit) }).strict()]))
        .max(5, '商品主图最多 5 张')
        .optional(),
      detailImages: z
        .array(z.union([z.object({ keepPosition: z.number().int().min(1).max(10) }).strict(), z.object({ dataUrl: z.string().max(adminImageLimit) }).strict()]))
        .max(10, '商品详情图最多 10 张')
        .optional(),
      skus: z.array(adminSkuSchema).max(20, '最多配置 20 个规格').optional(),
    })
    .strict()
    .parse(req.body)

  const [item] = await rows("SELECT id FROM h5_catalog_items WHERE id=? AND kind='product'", [id])
  if (!item) throw new HttpError(404, '商品不存在')

  const decodedMain = body.mainImages
    ? await Promise.all(body.mainImages.map(async (entry) => ('dataUrl' in entry ? { buf: await readPostImage(entry.dataUrl) } : { keep: entry.keepPosition })))
    : null
  const decodedDetail = body.detailImages
    ? await Promise.all(body.detailImages.map(async (entry) => ('dataUrl' in entry ? { buf: await readPostImage(entry.dataUrl) } : { keep: entry.keepPosition })))
    : null
  const decodedSkus = body.skus
    ? await Promise.all(
        body.skus.map(async (s) => ({
          ...s,
          buf: s.image ? await readPostImage(s.image) : null,
        })),
      )
    : null

  if (decodedSkus && decodedSkus.length) {
    const names = decodedSkus.map((s) => s.name.toLowerCase())
    if (new Set(names).size !== names.length) throw new HttpError(400, '规格名称不能重复')
  }

  await transaction(async (conn) => {
    const [[existing]] = await conn.execute<RowDataPacket[]>("SELECT id FROM h5_catalog_items WHERE id=? AND kind='product' FOR UPDATE", [id])
    if (!existing) throw new HttpError(404, '商品不存在')

    if (decodedMain) {
      const [oldMain] = await conn.execute<(RowDataPacket & { position: number; image: Buffer })[]>(
        "SELECT position,image FROM h5_product_images WHERE item_id=? AND slot='main'",
        [id],
      )
      const oldMap = new Map(oldMain.map((r) => [r.position, r.image]))
      const nextMain: Buffer[] = []
      for (const entry of decodedMain) {
        if ('buf' in entry && entry.buf) nextMain.push(entry.buf)
        else if ('keep' in entry && entry.keep !== undefined && oldMap.has(entry.keep)) nextMain.push(oldMap.get(entry.keep)!)
      }
      await conn.execute("DELETE FROM h5_product_images WHERE item_id=? AND slot='main'", [id])
      for (const [idx, buf] of nextMain.entries()) {
        await conn.execute("INSERT INTO h5_product_images(item_id,slot,position,image) VALUES(?,'main',?,?)", [id, idx + 1, buf])
      }
      if (nextMain[0]) {
        await conn.execute('INSERT INTO h5_product_covers(item_id,image) VALUES(?,?) ON DUPLICATE KEY UPDATE image=VALUES(image)', [id, nextMain[0]])
      } else {
        await conn.execute('DELETE FROM h5_product_covers WHERE item_id=?', [id])
      }
    }

    if (decodedDetail) {
      const [oldDetail] = await conn.execute<(RowDataPacket & { position: number; image: Buffer })[]>(
        "SELECT position,image FROM h5_product_images WHERE item_id=? AND slot='detail'",
        [id],
      )
      const oldMap = new Map(oldDetail.map((r) => [r.position, r.image]))
      const nextDetail: Buffer[] = []
      for (const entry of decodedDetail) {
        if ('buf' in entry && entry.buf) nextDetail.push(entry.buf)
        else if ('keep' in entry && entry.keep !== undefined && oldMap.has(entry.keep)) nextDetail.push(oldMap.get(entry.keep)!)
      }
      await conn.execute("DELETE FROM h5_product_images WHERE item_id=? AND slot='detail'", [id])
      for (const [idx, buf] of nextDetail.entries()) {
        await conn.execute("INSERT INTO h5_product_images(item_id,slot,position,image) VALUES(?,'detail',?,?)", [id, idx + 1, buf])
      }
    }

    if (decodedSkus) {
      const [oldSkus] = await conn.execute<(RowDataPacket & { id: string; image: Buffer | null; originalPriceCents: number | null })[]>(
        'SELECT id,image,original_price_cents AS originalPriceCents FROM h5_product_skus WHERE item_id=?',
        [id],
      )
      const oldSkuImages = new Map(oldSkus.map((s) => [s.id, s.image]))
      const oldSkuOriginals = new Map(oldSkus.map((s) => [s.id, s.originalPriceCents]))
      await conn.execute('DELETE FROM h5_product_skus WHERE item_id=?', [id])
      for (const [idx, sku] of decodedSkus.entries()) {
        const skuId = sku.id && oldSkuImages.has(sku.id) ? sku.id : randomUUID()
        const img = sku.buf ?? (sku.keepImage && sku.id ? oldSkuImages.get(sku.id) ?? null : null)
        const rawOrig = sku.originalPriceCents !== undefined ? sku.originalPriceCents : (sku.id ? oldSkuOriginals.get(sku.id) ?? null : null)
        const orig = rawOrig != null && rawOrig > sku.priceCents ? rawOrig : null
        await conn.execute(
          'INSERT INTO h5_product_skus(id,item_id,name,price_cents,original_price_cents,stock,position,image) VALUES(?,?,?,?,?,?,?,?)',
          [skuId, id, sku.name, sku.priceCents, orig, sku.stock, idx + 1, img],
        )
      }
      if (decodedSkus.length) {
        const minPrice = Math.min(...decodedSkus.map((s) => s.priceCents))
        const lowestOriginals = decodedSkus
          .filter((s) => s.priceCents === minPrice)
          .map((s) => (s.originalPriceCents !== undefined ? s.originalPriceCents : (s.id ? oldSkuOriginals.get(s.id) ?? null : null)))
          .filter((v): v is number => v != null && v > minPrice)
        const minOrig = lowestOriginals.length ? Math.max(...lowestOriginals) : null
        const totalStock = Math.min(100_000, decodedSkus.reduce((sum, s) => sum + s.stock, 0))
        await conn.execute('UPDATE h5_catalog_items SET price_cents=?,original_price_cents=?,stock=?,updated_at=UTC_TIMESTAMP(3) WHERE id=?', [minPrice, minOrig, totalStock, id])
      }
    }
  })

  res.json({ ok: true })
})

adminRouter.get('/pets',list({
  select:`p.id,p.name,p.species,p.breed,p.gender,DATE_FORMAT(p.birthday,'%Y-%m-%d') AS birthday,p.notes,
    u.display_name AS owner,u.username AS ownerUsername,i.identity_number AS identityNumber,p.created_at AS createdAt`,
  from:'pets p JOIN users u ON u.id=p.user_id LEFT JOIN pet_identities i ON i.pet_id=p.id',
  search:'p.name,p.breed,u.display_name,u.username,i.identity_number,p.id', order:'p.created_at DESC,p.id DESC',
  states:{cat:"p.species='cat'",dog:"p.species='dog'",other:"p.species='other'"},
}))
adminRouter.put('/pets/:id',async (req,res) => {
  const id = uuid.parse(req.params.id)
  const data = petSchema.omit({avatarAssetId:true}).strict().parse(req.body)
  const [pet] = await rows<{userId:string}>('SELECT user_id AS userId FROM pets WHERE id=?',[id])
  if (!pet) throw new HttpError(404,'宠物不存在')
  await updatePetRecord(pet.userId,id,data)
  res.json({ok:true})
})

const userPet = 'JOIN users u ON u.id=c.user_id LEFT JOIN pets p ON p.id=c.pet_id'
const publicContent = 'c.published_at IS NOT NULL OR c.hidden_at IS NOT NULL'
adminRouter.get('/posts',list({
  select:`c.id,c.title,c.topic,c.created_at AS createdAt,u.display_name AS author,p.name AS petName,
    (c.hidden_at IS NOT NULL) AS hidden,(SELECT COUNT(*) FROM h5_post_comments cm WHERE cm.post_id=c.id) AS commentCount`,
  from:`h5_posts c ${userPet}`, search:'c.title,c.body,u.display_name,p.name,c.id', order:'c.created_at DESC,c.id DESC',
  states:{published:'c.hidden_at IS NULL',hidden:'c.hidden_at IS NOT NULL'},
}))
adminRouter.get('/stories',list({
  select:`c.id,c.title,c.updated_at AS updatedAt,c.published_at AS publishedAt,
    u.display_name AS author,p.name AS petName,(c.hidden_at IS NOT NULL) AS hidden,JSON_LENGTH(c.scenes) AS sceneCount`,
  from:`h5_stories c ${userPet}`, search:'c.title,u.display_name,p.name,c.id', order:'c.updated_at DESC,c.id DESC',
  states:{published:'c.hidden_at IS NULL AND c.published_at IS NOT NULL',hidden:'c.hidden_at IS NOT NULL',
    draft:'c.hidden_at IS NULL AND c.published_at IS NULL'},
}))

const contentSections = [
  {path:'/posts',table:'h5_posts',media:'asset_id',details:'c.body',file:'image',scope:'TRUE',name:'动态'},
  {path:'/stories',table:'h5_stories',media:'cover_asset_id',details:'c.scenes',file:'cover',scope:publicContent,name:'作品'},
] as const
for (const section of contentSections) {
  const path = section.path + '/:id'
  const contentFrom = `FROM ${section.table} c LEFT JOIN assets a
    ON a.id=c.${section.media} AND a.kind='photo' AND a.user_id=c.user_id AND a.pet_id=c.pet_id
    WHERE c.id=? AND (${section.scope})`
  adminRouter.get(path,async (req,res) => {
    const [record] = await rows(`SELECT ${section.details},(a.id IS NOT NULL) AS hasImage ${contentFrom}`,[uuid.parse(req.params.id)])
    if (!record) throw new HttpError(404,section.name+'不存在或尚未发布')
    res.json({record})
  })
  adminRouter.get(path+'/'+section.file,async (req,res) => {
    const [image] = await rows<{fileKey:string}>(`SELECT a.file_key AS fileKey ${contentFrom}`,[uuid.parse(req.params.id)])
    res.type('webp').send(await photoThumbnail(image?.fileKey,960))
  })
  adminRouter.patch(path,async (req,res) => {
    const {hidden,reason}=hiddenInput.extend({reason:z.string().trim().max(500).default('')}).parse(req.body)
    if(await legacyDecision(section.table==='h5_posts'?'post':'story',uuid.parse(req.params.id),hidden?'blocked':'pending',req.user.id,reason))return res.json({ok:true})
    await update(`UPDATE ${section.table} c SET hidden_at=IF(?,COALESCE(hidden_at,UTC_TIMESTAMP(3)),NULL)
      WHERE id=? AND (${section.scope})`, [hidden,uuid.parse(req.params.id)],section.name+'不存在或尚未发布')
    res.json({ok:true})
  })
}
