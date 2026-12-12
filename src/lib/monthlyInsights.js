export function allocateTreasury(items,available) {
  let remaining=Math.max(0,available)
  const rows=[...items].sort((a,b)=>(a.due_by ?? 32)-(b.due_by ?? 32) ||
    a.name.localeCompare(b.name,'es') || a.item_key.localeCompare(b.item_key))
  return new Map(rows.map(item=>{
    const covered=Math.min(item.pending,remaining)
    remaining-=covered
    return [item.item_key,{covered,missing:item.pending-covered}]
  }))
}

export function daysOfStock(row) {
  if (row.stock==null) return null
  if (row.stock<=0) return 0
  return row.units30>0 ? row.stock*30/row.units30 : null
}
