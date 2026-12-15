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
import { ownedSite } from './publisher-subject.js'

export const publisherProfiles = Router()
const params = z.object({ kind: z.enum(['store', 'org']), id: z.string().uuid() })

async function storeFor(raw:unknown) {
  const {kind,id}=params.parse(raw)
  if(kind==='store')return id
  const [link]=await rows("SELECT site_key AS id FROM h5_store_subject_links WHERE id=? AND site_key IS NOT NULL UNION SELECT store_id FROM h5_store_aliases WHERE kind='org' AND old_id=? LIMIT 1",[id,id])
  if(!link) throw new HttpError(404,'门店不存在')
  return String(link.id)
}
async function readProfile(raw:unknown,owner?:string) {
  const id=await storeFor(raw)
  const [subject]=await rows("SELECT name,phone,address,bio,logo_version AS avatarVersion FROM h5_stores WHERE id=? AND enabled=TRUE AND (? IS NULL OR owner_user_id=?)",[id,owner??null,owner??null])
  if(!subject) throw new HttpError(404,'门店不存在或暂不可用')
  const qualifications=await rows(`SELECT a.id,a.type,a.public_details AS publicDetails,site.phone ${applicationFrom}
    WHERE a.store_id=? AND ${approvedApplication} ORDER BY a.submitted_at,a.id`,[id])
  return {...subject,qualifications}
}

publisherProfiles.get('/:kind/:id', async (req, res) => res.json(await readProfile(req.params)))
publisherProfiles.get('/:kind/:id/mine', requireAuth, async (req, res) =>
  res.json(await readProfile(req.params, req.user.id))
)
publisherProfiles.get('/:kind/:id/avatar', async (req, res) => {
  const id=await storeFor(req.params)
  const [row]=await rows('SELECT logo_image AS avatar FROM h5_stores WHERE id=? AND enabled=TRUE',[id])
  if (!row?.avatar) throw new HttpError(404, '暂无头像')
  res.type('webp').send(row.avatar)
})
publisherProfiles.put('/:kind/:id', requireAuth, async (req, res) => {
  const id = await storeFor(req.params)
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
    await ownedSite(conn, req.user.id, id)
    await conn.execute('UPDATE h5_stores SET bio=? WHERE id=?',[data.bio,id])
    if (avatar) await conn.execute('UPDATE h5_stores SET logo_image=?,logo_version=? WHERE id=?',[avatar,randomUUID().replace(/-/g,'').slice(0,16),id])
    for (const section of data.sections) {
      const [[allowed]] = await conn.execute<RowDataPacket[]>(
        `SELECT a.id ${applicationFrom}
        WHERE a.id=? AND org.owner_user_id=? AND a.store_id=?
        AND ${approvedApplication} FOR UPDATE`,
        [section.id, req.user.id, id]
      )
      if (!allowed) throw new HttpError(409, '资质已变化，请重新打开主页资料')
      await conn.execute('UPDATE h5_store_qualifications SET public_details=? WHERE id=?', [
        section.text,
        section.id,
      ])
    }
  })
  res.json({ ok: true })
})
