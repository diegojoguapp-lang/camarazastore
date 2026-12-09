import { Link, useSearchParams } from 'react-router-dom'
import { ArrowUpRight } from 'lucide-react'
import { AdminPageHeader } from '../../components/AdminUX'
import './designReview.css'

const views = [
  { id: 'productos', name: 'Productos sin terminar', path: '/admin/productos/sin-terminar' },
  { id: 'caja', name: 'Caja', path: '/admin/caja' },
  { id: 'ventas', name: 'Ventas', path: '/admin/ventas' },
  { id: 'ventas-web', name: 'Ventas web', path: '/ventas-web' },
  { id: 'cuentas', name: 'Cuentas', path: '/admin/finanzas' },
  { id: 'movimientos', name: 'Movimientos', path: '/admin/finanzas?vista=movimientos' }
]
const previews = import.meta.glob('../../assets/maquetas/*.png', { eager: true, import: 'default' })

export function DesignReview() {
  const [params, setParams] = useSearchParams()
  const view = views.find(item => item.id === params.get('seccion')) ?? views[0]
  const preferred = window.matchMedia('(max-width: 700px)').matches ? 'celular' : 'escritorio'
  const requested = params.get('pantalla')
  const device = ['celular', 'escritorio'].includes(requested) ? requested : preferred
  const preview = previews['../../assets/maquetas/' + view.id + '-' + device + '.png']

  return <div className="admin-page ax-page cam-workspace design-review">
    <AdminPageHeader title="Maquetas" description="Vistas de escritorio y celular con datos de muestra."
      actions={<Link className="secondary-button" to={view.path}>Abrir sección <ArrowUpRight size={16}/></Link>}/>
    <div className="cam-tabs" role="group" aria-label="Sección de la maqueta">
      {views.map(item => <button key={item.id} type="button" aria-pressed={item.id === view.id}
        onClick={() => setParams({ seccion: item.id, pantalla: device })}>{item.name}</button>)}
    </div>
    <div className="review-controls">
      <label>Pantalla <select value={device} onChange={event => setParams({ seccion: view.id, pantalla: event.target.value })}>
        <option value="escritorio">Escritorio</option><option value="celular">Celular</option>
      </select></label>
      <a href={preview} target="_blank" rel="noreferrer">Ver a tamaño original <ArrowUpRight size={15}/></a>
    </div>
    <figure className="review-preview" data-device={device}>
      <img key={preview} src={preview} alt={'Maqueta de ' + view.name + ' en ' + device}
        width={device === 'celular' ? 390 : 1440} height={device === 'celular' ? 850 : 960}/>
    </figure>
  </div>
}
