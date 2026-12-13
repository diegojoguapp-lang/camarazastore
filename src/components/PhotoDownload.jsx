import { useState } from 'react'
import { Download, Share2 } from 'lucide-react'
import { slugify } from '../lib/utils'

async function original(url, name) {
  const response=await fetch(url,{credentials:'omit',referrerPolicy:'no-referrer'})
  if(!response.ok)throw new Error()
  const blob=await response.blob()
  const type=blob.type.split(';')[0]
  if(!blob.size||!/^image\/(jpeg|jpg|webp|png|avif|gif)$/.test(type))throw new Error()
  return new File([blob],name+'.'+type.slice(6).replace('jpeg','jpg'),{type})
}

function save(file) {
  const a=document.createElement('a')
  a.href=URL.createObjectURL(file)
  a.download=file.name
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(()=>URL.revokeObjectURL(a.href),60000)
}

export function PhotoDownload({gallery,photo,name}){
  const [busy,wait]=useState(false)
  const [status,say]=useState('')
  const [ready,prepare]=useState(null)
  if(!gallery.length)return <p>Este producto no tiene foto.</p>
  const label=(slugify(name)||'producto').slice(0,80)
  const load=i=>original(gallery[i],label+'-'+(i+1))
  async function handle(mode) {
    if(busy)return
    wait(true)
    say('')
    try {
      if(mode==='all') {
        const {zipSync}=await import('fflate')
        const files={}
        let size=0
        for(const i of gallery.keys()){
          const file=await load(i)
          size+=file.size
          if(size>60000000)throw new Error()
          files[file.name]=new Uint8Array(await file.arrayBuffer())
        }
        save(new File([zipSync(files,{level:0})],label+'.zip',{type:'application/zip'}))
      } else {
        const file=ready || await load(photo)
        prepare(file)
        if(mode==='share') {
          if(!navigator.canShare?.({files:[file]}))return say('Descargá la foto para compartirla desde tu celular.')
          if(navigator.userActivation && !navigator.userActivation.isActive)return say('Foto lista. Tocá Compartir otra vez.')
          await navigator.share({files:[file]})
          return
        }
        save(file)
      }
      say('Si la descarga no se inició, abrí el original y guardá la imagen.')
    }catch(err){if(err.name!=='AbortError')say(mode==='all'?'No se pudo preparar el ZIP. Descargá cada foto por separado.':'Abrí la foto original y guardala desde tu navegador.')}
    finally{wait(false)}
  }
  return <div className="rs-download">
    <button type="button" className="cz-button cz-download" disabled={busy} onClick={()=>handle('one')}><Download size={18}/> Descargar foto</button>
    <div>
      {gallery.length>1 && <button type="button" disabled={busy} onClick={()=>handle('all')}>Descargar todas (.zip)</button>}
      {navigator.share && <button type="button" disabled={busy} onClick={()=>handle('share')}><Share2 size={16}/> Compartir foto</button>}
    </div>
    {(busy||status) && <small role="status">{busy?'Preparando…':status+' '}{!busy && <a href={gallery[photo]} target="_blank" rel="noreferrer">Abrir original</a>}</small>}
  </div>
}
