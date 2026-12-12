export const words=s=>String(s??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim()
export const aliases=p=>[p.name,p.brand,p.model,p.category_name,p.parent_category_name,p.admin_details?.sku,p.barcode,p.supplier?.name,
 /auto |auto$|camioneta|camión|excavadora/i.test(p.name)?'autos coche vehiculo camion control remoto ruedas':'',
 /auricular/i.test(p.name)?'audifonos cascos bluetooth':'',
 /smartwatch/i.test(p.name)?'reloj pulsera':'',/parlante/i.test(p.name)?'altavoz speaker':'',
 /dron/i.test(p.name)?'drone dron vuelo':''].join(' ')
function near(a,b){
 if(a.length<4||Math.abs(a.length-b.length)>1||/\d/.test(a+b))return false
 let x=0,y=0,diff=0
 while(x<a.length&&y<b.length){
  if(a[x]===b[y]){x++;y++;continue}
  if(diff++)return false
  if(a.length>b.length)x++
  else if(b.length>a.length)y++
  else{if(a[x+1]===b[y]&&a[x]===b[y+1]){x++;y++}x++;y++}
 }
 return diff+(a.length-x)+(b.length-y)<=1
}
export function rank(query,str){
 const q=words(query),s=words(str)
 if(!q)return 1
 if(s===q)return 12
 if(s.startsWith(q))return 10
 if(s.includes(q))return 8
 if(s.replaceAll(' ','').includes(q.replaceAll(' ','')))return 7
 const terms=s.split(' ')
 let score=6
 for(const t of q.split(' ')){
   if(s.includes(t))continue
   if(!terms.some(part=>near(t,part)))return 0
   score=2
 }
 return score
}
export function findProducts(rows, query, sort = 'relevant') {
  if (!query.trim()) return rows
  const scored = rows.map(item => ({item, score:rank(query,aliases(item))})).filter(row => row.score)
  if(sort === 'relevant') scored.sort((a,b) => b.score-a.score)
  return scored.map(row=>row.item)
}

export function giftMatch(p, group) {
  const term = words(aliases(p))
  if (group==='peques') return /juguet|infantil|ninos?|muneca|bloque|puzzle|auto a control|peluche|camion|control remoto|rompecabezas|constructor/.test(term)
  if (group==='ella') return /belleza|hogar|masaj|cocina|reloj|auricular|audio|parlante|cafetera|cabello|luz|smartwatch|mouse|linterna/.test(term)
  if (group==='el') return /herramient|gaming|gamer|auto|dron|reloj|auricular|audio|parlante|masaj|smartwatch|linterna|cocina/.test(term)
  return true
}
