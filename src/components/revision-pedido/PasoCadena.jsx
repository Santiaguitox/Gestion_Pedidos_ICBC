import { useRef, useState } from 'react'
import { Mail, ArrowRight, Upload, ExternalLink, Download, Users, MessagesSquare, CalendarDays, Pencil, Check, History } from 'lucide-react'
import { CopyBtn } from '@/components/pedidos/CopyBtn'
import { ConfirmModal } from '@/components/ui/ConfirmModal'
import { useNotificaciones } from '@/context/useNotificaciones'
import { descargarPiezaIndividual } from '@/lib/descargarPiezas'
import { parsearEml, detectarPiezas } from '@/lib/revision-pedido/eml'
import { buscarAprobadas } from '@/lib/revision-pedido/aprobadas'
import { idPieza, marcarFinales } from '@/lib/revision-pedido/versiones'

const RE_LINK = /^https?:\/\/([a-z0-9-]+\.)*icommarketing\.com\//i

// Si cambia cuál es la versión final de una familia, la vieja deja de ser "del pedido".
function recalcular(piezas) {
  return marcarFinales(piezas).map(p => ({ ...p, delPedido: p.esFinal && (!!p.delPedido || p.seleccionada) }))
}

function fechaCorta(ms) {
  return new Date(ms).toLocaleString('es-AR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
}

function InfoCadena({ asunto, info }) {
  if (!info) return null
  return (
    <div className="rp-info">
      <p className="rp-info-asunto">{asunto}</p>
      <dl>
        <div>
          <dt><Users size={15} />Participan</dt>
          <dd className="rp-info-personas">
            {info.participantes.map(p => <span key={p.email + p.nombre} className="rp-persona" title={p.email}>{p.nombre}</span>)}
          </dd>
        </div>
        <div>
          <dt><MessagesSquare size={15} />Mensajes</dt>
          <dd>{info.mensajes}</dd>
        </div>
        {info.hasta && (
          <div>
            <dt><CalendarDays size={15} />Fechas</dt>
            <dd>{info.desde === info.hasta ? info.hasta : `Del ${info.desde} al ${info.hasta}`}</dd>
          </div>
        )}
      </dl>
    </div>
  )
}

function CardPieza({ pieza, ocupado, onToggle, onDescargar, onRenombrar }) {
  const [editando, setEditando] = useState(false)
  const [nombre, setNombre] = useState(pieza.nombre)

  function guardar(e) {
    e.preventDefault()
    const n = nombre.trim()
    if (n) onRenombrar(n)
    setEditando(false)
  }

  return (
    <div className={`entregable-item rp-pieza${pieza.seleccionada ? ' seleccionada' : ''}`}>
      <div className="entregable-field-row">
        <input
          type="checkbox"
          className="rp-pieza-check"
          checked={pieza.seleccionada}
          disabled={!!ocupado}
          onChange={onToggle}
          aria-label={`Revisar ${pieza.nombre}`}
        />
        <span className="entregable-field-key">Pieza:</span>
        {editando ? (
          <form className="rp-pieza-renombrar" onSubmit={guardar}>
            <input type="text" value={nombre} autoFocus onChange={e => setNombre(e.target.value)} aria-label="Nombre de la pieza" />
            <button type="submit" className="entregable-link-icon" title="Guardar nombre" aria-label="Guardar nombre"><Check size={13} /></button>
          </form>
        ) : (
          <>
            <span className="entregable-field-val" title={pieza.nombre}>{pieza.nombre}</span>
            <button type="button" className="copy-btn" title="Cambiar el nombre" aria-label="Cambiar el nombre" disabled={!!ocupado} onClick={() => { setNombre(pieza.nombre); setEditando(true) }}>
              <Pencil size={13} />
            </button>
            <CopyBtn text={pieza.nombre} />
          </>
        )}
      </div>
      <div className="entregable-link-box">
        <a href={pieza.url} target="_blank" rel="noopener noreferrer" className="entregable-link-box-text">{pieza.url}</a>
        <CopyBtn text={pieza.url} />
        <a href={pieza.url} target="_blank" rel="noopener noreferrer" className="entregable-link-icon" title="Abrir" aria-label="Abrir la pieza">
          <ExternalLink size={13} />
        </a>
        <button type="button" onClick={onDescargar} className="entregable-link-icon" title="Descargar HTML" aria-label="Descargar HTML">
          <Download size={13} />
        </button>
      </div>
      {(pieza.aprobada || pieza.sinNombre || (!pieza.esFinal && pieza.versiones > 1)) && (
        <div className="rp-pieza-notas">
          {pieza.aprobada && <span className="entregable-badge-aprobada">Aprobada</span>}
          {pieza.sinNombre && <span className="rp-pieza-nota">No encontré el nombre en el mail: ponelo con el lápiz.</span>}
          {!pieza.esFinal && pieza.versiones > 1 && <span className="rp-pieza-nota">Hay una versión más nueva: {pieza.masNueva}</span>}
        </div>
      )}
    </div>
  )
}

function GrillaPiezas({ lista, ...props }) {
  return (
    <div className="rp-piezas">
      {lista.map(p => (
        <CardPieza
          key={p.url}
          pieza={p}
          ocupado={props.ocupado}
          onToggle={() => props.onCambiar(p.url, { seleccionada: !p.seleccionada })}
          onDescargar={() => props.onDescargar(p)}
          onRenombrar={nombre => props.onCambiar(p.url, { nombre, sinNombre: false })}
        />
      ))}
    </div>
  )
}

export function PasoCadena({ cadena, piezas, ocupado, guardado, onCadena, onPiezas, onSeguir, onCancelar, onRecuperar, onDescartarGuardado }) {
  const inputRef = useRef(null)
  const { showError } = useNotificaciones()
  const [arrastrando, setArrastrando] = useState(false)
  const [errorArchivo, setErrorArchivo] = useState('')
  const [nombre, setNombre] = useState('')
  const [url, setUrl] = useState('')
  const [errorUrl, setErrorUrl] = useState('')
  const [validacion, setValidacion] = useState(null)

  async function leer(archivo) {
    if (!archivo || ocupado) return
    setErrorArchivo('')
    if (!/\.eml$/i.test(archivo.name)) return setErrorArchivo('Ese archivo no es un .eml. Guardá la cadena desde Thunderbird y subila.')
    try {
      const r = parsearEml(await archivo.arrayBuffer())
      const detectadas = detectarPiezas(r.texto)
      // Las que ya figuran aprobadas en la app no se tildan: si llegaron
      // cambios, la versión nueva es otra pieza.
      const aprobadas = await buscarAprobadas(detectadas)
      onCadena(
        { ...r, archivo: { nombre: archivo.name, kb: Math.round(archivo.size / 1024) } },
        detectadas.map(p => (aprobadas.has(idPieza(p.url)) ? { ...p, aprobada: true, seleccionada: false } : p)),
      )
    } catch (e) {
      setErrorArchivo(e?.message || 'No se pudo leer el archivo.')
    }
  }

  // Cambiar el nombre puede cambiar cuál es la versión final de su familia.
  function cambiar(urlPieza, cambios) {
    onPiezas(recalcular(piezas.map(p => (p.url === urlPieza ? { ...p, ...cambios } : p))))
  }

  // Se puede pegar la línea entera "nombre || link" en cualquiera de los dos campos.
  function escribir(valor, setter) {
    const partes = valor.split('||')
    if (partes.length === 2 && RE_LINK.test(partes[1].trim())) {
      setNombre(partes[0].trim())
      setUrl(partes[1].trim())
    } else {
      setter(valor)
    }
  }

  function agregar(e) {
    e.preventDefault()
    const n = nombre.trim()
    const u = url.trim()
    if (!n) return setErrorUrl('Poné el nombre de la pieza.')
    if (!RE_LINK.test(u)) return setErrorUrl('Tiene que ser un link de una pieza en icommarketing.com.')
    setErrorUrl('')
    setNombre('')
    setUrl('')
    const existe = piezas.some(p => idPieza(p.url) === idPieza(u))
    onPiezas(recalcular(existe
      ? piezas.map(p => (idPieza(p.url) === idPieza(u) ? { ...p, nombre: n, sinNombre: false, seleccionada: true } : p))
      : [...piezas, { url: u, nombre: n, mensaje: 0, seleccionada: true }]))
  }

  async function descargar(p, continuar = false) {
    const pieza = { nombre_pieza: p.nombre, link_online: p.url }
    try {
      const { problemas } = await descargarPiezaIndividual(pieza, { continuar })
      if (!continuar && problemas.length) setValidacion({ pieza: p, problemas })
    } catch {
      showError('No se pudo descargar la pieza')
    }
  }

  const finales = piezas.filter(p => p.delPedido)
  const otras = piezas.filter(p => !p.delPedido)
  const elegidas = piezas.filter(p => p.seleccionada).length
  const soltar = {
    onDragOver: e => { e.preventDefault(); setArrastrando(true) },
    onDragLeave: () => setArrastrando(false),
    onDrop: e => { e.preventDefault(); setArrastrando(false); leer(e.dataTransfer.files?.[0]) },
  }
  const mostrarPiezas = cadena && !cadena.recuperada

  return (
    <>
      {!cadena && guardado && (
        <section className="rp-bloque rp-guardado">
          <History size={20} />
          <div className="rp-guardado-texto">
            <span className="rp-bloque-titulo">Recuperar el último análisis</span>
            <span className="rp-nota">
              {guardado.asunto || 'Sin asunto'} · {fechaCorta(guardado.fecha)} · {guardado.piezasDelPedido.length} {guardado.piezasDelPedido.length === 1 ? 'pieza' : 'piezas'}
              {guardado.verificadas ? ' · con resultado' : ' · sin verificar'}
            </span>
          </div>
          <button type="button" className="rp-btn-sec" disabled={!!ocupado} onClick={onRecuperar}>Recuperar</button>
          <button type="button" className="rp-btn-sec" disabled={!!ocupado} onClick={onDescartarGuardado}>Descartar</button>
        </section>
      )}

      <section className="rp-bloque">
        <h2 className="rp-bloque-titulo">Cadena de mails</h2>
        <div className={`rp-drop${arrastrando ? ' arrastrando' : ''}`} {...soltar}>
          <span className="rp-drop-icono">{cadena ? <Mail size={22} /> : <Upload size={22} />}</span>
          <div className="rp-drop-texto">
            <span className="rp-drop-nombre">{cadena ? cadena.archivo?.nombre || cadena.asunto : 'Arrastrá acá el .eml'}</span>
            <span className="rp-drop-detalle">
              {cadena?.recuperada
                ? 'Análisis recuperado. Para armar otro, subí un .eml.'
                : cadena
                  ? `${cadena.archivo.kb} KB · ${cadena.imagenes.length} ${cadena.imagenes.length === 1 ? 'imagen' : 'imágenes'} para leer`
                  : 'El que guardás desde Thunderbird con la cadena completa.'}
            </span>
          </div>
          <button type="button" className="rp-btn-sec" disabled={!!ocupado} onClick={() => inputRef.current?.click()}>
            {cadena ? 'Cambiar archivo' : 'Elegir archivo'}
          </button>
          <input
            ref={inputRef}
            type="file"
            accept=".eml,message/rfc822"
            className="rp-oculto"
            onChange={e => { leer(e.target.files?.[0]); e.target.value = '' }}
          />
        </div>
        {errorArchivo && <p className="rp-error" role="alert">{errorArchivo}</p>}
        {cadena?.imagenesOmitidas > 0 && (
          <p className="rp-nota">
            La cadena tiene muchas imágenes. Voy a leer las {cadena.imagenes.length} más recientes, {cadena.imagenesOmitidas} quedan afuera.
          </p>
        )}
        {cadena && <InfoCadena asunto={cadena.asunto} info={cadena.info} />}
      </section>

      {mostrarPiezas && (
        <section className="rp-bloque">
          <div className="rp-bloque-cabecera">
            <h2 className="rp-bloque-titulo">Piezas a revisar</h2>
            <span className="rp-contador">{elegidas} de {piezas.length} seleccionadas</span>
          </div>
          {finales.length || !otras.length ? (
            <>
              <p className="rp-nota">Las últimas versiones de lo que se pidió en el mensaje más reciente.</p>
              <GrillaPiezas lista={finales} ocupado={ocupado} onCambiar={cambiar} onDescargar={descargar} />
            </>
          ) : (
            <p className="rp-nota">No encontré piezas del último pedido en esta cadena. Sumalas a mano acá abajo o elegí alguna de las otras versiones.</p>
          )}
          {otras.length > 0 && (
            <>
              <h3 className="rp-subseccion">Otras versiones encontradas</h3>
              <p className="rp-nota">Se presumen viejas y no vienen tildadas, pero podés elegirlas.</p>
              <GrillaPiezas lista={otras} ocupado={ocupado} onCambiar={cambiar} onDescargar={descargar} />
            </>
          )}
          <form className="rp-url" onSubmit={agregar}>
            <p className="rp-url-titulo">¿Falta alguna? Sumala con su nombre y su link (también podés pegar nombre || link)</p>
            <label className="rp-url-campo">
              <span>Nombre de la pieza</span>
              <input type="text" value={nombre} disabled={!!ocupado} placeholder="pb-inv-previa-telecom-clase-31-v1" onChange={e => escribir(e.target.value, setNombre)} />
            </label>
            <label className="rp-url-campo">
              <span>Link de la pieza</span>
              <input type="text" value={url} disabled={!!ocupado} placeholder="https://icbc-info.icommarketing.com/..." onChange={e => escribir(e.target.value, setUrl)} />
            </label>
            <button type="submit" className="rp-btn-sec" disabled={(!nombre.trim() && !url.trim()) || !!ocupado}>Agregar pieza</button>
          </form>
          {errorUrl && <p className="rp-error" role="alert">{errorUrl}</p>}
        </section>
      )}

      {mostrarPiezas && (
        <div className="rp-pie">
          <span className="rp-nota" aria-live="polite">
            {ocupado || 'La IA va a leer los mensajes y sus imágenes.'}
          </span>
          <div className="rp-acciones">
            {ocupado && <button type="button" className="rp-btn-sec" onClick={onCancelar}>Cancelar</button>}
            <button type="button" className="rp-btn" disabled={!elegidas || !!ocupado} onClick={onSeguir}>
              {ocupado ? <><span className="rp-spinner" aria-hidden="true" />Armando...</> : <>Armar pedido final <ArrowRight size={18} /></>}
            </button>
          </div>
        </div>
      )}

      {validacion && (
        <ConfirmModal
          open
          title="Problemas de estructura detectados"
          variant="warning"
          confirmLabel="Descargar igual"
          cancelLabel="Cancelar"
          onConfirm={() => { const { pieza } = validacion; setValidacion(null); descargar(pieza, true) }}
          onCancel={() => setValidacion(null)}
          message={
            <ul className="rp-validacion">
              {validacion.problemas.map(p => <li key={p}>{p}</li>)}
            </ul>
          }
        />
      )}
    </>
  )
}
