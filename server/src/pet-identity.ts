import { randomInt } from 'node:crypto'
import type { PoolConnection, RowDataPacket } from 'mysql2/promise'
import { rows, transaction } from './db.js'
import { HttpError } from './errors.js'

const sixDigitCapacity = 1_000_000
const totalCapacity = 10_000_000

export type NoseSpecies = 'cat' | 'dog'
export type NosePrint = { species:NoseSpecies; digest:Buffer; version:string; template:Buffer }
const nosePrintTables = { cat:'pet_cat_noseprints', dog:'pet_dog_noseprints' } as const

async function takePetNumber(connection:PoolConnection) {
  const [[pool]] = await connection.execute<(RowDataPacket & {issued:number})[]>(
    'SELECT issued FROM pet_identity_number_pool WHERE id=1 FOR UPDATE',
  )
  if (pool.issued>=totalCapacity) throw new HttpError(503,'宠物身份证号码已用完')
  const sixDigits=pool.issued<sixDigitCapacity
  const first=sixDigits?0:sixDigitCapacity
  const last=(sixDigits?sixDigitCapacity:totalCapacity)-1-(pool.issued-first)
  const slot=randomInt(first,last+1)

  // Draw without replacement by swapping with the last available slot. Only moved slots need rows.
  const [swaps] = await connection.execute<(RowDataPacket & {slot:number;numberValue:number})[]>(
    'SELECT slot,number_value AS numberValue FROM pet_identity_number_swaps WHERE slot IN (?,?)',[slot,last],
  )
  const selected=swaps.find(move=>move.slot===slot)?.numberValue??slot
  if (slot!==last) {
    const replacement=swaps.find(move=>move.slot===last)?.numberValue??last
    await connection.execute('INSERT INTO pet_identity_number_swaps (slot,number_value) VALUES (?,?) ON DUPLICATE KEY UPDATE number_value=?',
      [slot,replacement,replacement])
  }
  await connection.execute('DELETE FROM pet_identity_number_swaps WHERE slot=?',[last])
  await connection.execute('UPDATE pet_identity_number_pool SET issued=issued+1 WHERE id=1')
  return String(selected).padStart(sixDigits?6:7,'0')
}

// Algorithms supply opaque, versioned samples. Only the server decides ownership,
// minimum evidence, duplicate conflicts and whether a number may be issued.
export interface BiometricProvider {
  version:string
  availableSpecies():Promise<NoseSpecies[]>
  extract(species:NoseSpecies,image:string):Promise<NosePrint>
  /** One row per probe, one column per candidate. Normalize scores to [0,1]. */
  compare(probes:NosePrint[],candidates:NosePrint[]):Promise<number[][]>
}

export const enrollmentSize={dog:5,cat:3} as const
export const legacyVersion='opencv-orb-v1'
export type IdentityPet={id:string; name:string; identityNumber:string}
export type GalleryEntry={petId:string; samples:NosePrint[]}
export type ScanTarget={owner:string; species:NoseSpecies; petId?:string; mode:'enroll'|'upgrade'|'verify'|'identify'}

const petQuery=`SELECT p.id,p.name,p.species,i.identity_number AS identityNumber,
  COALESCE(c.feature_version,d.feature_version) AS version FROM pets p
  LEFT JOIN pet_identities i ON i.pet_id=p.id
  LEFT JOIN pet_cat_noseprints c ON c.pet_id=p.id
  LEFT JOIN pet_dog_noseprints d ON d.pet_id=p.id
  WHERE p.user_id=?`
type PetRow=RowDataPacket & {id:string; name:string; species:string; identityNumber:string|null; version:string|null}

export async function legacyPetIds(owner:string) {
  const pets=await rows<PetRow>(petQuery,[owner])
  return pets.filter(p=>p.version===legacyVersion).map(p=>p.id)
}

function checkPet(pet:PetRow|undefined,target:ScanTarget,version:string) {
  if (!pet) throw new HttpError(404,'宠物不存在')
  if (pet.species!==target.species) throw new HttpError(409,'宠物种类已变化，请重新打开档案')
  if (target.mode==='enroll') {
    if (pet.identityNumber) throw new HttpError(409,'已签发宠物身份证，请刷新档案')
  } else {
    if (!pet.identityNumber) throw new HttpError(409,'请先登记宠物身份')
    if (target.mode==='upgrade' ? pet.version!==legacyVersion : pet.version!==version) {
      throw new HttpError(409,'采集版本不匹配，请刷新档案并检查是否需要补录')
    }
  }
  return pet
}

export async function checkTarget(target:ScanTarget,version:string) {
  const pets=await rows<PetRow>(petQuery,[target.owner])
  if (target.mode==='identify') {
    if (!pets.some(p=>p.species===target.species && p.version===version)) throw new HttpError(409,'暂无可识别的档案，请先登记或补录')
  } else checkPet(pets.find(p=>p.id===target.petId),target,version)
}

export async function matchedPet(target:ScanTarget,petId:string,version:string):Promise<IdentityPet> {
  const [row]=await rows<PetRow>(petQuery+' AND p.id=?',[target.owner,petId])
  const pet=checkPet(row,target,version)
  return {id:pet.id,name:pet.name,identityNumber:pet.identityNumber!}
}

type SampleRow=Omit<NosePrint,'species'> & {petId:string}
const columns='n.pet_id AS petId,n.capture_digest AS digest,n.feature_version AS version,n.nose_template AS template'

// Enrollment checks all accounts. Verification reads one pet. Identification
// reads only this owner's upgraded pets. No other owner's profile is loaded.
export async function* gallery(target:ScanTarget,version:string) {
  const {species,mode,owner,petId}=target
  const personal=mode==='verify' || mode==='identify'
  let cursor=''
  const batchSize=24
  for (;;) {
    const where=personal?' AND p.user_id=? AND n.feature_version=?'+(mode==='verify'?' AND n.pet_id=?':''):''
    const values=personal?[cursor,owner,version,...(mode==='verify'?[petId!]:[])]:[cursor]
    const first=await rows<SampleRow>(`SELECT ${columns} FROM ${nosePrintTables[species]} n
      JOIN pets p ON p.id=n.pet_id WHERE n.pet_id>?${where} ORDER BY n.pet_id LIMIT ${batchSize}`,values)
    if (!first.length) return
    const other=await rows<SampleRow>(`SELECT ${columns} FROM pet_identity_samples n
      WHERE n.species=? AND n.pet_id IN (${first.map(()=>'?').join(',')}) ORDER BY n.sample_index`,
      [species,...first.map(row=>row.petId)])
    const entries=first.map(({petId,version:stored,digest,template})=>{
      const samples:NosePrint[]=[{species,version:stored,digest,template}]
      for (const extra of other) if (extra.petId===petId) {
        samples.push({species,digest:extra.digest,template:extra.template,version:extra.version})
      }
      if (samples.length!==(stored===legacyVersion?1:enrollmentSize[species]) ||
        samples.some(sample=>sample.version!==stored)) throw new HttpError(503,'身份样本不完整，暂时无法比对')
      return {petId,samples}
    })
    yield entries
    if (first.length<batchSize) return
    cursor=first[first.length-1].petId
  }
}

const revisionSql='SELECT revision FROM pet_identity_revisions WHERE species=?'
export async function galleryRevision(species:NoseSpecies) {
  const [row]=await rows<{revision:number}>(revisionSql,[species])
  return row.revision
}

export async function registerSamples(target:ScanTarget,samples:NosePrint[],revision:number):Promise<IdentityPet|null> {
  const {owner,petId,species,mode}=target
  if (!petId || (mode!=='enroll' && mode!=='upgrade') || samples.length!==enrollmentSize[species]) throw new HttpError(409,'尚未完成采集')
  const [first,...rest]=samples
  return transaction(async conn=>{
    await conn.execute('SELECT id FROM users WHERE id=? FOR UPDATE',[owner])
    const [[current]]=await conn.execute<RowDataPacket[]>(revisionSql+' FOR UPDATE',[species])
    if (current.revision!==revision) return null
    const [[row]]=await conn.execute<PetRow[]>(petQuery+' AND p.id=? FOR UPDATE',[owner,petId])
    const pet=checkPet(row,target,first.version)
    let number=pet.identityNumber
    if (mode==='enroll') {
      number=await takePetNumber(conn)
      await conn.execute('INSERT INTO pet_identities (pet_id,identity_number) VALUES (?,?)',[petId,number])
      await conn.execute(`INSERT INTO ${nosePrintTables[species]} (pet_id,capture_digest,feature_version,nose_template) VALUES (?,?,?,?)`,
        [petId,first.digest,first.version,first.template])
    } else {
      await conn.execute(`UPDATE ${nosePrintTables[species]} SET capture_digest=?,feature_version=?,nose_template=? WHERE pet_id=?`,
        [first.digest,first.version,first.template,petId])
    }
    for (const [index,sample] of rest.entries()) {
      await conn.execute(`INSERT INTO pet_identity_samples (pet_id,sample_index,species,capture_digest,feature_version,nose_template)
        VALUES (?,?,?,?,?,?)`,[petId,index+2,species,sample.digest,sample.version,sample.template])
    }
    await conn.execute('UPDATE pet_identity_revisions SET revision=revision+1 WHERE species=?',[species])
    return {id:pet.id,name:pet.name,identityNumber:number!}
  })
}
