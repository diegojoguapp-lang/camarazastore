export const walletLabels = {
  in:'Agregar dinero', out:'Quitar dinero', expense:'Registrar gasto', move:'Transferir',
  total:'Modificar total', adjust:'Ajustar saldo', create:'Nueva cuenta'
}

export function activeTotal(accounts) {
  return accounts.reduce((sum,a)=>a.is_active ? sum+Number(a.current_balance) : sum,0)
}

export function walletDraft(kind,accounts,id) {
  const active=accounts.filter(a=>a.is_active)
  const account=active.find(a=>a.id===id) || active[0]
  const balance=kind==='total'?activeTotal(active):kind==='adjust'?account?.current_balance:kind==='create'?0:null
  return {kind,account:account?.id||'',destination:active.find(a=>a!==account)?.id||'',
    amount:balance==null || balance<0?'':String(balance),reason:'',name:'',type:'bank',bank:''}
}

export function previewWallet(accounts,draft) {
  const {kind,reason,account,destination,name,type,bank}=draft
  const create=kind==='create', transfer=kind==='move'
  const active=accounts.filter(a=>a.is_active)
  const src=create ? null : active.find(a=>a.id===account)
  const dest=transfer ? active.find(a=>a.id===destination) : null
  const current=Number(src?.current_balance||0)
  const total=activeTotal(active)
  const amount=Number(draft.amount)
  const delta=kind==='adjust'?amount-current:kind==='total'?amount-total:
    ['out','expense','move'].includes(kind)?-amount:amount
  const next=current+delta
  const newTotal=transfer?total:total+delta
  const held=src?.legacyTurn?Math.max(current,0):Math.max(0,Number(src?.inDrawer||0))
  const available=Math.max(0,current-held)
  let error=''
  if (!create && !src) error='Elegí una cuenta activa.'
  else if (create && !name.trim()) error='Escribí el nombre de la cuenta.'
  else if (create && accounts.some(a=>a.name.trim().toLowerCase()===name.trim().toLowerCase())) error='Ya existe una cuenta con ese nombre. Revisá también las archivadas.'
  else if (transfer && (!dest || src===dest)) error='Elegí otra cuenta de destino.'
  else if (!/^\d+$/.test(draft.amount)) error='Ingresá un monto en guaraníes enteros, sin signos.'
  else if (amount>999999999999 || Math.abs(delta)>999999999999 || !Number.isSafeInteger(delta)) error='Revisá el monto en guaraníes.'
  else if (!delta && !create) error=kind==='total'||kind==='adjust'?'El saldo sigue igual.':'El monto debe ser mayor que cero.'
  else if (delta<0 && src?.legacyTurn) error='Cerrá el turno anterior antes de retirar dinero de esta cuenta.'
  else if (delta<0 && -delta>available) error='El monto supera el saldo disponible de '+src.name+'.'+(held?' El efectivo del turno está reservado.':'')+(kind==='total'?' Elegí otra cuenta o ajustá los saldos por separado.':'')
  const action={kind,amount,reason:reason.trim(),expectedTotal:total}
  if (create) Object.assign(action,{name:name.trim(),type,bank:bank.trim()})
  else Object.assign(action,{account,expectedBalance:current})
  if (transfer && dest) Object.assign(action,{destination,expectedDestination:Number(dest.current_balance)})
  return {current,src,dest,total,available,held,delta,next,newTotal,error,action:error?null:action}
}
