import { useRef, useState } from 'react'
import { ExternalLink, ListChecks, Code2 } from 'lucide-react'
import { irAElemento } from '@/lib/revision/localizarEnPreview'
import { correrRevisionCompleta, resumirResultados } from '@/lib/revision/ejecutarRevision'
import { resumen } from '@/lib/revision-pedido/verificar'
import { AnalisisCorto } from '@/components/revision-pedido/AnalisisCorto'

const FILTROS = [['todos', 'Todos'], ['falta', 'Faltan'], ['manual', 'A mano'], ['aplicado', 'Aplicados']]
const ETIQUETA = { falta: 'Falta', manual: 'Revisar a mano', aplicado: 'Aplicado' }

function estadoTarjeta(p) {
  if (p.error) return { clase: 'falta', texto: 'No se pudo abrir' }
  const r = resumen(p.resultados)
  return { clase: r.falta ? 'falta' : r.manual ? 'manual' : 'aplicado', texto: r.texto }
}

function Estadisticas({ resultados }) {
  const { ok, manual, falta } = resumen(resultados)
  const total = resultados.length
  if (!total) return null
  return (
    <div className="rp-stats">
      <div className="rp-stats-num"><span>{ok}</span><span>/ {total}</span></div>
      <div className="rp-stats-barra">
        <span className="rp-stats-label">cambios aplicados</span>
        {/* SVG y no divs con width: así las proporciones no necesitan estilos inline. */}
        <svg className="rp-stats-track" viewBox={`0 0 ${total} 1`} preserveAspectRatio="none" aria-hidden="true">
          <rect className="aplicado" x="0" width={ok} height="1" />
          <rect className="manual" x={ok} width={manual} height="1" />
          <rect className="falta" x={ok + manual} width={falta} height="1" />
        </svg>
      </div>
      <div className="rp-stats-badges">
        <span className="rp-estado aplicado">{ok} {ok === 1 ? 'aplicado' : 'aplicados'}</span>
        <span className="rp-estado manual">{manual} a mano</span>
        <span className="rp-estado falta">{falta} {falta === 1 ? 'falta' : 'faltan'}</span>
      </div>
    </div>
  )
}

export function PasoResultado({ piezas }) {
  // Arranca parado en la primera pieza que tiene algo para corregir.
  const [indice, setIndice] = useState(() => Math.max(0, piezas.findIndex(p => p.resultados.some(r => r.estado === 'falta'))))
  const [filtro, setFiltro] = useState('todos')
  const [solapa, setSolapa] = useState('cambios')
  const [seleccion, setSeleccion] = useState(null)
  const [sinUbicacion, setSinUbicacion] = useState(false)
  const [analisis, setAnalisis] = useState({}) // por url de pieza
  const frameRef = useRef(null)

  const pieza = piezas[indice]
  const visibles = pieza.resultados.filter(r => filtro === 'todos' || r.estado === filtro)
  const delCodigo = analisis[pieza.url]
  const puntaje = delCodigo?.estado === 'ok' ? resumirResultados(delCodigo.resultados) : null

  function marcar(ref) {
    const doc = frameRef.current?.contentDocument
    return !!(ref && doc && irAElemento(doc, ref))
  }

  function ir(r) {
    setSeleccion(r.id)
    setSinUbicacion(!marcar(r.ref))
  }

  // El análisis de código corre recién cuando se abre su solapa (usa IA para
  // alts y ortografía) y queda guardado por pieza.
  async function analizar(p) {
    const guardar = valor => setAnalisis(a => ({ ...a, [p.url]: valor }))
    if (!p.html) return guardar({ estado: 'error' })
    guardar({ estado: 'cargando' })
    try {
      const { resultados } = await correrRevisionCompleta({
        modo: 'html',
        html: p.html,
        onProgreso: mensaje => { if (mensaje) guardar({ estado: 'cargando', mensaje }) },
      })
      guardar({ estado: 'ok', resultados })
    } catch {
      guardar({ estado: 'error' })
    }
  }

  function abrirSolapa(s) {
    setSolapa(s)
    if (s === 'codigo' && !analisis[pieza.url] && !pieza.error) analizar(pieza)
  }

  function cambiarPieza(i) {
    setIndice(i)
    setSeleccion(null)
    setSinUbicacion(false)
    const p = piezas[i]
    if (solapa === 'codigo' && !analisis[p.url] && !p.error) analizar(p)
  }

  return (
    <>
      <div className="rp-tarjetas">
        {piezas.map((p, i) => {
          const e = estadoTarjeta(p)
          return (
            <button key={p.url} type="button" className={`rp-tarjeta${i === indice ? ' activa' : ''}`} aria-pressed={i === indice} onClick={() => cambiarPieza(i)}>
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
          <div className="rp-columna-principal rp-columna-resultados">
            <div className="rp-solapas" role="tablist">
              <button type="button" role="tab" aria-selected={solapa === 'cambios'} className={`rp-solapa${solapa === 'cambios' ? ' activa' : ''}`} onClick={() => abrirSolapa('cambios')}>
                <ListChecks size={16} />Cambios del pedido
              </button>
              <button type="button" role="tab" aria-selected={solapa === 'codigo'} className={`rp-solapa${solapa === 'codigo' ? ' activa' : ''}`} onClick={() => abrirSolapa('codigo')}>
                <Code2 size={16} />Código de la pieza
                {puntaje && <span className={`rp-solapa-puntaje ${puntaje.severidad}`}>{puntaje.ok}/{puntaje.total}</span>}
              </button>
            </div>

            {solapa === 'cambios' ? (
              <>
                <Estadisticas resultados={pieza.resultados} />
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
              </>
            ) : (
              <AnalisisCorto analisis={delCodigo} onAnalizar={() => analizar(pieza)} onIr={marcar} />
            )}
          </div>

          <aside className="rp-preview">
            <div className="rp-preview-cabecera">
              <span>Vista de la pieza</span>
              <a href={pieza.url} target="_blank" rel="noopener noreferrer">{pieza.nombre}<ExternalLink size={13} /></a>
            </div>
            {/* Sin allow-scripts, igual que el resto de los previews de la app. */}
            <div className="rp-preview-body">
              {!pieza.html && <p className="rp-nota rp-preview-vacio">No se pudo traer la pieza de nuevo para mostrarla.</p>}
              <iframe
                key={pieza.url}
                ref={frameRef}
                className="rp-preview-frame"
                title={`Vista de ${pieza.nombre}`}
                sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox"
                srcDoc={pieza.html}
              />
            </div>
          </aside>
        </div>
      )}
    </>
  )
}
