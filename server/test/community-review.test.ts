import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import test from 'node:test'
import sharp from 'sharp'
import { createApp } from '../src/app.js'
import { config } from '../src/config.js'
import { db, rows } from '../src/db.js'

test('community reviews cover public reads, media edits, resubmission, withdrawals and reports', async t => {
  const app = createApp().listen(0, '127.0.0.1')
  await once(app,'listening')
  const address = app.address()
  assert.ok(address && typeof address==='object')
  const users:string[]=[]
  const store=randomUUID(), item=randomUUID(), service=randomUUID(), group=randomUUID()
  const risk='https://example.invalid/复核'
  async function call(path:string,cookie='',method='GET',body?:object,expected=200) {
    const res=await fetch('http://127.0.0.1:'+address.port+'/api'+path,{
      method,headers:{Origin:config.origins[0],Cookie:cookie,'Content-Type':'application/json'},
      body:method==='GET'?undefined:JSON.stringify(body??{}),
    })
    const data=res.headers.get('content-type')?.includes('application/json')?await res.json():await res.arrayBuffer()
    assert.equal(res.status,expected,path+' '+JSON.stringify(data))
    return {data,cookie:res.headers.get('set-cookie')?.split(';')[0]??''}
  }
  async function register() {
    const response=await call('/auth/register','','POST',{username:'qa_'+randomUUID().slice(0,8),password:'test-review-user-123'},201)
    users.push(response.data.user.id)
    return response.cookie
  }
  try {
    const staff=await register(), member=await register()
    await db.execute('UPDATE users SET is_admin=TRUE WHERE id=?',[users[0]])
    const record=async (kind:string,id:string)=>{
      const [r]=await rows('SELECT * FROM publication_reviews WHERE kind=? AND source_id=?',[kind,id])
      assert.ok(r,kind)
      return r
    }
    const decide=async(kind:string,id:string,state='approved')=>{
      const r=await record(kind,id)
      const path='/admin/reviews/'+r.id
      await call(path,staff)
      const decision={state,revision:r.revision,reason:'审核测试'}
      await call(path,staff,'POST',decision)
      await call(path,staff,'POST',decision,409)
    }
    await db.execute("INSERT INTO h5_stores(id,name,owner_user_id) VALUES(?,'测试商店',?)",[store,users[0]])
    await db.execute(`INSERT INTO h5_catalog_items(id,store_id,module,category,title,kind,description,price_cents,stock,published)
      VALUES(?,?,'shop','food','饼干','product','饼干',1000,10,1),
      (?,?,'services','grooming','美容','article','美容',1000,10,1),
      (?,?,'friends','community','社群','group','宠物社群',NULL,NULL,1)`,[item,store,service,store,group,store])
    await t.test('reviewed posts, comments, reports and forced hides',async()=>{
      const p=(await call('/h5/posts',member,'POST',{title:'测试动态',body:risk},201)).data
      assert.equal(p.reviewStatus,'pending')
      const path='/h5/posts/'+p.post.id
      await call(path,'','GET',undefined,404)
      await decide('post',p.post.id)
      await call(path)
      const report={sourceId:p.post.id,kind:'post',reason:'待核实'}
      await call('/h5/moderation/report',staff,'POST',report,201)
      await call('/h5/moderation/report',staff,'POST',report,409)
      const c=(await call(path+'/comments',member,'POST',{body:risk},201)).data.comment
      assert.equal((await call(path+'/comments')).data.comments.length,0)
      await decide('postComment',c.id)
      assert.equal((await call(path+'/comments')).data.comments.length,1)
      await decide('post',p.post.id,'blocked')
      await call(path,'','GET',undefined,404)
      await call(path,member,'DELETE')
      assert.equal((await record('postComment',c.id)).state,'withdrawn')
    })
    await t.test('store publications require an active store at approval time',async()=>{
      const post=(await call('/h5/posts',staff,'POST',{title:'门店动态',storeId:store,body:risk},201)).data.post
      const entry=await record('post',post.id)
      await db.execute('UPDATE h5_stores SET enabled=0 WHERE id=?',[store])
      try {
        await call('/admin/reviews/'+entry.id,staff,'POST',{state:'approved',revision:entry.revision},404)
        await call('/h5/posts/'+post.id,'','GET',undefined,404)
      } finally {
        await db.execute('UPDATE h5_stores SET enabled=1 WHERE id=?',[store])
      }
      await decide('post',post.id)
      await call('/h5/posts/'+post.id,staff,'DELETE')
    })
    await t.test('public articles return to the queue when an image changes',async()=>{
      const s=(await call('/h5/stories',member,'POST',{title:'测试故事',scenes:['第一幕'],publish:true},201)).data
      assert.equal(s.reviewStatus,'approved')
      const path='/h5/stories/'+s.id
      const image='data:image/jpeg;base64,'+(await sharp({create:{width:50,height:50,channels:3,background:'#99aa11'}}).jpeg().toBuffer()).toString('base64')
      await call(path+'/scenes/1/image',member,'PUT',{image})
      await call(path,'','GET',undefined,404)
      const r=await record('story',s.id)
      assert.equal(r.state,'pending')
      assert.deepEqual((await call('/admin/reviews/'+r.id,staff)).data.images,['1'])
      await call('/admin/reviews/'+r.id+'/media/1',staff)
      await decide('story',s.id,'rejected')
      await call('/h5/moderation/'+r.id+'/resubmit',member,'POST',{revision:r.revision+1,note:'请复核'})
      await decide('story',s.id)
      await call(path)
      const c=(await call(path+'/comments',member,'POST',{body:risk},201)).data.comment
      assert.equal((await call(path)).data.story.commentCount,0)
      await decide('storyComment',c.id)
      assert.equal((await call(path)).data.story.commentCount,1)
      await call(path,member,'DELETE',{},204)
    })
    await t.test('videos require an upload before approval and return to review after replacement',async()=>{
      const video=(await call('/h5/stories',member,'POST',{title:'视频审核',scenes:['玩耍'],mediaType:'video',publish:true},201)).data
      const path='/h5/stories/'+video.id
      try {
        const entry=await record('story',video.id)
        assert.equal(entry.action,'video')
        const review='/admin/reviews/'+entry.id
        await call(review,staff,'POST',{state:'approved',revision:entry.revision},409)
        const bytes=Buffer.from('000000186674797069736f6d00000200','hex')
        const upload=async()=>{
          const res=await fetch('http://127.0.0.1:'+address.port+'/api'+path+'/video',{
            method:'POST',headers:{Origin:config.origins[0],Cookie:member,'Content-Type':'video/mp4'},body:bytes,
          })
          assert.equal(res.status,200)
        }
        await upload()
        await call(path+'/video','','GET',undefined,404)
        assert.equal((await call(review+'/media/video',staff)).data.byteLength,bytes.length)
        await decide('story',video.id)
        assert.equal((await call(path+'/video')).data.byteLength,bytes.length)
        await upload()
        await call(path+'/video','','GET',undefined,404)
      } finally {
        await call(path,member,'DELETE',{},204)
      }
    })
    await t.test('pending reviews are excluded from scores and service discussions',async()=>{
      const path='/h5/catalog/stores/'+store+'/reviews'
      const data={quality:5,attitude:4,hygiene:5,value:5,accuracy:5,content:risk}
      await call(path+'/mine',member,'PUT',data)
      assert.equal((await call(path)).data.summary.total,0)
      const [storeReview]=await rows("SELECT source_id FROM publication_reviews WHERE kind='storeReview' AND user_id=?",[users[1]])
      await decide('storeReview',storeReview.source_id)
      const published=(await call(path)).data
      assert.equal(published.summary.total,1)
      assert.equal(published.reviews[0].sourceId,storeReview.source_id)
      await decide('storeReview',storeReview.source_id,'blocked')
      await call(path+'/mine',member,'PUT',{...data,content:'修改尝试'},409)
      const reviews='/h5/catalog/'+item+'/reviews'
      const productReview=(await call(reviews,member,'POST',{rating:'good',content:risk},201)).data
      assert.equal(productReview.summary.total,0)
      await decide('productReview',productReview.review.id)
      assert.equal((await call(reviews)).data.summary.total,1)
      const comments='/h5/catalog/service-posts/'+service+'/comments'
      const c=(await call(comments,member,'POST',{body:risk},201)).data.comment
      assert.equal((await call(comments)).data.comments.length,0)
      await decide('serviceComment',c.id)
      assert.equal((await call(comments)).data.comments.length,1)
    })
    await t.test('match profiles and group messages require the same moderation checks', async()=>{
      const pet=(await call('/pets',member,'POST',{name:'小圆',species:'cat',gender:'female'},201)).data.pet
      const path='/h5/my-matches/'+pet.id
      const isListed=async()=> (await call('/h5/matches')).data.matches.some((m:{petId:string})=>m.petId===pet.id)
      await call(path,member,'PUT',{area:'cn-360113',intent:'both',introduction:risk})
      assert.equal(await isListed(),false)
      await decide('matchProfile',pet.id)
      assert.equal(await isListed(),true)
      await call(path,member,'DELETE')
      await db.execute(`INSERT INTO h5_engagements(id,user_id,item_id,subject_key,status)
        VALUES(?,?,?,?,'joined')`,[randomUUID(),users[1],group,users[1]])
      const messages='/h5/groups/'+group+'/messages'
      const message=(await call(messages,member,'POST',{body:risk},201)).data.message
      assert.equal((await call(messages,member)).data.messages.length,0)
      await decide('groupMessage',message.id)
      assert.equal((await call(messages,member)).data.messages.length,1)
    })
    await t.test('pending meetups cannot receive registrations', async()=>{
      const path='/h5/activities/meetups'
      const event={title:'周末遛狗',venue:risk,capacity:5,coordinates:{latitude:28.695736,longitude:115.81027},startsAt:new Date(Date.now()+3600000).toISOString()}
      const meetup=(await call(path,member,'POST',event,201)).data
      assert.equal((await call(path+'?id='+meetup.id)).data.items.length,0)
      await call(path+'/'+meetup.id+'/attendance',staff,'PUT',{active:true},404)
      await decide('meetup',meetup.id)
      await call(path+'/'+meetup.id+'/attendance',staff,'PUT',{active:true})
      await call(path+'/'+meetup.id,member,'DELETE')
    })
  } finally {
    app.close()
    if (users.length) {
      await db.query('DELETE p FROM publication_reports p JOIN publication_reviews r ON r.id=p.review_id WHERE r.user_id IN (?)',[users])
      await db.query('DELETE p FROM publication_review_events p JOIN publication_reviews r ON r.id=p.review_id WHERE r.user_id IN (?)',[users])
      await db.query('DELETE FROM publication_reviews WHERE user_id IN (?)',[users])
      await db.query('DELETE FROM admin_audit WHERE user_id IN (?)',[users])
      await db.execute('DELETE FROM h5_group_messages WHERE group_id=?',[group])
      await db.execute('DELETE FROM h5_engagements WHERE item_id=?',[group])
      await db.query('DELETE FROM h5_catalog_items WHERE id IN (?)',[[item,service,group]])
      await db.execute('DELETE FROM h5_stores WHERE id=?',[store])
      await db.query('DELETE FROM users WHERE id IN (?)',[users])
    }
    await db.end()
  }
})
