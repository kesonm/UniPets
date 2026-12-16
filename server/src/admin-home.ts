import { randomUUID } from 'node:crypto'
import { Router } from 'express'
import type { ResultSetHeader } from 'mysql2/promise'
import sharp from 'sharp'
import { z } from 'zod'
import {
  defaultHomeLayout,
  homeBlocks,
  homeEntries,
  homeRoutePresets,
  normalizeHomeLayout,
} from '../../shared/home-layout.mjs'
import { db, rows } from './db.js'
import { HttpError } from './errors.js'

export const homeSettingsRouter = Router()
export const publicSettingsRouter = Router()

const lane = z
  .object({
    enabled: z.boolean(),
    autoplay: z.boolean(),
    interval: z.number().int().min(1500).max(30000),
  })
  .strict()

const entryIds = new Set(homeEntries.map((item) => item.id))
const routeIds = new Set(homeRoutePresets.map((item) => item.id))
const uuid = z.string().uuid()
const maxBannerBytes = 6 * 1024 * 1024

const bannerSchema = z
  .object({
    id: z.string().trim().min(1).max(40),
    imageId: uuid,
    title: z.string().trim().max(30).default(''),
    subtitle: z.string().trim().max(50).default(''),
    routeId: z.string().refine((id) => routeIds.has(id), '请选择有效的跳转页面'),
    enabled: z.boolean(),
  })
  .strict()

const announcementSchema = z
  .object({
    enabled: z.boolean(),
    text: z.string().trim().max(80).default(''),
    routeId: z.string().refine((id) => routeIds.has(id), '请选择有效的公告跳转页面'),
  })
  .strict()

const schema = z
  .object({
    blocks: z
      .array(z.object({ id: z.enum(['banners', 'directory', 'offers', 'partner']), enabled: z.boolean() }).strict())
      .length(Object.keys(homeBlocks).length),
    entries: z
      .array(
        z
          .object({
            id: z.string().refine((id) => entryIds.has(id), '未知首页入口'),
            enabled: z.boolean(),
            label: z.string().trim().min(1).max(5),
          })
          .strict(),
      )
      .length(homeEntries.length),
    lanes: z.object({ deal: lane, hot: lane }).strict(),
    banners: z.array(bannerSchema).max(8, '活动海报最多配置 8 张').default([]),
    announcement: announcementSchema.default({ enabled: false, text: '', routeId: '' }),
  })
  .strict()
  .superRefine((layout, ctx) => {
    const fail = (message: string) => ctx.addIssue({ code: 'custom', message })
    if (!layout.blocks.some((b) => b.enabled)) fail('至少保留一个首页板块')
    if (
      new Set(layout.blocks.map((b) => b.id)).size !== layout.blocks.length ||
      new Set(layout.entries.map((e) => e.id)).size !== layout.entries.length
    )
      fail('首页板块或入口重复')
    if (layout.blocks.some((b) => b.enabled && b.id === 'directory') && !layout.entries.some((entry) => entry.enabled))
      fail('全部服务至少需要一个入口')
    if (layout.blocks.some((b) => b.enabled && b.id === 'offers') && !layout.lanes.deal.enabled && !layout.lanes.hot.enabled)
      fail('首页轮播至少需要一个栏目')
    if (layout.announcement.enabled && !layout.announcement.text.trim())
      fail('开启首页公告时请填写公告内容')
  })

async function settings() {
  const [row] = await rows('SELECT layout,revision,updated_at AS updatedAt FROM h5_home_settings WHERE id=1')
  const normalized = normalizeHomeLayout(row?.layout)
  const parsed = schema.safeParse(normalized)
  return {
    layout: parsed.success ? parsed.data : defaultHomeLayout(),
    revision: row?.revision ?? 1,
    updatedAt: row?.updatedAt ?? null,
  }
}

publicSettingsRouter.get('/', async (_req, res) => {
  const { layout } = await settings()
  res.json({ layout })
})

publicSettingsRouter.get('/banners/:id', async (req, res) => {
  const id = uuid.parse(req.params.id)
  const [row] = await rows<{ image: Buffer }>('SELECT image FROM h5_home_banner_images WHERE id=?', [id])
  if (!row) throw new HttpError(404, '海报图片不存在')
  res.set('Cache-Control', 'public, max-age=31536000, immutable').type('webp').send(row.image)
})

homeSettingsRouter.get('/', async (_req, res) => res.json(await settings()))

homeSettingsRouter.post('/banner-image', async (req, res) => {
  const { image } = z
    .object({ image: z.string().max(4 * Math.ceil(maxBannerBytes / 3) + 64, '请选择 6 MB 以内的图片') })
    .strict()
    .parse(req.body)
  const match = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(image)
  if (!match) throw new HttpError(400, '请上传 JPG、PNG 或 WebP 格式的海报图片')
  const bytes = Buffer.from(match[2], 'base64')
  if (bytes.length > maxBannerBytes) throw new HttpError(413, '请选择 6 MB 以内的海报图片')
  let webp: Buffer
  try {
    const source = sharp(bytes, { limitInputPixels: 25_000_000 })
    const meta = await source.metadata()
    if (meta.format !== match[1] || (meta.pages ?? 1) !== 1) throw new Error('Invalid image')
    webp = await source.rotate().resize(1200, 600, { fit: 'inside', withoutEnlargement: true }).webp({ quality: 84 }).toBuffer()
  } catch {
    throw new HttpError(400, '图片无法解析，请重新选择')
  }
  const id = randomUUID()
  await db.execute('INSERT INTO h5_home_banner_images(id,image,created_by) VALUES(?,?,?)', [id, webp, req.user.id])
  res.status(201).json({ id })
})

homeSettingsRouter.put('/', async (req, res) => {
  const { layout, revision } = z.object({ layout: schema, revision: z.number().int().positive() }).strict().parse(req.body)
  const [result] = await db.execute<ResultSetHeader>(
    'UPDATE h5_home_settings SET layout=?, revision=revision+1,operator_id=?,updated_at=UTC_TIMESTAMP(3) WHERE id=1 AND revision=?',
    [JSON.stringify(layout), req.user.id, revision],
  )
  if (!result.affectedRows) throw new HttpError(409, '其他管理员已更新首页，请重新加载后再修改')
  res.json({ ok: true })
})
