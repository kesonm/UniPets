import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash, randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { Router } from 'express'
import sharp from 'sharp'
import { createApp } from '../src/app.js'
import { db, rows } from '../src/db.js'
import { config, projectRoot } from '../src/config.js'
import { apiRouter } from '../src/routes.js'
import { HttpError } from '../src/errors.js'
import { identityRouter } from '../src/pet-identity-routes.js'
import { evidence, IdentityScans } from '../src/pet-identity-scans.js'
import { createDeviceVerifier } from '../src/pet-identity-device.js'
import { localBiometrics } from '../src/pet-nose-print.js'
import { type BiometricProvider, type NoseSpecies, type ScanTarget } from '../src/pet-identity.js'

test('consensus requires distinct probes and independent reference images',()=>{
  assert.equal(evidence([[.95,0],[.96,0]]),'possible')
  assert.equal(evidence([[.95,0],[0,.70]]),'strong')
  assert.equal(evidence([[.95],[.72]],true),'strong')
  assert.equal(evidence([[0,0],[0,.48]]),'possible')
  assert.equal(evidence([[0,0],[0,.47]]),'none')
  assert.equal(evidence([[1,0],[0,1],[0,0],[0,0],[0,0]]),'possible')
})

const provider:BiometricProvider={
  version:'test-v2',
  async availableSpecies(){return ['cat','dog']},
  async extract(species,image){
    if (image==='blur') throw new HttpError(422,'请对焦')
    return {species,version:this.version,digest:createHash('sha256').update(image).digest(),template:Buffer.from(image)}
  },
  async compare(probes,candidates){
    return probes.map(a=>candidates.map(b=>a.template[0]===b.template[0] ? 0.9 : a.template[0]===63 ? 0.55 : 0))
  },
}
const local=path.join(projectRoot,'.local/noseprint')
const canUseLocal=existsSync(path.join(local,'runtime/bin/python')) && ['verification/dog-front.jpg','verification/cat-ginger-small.jpg','models/dog-nose.onnx','models/cat-face-landmarks.onnx','models/cat-face-cascade.xml'].every(name=>existsSync(path.join(local,name)))
// This test allocates identity numbers. Never run it against a user's database.
const isolated=config.database.host==='127.0.0.1' && /^petcloud_test_/.test(config.database.database)
test('pet identity API and issuance in isolated MySQL',{skip:!isolated,timeout:120_000},async t=>{
  const server=createApp(Router().use('/pets/identity',identityRouter(provider)).use(apiRouter)).listen(0,'127.0.0.1')
  await once(server,'listening')
  const users:string[]=[]
  t.after(async()=>{
    server.close()
    for (const id of users) await db.execute('DELETE FROM users WHERE id=?',[id])
    await db.end()
  })
  const base='http://127.0.0.1:'+(server.address() as {port:number}).port+'/api'
  async function request(token:string,url:string,body?:unknown,status=200,method=body===undefined?'GET':'POST'){
    const response=await fetch(base+url,{method,headers:{'Content-Type':'application/json','X-PetCloud-Client':'desktop',...(token?{Authorization:'Bearer '+token}:{})},body:JSON.stringify(body)})
    const reply=await response.text()
    assert.equal(response.status,status,url+' '+reply.slice(0,180))
    return reply?JSON.parse(reply):null
  }
  async function account(){
    const result=await request('','/auth/register',{username:'qa_'+randomUUID().slice(0,8),password:'Identity_test_2026!'},201)
    users.push(result.user.id)
    return {token:result.token as string,id:result.user.id as string}
  }
  async function create(token:string,species:NoseSpecies){
    return (await request(token,'/pets',{species,name:'测试'+species},201)).pet.id as string
  }
  const a=await account(),b=await account()
  const dog=await create(a.token,'dog'),cat=await create(a.token,'cat'),other=await create(b.token,'dog')
  const scans='/pets/identity/scans'
  async function start(token:string,mode:string,species:NoseSpecies,petId?:string){
    const session=await request(token,scans,{mode,species,petId},201)
    return scans+'/'+session.scanId
  }
  const frame=(token:string,root:string,image:string,status=200)=>request(token,root+'/frames',{nosePrintImage:image},status)
  async function collect(token:string,root:string,subject:string,n:number){
    for (let i=1;i<=n;i++){
      const result=await frame(token,root,subject+i)
      assert.equal(result.accepted,i)
      assert.equal(result.ready,i===n)
    }
  }
  async function run(token:string,mode:string,species:NoseSpecies,subject:string,petId?:string){
    const root=await start(token,mode,species,petId)
    await collect(token,root,subject,mode==='verify'||mode==='identify'?2:species==='cat'?3:5)
    return request(token,root+'/finish',{})
  }
  await t.test('ownership, cancellation, old single-frame API and input validation',async()=>{
    await request('',scans,{species:'dog',mode:'enroll',petId:dog},401)
    await request(a.token,'/pets/identity',{},410)
    await request(a.token,'/pets/'+dog+'/identity',{},410)
    await request(b.token,scans,{species:'dog',mode:'enroll',petId:dog},404)
    await request(a.token,scans,{species:'cat',mode:'enroll',petId:dog},409)
    await request(a.token,scans,{species:'dog',mode:'identify',petId:dog},400)
    await request(a.token,scans,{species:'dog',mode:'verify',petId:dog},409)
    const root=await start(a.token,'enroll','dog',dog)
    await frame(b.token,root,'A1',410)
    await request(a.token,root+'/finish',{},409)
    assert.equal((await frame(a.token,root,'blur')).feedback,'请对焦')
    assert.equal((await frame(a.token,root,'A1')).accepted,1)
    assert.equal((await frame(a.token,root,'A1')).accepted,1)
    assert.equal((await frame(a.token,root,'B1')).accepted,1)
    await request(a.token,root,{},204,'DELETE')
    await frame(a.token,root,'A2',410)
  })
  await t.test('enroll, verify and account-only identification, block duplicate across owners',async()=>{
    const result=await run(a.token,'enroll','dog','A',dog)
    assert.equal(result.status,'enrolled')
    assert.match(result.pet.identityNumber,/^\d{6,7}$/)
    const duplicate=await run(b.token,'enroll','dog','A-alt',other)
    assert.equal(duplicate.status,'duplicate')
    assert.equal(duplicate.pet,undefined)
    assert.equal((await run(b.token,'enroll','dog','?',other)).status,'ambiguous')
    assert.equal((await run(a.token,'verify','dog','A-next',dog)).status,'verified')
    assert.equal((await run(a.token,'verify','dog','B',dog)).status,'no_match')
    assert.equal((await run(a.token,'identify','dog','A-next')).pet.id,dog)
    assert.equal((await run(b.token,'enroll','dog','B',other)).status,'enrolled')
    assert.equal((await run(b.token,'identify','dog','A-next')).status,'no_match')
    const [row]=await rows('SELECT COUNT(*) AS n FROM pet_identity_samples WHERE pet_id=?',[dog])
    assert.equal(row.n,4)
    await request(a.token,scans,{mode:'enroll',species:'dog',petId:dog},409)
  })
  await t.test('legacy record can only be upgraded after a match and keeps its original number',async()=>{
    const number='099990'
    await db.execute('INSERT INTO pet_identities (pet_id,identity_number) VALUES (?,?)',[cat,number])
    await db.execute("INSERT INTO pet_cat_noseprints VALUES (?,?, 'opencv-orb-v1',?)",[cat,Buffer.alloc(32),Buffer.from('C')])
    assert.deepEqual((await request(a.token,'/pets/identity')).legacyPetIds,[cat])
    await request(a.token,scans,{mode:'verify',species:'cat',petId:cat},409)
    assert.equal((await run(a.token,'upgrade','cat','X',cat)).status,'recapture')
    assert.equal((await run(a.token,'upgrade','cat','C',cat)).pet.identityNumber,number)
    assert.deepEqual((await request(a.token,'/pets/identity')).legacyPetIds,[])
    assert.equal((await run(a.token,'verify','cat','C-next',cat)).status,'verified')
    assert.equal((await run(a.token,'identify','cat','C-next')).pet.id,cat)
  })
  await t.test('two accounts cannot concurrently register the same subject',async()=>{
    const one=await create(a.token,'dog'),two=await create(b.token,'dog')
    const first=await start(a.token,'enroll','dog',one),second=await start(b.token,'enroll','dog',two)
    await collect(a.token,first,'R-first',5)
    await collect(b.token,second,'R-second',5)
    const pending=[a,b].map(({token},i)=>fetch(base+[first,second][i]+'/finish',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},body:'{}'}))
    const result=await Promise.all(pending.map(async p=>{const r=await p;return r.status===409?'retry':(await r.json()).status}))
    assert.equal(result.filter(value=>value==='enrolled').length,1)
    assert.ok(result.includes('duplicate'))
    const winner=result[0]==='enrolled'?a:b
    const previous=winner===a?dog:other
    const next=winner===a?one:two
    assert.equal((await run(winner.token,'identify','dog','R-rescan')).pet.id,next)
    assert.equal((await run(winner.token,'verify','dog','R-rescan',previous)).status,'no_match')
    const tied=new IdentityScans({...provider,async compare(probes,refs){return probes.map(()=>refs.map(()=>.92))}})
    const {scanId}=await tied.start({owner:winner.id,mode:'identify',species:'dog'})
    await tied.frame(winner.id,scanId,'T1')
    await tied.frame(winner.id,scanId,'T2')
    const outcome=await tied.finish(winner.id,scanId)
    assert.equal(outcome.status,'ambiguous')
    assert.ok(!('pet' in outcome))
    const [row]=await rows('SELECT COUNT(*) AS n FROM pet_identities WHERE pet_id IN (?,?)',[one,two])
    assert.equal(row.n,1)
  })
  await t.test('device adapter requires authorization and returns only a business-scoped identifier',async()=>{
    const verify=createDeviceVerifier({async authorizeOnce(valid:boolean){
      return valid?{owner:a.id,deviceId:'kiosk',businessId:'visit',species:'dog' as const,petId:dog,expiresAt:Date.now()+10000}:null
    }},provider)
    await assert.rejects(verify(false,['A90','A91']),/未授权/)
    assert.deepEqual(await verify(true,['A90','A91']),{status:'verified',petId:dog,deviceId:'kiosk',businessId:'visit'})
  })
  await t.test('incomplete matching matrix fails closed',async()=>{
    const svc=new IdentityScans({...provider,async compare(){return []}})
    const {scanId}=await svc.start({owner:a.id,petId:dog,species:'dog',mode:'verify'})
    await svc.frame(a.id,scanId,'A11')
    await assert.rejects(svc.frame(a.id,scanId,'A12'),/不完整/)
    svc.cancel(a.id,scanId)
  })
  await t.test('deletion removes all samples',async()=>{
    for(const id of users) await db.execute('DELETE FROM pets WHERE user_id=?',[id])
    assert.equal((await rows('SELECT pet_id FROM pet_identity_samples WHERE pet_id IN (?,?,?)',[dog,cat,other])).length,0)
  })
  await t.test('local ONNX + OpenCV + database with transformed photo fixtures',{skip:!canUseLocal},async()=>{
    config.nosePrintModelDir=path.join(local,'models')
    config.nosePrintPython=path.join(local,'runtime/bin/python')
    const svc=new IdentityScans(localBiometrics)
    for (const species of ['dog','cat'] as const) {
      const source=path.join(local,'verification',species==='dog'?'dog-front.jpg':'cat-ginger-small.jpg')
      const petId=await create(a.token,species)
      const duplicateId=await create(b.token,species)
      async function scan(target:ScanTarget,angles:number[]){
        const {scanId,requiredFrames}=await svc.start(target)
        for (const angle of angles){
          const img=await sharp(source).rotate(angle).png().toBuffer()
          const result=await svc.frame(target.owner,scanId,'data:image/png;base64,'+img.toString('base64'))
          if (result.ready) return svc.finish(target.owner,scanId)
        }
        assert.fail('not enough accepted frames: '+species+' '+target.mode+' '+requiredFrames)
      }
      const signed=await scan({owner:a.id,petId,species,mode:'enroll'},[0,1,-1,2,-2,3,-3])
      assert.equal(signed.status,'enrolled')
      const matched=await scan({owner:a.id,species,mode:'identify'},[4,5,-4,-5])
      assert.equal(matched.status,'identified')
      assert.equal(matched.pet.id,petId)
      const conflict=await scan({owner:b.id,petId:duplicateId,species,mode:'enroll'},[.5,-.5,1.5,-1.5,2.5,-2.5,3.5])
      assert.equal(conflict.status,'duplicate')
    }
  })
})
