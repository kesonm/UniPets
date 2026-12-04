import { randomUUID } from 'node:crypto'
import { Router } from 'express'
import type { RowDataPacket } from 'mysql2/promise'
import { z } from 'zod'
import { servicePhone } from '../../shared/h5-discovery.mjs'
import { requireAuth } from './auth.js'
import { rows, transaction } from './db.js'
import { HttpError } from './errors.js'
import { applicationFrom, approvedApplication } from './institution-access.js'
import { readPostImage } from './post-images.js'
import { resolveSubject, ownedSite } from './publisher-subject.js'

export const publisherProfiles = Router()
const params = z.object({ kind: z.enum(['store', 'org']), id: z.string().uuid() })

async function readProfile(raw: unknown, owner?: string) {
  const { kind, id } = params.parse(raw)
  const store = kind === 'store'
  const [subject] = await rows(
    store
      ? `SELECT s.name,s.phone,s.address,org.bio,s.logo_version AS avatarVersion FROM h5_stores s
       LEFT JOIN h5_institutions org ON org.site_key=s.id AND org.owner_user_id=s.owner_user_id
       WHERE s.id=? AND s.enabled=TRUE AND (? IS NULL OR s.owner_user_id=?)`
      : `SELECT COALESCE(org.display_name,org.name) AS name,org.contact_phone AS phone,NULL AS address,org.bio,org.avatar_version AS avatarVersion FROM h5_institutions org
       WHERE org.id=? AND org.site_key IS NULL AND (? IS NULL OR org.owner_user_id=?)`,
    [id, owner ?? null, owner ?? null]
  )
  if (!subject) throw new HttpError(404, '主体不存在或暂不可用')
  const qualifications = await rows(
    `SELECT a.id,a.type,a.public_details AS publicDetails,a.phone ${applicationFrom}
    WHERE ${store ? 'a.store_id=?' : 'org.id=? AND a.store_id IS NULL'} AND ${approvedApplication} ORDER BY a.submitted_at,a.id`,
    [id]
  )
  if (!store && !owner && !qualifications.length) throw new HttpError(404, '机构暂无有效认证')
  return { ...subject, phone: subject.phone || qualifications[0]?.phone || '', qualifications }
}

publisherProfiles.get('/:kind/:id', async (req, res) => res.json(await readProfile(req.params)))
publisherProfiles.get('/:kind/:id/mine', requireAuth, async (req, res) =>
  res.json(await readProfile(req.params, req.user.id))
)
publisherProfiles.get('/:kind/:id/avatar', async (req, res) => {
  const { kind, id } = params.parse(req.params)
  await readProfile(req.params)
  const [row] = await rows(
    kind === 'store'
      ? 'SELECT logo_image AS avatar FROM h5_stores WHERE id=? AND enabled=TRUE'
      : 'SELECT avatar FROM h5_institutions WHERE id=?',
    [id]
  )
  if (!row?.avatar) throw new HttpError(404, '暂无头像')
  res.type('webp').send(row.avatar)
})
publisherProfiles.put('/:kind/:id', requireAuth, async (req, res) => {
  const { kind, id } = params.parse(req.params)
  const data = z
    .object({
      name: z.string().trim().min(2).max(120).optional(),
      phone: z.string().trim().max(40).refine(servicePhone, '请填写有效电话').optional(),
      bio: z.string().trim().max(500),
      avatar: z.string().optional(),
      sections: z.array(z.object({ id: z.string().uuid(), text: z.string().trim().max(800) })).max(11),
    })
    .strict()
    .parse(req.body)
  const avatar = data.avatar ? await readPostImage(data.avatar) : null
  await transaction(async (conn) => {
    const site = kind === 'store' ? await ownedSite(conn, req.user.id, id) : undefined
    const org = await resolveSubject(conn, req.user.id, site, site?.name || '', site ? undefined : id)
    await conn.execute(
      `UPDATE h5_institutions SET bio=?, display_name=COALESCE(?,display_name),contact_phone=COALESCE(?,contact_phone)
      WHERE id=?`,
      [data.bio, site ? null : (data.name ?? null), site ? null : (data.phone ?? null), org]
    )
    if (avatar && site) {
      await conn.execute('UPDATE h5_stores SET logo_image=?,logo_version=? WHERE id=?',[avatar,randomUUID().replace(/-/g,'').slice(0,16),id])
    } else if (avatar)
      await conn.execute('UPDATE h5_institutions SET avatar=?,avatar_version=? WHERE id=?', [
        avatar,
        randomUUID(),
        org,
      ])
    for (const section of data.sections) {
      const [[allowed]] = await conn.execute<RowDataPacket[]>(
        `SELECT a.id ${applicationFrom}
        WHERE a.id=? AND org.owner_user_id=? AND ${site ? 'a.store_id=?' : 'org.id=? AND a.store_id IS NULL'}
        AND ${approvedApplication} FOR UPDATE`,
        [section.id, req.user.id, id]
      )
      if (!allowed) throw new HttpError(409, '资质已变化，请重新打开主页资料')
      await conn.execute('UPDATE h5_institution_applications SET public_details=? WHERE id=?', [
        section.text,
        section.id,
      ])
    }
  })
  res.json({ ok: true })
})
