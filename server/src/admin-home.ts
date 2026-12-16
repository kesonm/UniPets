import { Router } from 'express'
import type { ResultSetHeader } from 'mysql2/promise'
import { z } from 'zod'
import { defaultHomeLayout, homeBlocks, homeEntries } from '../../shared/home-layout.mjs'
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
const schema = z
  .object({
    blocks: z
      .array(z.object({ id: z.enum(['directory', 'offers', 'partner']), enabled: z.boolean() }).strict())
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
  })

async function settings() {
  const [row] = await rows('SELECT layout,revision,updated_at AS updatedAt FROM h5_home_settings WHERE id=1')
  const parsed = schema.safeParse(row?.layout)
  return { layout: parsed.success ? parsed.data : defaultHomeLayout(), revision: row.revision, updatedAt: row.updatedAt }
}
publicSettingsRouter.get('/', async (_req, res) => {
  const { layout } = await settings()
  res.json({ layout })
})
homeSettingsRouter.get('/', async (_req, res) => res.json(await settings()))
homeSettingsRouter.put('/', async (req, res) => {
  const { layout, revision } = z.object({ layout: schema, revision: z.number().int().positive() }).strict().parse(req.body)
  const [result] = await db.execute<ResultSetHeader>(
    'UPDATE h5_home_settings SET layout=?, revision=revision+1,operator_id=?,updated_at=UTC_TIMESTAMP(3) WHERE id=1 AND revision=?',
    [JSON.stringify(layout), req.user.id, revision],
  )
  if (!result.affectedRows) throw new HttpError(409, '其他管理员已更新首页，请重新加载后再修改')
  res.json({ ok: true })
})
