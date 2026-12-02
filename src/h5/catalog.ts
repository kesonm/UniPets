import type { Listing } from './business'
import { h5Areas } from '../../shared/h5-areas.mjs'

export const productCategoryList = [
  { id: 'food', label: '主粮零食' },
  { id: 'care', label: '清洁洗护' },
  { id: 'health', label: '营养保健' },
  { id: 'toys', label: '玩具互动' },
  { id: 'daily', label: '日用出行' },
  { id: 'culture', label: '文创纪念' },
] as const

export const categories = [
  { id: 'all', label: '全部' },
  ...productCategoryList,
] as const
export type CatalogCategory = (typeof categories)[number]['id']
export type ProductPrimaryCategory = (typeof productCategoryList)[number]['id']

export function productCategoryLabel(id?: string | null): string {
  if (!id) return '商品'
  const normalized = normalizeProductCategory(id)
  return productCategoryList.find(item => item.id === normalized)?.label ?? '商品'
}

export function normalizeProductCategory(raw?: string | null, module?: string): ProductPrimaryCategory {
  if (module === 'immortality') return 'culture'
  if (module === 'medical') return 'health'
  if (raw === 'custom' || raw === 'memorial') return 'culture'
  if (raw === 'package') return 'daily'
  const matched = productCategoryList.find(group => group.id === raw)?.id
  return matched ?? 'culture'
}

export interface Product {
  id: string
  name: string
  merchant: string
  storeId?: Listing['storeId']
  area: string
  district?: Listing['district']
  cityCode?: Listing['cityCode']
  coordinates?: Listing['coordinates']
  category: ProductPrimaryCategory
  illustration: number
  description: string
  variants: { name: string; cents: number }[]
  example: boolean
  platform?: boolean
  stock?: number
  hasCover?: boolean|number
  salesCount?: number
  purchaseUrl?: string
  merchantUrl?: string
}

const exampleProducts: Product[] = [
  { id:'cat-food',name:'全价成猫鸡肉粮',merchant:'云宠街角宠物店',area:'shenzhen-nanshan',category:'food',illustration:0,
    description:'鸡肉口味的日常主粮，提供试吃装和常规装。',variants:[{name:'500 g',cents:2990},{name:'1.5 kg',cents:6990}],example:true },
  { id:'pet-care',name:'宠物日常护理营养粉',merchant:'毛孩子护理站',area:'shenzhen-nanshan',category:'health',illustration:1,
    description:'宠物营养保健类目展示，可按规格查看商家信息。',variants:[{name:'60 g',cents:3990}],example:true },
  { id:'feather',name:'羽毛逗猫棒',merchant:'云宠街角宠物店',area:'shenzhen-nanshan',category:'toys',illustration:2,
    description:'轻量手柄搭配彩色羽毛，用于陪猫咪玩耍。',variants:[{name:'单支',cents:1290},{name:'两支装',cents:1990}],example:true },
  { id:'dog-treat',name:'冻干鸡胸肉小零食',merchant:'尾巴食堂',area:'shanghai-xuhui',category:'food',illustration:3,
    description:'独立封口的宠物零食，可查看不同包装规格。',variants:[{name:'50 g',cents:2590},{name:'100 g',cents:4590}],example:true },
  { id:'care-kit',name:'梳毛与清洁护理套装',merchant:'毛孩子护理站',area:'shenzhen-nanshan',category:'care',illustration:4,
    description:'日常梳毛清洁用品套装。',variants:[{name:'基础套装',cents:3590}],example:true },
  { id:'felt-ball',name:'彩色羊毛毡追逐球',merchant:'爪子玩具铺',area:'guangzhou-tianhe',category:'toys',illustration:5,
    description:'轻盈的彩色玩具球，适合一起玩抛球游戏。',variants:[{name:'三只装',cents:1690}],example:true },
]
export const products = exampleProducts.map(product => {
  const place = h5Areas.find(area => area.id === product.area)
  if (!place) return product
  const {cityCode,latitude,longitude} = place
  return {...product,cityCode,coordinates:{latitude,longitude}}
})

export function productFromListing(item: Listing): Product|undefined {
  if (item.kind!=='product' || item.priceCents===null || item.stock===null) return
  const category = normalizeProductCategory(item.category, item.module)
  return {id:item.id,name:item.title,merchant:item.provider || '云上空间',area:item.area ?? '',
    storeId:item.storeId,district:item.district,cityCode:item.cityCode,coordinates:item.coordinates,
    category,illustration:0,description:item.description,
    variants:[{name:'标准规格',cents:item.priceCents}],example:false,platform:true,stock:item.stock,hasCover:item.hasCover,salesCount:item.salesCount}
}
export const productFor = (id: string, published: readonly Product[] = []) => published.find(item=>item.id===id) ?? products.find(item=>item.id===id)
export const amount = (cents: number) => (cents/100).toFixed(2).replace(/\.00$/,'')
