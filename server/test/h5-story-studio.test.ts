import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import test from 'node:test'
import sharp from 'sharp'
import { createApp } from '../src/app.js'
import { config } from '../src/config.js'
import { db, rows } from '../src/db.js'

test('H5 story studio supports categories, per-scene images, cover fallback, comments, and delete', { timeout: 20_000 }, async () => {
  const server = createApp().listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  assert.ok(address && typeof address === 'object')
  const base = `http://127.0.0.1:${address.port}/api`
  const suffix = randomUUID().slice(0, 8)
  const accounts: string[] = []

  async function request(path: string, method = 'GET', body?: unknown, cookie?: string) {
    const result = await fetch(base + path, {
      method,
      body: method === 'GET' ? undefined : JSON.stringify(body ?? {}),
      headers: {
        'Content-Type': 'application/json',
        Origin: config.origins[0],
        ...(cookie ? { Cookie: cookie } : {}),
      },
    })
    const contentType = result.headers.get('content-type') || ''
    return {
      status: result.status,
      contentType,
      data: contentType.includes('application/json') ? await result.json() : await result.arrayBuffer(),
      cookie: result.headers.get('set-cookie')?.split(';')[0],
    }
  }

  async function member(name: string) {
    const result = await request('/auth/register', 'POST', {
      username: `story_${name}_${suffix}`,
      password: 'story-studio-fixture',
      displayName: `创作者 ${name}`,
    })
    assert.equal(result.status, 201)
    const id = result.data.user.id as string
    accounts.push(id)
    const pet = await request('/pets', 'POST', { name: `主角猫 ${name}`, species: 'cat', breed: '英短', gender: 'female' }, result.cookie)
    assert.equal(pet.status, 201)
    return { id, petId: pet.data.pet.id as string, cookie: result.cookie! }
  }

  const pngBytes = await sharp({
    create: { width: 16, height: 16, channels: 3, background: { r: 245, g: 196, b: 81 } },
  }).png().toBuffer()
  const imageDataUrl = `data:image/png;base64,${pngBytes.toString('base64')}`

  try {
    const owner = await member('owner')
    const reader = await member('reader')
    const reviewer = await member('reviewer')
    await db.execute('UPDATE users SET is_admin=TRUE WHERE id=?', [reviewer.id])
    async function approveMedia(id: string) {
      assert.equal((await request('/h5/stories/' + id)).status, 404)
      const [review] = await rows("SELECT id,state,revision FROM publication_reviews WHERE kind='story' AND source_id=?", [id])
      assert.equal(review.state, 'pending')
      const decision = await request('/admin/reviews/' + review.id, 'POST', {
        state: 'approved', revision: review.revision,
      }, reviewer.cookie)
      assert.equal(decision.status, 200)
    }

    const created = await request('/h5/stories', 'POST', {
      petId: owner.petId,
      title: `猫咪绘本 ${suffix}`,
      category: 'storybook',
      scenes: ['第一幕：清晨晒太阳', '第二幕：追逐逗猫棒', '第三幕：晚安打呼噜'],
      publish: true,
      coverAssetId: null,
    }, owner.cookie)
    assert.equal(created.status, 201)
    const storyId = created.data.id as string

    // Upload images for scene 1 and scene 2
    assert.equal((await request(`/h5/stories/${storyId}/scenes/1/image`, 'PUT', { image: imageDataUrl }, reader.cookie)).status, 404)
    assert.equal((await request(`/h5/stories/${storyId}/scenes/1/image`, 'PUT', { image: imageDataUrl }, owner.cookie)).status, 200)
    assert.equal((await request(`/h5/stories/${storyId}/scenes/2/image`, 'PUT', { image: imageDataUrl }, owner.cookie)).status, 200)
    await approveMedia(storyId)

    // Detail includes category & sceneImagePositions
    const detail = await request(`/h5/stories/${storyId}`)
    assert.equal(detail.status, 200)
    assert.equal(detail.data.story.category, 'storybook')
    assert.equal(Boolean(detail.data.story.hasCover), true)
    assert.deepEqual(detail.data.story.sceneImagePositions, [1, 2])
    assert.equal(detail.data.story.commentCount, 0)

    // Cover falls back to first scene image; scene 2 image is publicly readable
    const coverRes = await request(`/h5/stories/${storyId}/cover`)
    assert.equal(coverRes.status, 200)
    assert.ok(coverRes.contentType.includes('image/webp'))

    const scene2Res = await request(`/h5/stories/${storyId}/scenes/2/image`)
    assert.equal(scene2Res.status, 200)
    assert.ok(scene2Res.contentType.includes('image/webp'))

    // Category filter returns matching story only
    const matched = await request(`/h5/stories?category=storybook&q=${suffix}`)
    assert.equal(matched.status, 200)
    assert.deepEqual(matched.data.stories.map((s: { id: string }) => s.id), [storyId])
    assert.equal(Boolean(matched.data.stories[0].hasCover), true)
    assert.equal(matched.data.stories[0].category, 'storybook')

    const unmatched = await request(`/h5/stories?category=funny&q=${suffix}`)
    assert.equal(unmatched.status, 200)
    assert.equal(unmatched.data.stories.length, 0)

    // Trim trailing scene images >= 2
    assert.equal((await request(`/h5/stories/${storyId}/scenes/images?fromPosition=2`, 'DELETE', {}, owner.cookie)).status, 204)
    await approveMedia(storyId)
    assert.equal((await request(`/h5/stories/${storyId}/scenes/2/image`)).status, 404)
    assert.deepEqual((await request(`/h5/stories/${storyId}`)).data.story.sceneImagePositions, [1])

    // Comments: post, list, permission check, delete
    const commented = await request(`/h5/stories/${storyId}/comments`, 'POST', { body: '太治愈啦！' }, reader.cookie)
    assert.equal(commented.status, 201)
    const commentId = commented.data.comment.id as string

    const listedComments = await request(`/h5/stories/${storyId}/comments`)
    assert.equal(listedComments.status, 200)
    assert.equal(listedComments.data.comments.length, 1)
    assert.equal(listedComments.data.comments[0].body, '太治愈啦！')

    assert.equal((await request(`/h5/stories/${storyId}`)).data.story.commentCount, 1)
    assert.equal((await request(`/h5/stories/${storyId}/comments/${commentId}`, 'DELETE', {}, owner.cookie)).status, 404)
    assert.equal((await request(`/h5/stories/${storyId}/comments/${commentId}`, 'DELETE', {}, reader.cookie)).status, 204)
    assert.equal((await request(`/h5/stories/${storyId}/comments`)).data.comments.length, 0)

    // Delete story: non-owner rejected, owner succeeds
    assert.equal((await request(`/h5/stories/${storyId}`, 'DELETE', {}, reader.cookie)).status, 404)
    assert.equal((await request(`/h5/stories/${storyId}`, 'DELETE', {}, owner.cookie)).status, 204)
    assert.equal((await request(`/h5/stories/${storyId}`)).status, 404)

    // Video story flow: create video story, upload multipart MP4, Range playback, filter by mediaType, delete
    const videoCreated = await request('/h5/stories', 'POST', {
      petId: owner.petId,
      title: `猫咪短视频 ${suffix}`,
      category: 'funny',
      mediaType: 'video',
      videoDuration: 18,
      scenes: ['今天拍到的小猫跑酷现场'],
      publish: true,
      coverAssetId: null,
    }, owner.cookie)
    assert.equal(videoCreated.status, 201)
    const videoId = videoCreated.data.id as string

    const fakeMp4 = Buffer.concat([
      Buffer.from([0x00, 0x00, 0x00, 0x18]),
      Buffer.from('ftypmp42'),
      Buffer.alloc(64, 0x42),
    ])
    const boundary = '----PetCloudTestBoundary1234'
    const multipartBody = Buffer.concat([
      Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="duration"\r\n\r\n19\r\n`),
      Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="video"; filename="clip.mp4"\r\nContent-Type: video/mp4\r\n\r\n`),
      fakeMp4,
      Buffer.from(`\r\n--${boundary}--\r\n`),
    ])

    const uploadRes = await fetch(`${base}/h5/stories/${videoId}/video`, {
      method: 'POST',
      body: multipartBody,
      headers: {
        'Content-Type': `multipart/form-data; boundary=${boundary}`,
        Origin: config.origins[0],
        Cookie: owner.cookie,
      },
    })
    assert.equal(uploadRes.status, 200)
    const uploadJson = await uploadRes.json()
    assert.equal(uploadJson.size, fakeMp4.length)
    assert.equal(uploadJson.duration, 19)
    await approveMedia(videoId)

    // Filter by mediaType=video vs mediaType=article
    const videoList = await request(`/h5/stories?mediaType=video&q=${suffix}`)
    assert.equal(videoList.status, 200)
    assert.deepEqual(videoList.data.stories.map((s: { id: string }) => s.id), [videoId])
    assert.equal(videoList.data.stories[0].mediaType, 'video')
    assert.equal(Boolean(videoList.data.stories[0].hasVideo), true)
    assert.equal(videoList.data.stories[0].videoDuration, 19)
    assert.equal(videoList.data.stories[0].favorites, 0)

    const favRes = await request(`/h5/stories/${videoId}/reaction`, 'PUT', { kind: 'favorite', active: true }, reader.cookie)
    assert.equal(favRes.status, 200)
    assert.equal(favRes.data.favorites, 1)

    const articleList = await request(`/h5/stories?mediaType=article&q=${suffix}`)
    assert.equal(articleList.status, 200)
    assert.equal(articleList.data.stories.length, 0)

    // Range request playback returns 206 Partial Content with video/mp4
    const rangeRes = await fetch(`${base}/h5/stories/${videoId}/video`, {
      headers: { Range: 'bytes=0-15' },
    })
    assert.equal(rangeRes.status, 206)
    assert.ok((rangeRes.headers.get('content-type') || '').includes('video/mp4'))
    const partial = Buffer.from(await rangeRes.arrayBuffer())
    assert.equal(partial.length, 16)
    assert.deepEqual(partial, fakeMp4.subarray(0, 16))

    // Clean up video story
    assert.equal((await request(`/h5/stories/${videoId}`, 'DELETE', {}, owner.cookie)).status, 204)
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()))
    for (const id of accounts) {
      await db.execute('DELETE e FROM publication_review_events e JOIN publication_reviews r ON r.id=e.review_id WHERE r.user_id=?', [id])
      await db.execute('DELETE FROM publication_reviews WHERE user_id=?', [id])
      await db.execute('DELETE FROM admin_audit WHERE user_id=?', [id])
      await db.execute('DELETE FROM users WHERE id=?', [id])
    }
    await db.end()
  }
})
