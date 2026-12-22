import { useEffect, useState } from 'react'
import { createReseller } from '../../lib/resellerApi'
import { supabase } from '../../lib/supabase'
import { AdminDataTable, Drawer } from '../../components/AdminUX'

const roles={admin:'Administrador',driver:'Repartidor',cashier:'Cajero',web_sales:'Ventas web',reseller:'Revendedor',wholesaler:'Mayorista'}
const blank={name:'',role:'reseller',email:'',password:'',account:'',active:true}

export function CommercialAccounts(){
  const [rows,setRows]=useState([]),[accounts,setAccounts]=useState([])
  const [form,setForm]=useState(blank),[action,setAction]=useState(''),[search,setSearch]=useState('')
  const [error,setError]=useState(''),[busy,setBusy]=useState(false),[message,setMessage]=useState('')
  const change=(key,value)=>setForm(prev=>({...prev,[key]:value}))
  async function load(){
    const [profiles,cash]=await Promise.all([
      supabase.from('profiles').select('id,full_name,email,phone,role,is_active,cash_account_id').order('full_name'),
      supabase.from('financial_accounts').select('id,name').eq('is_active',true).eq('is_cash_account',true)])
    if(profiles.error||cash.error) throw profiles.error||cash.error
    setRows(profiles.data);setAccounts(cash.data)
  }
  useEffect(()=>{load().catch(e=>setError(e.message))},[])
  function open(mode,row){
    setForm(row?{...blank,id:row.id,name:row.full_name,email:row.email,phone:row.phone,active:row.is_active,role:row.role,account:row.cash_account_id||''}:blank)
    setError('');setMessage('');setAction(mode)
  }
  async function save(e){
    e.preventDefault();setBusy(true);setError('')
    try{
      if(action==='create' && form.role==='reseller') {
        await createReseller({fullName:form.name,email:form.email,temporaryPassword:form.password,phone:form.phone,city:form.city})
      } else {
      const {error:failure}=await supabase.functions.invoke('commercial-accounts',{body:{...form,action}})
      if(failure){const body=await failure.context?.json?.().catch(()=>null);throw new Error(body?.error||'No se pudo guardar la cuenta.')}
      }
      setAction('');setForm(blank);setMessage('Cambio guardado.');await load()
    }catch(err){setError(err.message)}finally{setBusy(false)}
  }
  const [selectedUser,setSelectedUser]=useState(() => new URLSearchParams(window.location.search).get('usuario'))
  const filtered=rows.filter(r=>!selectedUser || r.id===selectedUser).filter(r=>[r.full_name,r.email,roles[r.role]].some(x=>x?.toLowerCase().includes(search.trim().toLowerCase())))
  return <section className="ax-panel"><div className="ax-panel-header"><h2>Cuentas del equipo y clientes comerciales</h2><button className="primary-button" onClick={()=>open('create')}>Crear cuenta</button></div>
    {selectedUser && <button type="button" onClick={()=>setSelectedUser(null)}>Ver todos los usuarios</button>}
    <label>Buscar por nombre, correo o perfil <input type="search" value={search} onChange={e=>setSearch(e.target.value)}/></label>
    {message&&<p role="status">{message}</p>}{error&&!action&&<p role="alert">{error}</p>}
    <AdminDataTable rows={filtered} columns={[{key:'full_name',label:'Nombre'},{key:'email',label:'Correo'},{key:'role',label:'Perfil',render:r=>roles[r.role]},{key:'active',label:'Estado',render:r=>r.is_active?'Activa':'Desactivada'},{key:'actions',label:'Acciones',render:r=><div className="row-actions"><button onClick={()=>open('edit',r)}>Editar</button><button onClick={()=>open('password',r)}>Restablecer clave</button></div>}]}/>
    <Drawer open={Boolean(action)} title={action==='create'?'Crear cuenta':action==='password'?'Restablecer contraseña':'Editar cuenta'} onClose={()=>{if(!busy){setAction('');setForm(blank)}}}>
    <form className="ax-drawer-form" onSubmit={save}>
    {action==='password'?<strong>{form.name} · {form.email}</strong>:<>
      <label>Nombre completo<input required value={form.name} onChange={e=>change('name',e.target.value)}/></label>
      <label>Correo<input type="email" required disabled={action==='edit'} value={form.email} onChange={e=>change('email',e.target.value)}/></label>
      <label>Perfil<select disabled={action==='edit'} value={form.role} onChange={e=>change('role',e.target.value)}>{Object.entries(roles).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
      {action==='create' && form.role==='web_sales' && <label>Equipo de ventas<input required maxLength={60} value={form.team ?? 'Ventas web'} onChange={e=>change('team',e.target.value)}/><small>Las cuentas del mismo equipo comparten los pedidos de retiro.</small></label>}
      {form.role==='driver' && <label>WhatsApp del repartidor<input type="tel" required value={form.phone || ''} onChange={e=>change('phone',e.target.value)}/></label>}
      <p>{({driver:'Únicamente sus rutas y entregas asignadas',cashier:'Caja, sus tickets y pedidos de revendedores en Ventas web',web_sales:'Pedidos de retiro de su equipo',admin:'Administración del negocio',reseller:'Catálogo, ventas y comisiones propias',wholesaler:'Catálogo mayorista para retiro'})[form.role]}</p>
      {action==='create' && form.role==='reseller' && <><label>Teléfono<input type="tel" value={form.phone || ''} onChange={e=>change('phone',e.target.value)}/></label><label>Ciudad<input value={form.city || ''} onChange={e=>change('city',e.target.value)}/></label></>}
      {form.role==='cashier'&&<label>Caja asignada<select required value={form.account} onChange={e=>change('account',e.target.value)}><option value="">Seleccionar caja</option>{accounts.map(a=><option key={a.id} value={a.id}>{a.name}</option>)}</select></label>}
      {action==='edit'&&<label>Estado<select value={String(form.active)} onChange={e=>change('active',e.target.value==='true')}><option value="true">Activa</option><option value="false">Desactivada</option></select></label>}</>}
    {action!=='edit'&&<label>Nueva contraseña<input required type="password" minLength="8" autoComplete="new-password" value={form.password} onChange={e=>change('password',e.target.value)}/></label>}
    {error&&<p role="alert">{error}</p>}<button disabled={busy} className="primary-button">Guardar</button></form></Drawer></section>
}
