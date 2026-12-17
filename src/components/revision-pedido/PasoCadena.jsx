import { useRef, useState } from 'react'
import { Mail, ArrowRight, Upload } from 'lucide-react'
import { parsearEml, detectarPiezas } from '@/lib/revision-pedido/eml'

function hostDe(url) {
  try { return new URL(url).hostname } catch { return url }
}

export function PasoCadena({ cadena, piezas, ocupado, onCadena, onPiezas, onSeguir }) {
  const inputRef = useRef(null)
  const [arrastrando, setArrastrando] = useState(false)
  const [errorArchivo, setErrorArchivo] = useState('')
  const [url, setUrl] = useState('')
  const [errorUrl, setErrorUrl] = useState('')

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

  function agregar(e) {
    e.preventDefault()
    const u = url.trim()
    if (!/^https?:\/\/([a-z0-9-]+\.)*icommarketing\.com\//i.test(u)) return setErrorUrl('Tiene que ser un link de una pieza en icommarketing.com.')
    setErrorUrl('')
    setUrl('')
    const existe = piezas.some(p => p.url === u)
    onPiezas(existe
      ? piezas.map(p => (p.url === u ? { ...p, seleccionada: true } : p))
      : [...piezas, { url: u, nombre: `Pieza ${piezas.length + 1}`, seleccionada: true }])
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
                <div key={p.url} className={`rp-pieza${p.seleccionada ? ' seleccionada' : ''}`}>
                  <label className="rp-pieza-label">
                    <input
                      type="checkbox"
                      checked={p.seleccionada}
                      disabled={!!ocupado}
                      onChange={() => onPiezas(piezas.map(x => (x.url === p.url ? { ...x, seleccionada: !x.seleccionada } : x)))}
                    />
                    <span className="rp-pieza-texto">
                      <span className="rp-pieza-nombre">{p.nombre}</span>
                      <span className="rp-pieza-host">{hostDe(p.url)}</span>
                    </span>
                  </label>
                  <a className="rp-pieza-ver" href={p.url} target="_blank" rel="noopener noreferrer">Ver</a>
                </div>
              ))}
            </div>
          ) : (
            <p className="rp-nota">No encontré links de piezas en esta cadena. Sumalas por URL.</p>
          )}
          <form className="rp-url" onSubmit={agregar}>
            <label className="rp-url-campo">
              <span>¿Falta alguna? Sumala por URL</span>
              <input
                type="text"
                value={url}
                disabled={!!ocupado}
                placeholder="https://icbc-info.icommarketing.com/..."
                onChange={e => setUrl(e.target.value)}
              />
            </label>
            <button type="submit" className="rp-btn-sec" disabled={!url.trim() || !!ocupado}>Agregar pieza</button>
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
    </>
  )
}
