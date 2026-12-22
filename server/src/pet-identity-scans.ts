import { randomUUID } from 'node:crypto'
import { HttpError } from './errors.js'
import {
  checkTarget, enrollmentSize, gallery, galleryRevision, legacyVersion, matchedPet, registerSamples,
  type BiometricProvider, type GalleryEntry, type IdentityPet, type NosePrint, type ScanTarget,
} from './pet-identity.js'

const strong=0.70, possible=0.48
const ttl=5*60*1000
type Scan=ScanTarget & {
  scanId:string; expires:number; requiredFrames:number; frames:NosePrint[]; attempts:number; busy:boolean
}
export type ScanResult=
  | {status:'enrolled'|'upgraded'|'identified'|'verified'; pet:IdentityPet; message:string}
  | {status:'duplicate'|'no_match'|'ambiguous'|'recapture'; message:string}

async function scores(provider:BiometricProvider,probes:NosePrint[],candidates:NosePrint[]) {
  const matrix=await provider.compare(probes,candidates)
  if (!Array.isArray(matrix) || matrix.length!==probes.length ||
      matrix.some(row=>!Array.isArray(row) || row.length!==candidates.length ||
        row.some(value=>!Number.isFinite(value) || value<0 || value>1))) {
    throw new HttpError(503,'比对结果不完整，请稍后重试')
  }
  return matrix
}

// Count independent probes and stored captures, not just the single best pair.
// A lone plausible match blocks issuance but cannot establish identity.
export function evidence(matrix:number[][],legacy=false) {
  const hits=matrix.filter(row=>row.some(value=>value>=strong))
  const columns=new Set<number>()
  for (const row of hits) row.forEach((value,index)=>{ if (value>=strong) columns.add(index) })
  if (hits.length>=Math.max(2,Math.ceil(matrix.length*0.6)) && columns.size>=(legacy?1:2)) return 'strong'
  return matrix.some(row=>row.some(value=>value>=possible))?'possible':'none'
}

async function compareBatch(provider:BiometricProvider,probes:NosePrint[],entries:GalleryEntry[]) {
  const matrix=await scores(provider,probes,entries.flatMap(entry=>entry.samples))
  let offset=0
  return entries.map(({petId,samples})=>{
    const part=matrix.map(row=>row.slice(offset,offset+samples.length))
    offset+=samples.length
    const repeated=samples.some(sample=>probes.some(probe=>probe.digest.equals(sample.digest)))
    return {petId,repeated,level:evidence(part,samples[0].version===legacyVersion)}
  })
}

const ambiguous:ScanResult={status:'ambiguous',message:'部分特征相似，暂时无法确认身份，请调整角度和光线后重新扫描'}
const duplicate:ScanResult={status:'duplicate',message:'该宠物疑似已登记，未重复签发。请检查已有档案或联系客服'}

async function resolveScan(scan:Scan,provider:BiometricProvider,active:()=>void,retry=true):Promise<ScanResult> {
  const {mode,species,frames}=scan
  const registering=mode==='enroll' || mode==='upgrade'
  const revision=registering?await galleryRevision(species):0
  let bestId:string|undefined
  let uncertain=false
  for await (const batch of gallery(scan,provider.version)) {
    active()
    for (const match of await compareBatch(provider,frames,batch)) {
      const ownUpgrade=mode==='upgrade' && match.petId===scan.petId
      if (registering && !ownUpgrade && (match.repeated || match.level==='strong')) return duplicate
      if (match.level==='possible') uncertain=true
      if (match.level==='strong') {
        if (bestId) return ambiguous
        bestId=match.petId
      }
    }
  }
  active()
  if (uncertain) return ambiguous
  if (mode==='upgrade' && bestId!==scan.petId) return {status:'recapture',message:'未能与原鼻纹匹配，请确认宠物并重新采集，原证号已保留'}
  if (registering) {
    const pet=await registerSamples(scan,frames,revision)
    if (!pet) {
      if (retry) return resolveScan(scan,provider,active,false)
      throw new HttpError(409,'有新身份已登记，请重新比对')
    }
    return mode==='enroll'
      ?{status:'enrolled',pet,message:'已签发宠物身份证'}
      :{status:'upgraded',pet,message:'补录完成，原证号已保留'}
  }
  if (!bestId) return {status:'no_match',message:'未匹配到已登记的宠物，请核对档案或重新扫描'}
  const pet=await matchedPet(scan,bestId,provider.version)
  return mode==='verify'
    ?{status:'verified',pet,message:'宠物身份核验通过'}
    :{status:'identified',pet,message:'已识别到你的宠物'}
}

// Only derived features live in the short-lived session. Replacing an idle
// session, cancellation, successful finish and expiry all release its samples.
export class IdentityScans {
  private readonly sessions=new Map<string,Scan>()
  constructor(readonly provider:BiometricProvider) {}

  async start(target:ScanTarget) {
    const {owner,species,mode}=target
    if (!(await this.provider.availableSpecies()).includes(species)) throw new HttpError(503,'该宠物的识别模型暂未启用')
    await checkTarget(target,this.provider.version)
    const previous=this.sessions.get(owner)
    if (previous?.busy) throw new HttpError(409,'上次扫描正在处理中')
    if (!previous && this.sessions.size>=128) throw new HttpError(503,'扫描人数较多，请稍后再试')
    const requiredFrames=mode==='enroll' || mode==='upgrade'?enrollmentSize[species]:2
    const scanId=randomUUID(), expires=Date.now()+ttl
    const scan={...target,scanId,expires,requiredFrames,attempts:0,busy:false,frames:[]}
    this.sessions.set(owner,scan)
    setTimeout(()=>{
      if (this.sessions.get(owner)?.scanId===scanId) this.sessions.delete(owner)
    },ttl).unref()
    return {scanId,requiredFrames,expiresAt:new Date(expires).toISOString()}
  }

  private session(owner:string,scanId:string) {
    const scan=this.sessions.get(owner)
    if (!scan || scan.scanId!==scanId || scan.expires<=Date.now()) throw new HttpError(410,'本次扫描已结束，请重新开始')
    return scan
  }

  cancel(owner:string,scanId:string) {
    const scan=this.sessions.get(owner)
    if (scan?.scanId===scanId) {
      if (scan.busy) throw new HttpError(409,'扫描正在处理中')
      this.sessions.delete(owner)
    }
  }

  async frame(owner:string,scanId:string,image:string) {
    const scan=this.session(owner,scanId)
    const {frames,requiredFrames}=scan
    if (scan.busy || frames.length>=requiredFrames) throw new HttpError(409,'请等待当前扫描完成')
    if (scan.attempts>=24) throw new HttpError(409,'本次采集次数已用完，请重新开始')
    const feedback=(feedback?:string)=>({accepted:frames.length,requiredFrames,ready:frames.length===requiredFrames,feedback})
    scan.busy=true
    try {
      const sample=await this.provider.extract(scan.species,image)
      if (sample.species!==scan.species || sample.version!==this.provider.version ||
          sample.digest.length!==32 || !sample.template.length || sample.template.length>65535) {
        throw new HttpError(503,'采集的特征无效，请稍后重试')
      }
      if (frames.some(item=>item.digest.equals(sample.digest) || item.template.equals(sample.template))) {
        return feedback('画面重复，请稍微移动手机再拍')
      }
      if (frames.length) {
        const [row]=await scores(this.provider,[sample],frames)
        if (!row.some(value=>value>=strong) || row.filter(value=>value>=possible).length<Math.ceil(frames.length/2)) {
          return feedback('与前面的照片差异较大，请保持同一只宠物正对镜头')
        }
      }
      this.session(owner,scanId)
      frames.push(sample)
      return feedback()
    } catch (error) {
      if (error instanceof HttpError && error.status===422) return feedback(error.message)
      throw error
    } finally { scan.attempts++; scan.busy=false }
  }

  async finish(owner:string,scanId:string) {
    const scan=this.session(owner,scanId)
    if (scan.busy || scan.frames.length!==scan.requiredFrames) throw new HttpError(409,'请先完成所有照片的采集')
    scan.busy=true
    try {
      const result=await resolveScan(scan,this.provider,()=>this.session(owner,scanId))
      this.sessions.delete(owner)
      return result
    } finally { scan.busy=false }
  }
}
