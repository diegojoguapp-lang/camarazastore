import { ArrowDown, ArrowUp, ArrowUpDown, Search, X } from 'lucide-react'
import { useState } from 'react'
import { Drawer } from '../../components/AdminUX'

export function MerchTools({tabs,active,change,query,search,hint,supplier,selectSupplier,suppliers,count,children,reset}){
  return <>
    <div className="mc-tabs">{tabs.map(([id,title,total])=><button key={id} type="button" aria-pressed={id===active} onClick={()=>change(id)}>{title}{total!=null&&<span>{total}</span>}</button>)}</div>
    <div className="mc-filters">
      <label className="mc-search"><Search size={17}/><input aria-label={hint} value={query} placeholder={hint} onChange={e=>search(e.target.value)}/>
        {query&&<button type="button" aria-label="Borrar búsqueda" onClick={()=>search('')}><X size={17}/></button>}</label>
      <select className="mc-select-tabs" aria-label="Vista" value={active} onChange={e=>change(e.target.value)}>{tabs.map(([k,t,n])=><option key={k} value={k}>{t}{n!=null?' ('+n+')':''}</option>)}</select>
      <select aria-label="Proveedor" value={supplier} onChange={e=>selectSupplier(e.target.value)}>
        <option value="all">Proveedores</option>
        {suppliers.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}
      </select>
      {children}
      {(query||supplier!=='all'||active!=='all')&&<button className="mc-clear" onClick={reset}>Limpiar</button>}
      <small>{count}</small>
    </div>
  </>
}

export function MerchTable({columns,rows,loading,empty}){
  const [sort,order]=useState(null)
  if(loading||!rows.length)return <div className="mc-empty" role="status">{loading?'Cargando…':empty}</div>
  const sorted=columns.find(c=>c.key===sort?.key)
  const list=sorted?[...rows].sort((a,b)=>{
    const first=sorted.value(a),second=sorted.value(b)
    return sort.dir*(typeof first==='string'?first.localeCompare(second,'es',{numeric:true}):Number(first)-Number(second))
  }):rows
  return <table className="mc-list">
    <thead><tr>{columns.map(c=><th key={c.key} className={c.cls} aria-sort={c===sorted?sort.dir===1?'ascending':'descending':undefined}>
      {c.value?<button onClick={()=>order(c!==sorted?{key:c.key,dir:1}:sort.dir===1?{key:c.key,dir:-1}:null)}>{c.label}{c!==sorted?<ArrowUpDown size={12}/>:sort.dir===1?<ArrowUp size={13}/>:<ArrowDown size={13}/>}</button>:c.label}
    </th>)}</tr></thead>
    <tbody>{list.map(r=><tr key={r.id}>{columns.map(c=><td key={c.key} data-label={c.label} className={c.cls}>{c.render?c.render(r):c.value(r)}</td>)}</tr>)}</tbody>
  </table>
}

export function MerchDrawer({title,onClose,children}){
  return <Drawer open={!!title} title={title} onClose={onClose}><div className="mc-panel">{children}</div></Drawer>
}
