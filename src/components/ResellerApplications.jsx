import { useContext, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  ArrowLeft, ArrowRight, CalendarDays, Check, CheckCircle2, ChevronLeft, ChevronRight,
  Copy, Inbox, Mail, MessageCircle, RefreshCw, Search, UserCheck, X
} from 'lucide-react'
import { supabase } from '../lib/supabase'
import { UpdateApplicationNotice } from './ApplicationNotice'
import { applicantPhone, sendResellerApplication } from '../lib/resellerApplications'
import { allPages, matchesWords } from '../lib/recordSearch'
import { formatDatePy } from '../lib/dateUtils'
import '../styles/resellerApplications.css'

const pageSize = 7
const summaryFields = 'id,full_name,city,whatsapp,email,submitted_at,approved_at'
const dated = value => formatDatePy(value, {day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'})

function phone(number) {
  return '+' + number.replace(/^(595)(9\d{2})(\d{3})(\d{3})$/, '$1 $2 $3 $4')
}

function WhatsApp({person, approved=false}) {
  const message = approved
    ? 'Hola, ' + person.full_name + '. Tu cuenta de Camaraza Reventa ya está aprobada. Ingresá con tu correo y la contraseña que elegiste en https://camarazareventa.com/login'
    : 'Hola, ' + person.full_name + '. Te escribimos de Camaraza Store por tu solicitud de reventa. ¿Podés confirmarnos el correo con el que te registraste?'
  return <a className={'ra-button ' + (approved ? 'ra-primary' : '')}
    href={'https://wa.me/' + person.whatsapp + '?text=' + encodeURIComponent(message)}
    target="_blank" rel="noopener noreferrer">
    <MessageCircle size={17}/>{approved?'Avisar por WhatsApp':'Consultar por WhatsApp'}
  </a>
}

function Avatar({name}) {
  return <span className="ra-avatar" aria-hidden="true">{name.trim().split(/\s+/).slice(0,2).map(word=>word[0]).join('').toUpperCase()}</span>
}

function Contact({label, value, display, children}) {
  const [copied, setCopied] = useState('')
  useEffect(()=>{
    if (!copied) return
    const timer=setTimeout(()=>setCopied(''),2400)
    return ()=>clearTimeout(timer)
  },[copied])
  async function copy() {
    try { await navigator.clipboard.writeText(value); setCopied('Copiado') }
    catch {setCopied('Seleccioná el dato para copiarlo')}
  }
  return <div className="ra-contact">
    <div>
      <dt>{children}{label}</dt>
      <dd>{display || value}</dd>
      {copied && <small role="status">{copied}</small>}
    </div>
    <button className="ra-icon" onClick={copy} aria-label={'Copiar '+label}>
      {copied==='Copiado'?<Check size={16}/>:<Copy size={16}/>}
    </button>
  </div>
}

function ConfirmApproval({person, cancel, done}) {
  const dialog = useRef(null)
  const working = useRef(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(()=>{
    const node = dialog.current
    node.showModal()
    return ()=>node.close()
  },[])
  async function approve() {
    if (working.current) return
    working.current=true
    setBusy(true)
    setError('')
    try {
      await sendResellerApplication({action:'approve',id:person.id})
      done(person)
    } catch (err) {
      setError(err.message)
      working.current=false
      setBusy(false)
    }
  }
  return <dialog ref={dialog} className="ra-confirm" aria-labelledby="ra-question"
    onCancel={e=>{e.preventDefault(); if (!working.current) cancel()}}>
    <h2 id="ra-question">¿Aprobar la cuenta de {person.full_name}?</h2>
    <p>Confirmá que el correo y el WhatsApp son correctos. Al aprobar, la persona podrá entrar al catálogo de reventa.</p>
    <div className="ra-confirm-data"><strong>{person.email}</strong><span>{phone(person.whatsapp)}</span></div>
    {error && <p role="alert">{error}</p>}
    <div className="ra-actions">
      <button disabled={busy} className="ra-button" onClick={cancel}>Cancelar</button>
      <button disabled={busy} className="ra-button ra-primary" onClick={approve}>
        <UserCheck size={18}/>{busy?'Aprobando…':'Confirmar aprobación'}
      </button>
    </div>
  </dialog>
}

function ApplicationDetail({summary, back, done, refresh}) {
  const [person, setPerson] = useState(null)
  const [failed, setFailed] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const {id}=summary
  useEffect(()=>{
    let live=true
    async function load(){
      try {
        const {data,error}=await supabase.from('reseller_applications')
          .select(summaryFields+',age,experienced,source,motivation,sales_channel')
          .eq('id',id).maybeSingle()
        if(error || !data) throw Error()
        if(live) setPerson(data)
      } catch { if(live) setFailed(true) }
    }
    load()
    return ()=>{live=false}
  },[id])
  if(failed) return <div className="ra-empty" role="alert">No se pudo abrir la solicitud.
    <button className="ra-button" onClick={refresh}>Actualizar lista</button></div>
  if(!person) return <p className="ra-empty" role="status">Abriendo solicitud…</p>
  const approved=Boolean(person.approved_at)
  return <article aria-label={'Solicitud de '+person.full_name}>
    <button onClick={back} className="ra-back"><ChevronLeft size={17}/>Volver a la lista</button>
    <div className="ra-identity">
      <Avatar name={person.full_name}/>
      <div><h2>{person.full_name}</h2><p>{person.city} · {person.age} años</p></div>
      <span className={'ra-status'+(approved?' complete':'')}>{approved?'Aprobada':'Pendiente'}</span>
    </div>
    <div className="ra-dates">
      <span><CalendarDays size={15}/>Recibida el {dated(person.submitted_at)}</span>
      {approved && <span><CheckCircle2 size={15}/>Aprobada el {dated(person.approved_at)}</span>}
    </div>
    <dl className="ra-contacts">
      <Contact label="Correo" value={person.email}><Mail size={15}/></Contact>
      <Contact label="WhatsApp" value={'+'+person.whatsapp} display={phone(person.whatsapp)}><MessageCircle size={15}/></Contact>
    </dl>
    <div className="ra-answers">
      <h3>Perfil de venta</h3>
      <dl>
        <div><dt>¿Ya vendió por comisión?</dt><dd>{person.experienced?'Sí':'No'}</dd></div>
        <div><dt>¿Cómo nos conoció?</dt><dd>{person.source}</dd></div>
        <div><dt>¿Dónde piensa vender?</dt><dd>{person.sales_channel || 'Sin especificar'}</dd></div>
        <div><dt>¿Por qué quiere revender?</dt><dd>{person.motivation}</dd></div>
      </dl>
    </div>
    <footer>
      {!approved && <p>Verificá el correo y el WhatsApp antes de aprobar.</p>}
      <div className="ra-actions">
        <WhatsApp person={person} approved={approved}/>
        {!approved && <button className="ra-button ra-primary" onClick={()=>setConfirm(true)}>
          <UserCheck size={18}/>Aprobar cuenta
        </button>}
      </div>
    </footer>
    {confirm && <ConfirmApproval person={person} cancel={()=>setConfirm(false)} done={done}/>}
  </article>
}

function ApprovalSuccess({person, next, remaining}) {
  return <div className="ra-success">
    <CheckCircle2 size={40} strokeWidth={1.6}/>
    <h2 role="status">Cuenta aprobada</h2>
    <strong>{person.full_name}</strong><span>{phone(person.whatsapp)}</span>
    <p>Ya puede ingresar con su correo y contraseña.</p>
    <WhatsApp person={person} approved/>
    <button className="ra-next" onClick={next}>{remaining?'Revisar siguiente':'Volver a la lista'}<ArrowRight size={16}/></button>
  </div>
}

export function ResellerApplications() {
  const updateNotice=useContext(UpdateApplicationNotice)
  const [approved, setApproved]=useState(false)
  const [page, setPage]=useState(0)
  const [revision, setRevision]=useState(0)
  const [directory, setDirectory]=useState(null)
  const [failed, setFailed]=useState(false)
  const [query, setQuery]=useState('')
  const [selection, select]=useState(null)
  const [success, setSuccess]=useState(null)
  const list=useRef(null)
  const panel=useRef(null)

  useEffect(()=>{
    let live=true
    async function load(){
      try {
        const table=supabase.from('reseller_applications').select(summaryFields)
        const other=supabase.from('reseller_applications').select('id',{head:true,count:'exact'})
        const current=approved?table.not('approved_at','is',null):table.is('approved_at',null)
        const [rows, count]=await Promise.all([
          allPages(current.order(approved?'approved_at':'submitted_at',{ascending:!approved}).order('id')),
          approved?other.is('approved_at',null):other.not('approved_at','is',null)
        ])
        if (count.error) throw count.error
        if (live) {
          const counts=approved?[count.count,rows.length]:[rows.length,count.count]
          setDirectory({rows,counts})
          updateNotice(counts[0])
        }
      } catch { if(live) setFailed(true) }
    }
    load()
    return ()=>{live=false}
  },[approved,revision,updateNotice])

  const searchText=applicantPhone(query) || query.trim().replace(/^\+/,'')
  const rows=(directory?.rows || []).filter(r=>matchesWords([r.full_name,r.city,r.email,r.whatsapp].join(' '),searchText))
  const start=page*pageSize
  const visible=rows.slice(start,start+pageSize)
  const active=visible.find(r=>r.id===selection) || visible[0]
  function reset(next=0) {
    setPage(next)
    select(null)
    setSuccess(null)
  }
  function reload(tab=approved){
    reset()
    setFailed(false)
    setDirectory(null)
    if(tab!==approved) setQuery('')
    setApproved(tab)
    setRevision(v=>v+1)
  }
  function focusPanel(){
    requestAnimationFrame(()=>{
      const el=panel.current
      if (!el) return
      el.focus({preventScroll:true})
      if (el.getBoundingClientRect().top<70) el.scrollIntoView({block:'start'})
    })
  }
  function show(id){
    select(id)
    setSuccess(null)
    focusPanel()
  }
  function back(){
    select(null)
    setSuccess(null)
    requestAnimationFrame(()=>list.current?.querySelector('[aria-pressed=true]')?.focus())
  }
  function done(person){
    const index=directory.rows.findIndex(r=>r.id===person.id)
    updateNotice(directory.counts[0]-1)
    updateNotice()
    setSuccess({person,index})
    setDirectory(d=>({rows:d.rows.filter(r=>r.id!==person.id),counts:[d.counts[0]-1,d.counts[1]+1]}))
    if(visible.length===1 && page>0)setPage(page-1)
    select(null)
    focusPanel()
  }
  function next(){
    if(!directory.rows.length) {setQuery('');back();return}
    const i=success.index % directory.rows.length
    setQuery('')
    setPage(Math.floor(i/pageSize))
    show(directory.rows[i].id)
  }
  return <section className="reseller-applications" aria-label="Solicitudes de ingreso">
    <header className="ra-heading">
      <div>
        <Link to="/admin/revendedores"><ArrowLeft size={15}/>Revendedores</Link>
        <h1>Solicitudes de reventa</h1>
      </div>
      <Link to="/admin/seguridad">Administrar accesos</Link>
    </header>
    <div className="ra-toolbar">
      <div className="ra-tabs" role="group" aria-label="Estado de las solicitudes">
        {['Pendientes','Aprobadas'].map((label,i)=><button key={label} aria-pressed={approved===Boolean(i)}
          onClick={()=>{if(approved!==Boolean(i))reload(Boolean(i))}}>
          {label}{directory && <span>{directory.counts[i]}</span>}
        </button>)}
      </div>
      <button className="ra-refresh" onClick={()=>reload()} aria-label="Actualizar solicitudes"><RefreshCw size={16}/><span>Actualizar</span></button>
    </div>
    {failed ? <div role="alert" className="ra-empty">No se pudieron cargar las solicitudes.
      <button className="ra-button" onClick={()=>reload()}>Reintentar</button></div> :
      !directory ? <p className="ra-empty" role="status">Cargando solicitudes…</p> :
      <div className={'ra-work'+(success||selection?' reviewing':'')+(active||success?'':' empty')}>
        <div className="ra-candidates" ref={list}>
          <label className="ra-search"><Search size={17}/>
            <input type="search" placeholder="Nombre, ciudad, correo o celular" aria-label="Buscar nombre, ciudad, correo o celular"
              value={query} onChange={e=>{setQuery(e.target.value);reset()}}/>
            {query && <button aria-label="Borrar búsqueda" onClick={()=>{setQuery('');reset()}}><X size={16}/></button>}
          </label>
          {visible.length ? <>
            <div className="ra-sort">{approved?'Aprobaciones más recientes':'Más antiguas primero'}</div>
            {visible.map(r=><button key={r.id} className="ra-candidate" onClick={()=>show(r.id)}
              aria-pressed={!success && r.id===active.id}>
              <Avatar name={r.full_name}/>
              <span><strong>{r.full_name}</strong><small>{r.city} · {formatDatePy(r.approved_at || r.submitted_at,{day:'numeric',month:'short'})}</small></span>
              <ChevronRight size={17}/>
            </button>)}
            {rows.length>pageSize && <div className="ra-pages">
              <span>{start+1}–{start+visible.length} de {rows.length}</span>
              <button className="ra-icon" aria-label="Página anterior" disabled={page===0} onClick={()=>reset(page-1)}><ChevronLeft size={18}/></button>
              <button className="ra-icon" aria-label="Página siguiente" disabled={start+pageSize>=rows.length} onClick={()=>reset(page+1)}><ChevronRight size={18}/></button>
            </div>}
          </>:<div className="ra-empty" role="status"><Inbox size={30}/>{query?'No hay coincidencias.':'No hay solicitudes '+(approved?'aprobadas':'pendientes')+'.'}</div>}
        </div>
        {(success || active) && <div ref={panel} tabIndex={-1} className="ra-panel">
          {success?<ApprovalSuccess person={success.person} remaining={directory.rows.length} next={next}/>:
            <ApplicationDetail key={active.id} summary={active} back={back} done={done} refresh={()=>reload()}/>}
        </div>}
      </div>}
  </section>
}
