import { useRef, useState } from 'react'
import { ExternalLink } from 'lucide-react'
import { irAElemento } from '@/lib/revision/localizarEnPreview'
import { resumen } from '@/lib/revision-pedido/verificar'

const FILTROS = [['todos', 'Todos'], ['falta', 'Faltan'], ['manual', 'A mano'], ['aplicado', 'Aplicados']]
const ETIQUETA = { falta: 'Falta', manual: 'Revisar a mano', aplicado: 'Aplicado' }

function estadoTarjeta(p) {
  if (p.error) return { clase: 'falta', texto: 'No se pudo abrir' }
  const r = resumen(p.resultados)
  return { clase: r.falta ? 'falta' : r.manual ? 'manual' : 'aplicado', texto: r.texto }
}

export function PasoResultado({ piezas }) {
  // Arranca parado en la primera pieza que tiene algo para corregir.
  const [indice, setIndice] = useState(() => Math.max(0, piezas.findIndex(p => p.resultados.some(r => r.estado === 'falta'))))
  const [filtro, setFiltro] = useState('todos')
  const [seleccion, setSeleccion] = useState(null)
  const [sinUbicacion, setSinUbicacion] = useState(false)
  const frameRef = useRef(null)

  const pieza = piezas[indice]
  const visibles = pieza.resultados.filter(r => filtro === 'todos' || r.estado === filtro)

  function ir(r) {
    setSeleccion(r.id)
    const doc = frameRef.current?.contentDocument
    setSinUbicacion(!(r.ref && doc && irAElemento(doc, r.ref)))
  }

  function cambiarPieza(i) {
    setIndice(i)
    setSeleccion(null)
    setSinUbicacion(false)
  }

  return (
    <>
      <div className="rp-tarjetas">
        {piezas.map((p, i) => {
          const e = estadoTarjeta(p)
          return (
            <button key={p.url} type="button" className={`rp-tarjeta${i === indice ? ' activa' : ''}`} onClick={() => cambiarPieza(i)}>
              <span className="rp-tarjeta-nombre">{p.nombre}</span>
              <span className={`rp-tarjeta-estado ${e.clase}`}>{e.texto}</span>
            </button>
          )
        })}
      </div>

      {pieza.error ? (
        <p className="rp-error" role="alert">{pieza.nombre}: {pieza.error}</p>
      ) : (
        <div className="rp-columnas">
          <div className="rp-columna-principal">
            <div className="rp-filtros">
              {FILTROS.map(([k, label]) => (
                <button key={k} type="button" className={`rp-filtro${filtro === k ? ' activo' : ''}`} onClick={() => setFiltro(k)}>{label}</button>
              ))}
            </div>
            {pieza.avisoIa && <p className="rp-error" role="alert">{pieza.avisoIa} Lo que dependía de la IA quedó sin verificar.</p>}
            {visibles.map(r => (
              <button key={r.id} type="button" className={`rp-resultado${r.id === seleccion ? ' seleccionado' : ''}`} onClick={() => ir(r)}>
                <span className="rp-resultado-cabecera">
                  <span className={`rp-estado ${r.estado}`}>{ETIQUETA[r.estado]}</span>
                  <span className="rp-resultado-tipo">{r.cambio?.tipo}{r.cambio?.fuente ? ` · ${r.cambio.fuente}` : ''}</span>
                </span>
                <span className="rp-resultado-texto">{r.cambio?.texto}</span>
                <span className="rp-resultado-detalle">{r.detalle}</span>
                {r.id === seleccion && sinUbicacion && <span className="rp-resultado-detalle">No hay un lugar puntual para marcar en la pieza.</span>}
              </button>
            ))}
            {!visibles.length && <p className="rp-nota">No hay cambios en este estado para esta pieza.</p>}
          </div>

          <aside className="rp-preview">
            <div className="rp-preview-cabecera">
              <span>Vista de la pieza</span>
              <a href={pieza.url} target="_blank" rel="noopener noreferrer">{pieza.nombre}<ExternalLink size={13} /></a>
            </div>
            {/* Sin allow-scripts, igual que el resto de los previews de la app. */}
            <iframe
              key={pieza.url}
              ref={frameRef}
              className="rp-preview-frame"
              title={`Vista de ${pieza.nombre}`}
              sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox"
              srcDoc={pieza.html}
            />
          </aside>
        </div>
      )}
    </>
  )
}
