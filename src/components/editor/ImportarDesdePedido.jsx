import { useEffect, useRef, useState } from 'react'
import { AlertCircle, AlertTriangle, ArrowDown, ArrowRight, Ban, Check, ChevronDown, Eye, ImagePlus, Link2, Loader2, RefreshCw, Sparkles } from 'lucide-react'
import { interpretarPedido } from '@/lib/editor/pedido/index.js'
import { htmlAMarcado } from '@/lib/editor/pedido/formato.js'
import { leerImagenesPedido, leerAltsDeImagenes, validarSeleccion, armarTextoDeLecturas, TIPOS_IMAGEN } from '@/lib/editor/pedido/leerImagenesClient.js'
import { contarResueltos, gravedadPorSeccion } from '@/lib/editor/pedido/comparar.js'
import { SECCIONES, posicionesSecciones } from '@/lib/editor/pedido/secciones.js'
import { leerBorrador, guardarBorrador, borrarBorrador } from '@/lib/editor/pedido/borrador.js'

// Pestaña "Desde pedido" de "Importar pieza".
//
// Flujo: el PM pega el pedido y la referencia (link o HTML) → la app importa
// la referencia, la IA propone cambios mínimos y la app los valida → acá se
// revisa el resultado y, si falta algo, se CORRIGE EL PEDIDO en la misma
// pantalla y se vuelve a interpretar, hasta que quede limpio.
//
// El trabajo en curso (pedido, referencia, resultado) se guarda en memoria del
// módulo: si se cierra el modal y se vuelve a abrir, sigue ahí. Se pierde al
// recargar la página, al cargar la pieza en el editor o con "Empezar de nuevo".
//
// Props:
//  - cabecera: tabs del modal (solo se muestran en el paso de entrada)
//  - llamarIa({ pedido, fichas }): llamada a la Edge Function
//  - renderPreview(resultado): preview de la pieza (lo arma el padre, que
//    tiene AutoIframe y el exportador)
//  - onAncho(bool): avisa al padre que el modal tiene que ensancharse
//  - onAplicar(resultado) / onCancelar()
// Estilos: EditorPiezas.css (ep-pedido-*).

const ETIQUETA_TIPO = { texto: 'Texto', link: 'Link', imagen: 'Imagen', legal: 'Legal', quitar: 'Bloque quitado', agregar: 'Bloque agregado', indicador: 'Indicador', alt: 'Texto alternativo', tabla: 'Tabla', orden: 'Orden' }
const ETIQUETA_SECCION = Object.fromEntries(SECCIONES.map(s => [s.clave, s.etiqueta]))

function recorte(s, max = 220) {
  const t = String(s ?? '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
  return t.length > max ? `${t.slice(0, max)}…` : t
}

function planoCorto(s) {
  return String(s ?? '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
}

// Muestra solo el fragmento que cambió, con un poco de contexto a cada lado.
function ventanaDiff(antes, despues, ctx = 40) {
  const a = planoCorto(antes)
  const d = planoCorto(despues)
  if (a === d) return null
  let i = 0
  while (i < a.length && i < d.length && a[i] === d[i]) i++
  let fa = a.length
  let fd = d.length
  while (fa > i && fd > i && a[fa - 1] === d[fd - 1]) { fa--; fd-- }
  const ini = Math.max(0, i - ctx)
  const pre = (ini > 0 ? '…' : '') + a.slice(ini, i)
  const finA = Math.min(a.length, fa + ctx)
  const post = a.slice(fa, finA) + (finA < a.length ? '…' : '')
  return { pre, del: a.slice(i, fa), ins: d.slice(i, fd), post }
}

// Legal que el pedido trae completo: se muestra el cambio de largo. Si cambió un
// fragmento chico (una indicación del pedido) se muestra el diff.
function legalCargadoEntero(c) {
  const v = ventanaDiff(c.antes, c.despues)
  return !!v && (v.del.length > 300 || v.ins.length > 300)
}

function plural(n, uno, varios) { return n === 1 ? uno : varios }

function DiffVentana({ antes, despues }) {
  const v = ventanaDiff(antes, despues)
  if (!v) return <div className="ep-pedido-diff">(solo cambia el formato)</div>
  return (
    <>
      <div className="ep-pedido-diff-del">{v.pre}<del>{v.del || '∅'}</del>{v.post}</div>
      <div className="ep-pedido-diff-ins">{v.pre}<ins>{v.ins || '∅'}</ins>{v.post}</div>
    </>
  )
}

export default function ImportarDesdePedido({ cabecera, llamarIa, marcarCargado, renderPreview, onAncho, onAplicar, onCancelar }) {
  const b = leerBorrador() ?? {}
  const [pedido, setPedido] = useState(b.pedido ?? '')
  // Referencia: mismo selector HTML / URL que el resto de "Importar pieza".
  // Cada modo guarda su propio texto, así cambiar de pestaña no pierde nada.
  const [refModo, setRefModo] = useState(b.refModo ?? 'url')
  const [refUrl, setRefUrl] = useState(b.refUrl ?? '')
  const [refHtml, setRefHtml] = useState(b.refHtml ?? '')
  const referencia = refModo === 'url' ? refUrl : refHtml
  const [refAbierta, setRefAbierta] = useState(false)
  const [cargando, setCargando] = useState(false)
  const [error, setError] = useState('')
  const [resultadoReferencia, setResultadoReferencia] = useState(null)
  const [salida, setSalida] = useState(b.salida ?? null)
  const [pedidoInterpretado, setPedidoInterpretado] = useState(b.pedidoInterpretado ?? '')
  const [iteracion, setIteracion] = useState(b.iteracion ?? 0)
  const [resueltos, setResueltos] = useState(b.resueltos ?? 0)
  const [pestana, setPestana] = useState('resultado')
  // Agrupa en el registro las interpretaciones sucesivas de un mismo pedido.
  const sesionIdRef = useRef(b.sesionId ?? null)
  const taRef = useRef(null)
  const taEntradaRef = useRef(null)
  const inputImgRef = useRef(null)
  // Alts leídos de las imágenes nuevas, por URL: reinterpretar el pedido no vuelve a leer la misma imagen.
  const altsCacheRef = useRef(new Map())
  const [leyendoImg, setLeyendoImg] = useState(false)
  const [avisosImg, setAvisosImg] = useState([])

  // Inserta el texto leído de una imagen donde está el cursor del pedido (o al final).
  function insertarEnPedido(texto) {
    const ta = taRef.current ?? taEntradaRef.current
    const ini = ta ? ta.selectionStart : null
    const fin = ta ? ta.selectionEnd : null
    setPedido(p => {
      const a = ini == null ? p.length : Math.min(ini, p.length)
      const z = fin == null ? p.length : Math.min(fin, p.length)
      const antes = p.slice(0, a)
      const despues = p.slice(z)
      const sepAntes = antes && !antes.endsWith('\n') ? '\n' : ''
      const sepDespues = despues && !despues.startsWith('\n') ? '\n' : ''
      return antes + sepAntes + texto + sepDespues + despues
    })
  }

  // Lee con la IA el texto de las imágenes adjuntas y lo suma al pedido para que el PM lo revise.
  async function adjuntarImagenes(archivos) {
    const lista = [...archivos]
    if (!lista.length || leyendoImg) return
    const problema = validarSeleccion(lista)
    if (problema) { setAvisosImg([problema]); return }
    setAvisosImg([])
    setLeyendoImg(true)
    try {
      if (!sesionIdRef.current) sesionIdRef.current = crypto.randomUUID()
      const lecturas = await leerImagenesPedido({ archivos: lista, sesionId: sesionIdRef.current })
      const { texto, avisos } = armarTextoDeLecturas(lecturas)
      if (texto) insertarEnPedido(texto)
      setAvisosImg(avisos)
    } catch (err) {
      setAvisosImg([err instanceof Error ? err.message : 'No se pudo leer la imagen.'])
    } finally {
      setLeyendoImg(false)
    }
  }

  // Al pegar desde un mail con negrita, el negrita queda en el texto como **así**.
  // Una captura pegada (sin texto en el portapapeles) se lee como imagen.
  const pegarPedido = e => {
    const imagenes = [...(e.clipboardData?.files ?? [])].filter(f => TIPOS_IMAGEN.includes(f.type))
    if (imagenes.length && !e.clipboardData.getData('text/plain')) {
      e.preventDefault()
      adjuntarImagenes(imagenes)
      return
    }
    const marcado = htmlAMarcado(e.clipboardData?.getData('text/html'))
    if (marcado == null) return
    e.preventDefault()
    const ta = e.currentTarget
    const ini = ta.selectionStart
    const fin = ta.selectionEnd
    setPedido(pedido.slice(0, ini) + marcado + pedido.slice(fin))
    requestAnimationFrame(() => ta.setSelectionRange(ini + marcado.length, ini + marcado.length))
  }
  const cacheRef = useRef({ clave: '', html: '' })
  const cursorPendiente = useRef(null)

  useEffect(() => {
    onAncho?.(!!salida)
    return () => onAncho?.(false)
  }, [salida, onAncho])

  // Guarda el trabajo en curso para sobrevivir al cierre del modal.
  useEffect(() => {
    const vacio = !pedido.trim() && !refUrl.trim() && !refHtml.trim() && !salida
    guardarBorrador(vacio ? null : { pedido, refModo, refUrl, refHtml, salida, pedidoInterpretado, iteracion, resueltos, sesionId: sesionIdRef.current })
  }, [pedido, refModo, refUrl, refHtml, salida, pedidoInterpretado, iteracion, resueltos])

  function reiniciar() {
    borrarBorrador()
    sesionIdRef.current = null
    altsCacheRef.current = new Map()
    cacheRef.current = { clave: '', html: '' }
    setPedido(''); setRefUrl(''); setRefHtml(''); setRefModo('url'); setRefAbierta(false)
    setSalida(null); setPedidoInterpretado(''); setIteracion(0); setResueltos(0)
    setError(''); setResultadoReferencia(null); setPestana('resultado'); setAvisosImg([])
  }

  // Carga la pieza en el editor. Con "resuelto" cuenta como un pedido resuelto
  // en el registro; "Importar la referencia sin cambios" no.
  function cargar(resultado, resuelto) {
    if (resuelto) marcarCargado?.(sesionIdRef.current)
    borrarBorrador()
    onAplicar(resultado)
  }

  // Cursor pedido por irASeccion() una vez que el textarea ya tiene el texto.
  useEffect(() => {
    if (cursorPendiente.current == null || !taRef.current) return
    const { inicio, fin } = cursorPendiente.current
    cursorPendiente.current = null
    posicionarCursor(taRef.current, pedido, inicio, fin)
  }, [pedido])

  async function obtenerReferenciaHtml() {
    const ref = referencia.trim()
    if (refModo === 'html') return ref
    if (cacheRef.current.clave === ref) return cacheRef.current.html
    const html = await fetch(`/api/proxy?url=${encodeURIComponent(ref)}`).then(r => {
      if (!r.ok) throw new Error('No se pudo obtener el HTML de ese link.')
      return r.text()
    })
    cacheRef.current = { clave: ref, html }
    return html
  }

  async function interpretar() {
    setError('')
    setResultadoReferencia(null)
    if (!pedido.trim()) return setError('Pegá el texto del pedido.')
    if (!referencia.trim()) return setError(refModo === 'url' ? 'Pegá el link de la pieza de referencia.' : 'Pegá el HTML de la pieza de referencia.')
    if (refModo === 'url' && !/^https?:\/\/\S+$/i.test(referencia.trim())) return setError('El link de la referencia tiene que empezar con http:// o https://.')
    setCargando(true)
    try {
      const referenciaHtml = await obtenerReferenciaHtml()
      if (!sesionIdRef.current) sesionIdRef.current = crypto.randomUUID()
      const sesionId = sesionIdRef.current
      const r = await interpretarPedido({
        pedido,
        referenciaHtml,
        llamarIa: args => llamarIa({ ...args, sesionId }),
        leerAlts: urls => leerAltsDeImagenes({ urls, sesionId, cache: altsCacheRef.current }),
      })
      if (r.error) {
        setError(r.error)
        setResultadoReferencia(r.resultadoReferencia ?? null)
      } else {
        setResueltos(salida ? contarResueltos(salida.dudas, r.dudas) : 0)
        setSalida(r)
        setPedidoInterpretado(pedido)
        setIteracion(n => n + 1)
        setPestana('resultado')
      }
    } catch (e) {
      setError(e?.message || 'No se pudo interpretar el pedido.')
    } finally {
      setCargando(false)
    }
  }

  function irASeccion(clave) {
    const ta = taRef.current
    if (!ta) return
    const pos = posicionesSecciones(pedido)[clave]
    if (pos) return posicionarCursor(ta, pedido, pos.inicio, pos.fin)
    // La sección no está en el pedido: se agrega vacía al final para completarla.
    const etiqueta = ETIQUETA_SECCION[clave] ?? clave
    const base = pedido.replace(/\s+$/, '')
    const agregado = `${base}${base ? '\n\n' : ''}${etiqueta}: `
    cursorPendiente.current = { inicio: agregado.length, fin: agregado.length }
    setPedido(agregado)
  }

  // Botón para adjuntar imágenes con texto (capturas, creatividades de otros medios).
  function adjuntarImagen(deshabilitado) {
    return (
      <div className="ep-pedido-adj">
        <input
          ref={inputImgRef}
          type="file"
          accept={TIPOS_IMAGEN.join(',')}
          multiple
          hidden
          onChange={e => { adjuntarImagenes(e.target.files); e.target.value = '' }}
        />
        <button className="ep-btn ep-btn-ghost" disabled={deshabilitado || leyendoImg} onClick={() => inputImgRef.current?.click()}>
          {leyendoImg ? <Loader2 size={13} className="ep-pedido-spin" /> : <ImagePlus size={13} />} Adjuntar imagen con texto
        </button>
        <span className="ep-pedido-ped-hint">
          {leyendoImg ? 'Leyendo la imagen…' : 'También podés pegar una captura. El texto entra donde está el cursor: revisalo antes de interpretar.'}
        </span>
        {avisosImg.length > 0 && (
          <ul className="ep-pedido-adj-avisos">
            {avisosImg.map((a, i) => <li key={i}>{a}</li>)}
          </ul>
        )}
      </div>
    )
  }

  function campoReferencia(deshabilitado) {
    return (
      <>
        <div className="ep-importar-tabs">
          <button className={refModo === 'url' ? 'active' : ''} disabled={deshabilitado} onClick={() => setRefModo('url')}>URL</button>
          <button className={refModo === 'html' ? 'active' : ''} disabled={deshabilitado} onClick={() => setRefModo('html')}>HTML</button>
        </div>
        {refModo === 'url' ? (
          <input
            id="ep-pedido-ref"
            className="ep-importar-input ep-importar-input-url"
            autoComplete="off"
            placeholder="https://icbc-info.icommarketing.com/…"
            value={refUrl}
            disabled={deshabilitado}
            onChange={e => setRefUrl(e.target.value)}
          />
        ) : (
          <textarea
            id="ep-pedido-ref"
            className="ep-importar-input ep-pedido-ref"
            autoComplete="off"
            placeholder="Pegá acá el HTML completo de la pieza de referencia…"
            rows={3}
            value={refHtml}
            disabled={deshabilitado}
            onChange={e => setRefHtml(e.target.value)}
          />
        )}
      </>
    )
  }

  // ── Paso de entrada ────────────────────────────────────────────────────
  if (!salida) {
    return (
      <div className="ep-importar-body">
        {cabecera}
        {cargando ? (
          <div className="ep-pedido-cargando">
            <Loader2 size={18} className="ep-pedido-spin" />
            <span>Leyendo el pedido y comparándolo con la referencia…</span>
          </div>
        ) : (
          <>
            <label className="ep-pedido-label" htmlFor="ep-pedido-texto">Pedido del cliente</label>
            <textarea
              ref={taEntradaRef}
              id="ep-pedido-texto"
              className="ep-importar-input"
              autoComplete="off"
              placeholder="Pegá acá el pedido (Referencia, Header, Copy, Fecha, CTA, Link, Legal…). Sin firmas ni datos que no aporten al pedido. Si pegás desde el mail, el negrita queda como **texto**."
              rows={9}
              value={pedido}
              onChange={e => setPedido(e.target.value)}
              onPaste={pegarPedido}
            />
            {adjuntarImagen(false)}
            <label className="ep-pedido-label" htmlFor="ep-pedido-ref">Pieza de referencia</label>
            {campoReferencia(false)}
            {error && (
              <div className="ep-importar-error">
                {error}
                {resultadoReferencia && (
                  <div className="ep-pedido-error-accion">
                    <button className="ep-btn ep-btn-ghost" onClick={() => cargar(resultadoReferencia, false)}>Importar la referencia sin cambios</button>
                  </div>
                )}
              </div>
            )}
            <div className="ep-importar-footer">
              {(pedido.trim() || referencia.trim()) && <button className="ep-btn ep-btn-ghost ep-pedido-btn-izq" onClick={reiniciar}>Empezar de nuevo</button>}
              <button className="ep-btn ep-btn-ghost" onClick={onCancelar}>Cerrar</button>
              <button className="ep-btn ep-btn-primary" onClick={interpretar}>
                <Sparkles size={13} /> Interpretar pedido
              </button>
            </div>
          </>
        )}
      </div>
    )
  }

  // ── Paso de resultado ──────────────────────────────────────────────────
  const corregir = salida.dudas.filter(d => d.tipo === 'corregir')
  const confirmar = salida.dudas.filter(d => d.tipo === 'confirmar')
  const noAplicados = salida.rechazadas ?? []
  const cambios = salida.cambios ?? []
  const pendientes = corregir.length + confirmar.length
  const gravedad = gravedadPorSeccion(salida.dudas)
  const editado = pedido !== pedidoInterpretado
  const reinterpretando = cargando

  return (
    <div className="ep-pedido-v3">
      <div className={`ep-pedido-sumbar ${editado || reinterpretando ? 'is-stale' : ''}`}>
        <div className="ep-pedido-sumchips">
          <span className={`ep-pedido-sumchip ${corregir.length ? 'is-danger' : ''}`}><AlertCircle size={14} /><b>{corregir.length}</b> para corregir</span>
          <span className={`ep-pedido-sumchip ${confirmar.length ? 'is-warn' : ''}`}><AlertTriangle size={14} /><b>{confirmar.length}</b> para confirmar</span>
          {noAplicados.length > 0 && <span className="ep-pedido-sumchip is-info"><Ban size={14} /><b>{noAplicados.length}</b> no {plural(noAplicados.length, 'aplicado', 'aplicados')}</span>}
          <span className="ep-pedido-sumchip is-ok"><Check size={14} /><b>{cambios.length}</b> {plural(cambios.length, 'cambio', 'cambios')}</span>
        </div>
        <div className="ep-pedido-sumright">
          {resueltos > 0 && !editado && (
            <span className="ep-pedido-delta"><ArrowDown size={14} /> Se {plural(resueltos, 'resolvió 1 punto', `resolvieron ${resueltos} puntos`)}</span>
          )}
          <span className="ep-pedido-iter">Interpretación {iteracion}</span>
        </div>
      </div>

      <div className="ep-pedido-res2">
        <div className="ep-pedido-ped">
          <div className="ep-pedido-refbox">
            <button className="ep-pedido-refrow" aria-expanded={refAbierta} onClick={() => setRefAbierta(v => !v)}>
              <Link2 size={14} />
              <span className="ep-pedido-refrow-k">Referencia</span>
              <span className="ep-pedido-refrow-v">{recorte(referencia, 80)}</span>
              <ChevronDown size={14} className="ep-pedido-chev" />
            </button>
            {refAbierta && campoReferencia(reinterpretando)}
          </div>

          <div className="ep-pedido-ped-head">
            <span className="ep-pedido-label">Pedido</span>
            <span className={`ep-pedido-dirty ${editado ? 'is-on' : ''}`}>
              {editado ? 'Editado' : `Igual a la interpretación ${iteracion}`}
            </span>
          </div>
          <div className="ep-pedido-jump">
            {SECCIONES.map(({ clave, etiqueta }) => (
              <button
                key={clave}
                className={`ep-pedido-jumpbtn ${gravedad[clave] === 'corregir' ? 'is-fix' : gravedad[clave] === 'confirmar' ? 'is-confirm' : ''}`}
                onClick={() => irASeccion(clave)}
              >
                {gravedad[clave] === 'corregir' && <AlertCircle size={12} />}
                {gravedad[clave] === 'confirmar' && <AlertTriangle size={12} />}
                {etiqueta}
              </button>
            ))}
          </div>
          <textarea
            ref={taRef}
            className="ep-importar-input ep-pedido-ped-ta"
            autoComplete="off"
            value={pedido}
            onChange={e => setPedido(e.target.value)}
            onPaste={pegarPedido}
            disabled={reinterpretando}
          />
          {adjuntarImagen(reinterpretando)}
          <div className="ep-pedido-ped-foot">
            <span className="ep-pedido-ped-hint">
              {reinterpretando ? 'Interpretando de nuevo…' : editado ? 'Pedido editado. Listo para volver a interpretar.' : 'Editá el pedido para volver a interpretar.'}
            </span>
            <button className="ep-btn ep-pedido-btn-accent" disabled={!editado || reinterpretando} onClick={interpretar}>
              {reinterpretando ? <Loader2 size={13} className="ep-pedido-spin" /> : <RefreshCw size={13} />} Volver a interpretar
            </button>
          </div>
        </div>

        <div className="ep-pedido-resp">
          <div className="ep-pedido-resp-h">
            <div className="ep-pedido-resp-tabs">
              <button className={`ep-pedido-pill ${pestana === 'resultado' ? 'is-on' : ''}`} onClick={() => setPestana('resultado')}>Resultado</button>
              <button className={`ep-pedido-pill ${pestana === 'preview' ? 'is-on' : ''}`} onClick={() => setPestana('preview')}>Vista previa</button>
            </div>
          </div>

          {error && (
            <div className="ep-importar-error ep-pedido-error-resp">
              {error}
            </div>
          )}

          {pestana === 'preview' ? (
            <div className="ep-pedido-preview">{renderPreview?.(salida.resultado)}</div>
          ) : (
            <div className="ep-pedido-lists-wrap">
              <div className={`ep-pedido-lists ${reinterpretando ? 'is-busy' : editado ? 'is-stale' : ''}`}>
                {corregir.length > 0 && (
                  <Grupo titulo="Para corregir en el pedido" cantidad={corregir.length} nota="Sin esto la pieza sale con datos viejos o vacíos">
                    {corregir.map((d, i) => <TarjetaDuda key={i} d={d} clase="is-fix" etiqueta="Para corregir" Icono={AlertCircle} onIr={irASeccion} onVer={() => setPestana('preview')} />)}
                  </Grupo>
                )}
                {confirmar.length > 0 && (
                  <Grupo titulo="Para confirmar" cantidad={confirmar.length} nota="Decisión tuya: el pedido no lo resuelve">
                    {confirmar.map((d, i) => <TarjetaDuda key={i} d={d} clase="is-confirm" etiqueta="Para confirmar" Icono={AlertTriangle} onIr={irASeccion} onVer={() => setPestana('preview')} />)}
                  </Grupo>
                )}
                {noAplicados.length > 0 && (
                  <Grupo titulo="Cambios no aplicados" cantidad={noAplicados.length} nota="La IA los propuso y la app los frenó">
                    {noAplicados.map((r, i) => (
                      <div className="ep-pedido-card is-skip" key={i}>
                        <span className="ep-pedido-sq is-info"><Ban size={16} /></span>
                        <div className="ep-pedido-card-main">
                          <div className="ep-pedido-card-top">
                            <span className="ep-pedido-sev">No aplicado</span>
                            {r.bloque && <span className="ep-pedido-where">{r.bloque}</span>}
                          </div>
                          <p className="ep-pedido-card-t">{r.intento}</p>
                          <p className="ep-pedido-card-d">No se aplicó porque {r.motivo}. Revisalo a mano en el editor.</p>
                        </div>
                      </div>
                    ))}
                  </Grupo>
                )}
                <Grupo titulo="Cambios" cantidad={cambios.length} nota={cambios.length ? '' : 'La IA no propuso cambios sobre la referencia'}>
                  {cambios.map(c => (
                    <div className="ep-pedido-chg" key={`${c.id}-${c.tipo}`}>
                      <div className="ep-pedido-chg-top">
                        <span className="ep-pedido-tag">{ETIQUETA_TIPO[c.tipo] ?? c.tipo}</span>
                        <span className="ep-pedido-chg-name">{c.bloque}</span>
                      </div>
                      {c.resumen ? (
                        <div className="ep-pedido-diff-ins">{c.resumen}</div>
                      ) : c.tipo === 'legal' && legalCargadoEntero(c) ? (
                        <div className="ep-pedido-diff">{String(c.antes ?? '').length} → {String(c.despues ?? '').length} caracteres</div>
                      ) : (
                        <DiffVentana antes={c.antes} despues={c.despues} />
                      )}
                    </div>
                  ))}
                </Grupo>
              </div>
            </div>
          )}
        </div>
      </div>

      <div className="ep-pedido-foot">
        <span className="ep-pedido-foot-note">
          {pendientes === 0
            ? <><Check size={14} /> Sin pendientes. La pieza está lista para cargar.</>
            : <><AlertTriangle size={14} /> <span><strong>{corregir.length} para corregir y {confirmar.length} para confirmar.</strong> Los de corregir te frenan recién al enviar.</span></>}
        </span>
        <div className="ep-pedido-foot-actions">
          <button className="ep-btn ep-btn-ghost" onClick={reiniciar}>Empezar de nuevo</button>
          <button className="ep-btn ep-btn-ghost" onClick={onCancelar}>Cerrar</button>
          <button className="ep-btn ep-btn-primary" disabled={editado || reinterpretando} onClick={() => cargar(salida.resultado, true)}>
            {pendientes === 0 ? <><Check size={13} /> Cargar en el editor</> : `Entiendo, cargar con ${pendientes} ${plural(pendientes, 'pendiente', 'pendientes')}`}
          </button>
        </div>
      </div>
    </div>
  )
}

function Grupo({ titulo, cantidad, nota, children }) {
  return (
    <section className="ep-pedido-group">
      <h3 className="ep-pedido-gh">
        {titulo} <span className="ep-pedido-count">{cantidad}</span>
        {nota && <span className="ep-pedido-gh-d">{nota}</span>}
      </h3>
      {children}
    </section>
  )
}

function TarjetaDuda({ d, clase, etiqueta, Icono, onIr, onVer }) {
  const titulo = d.titulo || recorte(d.texto, 70)
  const detalle = d.titulo ? d.texto : ''
  return (
    <div className={`ep-pedido-card ${clase}`}>
      <span className="ep-pedido-sq"><Icono size={16} /></span>
      <div className="ep-pedido-card-main">
        <div className="ep-pedido-card-top">
          <span className="ep-pedido-sev">{etiqueta}</span>
          {d.seccion && <span className="ep-pedido-where">Sección {ETIQUETA_SECCION[d.seccion]}</span>}
          <button className="ep-pedido-eye" title="Ver en la vista previa" onClick={onVer}><Eye size={14} /></button>
        </div>
        <p className="ep-pedido-card-t">{titulo}</p>
        {detalle && <p className="ep-pedido-card-d">{detalle}</p>}
        {d.seccion && (
          <button className="ep-btn ep-btn-ghost ep-pedido-card-act" onClick={() => onIr(d.seccion)}>
            <ArrowRight size={13} /> Ir a la sección {ETIQUETA_SECCION[d.seccion]}
          </button>
        )}
      </div>
    </div>
  )
}

// Enfoca el textarea y deja el cursor al final del contenido de la sección
// (sin seleccionar nada: escribir agrega, no pisa lo que ya estaba) y con el
// comienzo de la sección a la vista.
function posicionarCursor(ta, texto, inicio, fin) {
  const fondo = inicio + texto.slice(inicio, fin).trimEnd().length
  ta.focus()
  ta.setSelectionRange(fondo, fondo)
  const linea = texto.slice(0, inicio).split('\n').length - 1
  const alto = parseFloat(getComputedStyle(ta).lineHeight) || 20
  ta.scrollTop = Math.max(0, linea * alto - 40)
}
