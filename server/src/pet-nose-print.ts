import { execFile } from 'node:child_process'
import { stat } from 'node:fs/promises'
import path from 'node:path'
import sharp from 'sharp'
import { z } from 'zod'
import { config, serverRoot } from './config.js'
import { HttpError } from './errors.js'
import type { BiometricProvider, NosePrint, NoseSpecies } from './pet-identity.js'

const speciesWithNoseModels = ['dog','cat'] as const
type NoseModel = { file:string; detector:'boxes'|'cat-landmarks' }
const version = 'opencv-orb-v2'
const captureFeedback = {
  nose: '未找到清晰的宠物鼻部，请正面近拍，让鼻子位于画面中央',
  cat_face: '未找到猫的正脸，请正面近拍，让双眼和鼻子都入镜',
  multiple: '请只让一只宠物入镜',
  crop: '鼻子区域过小或不完整，请靠近并完整拍到鼻尖和两侧鼻孔',
  exposure: '鼻部太暗或反光明显，请在均匀光线下重拍',
  focus: '鼻纹不够清晰，请对准鼻尖对焦后重拍',
} as const
const workerResponse = z.discriminatedUnion('status',[
  z.object({status:z.literal('retake'),reason:z.enum(['nose','cat_face','multiple','crop','exposure','focus'])}),
  z.object({status:z.literal('ok'),digest:z.string().regex(/^[0-9a-f]{64}$/),template:z.string().regex(/^[A-Za-z0-9+/]+={0,2}$/).max(50_000)}),
])
let recognizing=false
const queue:Array<()=>void>=[]

async function installedModel(name:string,detector:NoseModel['detector']):Promise<NoseModel|null> {
  const file=path.resolve(config.nosePrintModelDir,name)
  try {
    const info=await stat(file)
    return info.isFile() && info.size>0?{file,detector}:null
  } catch { return null }
}

async function modelFor(species:NoseSpecies) {
  if (!config.nosePrintModelDir) return null
  if (species==='dog') return installedModel('dog-nose.onnx','boxes')
  const [landmarks,faceDetector]=await Promise.all([
    installedModel('cat-face-landmarks.onnx','cat-landmarks'),
    stat(path.resolve(config.nosePrintModelDir,'cat-face-cascade.xml')).catch(()=>null),
  ])
  return faceDetector?.isFile() && faceDetector.size>0?landmarks:null
}

async function availableNosePrintSpecies() {
  const models=await Promise.all(speciesWithNoseModels.map(modelFor))
  return speciesWithNoseModels.filter((_,index)=>models[index]!==null)
}

async function preparePhoto(image:string,detector:NoseModel['detector']) {
  const separator=image.indexOf(',')
  const header=image.slice(0,separator)
  if (separator<0 || !/^data:image\/(jpeg|png|webp);base64$/.test(header)) throw new HttpError(422,'请上传 JPG、PNG 或 WebP 鼻纹照片')
  const bytes=Buffer.from(image.slice(separator+1),'base64')
  if (bytes.length>8*1024*1024) throw new HttpError(413,'鼻纹照片不能超过 8MB')
  try {
    const photo=sharp(bytes,{limitInputPixels:25_000_000})
    const metadata=await photo.metadata()
    if (!['jpeg','png','webp'].includes(metadata.format??'') || (metadata.pages??1)>1) throw new Error('unsupported image')
    if (Math.min(metadata.width??0,metadata.height??0)<180) throw new HttpError(422,'鼻纹照片尺寸过小，请重新拍摄清晰近照')
    const oriented=photo.rotate().flatten({background:'#fff'}).resize({width:1600,height:1600,fit:'inside',withoutEnlargement:true})
    // The smaller cat nose crop can lose detail if the upload is compressed again.
    return await (detector==='cat-landmarks'?oriented.png():oriented.jpeg({quality:94})).toBuffer()
  } catch (error) {
    if (error instanceof HttpError) throw error
    throw new HttpError(422,'鼻纹照片无法读取，请重新上传')
  }
}

async function withWorker<T>(operation:()=>Promise<T>) {
  // Serialize resident ONNX models without losing another owner's whole
  // capture on a short overlap. Bound both wait time and retained uploads.
  if (recognizing) {
    const busy=new HttpError(503,'识别服务繁忙，请稍后重试')
    if (queue.length>=3) throw busy
    await new Promise<void>((resolve,reject)=>{
      const resume=()=>{clearTimeout(timeout);resolve()}
      const timeout=setTimeout(()=>{queue.splice(queue.indexOf(resume),1);reject(busy)},8000)
      queue.push(resume)
    })
  }
  recognizing=true
  try { return await operation() }
  catch (error) {
    if (error instanceof HttpError) throw error
    throw new HttpError(503,'宠物身份识别暂不可用，请稍后重试')
  } finally {
    const resume=queue.shift()
    if (resume) resume()
    else recognizing=false
  }
}

function runWorker([file,...args]:string[],input:Buffer|string) {
  return new Promise<string>((resolve,reject)=>{
    const child=execFile(config.nosePrintPython,['-B',path.join(serverRoot,'noseprint',file),...args],{timeout:20_000,maxBuffer:256*1024},(error,stdout)=>{
      if (error) reject(error)
      else resolve(stdout)
    })
    child.stdin?.on('error',()=>{})
    child.stdin?.end(input)
  })
}

async function readNosePrint(species:NoseSpecies,image:string):Promise<NosePrint> {
  const model=await modelFor(species)
  if (!model) throw new HttpError(503,'这个宠物种类的识别模型暂未启用')
  return withWorker(async()=>{
    const photo=await preparePhoto(image,model.detector)
    const output=await runWorker(['scan.py',model.file,model.detector],photo)
    const result=workerResponse.parse(JSON.parse(output))
    if (result.status==='retake') {
      if (species==='cat' && result.reason==='crop') throw new HttpError(422,'请靠近猫咪，保持双眼和鼻子完整入镜')
      throw new HttpError(422,captureFeedback[result.reason])
    }
    const template=Buffer.from(result.template,'base64')
    const nose=template.readUInt16BE(4), face=template.readUInt16BE(6)
    if (template.toString('utf8',0,4)!=='PCN2' || nose<40 || nose>384 ||
        (species==='cat' ? face<40 || face>384 : face!==0) || template.length!==8+34*(nose+face)) {
      throw new HttpError(503,'宠物特征提取暂不可用')
    }
    return {species,digest:Buffer.from(result.digest,'hex'),version,template}
  })
}

function serialize(sample:NosePrint) {
  return {version:sample.version,template:sample.template.toString('base64')}
}

export const localBiometrics:BiometricProvider={
  version,
  availableSpecies:availableNosePrintSpecies,
  extract:readNosePrint,
  async compare(probes,candidates) {
    const input={species:probes[0].species,probes:probes.map(serialize),candidates:candidates.map(serialize)}
    return withWorker(async()=>JSON.parse(await runWorker(['match.py'],JSON.stringify(input))).scores)
  },
}
