const hex=bytes=>Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('')
async function digest(value) {
  return hex(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value))))
}

// The import reference is public to the salesperson, the random secret never leaves
// this browser except in the status RPC. Retries of the same handoff keep the ID.
export async function prepareRequest(items,customer) {
  const signature=await digest(JSON.stringify([items.map(p=>[p.id,p.quantity,p.retail_price]),customer]))
  let entry
  try {entry=JSON.parse(localStorage.getItem('camaraza.store.lastRequest'))}catch{/* optional */}
  const reuse=entry?.signature===signature && Date.now()-entry.time<30*60*1000 && /^[a-f0-9]{64}$/.test(entry.key)
  const key=reuse?entry.key:hex(crypto.getRandomValues(new Uint8Array(32)))
  const value=await digest(key)
  return {signature,key,time:Date.now(),reference:[value.slice(0,8),value.slice(8,12),value.slice(12,16),value.slice(16,20),value.slice(20,32)].join('-')}
}
export function rememberRequest(request){
  try {localStorage.setItem('camaraza.store.lastRequest',JSON.stringify(request))}catch{/* optional */}
}
