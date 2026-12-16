import { approveFixture, clearReviewFixtures } from './review-fixture.js'
import { approveStoreFixture, clearStoreFixtureQualifications } from './store-qualification.js'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import test from 'node:test'
import sharp from 'sharp'
import { createApp } from '../src/app.js'
import { config } from '../src/config.js'
import { db } from '../src/db.js'
import { paidCartFixture } from './cart-fixture.js'

test('multi-SKU products, 1-5 main / 1-10 detail images, good/bad reviews, and multi-slot cloud drafts', { timeout: 30_000 }, async t => {
  const server = createApp().listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(async () => {
    await new Promise<void>(resolve => server.close(() => resolve()))
    await db.end()
  })
  const address = server.address()
  assert.ok(address && typeof address === 'object')
  const origin = 'http://127.0.0.1:' + address.port + '/api'
  const marker = randomUUID().slice(0, 8)
  const users: string[] = []
  const stores: string[] = []
  const products: string[] = []
  const orders: string[] = []

  const samplePng = await sharp({
    create: { width: 64, height: 64, channels: 3, background: { r: 255, g: 220, b: 54 } },
  })
    .png()
    .toBuffer()
  const sampleDataUrl = 'data:image/png;base64,' + samplePng.toString('base64')

  async function request(path: string, body?: unknown, cookie?: string, method = body !== undefined ? 'POST' : 'GET') {
    const response = await fetch(origin + path, {
      method,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      headers: {
        'Content-Type': 'application/json',
        Origin: config.origins[0],
        ...(cookie ? { Cookie: cookie } : {}),
      },
    })
    const text = await response.text()
    return {
      status: response.status,
      data: text ? JSON.parse(text) : null,
      cookie: response.headers.get('set-cookie')?.split(';')[0],
    }
  }

  async function register(label: string) {
    const res = await request('/auth/register', { username: `${label}_${marker}`, password: 'drafts-test-password' })
    assert.equal(res.status, 201)
    const id = res.data.user.id as string
    users.push(id)
    return { id, cookie: res.cookie }
  }

  try {
    const owner = await register('draft_owner')
    const buyer = await register('draft_buyer')
    const admin = await register('draft_admin')
    await db.execute('UPDATE users SET is_admin=TRUE WHERE id=?',[admin.id])
    const storeId = randomUUID()
    await db.execute(
      'INSERT INTO h5_stores (id, name, owner_user_id, city_code, address, phone) VALUES (?, ?, ?, ?, ?, ?)',
      [storeId, '测试宠物店', owner.id, '360100', '测试路1号', '0791-12345678'],
    )
    stores.push(storeId)
    await approveStoreFixture(storeId,'petStore')

    // 1. Outsider cannot publish a product for owner's store
    const forbiddenProduct = await request(
      '/h5/catalog/store-products',
      {
        storeId,
        category: 'food',
        title: '非法商品',
        description: '不应成功',
        skus: [{ name: '标准', priceCents: 1990, stock: 5 }],
        pendingMedia: true,
      },
      buyer.cookie,
    )
    assert.equal(forbiddenProduct.status, 403)

    // 2. Owner creates a multi-SKU product with fixed primary category + store subcategory + pendingMedia
    const productPayload = {
        requestKey: randomUUID(),
        storeId,
        category: 'food',
        storeCategory: '冻干零食',
        title: '冻干鸡胸肉礼盒',
        description: '纯肉冻干，猫狗通用',
        skus: [
          { name: '100g 尝鲜装', priceCents: 2990, stock: 10 },
          { name: '500g 家庭装', priceCents: 9900, stock: 5 },
        ],
        pendingMedia: true,
      }
    const create = () => request('/h5/catalog/store-products', productPayload, owner.cookie)
    const [createdProduct, retried] = await Promise.all([create(), create()])
    assert.equal(createdProduct.status, 201)
    assert.equal(retried.data.id, createdProduct.data.id)
    assert.deepEqual(retried.data.skuIds, createdProduct.data.skuIds)
    const productId = createdProduct.data.id as string
    const skuIds = createdProduct.data.skuIds as string[]
    assert.equal(skuIds.length, 2)
    products.push(productId)

    // Publishing before uploading images fails
    assert.equal((await request(`/h5/catalog/store-products/${productId}/publish`, {}, owner.cookie)).status, 400)

    // Upload 2 main images, 2 detail images, and optional image for SKU #2
    assert.equal(
      (await request(`/h5/catalog/store-products/${productId}/images/main/1`, { image: sampleDataUrl }, owner.cookie, 'PUT')).status,
      200,
    )
    assert.equal(
      (await request(`/h5/catalog/store-products/${productId}/images/main/2`, { image: sampleDataUrl }, owner.cookie, 'PUT')).status,
      200,
    )
    // Still missing detail images
    assert.equal((await request(`/h5/catalog/store-products/${productId}/publish`, {}, owner.cookie)).status, 400)

    assert.equal(
      (await request(`/h5/catalog/store-products/${productId}/images/detail/1`, { image: sampleDataUrl }, owner.cookie, 'PUT')).status,
      200,
    )
    assert.equal(
      (await request(`/h5/catalog/store-products/${productId}/images/detail/2`, { image: sampleDataUrl }, owner.cookie, 'PUT')).status,
      200,
    )
    assert.equal(
      (await request(`/h5/catalog/store-products/${productId}/skus/${skuIds[1]}/image`, { image: sampleDataUrl }, owner.cookie, 'PUT')).status,
      200,
    )
    const submitted = await request(`/h5/catalog/store-products/${productId}/publish`, {}, owner.cookie)
    assert.equal(submitted.status, 200)
    assert.equal(submitted.data.published, false)
    assert.equal(submitted.data.reviewStatus, 'pending')
    assert.equal((await create()).data.published, false)
    assert.equal((await request(`/h5/catalog/${productId}`)).status, 404)
    assert.equal((await fetch(origin + `/h5/catalog/${productId}/cover`)).status, 404)
    assert.equal((await request(`/h5/catalog/store-products/${productId}/images/main/1`, { image: sampleDataUrl }, owner.cookie, 'PUT')).status, 409)
    await approveFixture(origin, admin, 'catalog', productId, 'goods')
    assert.equal((await create()).data.published, true)

    // Verify detail payload has SKUs (with optional hasImage), media counts, salesCount, reviewSummary
    const detail = await request(`/h5/catalog/${productId}`)
    assert.equal(detail.status, 200)
    assert.equal(detail.data.listing.priceCents, 2990)
    assert.equal(detail.data.listing.stock, 15)
    assert.equal(detail.data.listing.mainImageCount, 2)
    assert.equal(detail.data.listing.detailImageCount, 2)
    assert.equal(detail.data.listing.skus.length, 2)
    assert.equal(detail.data.listing.skus[0].hasImage, false)
    assert.equal(detail.data.listing.skus[1].hasImage, true)
    assert.equal(detail.data.listing.skus[1].priceCents, 9900)

    // Verify public main, detail, and SKU image endpoints
    for (const imgPath of [
      `/h5/catalog/${productId}/cover`,
      `/h5/catalog/${productId}/images/main/2`,
      `/h5/catalog/${productId}/images/detail/2`,
      `/h5/catalog/${productId}/skus/${skuIds[1]}/image`,
    ]) {
      const imgRes = await fetch(origin + imgPath)
      assert.equal(imgRes.status, 200)
      assert.ok((imgRes.headers.get('content-type') || '').includes('webp'))
    }
    assert.equal((await fetch(origin + `/h5/catalog/${productId}/skus/${skuIds[0]}/image`)).status, 404)

    // 2b. Create a second product in same primary category without subcategory & verify 2-level storefront filters
    const uncatProduct = await request(
      '/h5/catalog/store-products',
      {
        storeId,
        category: 'food',
        title: '未设子分类主粮',
        description: '仅选主粮零食大类，未填子分类',
        skus: [{ name: '默认', priceCents: 1200, stock: 3 }],
        mainImages: [sampleDataUrl],
        detailImages: [sampleDataUrl],
      },
      owner.cookie,
    )
    assert.equal(uncatProduct.status, 201)
    products.push(uncatProduct.data.id)
    assert.equal(uncatProduct.data.reviewStatus, 'pending')
    assert.equal((await request(`/h5/catalog/store-products/${uncatProduct.data.id}/category`, { category:'toys' }, owner.cookie, 'PUT')).status, 409)
    await approveFixture(origin, admin, 'catalog', uncatProduct.data.id, 'goods')

    const sfAll = await request(`/h5/catalog/storefront/${storeId}?kind=product&page=1`)
    assert.equal(sfAll.status, 200)
    assert.deepEqual(sfAll.data.productCategoryTree.food, { subcategories: ['冻干零食'], hasUncategorized: true })
    assert.equal(sfAll.data.items.length, 2)

    const sfPrimary = await request(`/h5/catalog/storefront/${storeId}?kind=product&category=food&page=1`)
    assert.equal(sfPrimary.data.items.length, 2)

    const sfSub = await request(`/h5/catalog/storefront/${storeId}?kind=product&category=food&subcategory=${encodeURIComponent('冻干零食')}&page=1`)
    assert.equal(sfSub.data.items.length, 1)
    assert.equal(sfSub.data.items[0].id, productId)
    assert.equal(sfSub.data.items[0].category, 'food')
    assert.equal(sfSub.data.items[0].storeCategory, '冻干零食')

    const sfUncat = await request(`/h5/catalog/storefront/${storeId}?kind=product&category=food&subcategory=__uncategorized__&page=1`)
    assert.equal(sfUncat.data.items.length, 1)
    assert.equal(sfUncat.data.items[0].id, uncatProduct.data.id)
    assert.equal(sfUncat.data.items[0].storeCategory, null)

    // 2c. Owner updates product category & subcategory inline; non-owner rejected
    assert.equal(
      (await request(`/h5/catalog/store-products/${uncatProduct.data.id}/category`, { category: 'toys', storeCategory: '逗猫玩具' }, buyer.cookie, 'PUT')).status,
      404,
    )
    const updatedCat = await request(
      `/h5/catalog/store-products/${uncatProduct.data.id}/category`,
      { category: 'toys', storeCategory: '逗猫玩具' },
      owner.cookie,
      'PUT',
    )
    assert.equal(updatedCat.status, 200)
    assert.equal(updatedCat.data.category, 'toys')
    assert.equal(updatedCat.data.storeCategory, '逗猫玩具')

    const sfToys = await request(`/h5/catalog/storefront/${storeId}?kind=product&category=toys&subcategory=${encodeURIComponent('逗猫玩具')}&page=1`)
    assert.equal(sfToys.data.items.length, 1)
    assert.equal(sfToys.data.items[0].id, uncatProduct.data.id)

    // 3. SKU-aware order checkout (both SKUs in same order!) & cancel stock restore
    const [sku1, sku2] = detail.data.listing.skus as Array<{ id: string; name: string; priceCents: number; stock: number }>
    const checkout = {
      requestKey: randomUUID(),
      items: [
        { itemId: productId, skuId: sku1.id, quantity: 2, unitCents: sku1.priceCents },
        { itemId: productId, skuId: sku2.id, quantity: 1, unitCents: sku2.priceCents },
      ],
    }
    assert.equal((await request('/h5/orders', checkout, buyer.cookie)).status, 402)
    const beforePayment = await request(`/h5/catalog/${productId}`)
    assert.equal(beforePayment.data.listing.skus[0].stock, 10)
    assert.equal(beforePayment.data.listing.skus[1].stock, 5)
    const order = await paidCartFixture(buyer.id, checkout, 2 * 2990 + 9900)
    const orderId = order.id
    orders.push(orderId)
    assert.equal(order.totalCents, 2 * 2990 + 9900)

    const afterOrder = await request(`/h5/catalog/${productId}`)
    assert.equal(afterOrder.data.listing.skus[0].stock, 8)
    assert.equal(afterOrder.data.listing.skus[1].stock, 4)

    assert.equal((await request(`/h5/orders/${orderId}/cancel`, {}, buyer.cookie)).status, 200)
    const afterCancel = await request(`/h5/catalog/${productId}`)
    assert.equal(afterCancel.data.listing.skus[0].stock, 10)
    assert.equal(afterCancel.data.listing.skus[1].stock, 5)

    // Older clients still submit good/bad; only scored reviews contribute to axis averages.
    const revGood = await request(
      `/h5/catalog/${productId}/reviews`,
      { rating: 'good', content: '猫咪非常爱吃！', skuName: sku1.name },
      buyer.cookie,
    )
    assert.equal(revGood.status, 201)
    assert.equal(revGood.data.summary.goodRate, 100)
    assert.equal(revGood.data.summary.averages, null)
    assert.equal(revGood.data.review.scores, null)

    const scores = {quality:3,accuracy:4,packaging:2,fulfillment:4,value:3}
    const revBad = await request(
      `/h5/catalog/${productId}/reviews`,
      { rating: 'bad', content: '包装稍微有点压扁', skuName: sku2.name, scores },
      owner.cookie,
    )
    assert.equal(revBad.status, 201)
    assert.equal(revBad.data.summary.total, 2)
    assert.equal(revBad.data.summary.good, 1)
    assert.equal(revBad.data.summary.bad, 1)
    assert.equal(revBad.data.summary.goodRate, 50)
    assert.equal(revBad.data.summary.scoredCount,1)
    assert.deepEqual(revBad.data.review.scores,scores)
    assert.deepEqual(revBad.data.summary.averages,scores)
    assert.deepEqual((await request('/h5/catalog/'+productId)).data.listing.reviewSummary.averages,scores)
    for (const invalid of [{...scores,quality:6},{packaging:2}]) {
      assert.equal((await request('/h5/catalog/'+productId+'/reviews',{rating:'good',content:'测试',scores:invalid},buyer.cookie)).status,400)
    }

    // Invalid rating rejected
    assert.equal(
      (await request(`/h5/catalog/${productId}/reviews`, { rating: 'medium', content: '一般' }, buyer.cookie)).status,
      400,
    )

    const onlyBad = await request(`/h5/catalog/${productId}/reviews?rating=bad`)
    assert.equal(onlyBad.data.reviews.length, 1)
    assert.equal(onlyBad.data.reviews[0].rating, 'bad')
    assert.deepEqual(onlyBad.data.reviews[0].scores,scores)
    const nextRating=await request('/h5/catalog/'+productId+'/reviews',
      {rating:'good',content:'第二次购物体验',scores:{...scores,quality:4}},buyer.cookie)
    assert.equal(nextRating.status,201)
    assert.equal(nextRating.data.summary.scoredCount,2)
    assert.equal(nextRating.data.summary.averages.quality,3.5)
    const removeScored=await request('/h5/catalog/'+productId+'/reviews/'+nextRating.data.review.id,{},buyer.cookie,'DELETE')
    assert.deepEqual(removeScored.data.summary.averages,scores)

    // Buyer deletes own review
    const delRev = await request(`/h5/catalog/${productId}/reviews/${revGood.data.review.id}`, {}, buyer.cookie, 'DELETE')
    assert.equal(delRev.status, 200)
    assert.equal(delRev.data.summary.good, 0)
    assert.equal(delRev.data.summary.bad, 1)

    // 5. Multi-slot cloud draft images (main + detail)
    const createdDraft = await request(
      '/h5/catalog/store-drafts',
      {
        storeId,
        kind: 'product',
        title: '草稿多图商品',
        excerpt: '2 个规格',
        payload: { category: 'food', title: '草稿多图商品', skus: [{ name: 'A', price: '19.9', stock: '5' }] },
        images: [],
      },
      owner.cookie,
    )
    assert.equal(createdDraft.status, 201)
    const draftId = createdDraft.data.id as string

    assert.equal(
      (await request(`/h5/catalog/store-drafts/${draftId}/images/main/1`, { image: sampleDataUrl }, owner.cookie, 'PUT')).status,
      200,
    )
    assert.equal(
      (await request(`/h5/catalog/store-drafts/${draftId}/images/detail/1`, { image: sampleDataUrl }, owner.cookie, 'PUT')).status,
      200,
    )
    assert.equal(
      (await request(`/h5/catalog/store-drafts/${draftId}/images/sku/2`, { image: sampleDataUrl }, owner.cookie, 'PUT')).status,
      200,
    )
    const draftSkuImg = await fetch(`${origin}/h5/catalog/store-drafts/${draftId}/images/sku/2`, {
      headers: { Cookie: owner.cookie || '' },
    })
    assert.equal(draftSkuImg.status, 200)
    assert.equal(
      (await request(`/h5/catalog/store-drafts/${draftId}/images/sku/2`, {}, owner.cookie, 'DELETE')).status,
      204,
    )
    const draftDetail = await request(`/h5/catalog/store-drafts/${draftId}`, undefined, owner.cookie)
    assert.equal(draftDetail.data.draft.mainImageCount, 1)
    assert.equal(draftDetail.data.draft.detailImageCount, 1)

    const draftDetailImg = await fetch(`${origin}/h5/catalog/store-drafts/${draftId}/images/detail/1`, {
      headers: { Cookie: owner.cookie || '' },
    })
    assert.equal(draftDetailImg.status, 200)

    assert.equal(
      (await request(`/h5/catalog/store-drafts/${draftId}/images/detail?fromPosition=1`, {}, owner.cookie, 'DELETE')).status,
      204,
    )
    const draftAfterTrim = await request(`/h5/catalog/store-drafts/${draftId}`, undefined, owner.cookie)
    assert.equal(draftAfterTrim.data.draft.detailImageCount, 0)

    assert.equal((await request(`/h5/catalog/store-drafts/${draftId}`, {}, owner.cookie, 'DELETE')).status, 204)
  } finally {
    await clearReviewFixtures(users)
    if (orders.length) {
      await db.execute(`DELETE FROM h5_orders WHERE id IN (${orders.map(() => '?').join(',')})`, orders)
    }
    if (products.length) {
      await db.execute(`DELETE FROM h5_catalog_items WHERE id IN (${products.map(() => '?').join(',')})`, products)
    }
    await clearStoreFixtureQualifications(stores)
    if (stores.length) {
      await db.execute(`DELETE FROM h5_stores WHERE id IN (${stores.map(() => '?').join(',')})`, stores)
    }
    if (users.length) {
      await db.execute(`DELETE FROM users WHERE id IN (${users.map(() => '?').join(',')})`, users)
    }
  }
})
