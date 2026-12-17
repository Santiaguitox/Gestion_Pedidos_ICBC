import { useRef, useState } from 'react'
import { RotateCcw } from 'lucide-react'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import { PasoCadena } from '@/components/revision-pedido/PasoCadena'
import { PasoPedido } from '@/components/revision-pedido/PasoPedido'
import { PasoResultado } from '@/components/revision-pedido/PasoResultado'
import { armarPedido, consultarCambios, traerPieza } from '@/lib/revision-pedido/cliente'
import {
  anclarCambios, aplicaA, verificarPorCodigo, combinarConIa, ordenar,
} from '@/lib/revision-pedido/verificar'
import '@/styles/RevisionPedido.css'

const PASOS = ['Cadena', 'Pedido final', 'Resultado']
const CLAVE_GUARDADO = 'rp-ultimo-analisis'

async function verificarPieza(piezaBase, indice, cambios, signal) {
  try {
    const pieza = { ...piezaBase, ...(await traerPieza(piezaBase.url, signal)) }
    const propios = cambios.filter(c => aplicaA(c, indice))
    const { resultados, paraIa } = verificarPorCodigo(propios, pieza)
    let costo = 0
    let avisoIa = ''
    let deIa = []
    if (paraIa.length) {
      let respuesta = []
      try {
        const r = await consultarCambios({ pieza, cambios: paraIa, signal })
        respuesta = r.resultados
        costo = r.costo
      } catch (e) {
        avisoIa = e.message
      }
      deIa = combinarConIa(paraIa, respuesta, pieza)
    }
    const porId = new Map(propios.map(c => [c.id, c]))
    const todos = ordenar([...resultados, ...deIa]).map(r => ({ ...r, cambio: porId.get(r.id) }))
    return { ...pieza, resultados: todos, costo, avisoIa, error: '' }
  } catch (e) {
    return { ...piezaBase, resultados: [], costo: 0, avisoIa: '', error: e.message }
  }
}

// De a 3 piezas a la vez: una cadena puede traer 8.
async function enTandas(items, cantidad, fn, signal) {
  const salida = new Array(items.length)
  let siguiente = 0
  await Promise.all(Array.from({ length: Math.min(cantidad, items.length) }, async () => {
    while (siguiente < items.length && !signal?.aborted) {
      const i = siguiente++
      salida[i] = await fn(items[i], i)
    }
  }))
  return salida
}

function leerGuardado() {
  try { return JSON.parse(localStorage.getItem(CLAVE_GUARDADO) || 'null') } catch { return null }
}

// Se guarda lo liviano (sin el HTML de las piezas ni las imágenes de la
// cadena): al recuperar, el HTML se vuelve a traer.
function escribirGuardado(datos) {
  try {
    localStorage.setItem(CLAVE_GUARDADO, JSON.stringify({ ...datos, fecha: Date.now() }))
    return true
  } catch {
    return false
  }
}

export default function RevisionPedido() {
  useDocumentTitle('Revisión de pedido')
  const [paso, setPaso] = useState(0)
  const [cadena, setCadena] = useState(null) // { archivo, asunto, info, texto, imagenes, imagenesOmitidas }
  const [piezas, setPiezas] = useState([])
  const [cambios, setCambios] = useState([])
  const [avisos, setAvisos] = useState([])
  const [resumenPedido, setResumenPedido] = useState('')
  const [piezasDelPedido, setPiezasDelPedido] = useState([])
  const [verificadas, setVerificadas] = useState(null)
  const [costoArmado, setCostoArmado] = useState(0)
  const [ocupado, setOcupado] = useState('')
  const [error, setError] = useState('')
  const [guardado, setGuardado] = useState(leerGuardado)
  const proximoId = useRef(1)
  const cancelador = useRef(null)

  function vaciar() {
    setCadena(null)
    setPiezas([])
    setCambios([])
    setAvisos([])
    setResumenPedido('')
    setPiezasDelPedido([])
    setVerificadas(null)
    setCostoArmado(0)
    setError('')
  }

  function cargarCadena(nueva, detectadas) {
    vaciar()
    setCadena(nueva)
    setPiezas(detectadas)
  }

  function cancelar() {
    cancelador.current?.abort()
    cancelador.current = null
    setOcupado('')
  }

  function reiniciar() {
    cancelar()
    vaciar()
    setPaso(0)
  }

  function guardar(datos) {
    if (escribirGuardado(datos)) setGuardado(leerGuardado())
  }

  async function armar() {
    const elegidas = piezas.filter(p => p.seleccionada).map(({ url, nombre }) => ({ url, nombre }))
    const control = new AbortController()
    cancelador.current = control
    setError('')
    setOcupado('Leyendo la cadena y sus imágenes. Puede tardar un par de minutos.')
    try {
      const r = await armarPedido({ cadena: cadena.texto, piezas: elegidas, imagenes: cadena.imagenes, signal: control.signal })
      if (control.signal.aborted) return
      const nuevos = anclarCambios(r.cambios, cadena.texto).map(c => ({ ...c, id: String(proximoId.current++) }))
      setCambios(nuevos)
      setAvisos(r.avisos)
      setResumenPedido(r.resumen || '')
      setCostoArmado(r.costo)
      setPiezasDelPedido(elegidas)
      setVerificadas(null)
      setPaso(1)
      guardar({
        asunto: cadena.asunto, info: cadena.info, archivo: cadena.archivo,
        piezasDelPedido: elegidas, cambios: nuevos, avisos: r.avisos, resumen: r.resumen || '', costoArmado: r.costo, verificadas: null,
      })
    } catch (e) {
      if (!control.signal.aborted) setError(e.message)
    } finally {
      if (cancelador.current === control) { cancelador.current = null; setOcupado('') }
    }
  }

  async function verificar() {
    const control = new AbortController()
    cancelador.current = control
    setError('')
    setOcupado(`Verificando ${piezasDelPedido.length} ${piezasDelPedido.length === 1 ? 'pieza' : 'piezas'}...`)
    try {
      const r = await enTandas(piezasDelPedido, 3, (p, i) => verificarPieza(p, i, cambios, control.signal), control.signal)
      if (control.signal.aborted) return
      setVerificadas(r)
      setPaso(2)
      guardar({
        asunto: cadena?.asunto || '', info: cadena?.info, archivo: cadena?.archivo,
        piezasDelPedido, cambios, avisos, resumen: resumenPedido, costoArmado,
        verificadas: r.map(({ nombre, url, resultados, costo, avisoIa, error: err }) => ({ nombre, url, resultados, costo, avisoIa, error: err })),
      })
    } finally {
      if (cancelador.current === control) { cancelador.current = null; setOcupado('') }
    }
  }

  async function recuperar() {
    const g = guardado
    if (!g) return
    vaciar()
    setCadena({ asunto: g.asunto, info: g.info, archivo: g.archivo, texto: '', imagenes: [], imagenesOmitidas: 0, recuperada: true })
    setCambios(g.cambios)
    setAvisos(g.avisos)
    setResumenPedido(g.resumen)
    setCostoArmado(g.costoArmado || 0)
    setPiezasDelPedido(g.piezasDelPedido)
    proximoId.current = Math.max(0, ...g.cambios.map(c => Number(c.id) || 0)) + 1
    if (!g.verificadas) return setPaso(1)
    const control = new AbortController()
    cancelador.current = control
    setOcupado('Recuperando las piezas...')
    try {
      const completas = await enTandas(g.verificadas, 3, async p => {
        try { return { ...p, ...(await traerPieza(p.url, control.signal)) } } catch { return { ...p, html: '', texto: '', links: [], imagenes: [] } }
      }, control.signal)
      if (control.signal.aborted) return
      setVerificadas(completas)
      setPaso(2)
    } finally {
      if (cancelador.current === control) { cancelador.current = null; setOcupado('') }
    }
  }

  function descartarGuardado() {
    try { localStorage.removeItem(CLAVE_GUARDADO) } catch { /* sin almacenamiento */ }
    setGuardado(null)
  }

  // Cualquier cambio en la lista deja viejo el resultado anterior.
  function editarCambios(fn) {
    setCambios(fn)
    setVerificadas(null)
  }

  const habilitado = [true, piezasDelPedido.length > 0, verificadas !== null]

  return (
    <div className="rp-root">
      <header className="rp-header">
        <div>
          <h1 className="rp-titulo">
            {paso === 0 && 'Revisión de pedido'}
            {paso === 1 && 'Esto es lo que entendí que se pidió'}
            {paso === 2 && (cadena?.asunto?.replace(/^(re|fwd?|rv):\s*/i, '') || 'Resultado')}
          </h1>
          <p className="rp-subtitulo">
            {paso === 0 && 'Verificá que todo lo que se pidió en la cadena esté aplicado en las piezas.'}
            {paso === 1 && 'Corregí o borrá lo que esté mal antes de verificar.'}
            {paso === 2 && verificadas && resumenGeneral(verificadas)}
          </p>
        </div>
        <div className="rp-header-acciones">
          {(cadena || ocupado) && (
            <button type="button" className="rp-btn-sec" onClick={reiniciar}>
              <RotateCcw size={15} />Empezar de nuevo
            </button>
          )}
          <nav className="rp-pasos" aria-label="Pasos">
            {PASOS.map((nombre, i) => (
              <button
                key={nombre}
                type="button"
                className={`rp-paso${i === paso ? ' activo' : ''}`}
                disabled={!habilitado[i] || !!ocupado}
                aria-current={i === paso ? 'step' : undefined}
                onClick={() => setPaso(i)}
              >
                {i + 1} {nombre}
              </button>
            ))}
          </nav>
        </div>
      </header>

      {error && <p className="rp-error" role="alert">{error}</p>}

      {paso === 0 && (
        <PasoCadena
          cadena={cadena}
          piezas={piezas}
          ocupado={ocupado}
          guardado={guardado}
          onCadena={cargarCadena}
          onPiezas={setPiezas}
          onSeguir={armar}
          onCancelar={cancelar}
          onRecuperar={recuperar}
          onDescartarGuardado={descartarGuardado}
        />
      )}
      {paso === 1 && (
        <PasoPedido
          piezas={piezasDelPedido}
          cambios={cambios}
          avisos={avisos}
          resumen={resumenPedido}
          costo={costoArmado}
          ocupado={ocupado}
          onCambios={editarCambios}
          nuevoId={() => String(proximoId.current++)}
          onVerificar={verificar}
          onCancelar={cancelar}
        />
      )}
      {paso === 2 && verificadas && <PasoResultado piezas={verificadas} />}
    </div>
  )
}

function resumenGeneral(piezas) {
  const conError = piezas.filter(p => p.error).length
  const conFaltas = piezas.filter(p => p.resultados.some(r => r.estado === 'falta')).length
  const partes = [`${piezas.length - conError} ${piezas.length - conError === 1 ? 'pieza verificada' : 'piezas verificadas'}`]
  if (conFaltas) partes.push(`${conFaltas} ${conFaltas === 1 ? 'necesita cambios' : 'necesitan cambios'}`)
  if (conError) partes.push(`${conError} no se ${conError === 1 ? 'pudo abrir' : 'pudieron abrir'}`)
  const costo = piezas.reduce((n, p) => n + p.costo, 0)
  if (costo) partes.push(`US$ ${costo.toFixed(3).replace('.', ',')}`)
  return partes.join(' · ')
}
