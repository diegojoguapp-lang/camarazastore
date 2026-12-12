import { createContext, useContext, useState, useCallback, useEffect } from 'react'
import { Heart } from 'lucide-react'

export const ShopContext = createContext(null)
export function useCollection(name,limit) {
  const key = 'camaraza.store.'+name
  const [ids, set] = useState(()=>{
    try {
      const value=JSON.parse(localStorage.getItem(key))
      return Array.isArray(value)?value.filter(v=>typeof v==='string').slice(0,limit):[]
    } catch {return []}
  })
  const update=useCallback((id,toggle=false)=>{
    set(current=>{
      if(!toggle && current[0]===id)return current
      const rest=current.filter(i=>i!==id)
      return toggle && current.includes(id)?rest:[id,...rest].slice(0,limit)
    })
  },[limit])
  useEffect(()=>{
    try{localStorage.setItem(key,JSON.stringify(ids))}catch{/* Private browsing */}
  },[ids,key])
  return [ids,update]
}
export function Star({product}) {
  const shop = useContext(ShopContext)
  if (!shop) return null
  const saved=shop.favorites.includes(product.id)
  return <button type="button" aria-pressed={saved} aria-label={(saved?'Quitar de favoritos ':'Guardar ')+product.name}
    className="sf-star" onClick={()=>shop.favorite(product.id,true)}><Heart size={19} fill={saved?'currentColor':'none'}/></button>
}
