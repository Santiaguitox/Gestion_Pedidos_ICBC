import { useRef, useState } from 'react'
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

async function verificarPieza(piezaBase, indice, cambios) {
  try {
    const pieza = { ...piezaBase, ...(await traerPieza(piezaBase.url)) }
    const propios = cambios.filter(c => aplicaA(c, indice))
    const { resultados, paraIa } = verificarPorCodigo(propios, pieza)
    let costo = 0
    let avisoIa = ''
    let deIa = []
    if (paraIa.length) {
      let respuesta = []
      try {
        const r = await consultarCambios({ pieza, cambios: paraIa })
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
async function enTandas(items, cantidad, fn) {
  const salida = new Array(items.length)
  let siguiente = 0
  await Promise.all(Array.from({ length: Math.min(cantidad, items.length) }, async () => {
    while (siguiente < items.length) {
      const i = siguiente++
      salida[i] = await fn(items[i], i)
    }
  }))
  return salida
}

export default function RevisionPedido() {
  useDocumentTitle('Revisión de pedido')
  const [paso, setPaso] = useState(0)
  const [cadena, setCadena] = useState(null) // { archivo, asunto, texto, imagenes, imagenesOmitidas }
  const [piezas, setPiezas] = useState([])
  const [cambios, setCambios] = useState([])
  const [avisos, setAvisos] = useState([])
  const [resumenPedido, setResumenPedido] = useState('')
  const [piezasDelPedido, setPiezasDelPedido] = useState([])
  const [verificadas, setVerificadas] = useState(null)
  const [costoArmado, setCostoArmado] = useState(0)
  const [ocupado, setOcupado] = useState('')
  const [error, setError] = useState('')
  const proximoId = useRef(1)

  function cargarCadena(nueva, detectadas) {
    setCadena(nueva)
    setPiezas(detectadas)
    setCambios([])
    setAvisos([])
    setResumenPedido('')
    setPiezasDelPedido([])
    setVerificadas(null)
    setError('')
  }

  async function armar() {
    const elegidas = piezas.filter(p => p.seleccionada).map(({ url, nombre }) => ({ url, nombre }))
    setError('')
    setOcupado('Leyendo la cadena y sus imágenes. Puede tardar un par de minutos.')
    try {
      const r = await armarPedido({ cadena: cadena.texto, piezas: elegidas, imagenes: cadena.imagenes })
      const nuevos = anclarCambios(r.cambios, cadena.texto).map(c => ({ ...c, id: String(proximoId.current++) }))
      setCambios(nuevos)
      setAvisos(r.avisos)
      setResumenPedido(r.resumen || '')
      setCostoArmado(r.costo)
      setPiezasDelPedido(elegidas)
      setVerificadas(null)
      setPaso(1)
    } catch (e) {
      setError(e.message)
    } finally {
      setOcupado('')
    }
  }

  async function verificar() {
    setError('')
    setOcupado(`Verificando ${piezasDelPedido.length} ${piezasDelPedido.length === 1 ? 'pieza' : 'piezas'}...`)
    try {
      const r = await enTandas(piezasDelPedido, 3, (p, i) => verificarPieza(p, i, cambios))
      setVerificadas(r)
      setPaso(2)
    } finally {
      setOcupado('')
    }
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
      </header>

      {error && <p className="rp-error" role="alert">{error}</p>}

      {paso === 0 && (
        <PasoCadena
          cadena={cadena}
          piezas={piezas}
          ocupado={ocupado}
          onCadena={cargarCadena}
          onPiezas={setPiezas}
          onSeguir={armar}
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
