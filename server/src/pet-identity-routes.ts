import { Router } from 'express'
import { z } from 'zod'
import { legacyPetIds, type BiometricProvider } from './pet-identity.js'
import { IdentityScans } from './pet-identity-scans.js'
import { localBiometrics } from './pet-nose-print.js'

const id=z.string().uuid()
const start=z.object({
  mode:z.enum(['enroll','upgrade','verify','identify']),
  species:z.enum(['dog','cat']),
  petId:id.optional(),
}).strict().refine(data=>data.mode==='identify'?!data.petId:!!data.petId,'请选择对应的宠物档案')
const frame=z.object({nosePrintImage:z.string().min(1).max(12*1024*1024)}).strict()

export function identityRouter(provider:BiometricProvider=localBiometrics) {
  const scans=new IdentityScans(provider)
  const router=Router()
  router.use((_req,res,next)=>{res.set('Cache-Control','no-store');next()})
  router.get('/',async(req,res)=>{
    const [species,ids]=await Promise.all([provider.availableSpecies(),legacyPetIds(req.user.id)])
    res.json({species,legacyPetIds:ids,scanVersion:2})
  })
  router.post('/scans',async(req,res)=>{
    res.status(201).json(await scans.start({...start.parse(req.body),owner:req.user.id}))
  })
  router.post('/scans/:scanId/frames',async(req,res)=>{
    res.json(await scans.frame(req.user.id,id.parse(req.params.scanId),frame.parse(req.body).nosePrintImage))
  })
  router.post('/scans/:scanId/finish',async(req,res)=>{
    res.json(await scans.finish(req.user.id,id.parse(req.params.scanId)))
  })
  router.delete('/scans/:scanId',(req,res)=>{
    scans.cancel(req.user.id,id.parse(req.params.scanId))
    res.status(204).end()
  })
  return router
}
