import { approveStoreFixture, clearStoreFixtureQualifications } from './store-qualification.js'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import test from 'node:test'
import sharp from 'sharp'
import { createApp } from '../src/app.js'
import { config } from '../src/config.js'
import { db } from '../src/db.js'

test('storefronts and cart metadata use explicit store ownership and public content scopes', {timeout:30_000}, async () => {
  const server = createApp().listen(0,'127.0.0.1')
  await once(server,'listening')
  const address = server.address()
  assert.ok(address && typeof address === 'object')
  const origin = 'http://127.0.0.1:'+address.port+'/api'
  const marker = randomUUID().slice(0,8)
  const users: string[] = []
  const stores: string[] = []
  const products: string[] = []

  async function request(path: string, body?: unknown, cookie?: string, method = body ? 'POST' : 'GET') {
    const response = await fetch(origin+path,{method,body:JSON.stringify(body),headers:{
      'Content-Type':'application/json',Origin:config.origins[0],...(cookie ? {Cookie:cookie} : {}),
    }})
    return {status:response.status,data:await response.json(),cookie:response.headers.get('set-cookie')?.split(';')[0]}
  }
  async function member(label: string) {
    const registered = await request('/auth/register',{username:label+'_'+marker,password:'storefront-test-fixture'})
    assert.equal(registered.status,201)
    const id = registered.data.user.id as string
    users.push(id)
    const pet = await request('/pets',{name:'测试猫',species:'cat',breed:'布偶',gender:'female'},registered.cookie)
    assert.equal(pet.status,201)
    return {id,cookie:registered.cookie,petId:pet.data.pet.id as string}
  }
  async function store(owner: string, name: string) {
    const id = randomUUID()
    await db.execute('INSERT INTO h5_stores (id,name,owner_user_id,city_code,address,phone) VALUES (?,?,?,?,?,?)',
      [id,name,owner,'360100','测试地址','0791-00000000'])
    stores.push(id)
    await approveStoreFixture(id,'petStore')
    return id
  }
  async function listing(storeId: string|null, kind: string, module: string, published = true) {
    const id = randomUUID()
    await db.execute(`INSERT INTO h5_catalog_items (id,store_id,kind,module,title,category,description,price_cents,stock,published)
      VALUES (?,?,?,?,?,?,?,?,?,?)`,[id,storeId,kind,module,'测试项目','food','项目内容',2600,10,published])
    products.push(id)
    return id
  }

  try {
    const owner = await member('store_owner')
    const visitor = await member('store_visitor')
    const main = await store(owner.id,'同名门店')
    const branch = await store(visitor.id,'同名门店')
    const product = await listing(main,'product','shop')
    const branchProduct = await listing(branch,'product','shop')
    const standalone = await listing(null,'product','shop')
    const hidden = await listing(main,'product','shop',false)
    const generic = await listing(main,'article','education')
    const service = await listing(main,'article','services')
    const job = randomUUID(), demoJob = randomUUID(), pendingJob = randomUUID()
    for (const [id,status,demo] of [[job,'published',false],[demoJob,'published',true],[pendingJob,'pending',false]]) {
      await db.execute(`INSERT INTO h5_store_jobs (id,store_id,title,category,employment_type,salary,description,status,internal_demo,published_at)
        VALUES (?,?,'洗护员','care','full-time','面议','测试岗位',?,?,UTC_TIMESTAMP(3))`,[id,main,status,demo])
    }
    const postBody = {title:'门店动态',petId:owner.petId,body:'动态内容'}
    const unowned = await request('/h5/posts',{...postBody,petId:visitor.petId,storeId:main},visitor.cookie)
    assert.equal(unowned.status,404)
    const post = await request('/h5/posts',{...postBody,storeId:main},owner.cookie)
    const personal = await request('/h5/posts',postBody,owner.cookie)
    assert.equal(post.status,201)
    assert.equal(post.data.post.storeId,main)
    assert.equal(personal.data.post.storeId,null)
    const changeStore = '/h5/posts/'+personal.data.post.id+'/store'
    assert.equal((await request(changeStore,{storeId:null},visitor.cookie,'PUT')).status,404)
    assert.equal((await request(changeStore,{storeId:branch},owner.cookie,'PUT')).status,404)
    assert.equal((await request(changeStore,{storeId:main},owner.cookie,'PUT')).data.post.storeId,main)
    assert.equal((await request(changeStore,{storeId:null},owner.cookie,'PUT')).data.post.storeId,null)
    const storyBody = {title:'宠物短剧',scenes:['门店短剧内容'],publish:true}
    assert.equal((await request('/h5/stories',{...storyBody,petId:visitor.petId,storeId:main},visitor.cookie)).status,404)
    const story = await request('/h5/stories',{...storyBody,petId:owner.petId,storeId:main},owner.cookie)
    assert.equal(story.status,201)
    const storyId = story.data.id
    assert.equal((await request('/h5/stories/'+storyId,storyBody,owner.cookie,'PUT')).status,200)
    assert.equal((await request('/h5/stories/'+storyId)).data.story.storeId,main)
    const draft = await request('/h5/stories',{...storyBody,petId:owner.petId,storeId:main,publish:false},owner.cookie)
    assert.equal(draft.status,201)

    const path = '/h5/catalog/storefront/'+main
    const storefront = await request(path)
    assert.equal(storefront.status,200)
    assert.equal(storefront.data.store.name,'同名门店')
    assert.equal('ownerUserId' in storefront.data.store,false)
    const contents = new Map(storefront.data.items.map((item: {kind:string;id:string})=>[item.kind,item.id]))
    assert.deepEqual(contents,new Map([
      ['product',product],['catalog',generic],['service',service],['job',job],['post',post.data.post.id],['story',storyId],
    ]))
    assert.equal(storefront.data.items.length,6)
    assert.deepEqual((await request(path+'?kind=job')).data.items.map((item:{id:string})=>item.id),[job])
    assert.equal((await request(path+'?kind=job')).data.items[0].employmentType,'full-time')
    const logoPng = await sharp({create:{width:320,height:320,channels:3,background:'#ffdc36'}}).png().toBuffer()
    const logoUpdate = await request('/h5/catalog/stores/mine/'+main,{
      name:'同名门店',address:'测试地址',phone:'0791-00000000',
      location:{latitude:28.68,longitude:115.86},cityCode:'360100',
      logoImage:'data:image/png;base64,'+logoPng.toString('base64'),
    },owner.cookie,'PUT')
    assert.equal(logoUpdate.status,200)
    const withLogo = await request(path)
    assert.match(withLogo.data.store.logoVersion,/^[a-f0-9]{16}$/)
    const logoRes = await fetch(origin+'/h5/catalog/stores/'+main+'/logo?v='+withLogo.data.store.logoVersion)
    assert.equal(logoRes.status,200)
    assert.match(logoRes.headers.get('content-type') ?? '',/^image\/webp\b/)
    const logoMeta = await sharp(Buffer.from(await logoRes.arrayBuffer())).metadata()
    assert.equal(logoMeta.width,256)
    assert.equal(logoMeta.height,256)
    assert.equal((await request('/h5/catalog/'+product)).data.listing.storeId,main)
    assert.equal((await request('/h5/catalog/service-posts/'+service)).data.post.storeId,main)
    const metadata = await request('/h5/catalog/cart-stores?ids='+[product,branchProduct,standalone,hidden].join(','))
    assert.deepEqual(new Map(metadata.data.items.map((item:{itemId:string;storeId:string|null})=>[item.itemId,item.storeId])),
      new Map([[product,main],[branchProduct,branch],[standalone,null]]))
    assert.equal((await request('/h5/catalog/cart-stores?ids=bad')).status,400)

    const before = (await request(path+'/overview')).data
    assert.equal(before.store.id,main)
    assert.equal(before.recent.id,post.data.post.id)
    assert.equal(before.facets.reduce((n:number,f:{count:number})=>n+Number(f.count),0),6)
    assert.deepEqual((await request(path+'?kind=content&subtype=social')).data.items.map((i:{id:string})=>i.id),[post.data.post.id])
    assert.deepEqual((await request(path+'?kind=business&q='+encodeURIComponent('门店招聘'))).data.items.map((i:{id:string})=>i.id),[job])
    assert.deepEqual((await request(path+'?section=goods&subtype=food')).data.items.map((i:{id:string})=>i.id),[product])
    const task=randomUUID()
    await db.execute(`INSERT INTO h5_institution_applications (id,institution_id,type,store_id,phone,reference_no,notes,status)
      SELECT ?,institution_id,'petSchool',store_id,phone,'test','','approved' FROM h5_institution_applications WHERE store_id=? AND type='petStore'`,[randomUUID(),main])
    await db.execute(`INSERT INTO h5_education_tasks (id,qualification_id,user_id,track,stage,title,steps)
      SELECT ?,id,?,'pet','primary','随行练习',JSON_ARRAY() FROM h5_institution_applications WHERE store_id=? AND type='petSchool'`,[task,owner.id,main])
    assert.deepEqual(new Set((await request(path+'?section=education')).data.items.map((i:{id:string})=>i.id)),new Set([task,generic]))
    assert.deepEqual((await request(path+'?section=education&subtype=petTask')).data.items.map((i:{id:string})=>i.id),[task])

    const display = path+'/display'
    const pin={kind:'product',id:product}
    assert.equal((await request(display,{featured:pin},undefined,'PUT')).status,401)
    assert.equal((await request(display,{featured:pin},visitor.cookie,'PUT')).status,404)
    for(const inaccessible of [branchProduct,hidden]) assert.equal((await request(display,{featured:{...pin,id:inaccessible}},owner.cookie,'PUT')).status,400)
    assert.equal((await request(display,{quickSections:['medical']},owner.cookie,'PUT')).status,403)
    assert.equal((await request(display,{quickSections:['goods','goods']},owner.cookie,'PUT')).status,400)
    const changes=await Promise.all([
      request(display,{quickSections:['education','jobs','goods']},owner.cookie,'PUT'),
      request(display,{featured:pin},owner.cookie,'PUT'),
    ])
    assert.deepEqual(changes.map(change=>change.status),[200,200])
    const home=(await request(path+'/overview')).data
    assert.deepEqual(home.quickSections,['education','jobs','goods'])
    assert.equal(home.pinned,true)
    assert.equal(home.featured.id,product)
    await db.execute('UPDATE h5_catalog_items SET published=FALSE WHERE id=?',[product])
    const fallback=(await request(path+'/overview')).data
    assert.equal(fallback.pinned,false)
    assert.equal(fallback.featured.section,'education')
    assert.equal(fallback.quickSections.includes('goods'),false)
    assert.equal((await request(display,{featured:null,quickSections:[]},owner.cookie,'PUT')).status,200)
    await db.execute('UPDATE h5_stores SET enabled=FALSE WHERE id=?',[main])
    assert.equal((await request(path)).status,404)
    assert.equal((await request(path+'/overview')).status,404)
    assert.equal((await request('/h5/posts/'+post.data.post.id)).data.post.storeId,null)
    assert.equal((await request('/h5/stories/'+storyId)).data.story.storeId,null)
  } finally {
    for (const id of products) await db.execute('DELETE FROM h5_catalog_items WHERE id=?',[id])
    await clearStoreFixtureQualifications(stores)
    for (const id of stores) await db.execute('DELETE FROM h5_stores WHERE id=?',[id])
    for (const id of users) await db.execute('DELETE FROM users WHERE id=?',[id])
    await new Promise<void>(resolve=>server.close(()=>resolve()))
    await db.end()
  }
})
