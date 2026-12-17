import { useState } from 'react'
import { X, Mail, Pencil, AlertTriangle, Plus, Sparkles } from 'lucide-react'
import { aplicaA, comoSeVerifica } from '@/lib/revision-pedido/verificar'

function alcance(c, piezas) {
  if (!c.piezas?.length || c.piezas.length === piezas.length) return piezas.length === 1 ? piezas[0].nombre : `Las ${piezas.length} piezas`
  if (c.piezas.length === 1) return piezas[c.piezas[0]]?.nombre
  return `${c.piezas.length} piezas`
}

function Cambio({ c, piezas, ocupado, onGuardar, onQuitar }) {
  const [editando, setEditando] = useState(false)
  const [texto, setTexto] = useState(c.texto)

  function guardar() {
    const t = texto.trim()
    if (!t) return
    if (t !== c.texto) onGuardar(t)
    setEditando(false)
  }

  return (
    <article className="rp-cambio">
      <div className="rp-cambio-cabecera">
        <span className="rp-chip">{c.tipo}</span>
        <span className="rp-chip azul" title={c.piezas?.map(i => piezas[i]?.nombre).join('\n')}>{alcance(c, piezas)}</span>
        <span className="rp-cambio-como">{comoSeVerifica(c)}</span>
        <button type="button" className="rp-icono-btn" aria-label="Editar" disabled={!!ocupado} onClick={() => { setTexto(c.texto); setEditando(v => !v) }}>
          <Pencil size={16} />
        </button>
        <button type="button" className="rp-icono-btn" aria-label="Quitar de la lista" disabled={!!ocupado} onClick={onQuitar}>
          <X size={17} />
        </button>
      </div>
      {editando ? (
        <div className="rp-cambio-edicion">
          <textarea value={texto} rows={3} onChange={e => setTexto(e.target.value)} aria-label="Texto del cambio" />
          <div className="rp-acciones">
            <button type="button" className="rp-btn-sec" onClick={() => setEditando(false)}>Cancelar</button>
            <button type="button" className="rp-btn-sec" disabled={!texto.trim()} onClick={guardar}>Guardar</button>
          </div>
        </div>
      ) : (
        <p className="rp-cambio-texto">{c.texto}</p>
      )}
      {!!(c.contiene?.length || c.no_contiene?.length || c.links?.length) && !editando && (
        <details className="rp-cambio-chequeos">
          <summary>Qué voy a buscar</summary>
          <ul>
            {c.contiene?.map(f => <li key={`c${f}`}><strong>Que diga:</strong> {f}</li>)}
            {c.no_contiene?.map(f => <li key={`n${f}`}><strong>Que no diga:</strong> {f}</li>)}
            {c.links?.map(f => <li key={`l${f}`}><strong>Que linkee a:</strong> {f}</li>)}
          </ul>
        </details>
      )}
      <span className="rp-cambio-fuente"><Mail size={14} />{c.fuente}</span>
    </article>
  )
}

export function PasoPedido({ piezas, cambios, avisos, resumen, costo, ocupado, onCambios, nuevoId, onVerificar, onCancelar }) {
  const [filtro, setFiltro] = useState(-1)
  const [agregando, setAgregando] = useState(false)
  const [nuevoTexto, setNuevoTexto] = useState('')
  const [destino, setDestino] = useState(-1)

  const visibles = cambios.filter(c => filtro < 0 || aplicaA(c, filtro))

  // Un cambio corregido a mano ya no se puede chequear con los fragmentos que
  // había sacado la IA del texto anterior: pasa a verificarse con IA.
  function guardar(id, texto) {
    onCambios(lista => lista.map(c => (c.id === id ? { ...c, texto, contiene: [], no_contiene: [], links: [], manual: false } : c)))
  }

  function agregar() {
    const texto = nuevoTexto.trim()
    if (!texto) return
    onCambios(lista => [...lista, {
      id: nuevoId(), texto, tipo: 'Texto', fuente: 'Agregado a mano',
      piezas: destino < 0 ? [] : [destino], contiene: [], no_contiene: [], links: [], manual: false,
    }])
    setNuevoTexto('')
    setAgregando(false)
    setFiltro(-1)
  }

  return (
    <div className="rp-columnas">
      <div className="rp-columna-principal">
        {resumen && (
          <section className="rp-bloque rp-resumen">
            <h2 className="rp-bloque-titulo"><Sparkles size={16} />De qué se trata</h2>
            <p>{resumen}</p>
          </section>
        )}
        {piezas.length > 1 && (
          <div className="rp-filtros">
            <button type="button" className={`rp-filtro${filtro < 0 ? ' activo' : ''}`} onClick={() => setFiltro(-1)}>Todas las piezas</button>
            {piezas.map((p, i) => (
              <button key={p.url} type="button" className={`rp-filtro${filtro === i ? ' activo' : ''}`} onClick={() => setFiltro(i)}>{p.nombre}</button>
            ))}
          </div>
        )}
        {visibles.map(c => (
          <Cambio
            key={c.id}
            c={c}
            piezas={piezas}
            ocupado={ocupado}
            onGuardar={texto => guardar(c.id, texto)}
            onQuitar={() => onCambios(lista => lista.filter(x => x.id !== c.id))}
          />
        ))}
        {!visibles.length && <p className="rp-nota">No hay cambios en la lista{filtro >= 0 ? ' para esta pieza' : ''}.</p>}
        {agregando ? (
          <div className="rp-cambio rp-cambio-edicion">
            <textarea value={nuevoTexto} rows={3} placeholder="Ej: El botón tiene que decir CONOCÉ MÁS" onChange={e => setNuevoTexto(e.target.value)} aria-label="Cambio nuevo" />
            <label className="rp-destino">
              <span>Aplica a</span>
              <select value={destino} onChange={e => setDestino(Number(e.target.value))}>
                <option value={-1}>Todas las piezas</option>
                {piezas.map((p, i) => <option key={p.url} value={i}>{p.nombre}</option>)}
              </select>
            </label>
            <div className="rp-acciones">
              <button type="button" className="rp-btn-sec" onClick={() => setAgregando(false)}>Cancelar</button>
              <button type="button" className="rp-btn-sec" disabled={!nuevoTexto.trim()} onClick={agregar}>Agregar</button>
            </div>
          </div>
        ) : (
          <button type="button" className="rp-btn-agregar" disabled={!!ocupado} onClick={() => setAgregando(true)}>
            <Plus size={16} />Agregar un cambio a mano
          </button>
        )}
      </div>

      <aside className="rp-columna-lateral">
        {avisos.length > 0 && (
          <div className="rp-avisos">
            <h2><AlertTriangle size={17} />Ojo con esto</h2>
            {avisos.map((a, i) => (
              <div key={i} className="rp-aviso">
                {a.titulo && <strong>{a.titulo}</strong>}
                <p>{a.texto}</p>
              </div>
            ))}
          </div>
        )}
        <div className="rp-bloque rp-listo">
          <h2 className="rp-bloque-titulo">Listo para verificar</h2>
          <dl>
            <div><dt>Cambios en la lista</dt><dd>{cambios.length}</dd></div>
            <div><dt>Piezas</dt><dd>{piezas.length}</dd></div>
            <div><dt>Gastado en armar la lista</dt><dd>US$ {costo.toFixed(3).replace('.', ',')}</dd></div>
          </dl>
          <button type="button" className="rp-btn" disabled={!cambios.length || !!ocupado || agregando} onClick={onVerificar}>
            {ocupado ? <><span className="rp-spinner" aria-hidden="true" />Verificando...</> : 'Verificar piezas'}
          </button>
          {ocupado && (
            <>
              <span className="rp-nota" aria-live="polite">{ocupado}</span>
              <button type="button" className="rp-btn-sec" onClick={onCancelar}>Cancelar</button>
            </>
          )}
        </div>
      </aside>
    </div>
  )
}
