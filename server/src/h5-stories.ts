import { communityVisible, reviewStory, submitCommunityText, withdrawDiscussion } from './community-review.js'
import { withdrawReview } from './review-core.js'
import { randomUUID } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import type { Request } from 'express'
import { Router } from 'express'
import type { ResultSetHeader, RowDataPacket } from 'mysql2/promise'
import { z } from 'zod'
import { ownedPet, photoThumbnail, removeFile, storagePath } from './assets.js'
import { optionalAuth, requireAuth } from './auth.js'
import { config } from './config.js'
import { rows, transaction } from './db.js'
import { HttpError } from './errors.js'
import { assertPetPhoto } from './h5-pet-records.js'
import { requirePublishingStore } from './h5-storefront.js'
import { readPostImage } from './post-images.js'

export const h5StoriesRouter = Router()
const uuid = z.string().uuid()
const storyCategoryIds = ['daily', 'storybook', 'guide', 'funny'] as const
const storyMediaTypes = ['article', 'video'] as const
const scenePosition = z.coerce.number().int().min(1).max(8)
const singleImageLimit = 2 * 1024 * 1024
const singleImageString = z.string().max(4 * Math.ceil(singleImageLimit / 3) + 24)
const maxStoryVideoBytes = 50 * 1024 * 1024

const storyFields = `s.id,s.title,s.category,s.media_type AS mediaType,
  (s.video_key IS NOT NULL) AS hasVideo,s.video_duration AS videoDuration,
  s.published_at AS publishedAt,p.name AS petName,COALESCE(merchant.name,u.display_name) AS author,
  (u.avatar_image IS NOT NULL) AS authorHasAvatar,
  merchant.id AS storeId,merchant.name AS storeName,merchant.logo_version AS storeLogoVersion,
  s.location_label AS locationLabel,
  (a.id IS NOT NULL OR EXISTS(SELECT 1 FROM h5_story_scene_images img WHERE img.story_id=s.id)) AS hasCover,
  JSON_LENGTH(s.scenes) AS sceneCount,
  (SELECT COUNT(*) FROM h5_story_reactions r WHERE r.story_id=s.id AND kind='like') AS likes,
  (SELECT COUNT(*) FROM h5_story_reactions r WHERE r.story_id=s.id AND kind='favorite') AS favorites,
  (SELECT COUNT(*) FROM h5_story_comments c WHERE c.story_id=s.id AND ${communityVisible('storyComment','c.id')}) AS commentCount`

const storyFrom = `FROM h5_stories s LEFT JOIN pets p ON p.id=s.pet_id AND p.user_id=s.user_id
  JOIN users u ON u.id=s.user_id LEFT JOIN assets a ON a.id=s.cover_asset_id
    AND a.kind='photo' AND a.pet_id=s.pet_id AND a.user_id=s.user_id
  LEFT JOIN h5_stores merchant ON merchant.id=s.store_id AND merchant.owner_user_id=s.user_id AND merchant.enabled=TRUE`

const storyInput = z
  .object({
    title: z.string().trim().min(1, '请填写作品标题').max(100),
    category: z.enum(storyCategoryIds).optional(),
    mediaType: z.enum(storyMediaTypes).optional(),
    videoDuration: z.coerce.number().int().min(0).max(600).nullable().optional(),
    scenes: z.array(z.string().trim().min(1).max(500)).min(1, '请填写作品内容').max(8),
    petId: uuid.nullable().optional(),
    coverAssetId: uuid.nullable().default(null),
    publish: z.boolean().default(false),
    storeId: uuid.nullable().optional(),
    locationLabel: z.string().trim().max(120).nullable().optional(),
  })
  .strict()

type PublicStory = {
  id: string
  title: string
  category: (typeof storyCategoryIds)[number]
  mediaType: (typeof storyMediaTypes)[number]
  hasVideo: number
  videoDuration: number | null
  publishedAt: Date
  petName: string
  author: string
  authorHasAvatar: number
  hasCover: number
  sceneCount: number
  likes: number
  favorites: number
  commentCount: number
  storeId: string | null
  storeName: string | null
  storeLogoVersion: string | null
  locationLabel: string | null
}

function readRawRequestBody(req: Request, maxBytes: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    let total = 0
    let done = false
    const fail = (err: Error) => {
      if (done) return
      done = true
      reject(err)
    }
    req.on('data', (chunk: Buffer) => {
      if (done) return
      total += chunk.length
      if (total > maxBytes) {
        req.pause()
        fail(new HttpError(413, '视频超过 50MB 限制，请压缩或裁剪后再上传'))
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      if (done) return
      done = true
      resolve(Buffer.concat(chunks, total))
    })
    req.on('error', err => fail(err))
  })
}

function extractMultipartFile(raw: Buffer, contentType: string): { file: Buffer; fields: Record<string, string> } {
  const match = contentType.match(/boundary=(?:"([^"]+)"|([^;\s]+))/i)
  const boundary = match?.[1] || match?.[2]
  if (!boundary) throw new HttpError(400, '视频上传格式缺少边界标识')

  const delim = Buffer.from(`--${boundary}`)
  const headerSep = Buffer.from('\r\n\r\n')
  const fields: Record<string, string> = {}
  let file: Buffer | null = null

  let pos = raw.indexOf(delim)
  while (pos !== -1) {
    pos += delim.length
    if (raw[pos] === 0x2d && raw[pos + 1] === 0x2d) break // "--" end boundary
    if (raw[pos] === 0x0d && raw[pos + 1] === 0x0a) pos += 2

    const headerEnd = raw.indexOf(headerSep, pos)
    if (headerEnd === -1) break
    const headerText = raw.subarray(pos, headerEnd).toString('utf8')
    const bodyStart = headerEnd + headerSep.length
    const nextDelim = raw.indexOf(delim, bodyStart)
    if (nextDelim === -1) break
    // Trim trailing CRLF before next boundary
    let bodyEnd = nextDelim
    if (bodyEnd >= 2 && raw[bodyEnd - 2] === 0x0d && raw[bodyEnd - 1] === 0x0a) bodyEnd -= 2

    const body = raw.subarray(bodyStart, bodyEnd)
    const nameMatch = headerText.match(/name="([^"]+)"/i)
    const isFile = /filename="/i.test(headerText)
    if (isFile) {
      file = body
    } else if (nameMatch?.[1]) {
      fields[nameMatch[1]] = body.toString('utf8').trim()
    }
    pos = nextDelim
  }

  if (!file || !file.length) throw new HttpError(400, '未接收到视频文件')
  return { file, fields }
}

function assertValidVideoBuffer(buf: Buffer) {
  if (buf.length < 12) throw new HttpError(400, '视频文件内容不完整')
  if (buf.length > maxStoryVideoBytes) throw new HttpError(413, '视频超过 50MB 限制，请压缩或裁剪后再上传')
  const boxType = buf.subarray(4, 8).toString('ascii')
  if (!['ftyp', 'moov', 'mdat', 'wide', 'free'].includes(boxType)) {
    throw new HttpError(400, '仅支持 MP4 / MOV 格式的视频文件')
  }
}

export function publicStories(
  q = '',
  category?: (typeof storyCategoryIds)[number],
  mediaType?: (typeof storyMediaTypes)[number],
) {
  const clauses: string[] = []
  const params: string[] = [q, q]
  if (category) {
    clauses.push('AND s.category=?')
    params.push(category)
  }
  if (mediaType) {
    clauses.push('AND s.media_type=?')
    params.push(mediaType)
  }
  return rows<PublicStory>(
    `SELECT ${storyFields} ${storyFrom}
     WHERE s.published_at IS NOT NULL AND s.hidden_at IS NULL
       AND (?='' OR LOCATE(?,CONCAT_WS(' ',s.title,p.name,u.display_name))>0)
       ${clauses.join(' ')}
     ORDER BY s.published_at DESC,s.id LIMIT 60`,
    params,
  )
}

h5StoriesRouter.get('/stories', async (req, res) => {
  const { q, category, mediaType } = z
    .object({
      q: z.string().trim().max(60).default(''),
      category: z.enum(storyCategoryIds).optional(),
      mediaType: z.enum(storyMediaTypes).optional(),
    })
    .parse(req.query)
  res.json({ stories: await publicStories(q, category, mediaType) })
})

h5StoriesRouter.get('/stories/:id', async (req, res) => {
  const id = uuid.parse(req.params.id)
  const [[story], imageRows] = await Promise.all([
    rows<Record<string, unknown>>(
      `SELECT ${storyFields},s.scenes ${storyFrom}
       WHERE s.id=? AND s.published_at IS NOT NULL AND s.hidden_at IS NULL`,
      [id],
    ),
    rows<{ position: number }>(
      'SELECT position FROM h5_story_scene_images WHERE story_id=? ORDER BY position ASC',
      [id],
    ),
  ])
  if (!story) throw new HttpError(404, '作品未发布或已撤回')
  res.json({
    story: {
      ...story,
      sceneImagePositions: imageRows.map(r => Number(r.position)),
    },
  })
})

h5StoriesRouter.get('/stories/:id/cover', optionalAuth, async (req, res) => {
  const id = uuid.parse(req.params.id)
  const viewerId = req.user?.id ?? ''
  const [story] = await rows<{ fileKey: string | null }>(
    `SELECT a.file_key AS fileKey ${storyFrom}
     WHERE s.id=? AND ((s.published_at IS NOT NULL AND s.hidden_at IS NULL) OR s.user_id=?)`,
    [id, viewerId],
  )
  if (!story) throw new HttpError(404, '作品未发布或已撤回')
  if (story.fileKey) {
    res.type('webp').send(await photoThumbnail(story.fileKey, 800))
    return
  }
  const [sceneImg] = await rows<{ image: Buffer }>(
    'SELECT image FROM h5_story_scene_images WHERE story_id=? ORDER BY position ASC LIMIT 1',
    [id],
  )
  if (!sceneImg) throw new HttpError(404, '封面图不存在')
  res.type('webp').send(sceneImg.image)
})

h5StoriesRouter.get('/stories/:id/author-avatar', async (req, res) => {
  const id = uuid.parse(req.params.id)
  const [row] = await rows<{ image: Buffer | null }>(
    `SELECT u.avatar_image AS image FROM h5_stories s
     JOIN users u ON u.id=s.user_id
     WHERE s.id=? AND s.published_at IS NOT NULL AND s.hidden_at IS NULL`,
    [id],
  )
  if (!row?.image) throw new HttpError(404, '创作者头像不存在')
  res.setHeader('Cache-Control', 'private, no-store')
  res.type('webp').send(row.image)
})

h5StoriesRouter.get('/stories/:id/video', optionalAuth, async (req, res) => {
  const id = uuid.parse(req.params.id)
  const viewerId = req.user?.id ?? ''
  const [story] = await rows<{ videoKey: string | null }>(
    `SELECT s.video_key AS videoKey FROM h5_stories s
     WHERE s.id=? AND ((s.published_at IS NOT NULL AND s.hidden_at IS NULL) OR s.user_id=?)`,
    [id, viewerId],
  )
  if (!story?.videoKey) throw new HttpError(404, '视频不存在或已撤回')
  res.setHeader('Content-Type', 'video/mp4')
  res.setHeader('Accept-Ranges', 'bytes')
  res.setHeader('Cache-Control', 'private, no-store')
  res.sendFile(storagePath(story.videoKey), err => {
    if (err && !res.headersSent) res.status(404).json({ error: '视频文件不存在' })
  })
})

h5StoriesRouter.post('/stories/:id/video', requireAuth, async (req, res) => {
  const id = uuid.parse(req.params.id)
  const contentType = req.get('content-type') || ''
  const raw = await readRawRequestBody(req, maxStoryVideoBytes + 128 * 1024)

  let videoBytes: Buffer
  let durationParam: unknown = req.query.duration
  if (contentType.toLowerCase().includes('multipart/form-data')) {
    const parsed = extractMultipartFile(raw, contentType)
    videoBytes = parsed.file
    if (parsed.fields.duration !== undefined && durationParam === undefined) {
      durationParam = parsed.fields.duration
    }
  } else {
    videoBytes = raw
  }

  assertValidVideoBuffer(videoBytes)
  const duration =
    durationParam !== undefined && durationParam !== ''
      ? z.coerce.number().int().min(0).max(600).parse(durationParam)
      : null

  const newKey = `${randomUUID()}.mp4`
  await mkdir(config.storage, { recursive: true })
  await writeFile(storagePath(newKey), videoBytes, { flag: 'wx' })

  let oldKey: string | null = null
  try {
    await transaction(async conn => {
      const [[story]] = await conn.execute<(RowDataPacket & { id: string; videoKey: string | null })[]>(
        'SELECT id, video_key AS videoKey FROM h5_stories WHERE id=? AND user_id=? FOR UPDATE',
        [id, req.user.id],
      )
      if (!story) throw new HttpError(404, '作品不存在')
      oldKey = story.videoKey
      await conn.execute(
        `UPDATE h5_stories
         SET media_type='video', video_key=?, video_duration=COALESCE(?, video_duration), video_size=?
         WHERE id=? AND user_id=?`,
        [newKey, duration, videoBytes.length, id, req.user.id],
      )
      await reviewStory(conn,id)
    })
  } catch (err) {
    await removeFile(newKey)
    throw err
  }
  if (oldKey) await removeFile(oldKey)
  res.json({ ok: true, size: videoBytes.length, duration })
})

h5StoriesRouter.get('/stories/:id/scenes/:position/image', optionalAuth, async (req, res) => {
  const id = uuid.parse(req.params.id)
  const position = scenePosition.parse(req.params.position)
  const viewerId = req.user?.id ?? ''
  const [photo] = await rows<{ image: Buffer }>(
    `SELECT img.image FROM h5_story_scene_images img
     JOIN h5_stories s ON s.id=img.story_id
     WHERE img.story_id=? AND img.position=? AND ((s.published_at IS NOT NULL AND s.hidden_at IS NULL) OR s.user_id=?)`,
    [id, position, viewerId],
  )
  if (!photo) throw new HttpError(404, '分镜配图不存在')
  res.type('webp').send(photo.image)
})

h5StoriesRouter.put('/stories/:id/scenes/:position/image', requireAuth, async (req, res) => {
  const id = uuid.parse(req.params.id)
  const position = scenePosition.parse(req.params.position)
  const { image } = z.object({ image: singleImageString }).strict().parse(req.body)
  const buffer = await readPostImage(image)

  await transaction(async conn => {
    const [[story]] = await conn.execute<(RowDataPacket & { id: string })[]>(
      'SELECT id FROM h5_stories WHERE id=? AND user_id=? FOR UPDATE',
      [id, req.user.id],
    )
    if (!story) throw new HttpError(404, '作品不存在')
    await conn.execute(
      `INSERT INTO h5_story_scene_images (story_id, position, image) VALUES (?, ?, ?)
       ON DUPLICATE KEY UPDATE image=VALUES(image)`,
      [id, position, buffer],
    )
    await reviewStory(conn,id)
  })
  res.json({ ok: true })
})

h5StoriesRouter.delete('/stories/:id/scenes/:position/image', requireAuth, async (req, res) => {
  const id = uuid.parse(req.params.id)
  const position = scenePosition.parse(req.params.position)
  await transaction(async conn => {
    const [[story]] = await conn.execute<(RowDataPacket & { id: string })[]>(
      'SELECT id FROM h5_stories WHERE id=? AND user_id=? FOR UPDATE',
      [id, req.user.id],
    )
    if (!story) throw new HttpError(404, '作品不存在')
    await conn.execute('DELETE FROM h5_story_scene_images WHERE story_id=? AND position=?', [id, position])
    await reviewStory(conn,id)
  })
  res.sendStatus(204)
})

h5StoriesRouter.delete('/stories/:id/scenes/images', requireAuth, async (req, res) => {
  const id = uuid.parse(req.params.id)
  const fromPosition = z.coerce.number().int().min(1).max(9).default(1).parse(req.query.fromPosition)
  await transaction(async conn => {
    const [[story]] = await conn.execute<(RowDataPacket & { id: string })[]>(
      'SELECT id FROM h5_stories WHERE id=? AND user_id=? FOR UPDATE',
      [id, req.user.id],
    )
    if (!story) throw new HttpError(404, '作品不存在')
    await conn.execute('DELETE FROM h5_story_scene_images WHERE story_id=? AND position>=?', [id, fromPosition])
    await reviewStory(conn,id)
  })
  res.sendStatus(204)
})

h5StoriesRouter.get('/my-stories', requireAuth, async (req, res) => {
  const stories = await rows<Record<string, unknown> & { id: string }>(
    `SELECT ${storyFields},s.pet_id AS petId,s.cover_asset_id AS coverAssetId,
      s.scenes,s.updated_at AS updatedAt,(s.hidden_at IS NOT NULL) AS hidden ${storyFrom}
     WHERE s.user_id=? ORDER BY s.updated_at DESC,s.id LIMIT 100`,
    [req.user.id],
  )
  const ids = stories.map(s => s.id)
  const imgMap = new Map<string, number[]>()
  if (ids.length) {
    const imgRows = await rows<{ storyId: string; position: number }>(
      `SELECT story_id AS storyId, position FROM h5_story_scene_images
       WHERE story_id IN (${ids.map(() => '?').join(',')}) ORDER BY position ASC`,
      ids,
    )
    for (const row of imgRows) {
      const list = imgMap.get(row.storyId) ?? []
      list.push(Number(row.position))
      imgMap.set(row.storyId, list)
    }
  }
  res.json({
    stories: stories.map(s => ({ ...s, sceneImagePositions: imgMap.get(s.id) ?? [] })),
  })
})

h5StoriesRouter.get('/my-story-reactions', requireAuth, async (req, res) => {
  const [favorites, likes] = await Promise.all([
    rows(
      `SELECT ${storyFields} ${storyFrom} JOIN h5_story_reactions saved ON saved.story_id=s.id
       WHERE saved.user_id=? AND saved.kind='favorite' AND s.published_at IS NOT NULL AND s.hidden_at IS NULL
       ORDER BY s.published_at DESC,s.id LIMIT 100`,
      [req.user.id],
    ),
    rows<{ id: string }>(
      `SELECT r.story_id AS id FROM h5_story_reactions r JOIN h5_stories s ON s.id=r.story_id
       WHERE r.user_id=? AND r.kind='like' AND s.published_at IS NOT NULL AND s.hidden_at IS NULL`,
      [req.user.id],
    ),
  ])
  res.json({ favorites, likedIds: likes.map(like => like.id) })
})

h5StoriesRouter.post('/stories', requireAuth, async (req, res) => {
  const { petId, title, category, mediaType, videoDuration, scenes, coverAssetId, publish, storeId, locationLabel } = storyInput
    .extend({ petId: uuid.nullable().default(null) })
    .parse(req.body)
  const userId = req.user.id
  if (petId) await ownedPet(userId, petId)
  await assertPetPhoto(userId, petId, coverAssetId)
  const id = randomUUID()
  const reviewStatus = await transaction(async connection => {
    if (storeId) await requirePublishingStore(connection, storeId, userId)
    await connection.execute(
      `INSERT INTO h5_stories (id,pet_id,user_id,title,category,media_type,video_duration,scenes,cover_asset_id,store_id,location_label,published_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,IF(?,UTC_TIMESTAMP(3),NULL))`,
      [
        id,
        petId,
        userId,
        title,
        category ?? 'daily',
        mediaType ?? 'article',
        videoDuration ?? null,
        JSON.stringify(scenes),
        coverAssetId,
        storeId ?? null,
        locationLabel || null,
        publish,
      ],
    )
    if (publish) return reviewStory(connection,id)
  })
  res.status(201).json({ id, reviewStatus, ...(reviewStatus && reviewStatus!=='approved' ? {hidden:true} : {}) })
})

h5StoriesRouter.put('/stories/:id', requireAuth, async (req, res) => {
  const id = uuid.parse(req.params.id)
  const input = storyInput.parse(req.body)
  const reviewStatus = await transaction(async connection => {
    const [[story]] = await connection.execute<RowDataPacket[]>(
      'SELECT pet_id AS petId,store_id AS storeId FROM h5_stories WHERE id=? AND user_id=? FOR UPDATE',[id,req.user.id])
    if (!story) throw new HttpError(404,'作品不存在')
    const petId = input.petId === undefined ? story.petId : input.petId
    if (petId && petId !== story.petId) await ownedPet(req.user.id,petId)
    await assertPetPhoto(req.user.id,petId,input.coverAssetId)
    const storeId = input.storeId === undefined && input.publish ? story.storeId : input.storeId
    if (storeId) await requirePublishingStore(connection,storeId,req.user.id)
    await connection.execute(
      `UPDATE h5_stories SET pet_id=IF(?, ?, pet_id),title=?,category=COALESCE(?,category),media_type=COALESCE(?,media_type),
        video_duration=COALESCE(?,video_duration),scenes=?,cover_asset_id=?,
        store_id=IF(?, ?, store_id),location_label=IF(?, ?, location_label),
        published_at=IF(?,COALESCE(published_at,UTC_TIMESTAMP(3)),NULL)
       WHERE id=? AND user_id=?`,
      [
        input.petId !== undefined,
        petId,
        input.title,
        input.category ?? null,
        input.mediaType ?? null,
        input.videoDuration ?? null,
        JSON.stringify(input.scenes),
        input.coverAssetId,
        input.storeId !== undefined,
        input.storeId ?? null,
        input.locationLabel !== undefined,
        input.locationLabel || null,
        input.publish,
        id,
        req.user.id,
      ],
    )
    if (input.publish) return reviewStory(connection,id)
    await withdrawReview(connection,'story',id)
  })
  const [saved] = await rows<{ hidden: number }>(
    'SELECT hidden_at IS NOT NULL AS hidden FROM h5_stories WHERE id=? AND user_id=?',
    [id, req.user.id],
  )
  res.json({ id, reviewStatus, hidden: Boolean(saved?.hidden) })
})

h5StoriesRouter.delete('/stories/:id', requireAuth, async (req, res) => {
  const id = uuid.parse(req.params.id)
  let oldVideoKey: string | null = null
  const deleted = await transaction(async conn => {
    const [[existing]] = await conn.execute<(RowDataPacket & { videoKey: string | null })[]>(
      'SELECT video_key AS videoKey FROM h5_stories WHERE id=? AND user_id=? FOR UPDATE',
      [id, req.user.id],
    )
    if (!existing) return false
    oldVideoKey = existing.videoKey
    await withdrawDiscussion(conn,'story',id)
    const [result] = await conn.execute<ResultSetHeader>(
      'DELETE FROM h5_stories WHERE id=? AND user_id=?',
      [id, req.user.id],
    )
    return result.affectedRows > 0
  })
  if (!deleted) throw new HttpError(404, '作品不存在')
  if (oldVideoKey) await removeFile(oldVideoKey)
  res.sendStatus(204)
})

h5StoriesRouter.put('/stories/:id/reaction', requireAuth, async (req, res) => {
  const id = uuid.parse(req.params.id)
  const { kind, active } = z.object({ kind: z.enum(['like', 'favorite']), active: z.boolean() }).strict().parse(req.body)
  const counts = await transaction(async conn => {
    const [[story]] = await conn.execute<RowDataPacket[]>(
      'SELECT id FROM h5_stories WHERE id=? AND published_at IS NOT NULL AND hidden_at IS NULL FOR SHARE',
      [id],
    )
    if (!story) throw new HttpError(404, '作品未发布或已撤回')
    const params = [id, req.user.id, kind]
    if (active) {
      await conn.execute(
        `INSERT INTO h5_story_reactions (story_id,user_id,kind) VALUES (?,?,?)
         ON DUPLICATE KEY UPDATE kind=kind`,
        params,
      )
    } else {
      await conn.execute('DELETE FROM h5_story_reactions WHERE story_id=? AND user_id=? AND kind=?', params)
    }
    const [[result]] = await conn.execute<RowDataPacket[]>(
      `SELECT
        SUM(kind='like') AS likes,
        SUM(kind='favorite') AS favorites
       FROM h5_story_reactions WHERE story_id=?`,
      [id],
    )
    return { likes: Number(result.likes || 0), favorites: Number(result.favorites || 0) }
  })
  res.json(counts)
})

h5StoriesRouter.get('/stories/:id/comments', async (req, res) => {
  const id = uuid.parse(req.params.id)
  const [story] = await rows<{ id: string }>(
    'SELECT id FROM h5_stories WHERE id=? AND published_at IS NOT NULL AND hidden_at IS NULL',
    [id],
  )
  if (!story) throw new HttpError(404, '作品未发布或已撤回')
  const comments = await rows<{ id: string; userId: string; author: string; body: string; createdAt: Date }>(
    `SELECT c.id, c.user_id AS userId, u.display_name AS author, c.body, c.created_at AS createdAt
     FROM h5_story_comments c
     JOIN users u ON u.id=c.user_id
     WHERE c.story_id=? AND ${communityVisible('storyComment','c.id')}
     ORDER BY c.created_at DESC, c.id DESC
     LIMIT 100`,
    [id],
  )
  res.json({
    comments: comments.map(c => ({
      ...c,
      createdAt: c.createdAt instanceof Date ? c.createdAt.toISOString() : String(c.createdAt),
    })),
  })
})

h5StoriesRouter.post('/stories/:id/comments', requireAuth, async (req, res) => {
  const id = uuid.parse(req.params.id)
  const { body } = z.object({ body: z.string().trim().min(1, '请填写评论内容').max(500) }).strict().parse(req.body)
  const commentId = randomUUID()
  const reviewStatus = await transaction(async conn => {
    const [[visible]] = await conn.execute<RowDataPacket[]>(
      'SELECT id FROM h5_stories WHERE id=? AND published_at IS NOT NULL AND hidden_at IS NULL FOR SHARE',[id])
    if (!visible) throw new HttpError(404,'作品未发布或已撤回')
    await conn.execute(
      'INSERT INTO h5_story_comments (id, story_id, user_id, body) VALUES (?, ?, ?, ?)',
      [commentId, id, req.user.id, body],
    )
    return submitCommunityText(conn,'storyComment',commentId,req.user.id,body)
  })
  const [created] = await rows<{ id: string; userId: string; author: string; body: string; createdAt: Date }>(
    `SELECT c.id, c.user_id AS userId, u.display_name AS author, c.body, c.created_at AS createdAt
     FROM h5_story_comments c JOIN users u ON u.id=c.user_id WHERE c.id=?`,
    [commentId],
  )
  res.status(201).json({
    reviewStatus, comment: created
      ? { ...created, createdAt: created.createdAt instanceof Date ? created.createdAt.toISOString() : String(created.createdAt) }
      : null,
  })
})

h5StoriesRouter.delete('/stories/:id/comments/:commentId', requireAuth, async (req, res) => {
  const id = uuid.parse(req.params.id)
  const commentId = uuid.parse(req.params.commentId)
  const deleted = await transaction(async conn => {
    const [result] = await conn.execute<ResultSetHeader>(
      'DELETE FROM h5_story_comments WHERE id=? AND story_id=? AND user_id=?',
      [commentId, id, req.user.id],
    )
    if (result.affectedRows) await withdrawReview(conn,'storyComment',commentId)
    return result.affectedRows > 0
  })
  if (!deleted) throw new HttpError(404, '评论不存在或无权删除')
  res.sendStatus(204)
})
