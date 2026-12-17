import { useRef, useState } from 'react'
import { Mail, ArrowRight, Upload, ExternalLink, Download, Users, MessagesSquare, CalendarDays } from 'lucide-react'
import { CopyBtn } from '@/components/pedidos/CopyBtn'
import { ConfirmModal } from '@/components/ui/ConfirmModal'
import { useNotificaciones } from '@/context/useNotificaciones'
import { descargarPiezaIndividual } from '@/lib/descargarPiezas'
import { parsearEml, detectarPiezas } from '@/lib/revision-pedido/eml'

const RE_LINK = /^https?:\/\/([a-z0-9-]+\.)*icommarketing\.com\//i

function InfoCadena({ asunto, info }) {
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

function CardPieza({ pieza, ocupado, onToggle, onDescargar }) {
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
        <span className="entregable-field-val" title={pieza.nombre}>{pieza.nombre}</span>
        <CopyBtn text={pieza.nombre} />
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
    </div>
  )
}

export function PasoCadena({ cadena, piezas, ocupado, onCadena, onPiezas, onSeguir }) {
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
      onCadena({ ...r, archivo: { nombre: archivo.name, kb: Math.round(archivo.size / 1024) } }, detectarPiezas(r.texto))
    } catch (e) {
      setErrorArchivo(e?.message || 'No se pudo leer el archivo.')
    }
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
    onPiezas(piezas.some(p => p.url === u)
      ? piezas.map(p => (p.url === u ? { ...p, nombre: n, seleccionada: true } : p))
      : [...piezas, { url: u, nombre: n, seleccionada: true }])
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

  const elegidas = piezas.filter(p => p.seleccionada).length
  const soltar = {
    onDragOver: e => { e.preventDefault(); setArrastrando(true) },
    onDragLeave: () => setArrastrando(false),
    onDrop: e => { e.preventDefault(); setArrastrando(false); leer(e.dataTransfer.files?.[0]) },
  }

  return (
    <>
      <section className="rp-bloque">
        <h2 className="rp-bloque-titulo">Cadena de mails</h2>
        <div className={`rp-drop${arrastrando ? ' arrastrando' : ''}`} {...soltar}>
          <span className="rp-drop-icono">{cadena ? <Mail size={22} /> : <Upload size={22} />}</span>
          <div className="rp-drop-texto">
            <span className="rp-drop-nombre">{cadena ? cadena.archivo.nombre : 'Arrastrá acá el .eml'}</span>
            <span className="rp-drop-detalle">
              {cadena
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

      {cadena && (
        <section className="rp-bloque">
          <div className="rp-bloque-cabecera">
            <h2 className="rp-bloque-titulo">Piezas encontradas en la cadena</h2>
            <span className="rp-contador">{elegidas} de {piezas.length} seleccionadas</span>
          </div>
          {piezas.length ? (
            <div className="rp-piezas">
              {piezas.map(p => (
                <CardPieza
                  key={p.url}
                  pieza={p}
                  ocupado={ocupado}
                  onToggle={() => onPiezas(piezas.map(x => (x.url === p.url ? { ...x, seleccionada: !x.seleccionada } : x)))}
                  onDescargar={() => descargar(p)}
                />
              ))}
            </div>
          ) : (
            <p className="rp-nota">No encontré links de piezas en esta cadena. Sumalas a mano acá abajo.</p>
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

      {cadena && (
        <div className="rp-pie">
          <span className="rp-nota" aria-live="polite">
            {ocupado || 'La IA va a leer los mensajes y sus imágenes.'}
          </span>
          <button type="button" className="rp-btn" disabled={!elegidas || !!ocupado} onClick={onSeguir}>
            {ocupado ? <><span className="rp-spinner" aria-hidden="true" />Armando...</> : <>Armar pedido final <ArrowRight size={18} /></>}
          </button>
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
