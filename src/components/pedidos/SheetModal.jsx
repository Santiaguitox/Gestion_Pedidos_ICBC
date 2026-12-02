import { useState, useRef } from 'react'
import { DatePicker } from '@/components/ui/DatePicker'
import { ConfirmModal } from '@/components/ui/ConfirmModal'
import { X, Plus, Trash2 } from 'lucide-react'
import { format } from 'date-fns'
import { es } from 'date-fns/locale'
import { conCantidadPorFila } from '@/lib/sheetFilas'

const TIPOS_ENVIO_LABELS = { test: 'Test', real: 'Real', otro: 'Otro' }

function nuevoHorario() {
  return { id: `horario-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, dia: '', hora: '' }
}

function nuevoGrupo() {
  return { id: `grupo-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, piezaIds: [], horarios: [nuevoHorario()] }
}

// Una repetición "cuenta" (para el total de envíos y para lo que
// efectivamente se registra en el Sheet) solo si tiene día Y hora
// cargados. Una fila a medio completar no es un envío todavía.
function esHorarioCompleto(h) {
  return !!(h.dia && h.hora?.trim())
}

// Lista de día/horario de UN grupo (o del envío único, si no hay
// múltiples piezas) — cada elemento es una "repetición": el mismo
// envío/grupo de piezas, registrado en el Sheet en otro día/horario
// distinto. Se usa tanto suelta (modo "mismo día"/envío único) como
// dentro de FilaGrupo (modo "varía por pieza").
function ListaHorarios({ horarios, onChange }) {
  function actualizar(id, campo, valor) {
    onChange(horarios.map(h => h.id === id ? { ...h, [campo]: valor } : h))
  }
  function eliminar(id) {
    onChange(horarios.filter(h => h.id !== id))
  }
  function agregar() {
    onChange([...horarios, nuevoHorario()])
  }

  return (
    <div className="sheet-horarios-wrap">
      {horarios.map((h, i) => (
        <div key={h.id} className="sheet-grid-2 sheet-horario-fila">
          <div className="sheet-field">
            <label className="field-label">{i === 0 ? 'Día de programación' : `Repetición ${i}`}</label>
            <DatePicker value={h.dia} onChange={val => actualizar(h.id, 'dia', val)} placeholder="Seleccionar fecha…" />
          </div>
          <div className="sheet-field sheet-horario-hora-row">
            <label className="field-label">Hora programación</label>
            <div className="sheet-horario-hora-input">
              <input value={h.hora} onChange={e => actualizar(h.id, 'hora', e.target.value)} placeholder="HH:MM" maxLength={5} />
              {horarios.length > 1 && (
                <button type="button" className="sheet-grupo-eliminar" onClick={() => eliminar(h.id)} title="Quitar esta repetición">
                  <Trash2 size={14} />
                </button>
              )}
            </div>
          </div>
        </div>
      ))}
      <button type="button" className="sheet-btn-agregar-grupo" onClick={agregar}>
        <Plus size={14} /> Agregar repetición
      </button>
    </div>
  )
}

// Selector de piezas + lista de día/horario para UN grupo. Las piezas
// ya asignadas a OTRO grupo no aparecen como opción acá — cada pieza
// sigue perteneciendo a un solo grupo a la vez (eso no cambia). Lo que
// sí puede repetirse es el DÍA/HORARIO dentro de un mismo grupo, vía
// ListaHorarios — así una pieza (o un conjunto de piezas) puede quedar
// registrada en el Sheet más de una vez, en fechas distintas.
function FilaGrupo({ grupo, piezasDisponibles, onChange, onEliminar, puedeEliminar }) {
  function togglePieza(id) {
    const yaEsta = grupo.piezaIds.includes(id)
    onChange({ ...grupo, piezaIds: yaEsta ? grupo.piezaIds.filter(p => p !== id) : [...grupo.piezaIds, id] })
  }

  return (
    <div className="sheet-grupo-card">
      <div className="sheet-grupo-header">
        <div style={{ flex: 1 }}>
          <ListaHorarios horarios={grupo.horarios} onChange={horarios => onChange({ ...grupo, horarios })} />
        </div>
        <button type="button" className="sheet-grupo-eliminar" onClick={onEliminar} disabled={!puedeEliminar} title="Eliminar grupo">
          <Trash2 size={14} />
        </button>
      </div>
      <div className="sheet-field">
        <label className="field-label">
          {grupo.piezaIds.length > 0 ? 'Piezas en este grupo' : 'Elegí cuáles van en este grupo'}
        </label>
        {grupo.piezaIds.length === 0 && piezasDisponibles.length > 0 && (
          <span className="sheet-grupo-piezas-hint">Ninguna pieza está asignada todavía — tocá para sumarlas a este grupo.</span>
        )}
        <div className="sheet-grupo-piezas">
          {piezasDisponibles.length === 0 && grupo.piezaIds.length === 0 && (
            <span className="sheet-grupo-piezas-vacio">No quedan piezas libres para asignar.</span>
          )}
          {piezasDisponibles.map(p => (
            <label key={p.id} className="sheet-grupo-pieza-chip">
              <input type="checkbox" checked={grupo.piezaIds.includes(p.id)} onChange={() => togglePieza(p.id)} />
              {p.nombre_pieza}
            </label>
          ))}
        </div>
      </div>
    </div>
  )
}

export function SheetModal({ pedido, entregables, onClose, onConfirm }) {
  const primeraAprobacion = entregables.find(e => e.aprobado_at)
  const fechaAprobRef = primeraAprobacion ? new Date(primeraAprobacion.aprobado_at) : new Date()
  const piezasConNombre = entregables.filter(e => e.nombre_pieza)
  const tieneMultiplesPiezas = piezasConNombre.length > 1

  const [data, setData] = useState({
    nombre_campana:    pedido.asunto ?? '',
    // Si se cargó la fecha/hora real en que el cliente hizo el pedido
    // (PedidoForm, checkbox "El cliente lo pidió en otro momento"), se
    // usa esa — es la que realmente se quiere dejar registrada en el
    // Sheet. Si no se cargó (caso normal, pedido cargado apenas llega),
    // sigue exactamente como antes: la fecha/hora en que se creó el
    // registro en la app. Ambos campos se cargan siempre juntos (ver
    // validación en PedidoForm), así que alcanza con chequear la fecha.
    fecha_pedido:      pedido.fecha_pedido_cliente
      ? format(new Date(pedido.fecha_pedido_cliente + 'T00:00:00'), "dd/MM/yyyy", { locale: es })
      : format(new Date(pedido.created_at), "dd/MM/yyyy", { locale: es }),
    hora_pedido:       pedido.fecha_pedido_cliente
      ? pedido.hora_pedido_cliente
      : format(new Date(pedido.created_at), "HH:mm", { locale: es }),
    descripcion:       pedido.descripcion ?? '',
    instancia:         pedido.instancia ?? '',
    fecha_aprobacion:  format(fechaAprobRef, "yyyy-MM-dd"),
    hora_aprobacion:   format(fechaAprobRef, "HH:mm", { locale: es }),
    cantidad_envios:   String(pedido.cantidad_envios ?? piezasConNombre.length),
    aclaraciones:      pedido.tipo_envio === 'otro' ? (pedido.tipo_envio_otro ?? '') : (TIPOS_ENVIO_LABELS[pedido.tipo_envio] ?? ''),
    dia_programacion:  pedido.fecha_programacion ?? '',
    hora_programacion: pedido.hora_programacion ?? '',
    fueraDeHora:       false,
  })
  // Solo relevante si hay 2+ piezas: 'mismo' (1 solo grupo implícito
  // para todo el pedido) o 'distinto' (editor de grupos, 1 pieza no
  // puede estar en 2 grupos a la vez). Con 0/1 pieza no hay nada que
  // "variar por pieza", así que ni se muestra este toggle — se usa
  // siempre el envío único (horariosUnico) de más abajo.
  const [modoProgramacion, setModoProgramacion] = useState('mismo')
  // Día/horario(s) del envío único — usado cuando modoProgramacion es
  // 'mismo', o directamente siempre que no haya múltiples piezas. Es
  // una lista (no un solo par día/hora) para poder cargar
  // repeticiones: mismas piezas, mismo resto de datos, pero registrado
  // en el Sheet en más de un día/horario.
  const [horariosUnico, setHorariosUnico] = useState([nuevoHorario()])
  const [grupos, setGrupos] = useState([nuevoGrupo()])
  const [confirmPendientes, setConfirmPendientes] = useState(null) // array de avisos, o null
  const [errorSinFilas, setErrorSinFilas] = useState(false)
  const [saving, setSaving] = useState(false)
  // Caso "entregable = HTML suelto": el cliente lo envía por su propia
  // plataforma, no hay día/hora de programación que cargar. Con esto
  // tildado se ignora por completo la sección de horarios/grupos (sigue
  // montada por debajo con sus valores por defecto, pero no se muestra
  // ni se usa) y armarFilas() registra una única fila con
  // dia_programacion/hora_programacion vacíos.
  const [sinProgramacion, setSinProgramacion] = useState(false)
  // true desde que el usuario tipea "Cantidad envíos" a mano. Mientras
  // esté en true, el recálculo automático de más abajo NO pisa el
  // valor — antes bastaba con completar día/hora DESPUÉS de haber
  // escrito la cantidad (el orden natural de llenado del formulario)
  // para que el contador la sobreescribiera con 1 (o con 0 al
  // borrar/re-tipear la hora), y si no se notaba quedaba mal
  // registrada en la planilla.
  const [cantidadManual, setCantidadManual] = useState(false)
  // Valor de cantidad_envios al momento de tildar "sin programación" —
  // para restaurarlo tal cual al destildar, en vez de pisarlo con el
  // contador (misma filosofía que el ajuste automático: solo se pisa lo
  // que el propio código escribió, acá el '0' del tilde).
  const cantidadPreSinProgRef = useRef(null)
  const set = (k, v) => setData(d => ({ ...d, [k]: v }))

  function toggleSinProgramacion(checked) {
    setSinProgramacion(checked)
    // El toggle resetea la marca de edición manual: es un cambio de
    // modo explícito y el ajuste automático queda re-armado (la regla
    // de "solo pisa su propio valor" sigue protegiendo cualquier valor
    // restaurado que difiera del contador).
    setCantidadManual(false)
    if (checked) {
      // Sin envío programado no hay "cantidad de envíos" real — se
      // resetea a 0 pero queda editable por si el usuario la quiere
      // ajustar a mano. Se guarda el valor previo para restaurarlo si
      // destilda. Aclaraciones se deja tal cual está — sin autocompletar
      // nada, el usuario decide si quiere aclarar algo.
      cantidadPreSinProgRef.current = data.cantidad_envios
      set('cantidad_envios', '0')
      setErrorSinFilas(false)
    } else {
      const campoActual = String(data.cantidad_envios ?? '').trim()
      if (campoActual !== '0' && campoActual !== '') {
        // El usuario escribió una cantidad ESTANDO tildado (pisando el
        // '0' del tilde) — misma regla que en todos lados: un valor del
        // usuario no se pisa; la restauración solo repone lo que el
        // propio tilde escribió. ('0' es indistinguible del '0' del
        // tilde, así que se trata como del tilde y se restaura.)
        cantidadPreSinProgRef.current = null
      } else if (cantidadPreSinProgRef.current != null) {
        // Al volver a habilitar la programación se restaura lo que
        // había antes del tilde (prefill del pedido o valor tipeado) —
        // su procedencia no cambia, así que ultimoValorAuto queda
        // como estaba: si lo restaurado era del usuario, sigue
        // protegido; si era del propio auto, sigue siendo pisable.
        set('cantidad_envios', cantidadPreSinProgRef.current)
        cantidadPreSinProgRef.current = null
      } else {
        // Sin nada guardado se cae al contador, y ESO sí es una
        // escritura del auto: se registra en el ref para que pueda
        // seguir ajustándola.
        setUltimoValorAuto(String(totalEnviosConfigurados))
        set('cantidad_envios', String(totalEnviosConfigurados))
      }
    }
  }

  const usaEnvioUnico = modoProgramacion === 'mismo' || !tieneMultiplesPiezas

  // "Cantidad envíos" = cantidad de día/horario COMPLETOS configurados
  // (cada combinación día+hora completa que se va a registrar en el
  // Sheet cuenta como 1 envío), sin importar cuántas piezas haya ni el
  // modo. Una repetición a medio completar no suma acá — recién cuenta
  // cuando tiene día y hora cargados. Se recalcula en tiempo real cada
  // vez que se agrega/quita/completa una repetición o un grupo; si el
  // usuario lo edita a mano y no vuelve a tocar día/horario, su valor
  // manual queda tal cual. Irrelevante cuando sinProgramacion está
  // activo (la sección que la alimenta ni se muestra).
  const totalEnviosConfigurados = usaEnvioUnico
    ? horariosUnico.filter(esHorarioCompleto).length
    : grupos.filter(g => g.piezaIds.length > 0).reduce((acc, g) => acc + g.horarios.filter(esHorarioCompleto).length, 0)

  // Ajuste durante el render (mismo patrón que usePedidos.js para
  // prevFiltrosKey): en vez de un useEffect que llama setState en su
  // cuerpo (dispara un render en cascada), se compara contra el valor
  // del render anterior y se ajusta ahí mismo — React re-corre el
  // render con el estado nuevo antes de pintar.
  //
  // REGLA: el recálculo automático solo puede pisar (a) el valor
  // EXACTO que él mismo escribió la última vez — guardado literal en
  // ultimoValorAuto (estado), null = nunca escribió — o (b) un campo vacío.
  // Cualquier otro valor se respeta, venga de donde venga. Esto cierra
  // los TRES caminos por los que el contador pisaba un valor del
  // usuario:
  //   1. tipeado dentro del modal (cubierto además por cantidadManual) —
  //      primer reporte del bug;
  //   2. PREFILLADO al abrir: pedido.cantidad_envios o, si está vacía,
  //      la cantidad de piezas del entregable — el usuario llegaba con
  //      2 en el campo sin haber tipeado nada, y al completar el primer
  //      día/hora el contador (0→1) lo pisaba. Segundo reporte del bug
  //      (caso real: prefill por piezas cargadas);
  //   3. COINCIDENCIA: comparar contra el contador anterior (la regla
  //      previa a esta) pisaba un valor del usuario que casualmente
  //      fuera igual al total configurado — ej. prefill 2, dos
  //      repeticiones cargadas, y al borrar una el "2" del usuario se
  //      confundía con el "2" del contador. ultimoValorAuto guarda lo
  //      que el auto escribió DE VERDAD, no lo que podría haber
  //      escrito. Es estado y no ref a propósito: este bloque corre en
  //      fase de render y react-hooks/refs prohíbe (con razón) tocar
  //      refs ahí — actualizar estado dentro del ajuste es el patrón
  //      sancionado que ya usa prevTotalEnvios.
  // El costo aceptado: con un valor ajeno en el campo el contador no
  // sincroniza solo nunca (el gesto para reactivarlo es explícito:
  // vaciar el campo). El error de "sin filas" se limpia siempre que
  // aparezca al menos un horario completo, sea cual sea la cantidad.
  const [ultimoValorAuto, setUltimoValorAuto] = useState(null)
  const [prevTotalEnvios, setPrevTotalEnvios] = useState(totalEnviosConfigurados)
  if (prevTotalEnvios !== totalEnviosConfigurados) {
    const campo = String(data.cantidad_envios ?? '').trim()
    setPrevTotalEnvios(totalEnviosConfigurados)
    if (!cantidadManual && (campo === ultimoValorAuto || campo === '')) {
      setUltimoValorAuto(String(totalEnviosConfigurados))
      set('cantidad_envios', String(totalEnviosConfigurados))
    }
    if (totalEnviosConfigurados > 0) setErrorSinFilas(false)
  }

  function actualizarGrupo(id, nuevo) {
    setGrupos(gs => gs.map(g => g.id === id ? nuevo : g))
  }
  function eliminarGrupo(id) {
    setGrupos(gs => gs.filter(g => g.id !== id))
  }
  function agregarGrupo() {
    setGrupos(gs => [...gs, nuevoGrupo()])
  }

  function piezasAsignadasEnOtroGrupo(grupoId) {
    return new Set(grupos.filter(g => g.id !== grupoId).flatMap(g => g.piezaIds))
  }

  function piezasSinAsignar() {
    const asignadas = new Set(grupos.flatMap(g => g.piezaIds))
    return piezasConNombre.filter(p => !asignadas.has(p.id))
  }

  // Arma el array de "filas" a registrar en el Sheet:
  //   - Envío único (mismo día para todo el pedido, o 0/1 pieza): 1
  //     fila por cada horario cargado en horariosUnico — normalmente 1,
  //     más si se agregaron repeticiones.
  //   - Grupos por pieza ("varía por pieza"): 1 fila por cada
  //     combinación grupo × horario de ese grupo. Todos los campos del
  //     formulario se repiten igual entre filas, solo cambia
  //     dia_programacion/hora_programacion.
  //
  // Si quedaron piezas sin asignar a ningún grupo (el usuario decidió
  // continuar igual ante el aviso), 'aclaraciones' suma un aviso de qué
  // piezas quedaron afuera — concatenado al final de lo que el usuario
  // ya haya escrito ahí, para no perder ese texto. 'cantidad_envios' no
  // necesita ajuste acá: ya viene bien calculado en tiempo real más
  // arriba (totalEnviosConfigurados ya excluye a las piezas huérfanas,
  // porque nunca llegaron a sumar en ningún grupo). Las repeticiones
  // incompletas (sin día u hora) se descartan acá — nunca llegan a
  // convertirse en una fila del Sheet.
  function armarFilas() {
    const fechaAprobFmt = data.fecha_aprobacion ? format(new Date(data.fecha_aprobacion + 'T00:00:00'), "dd/MM/yyyy") : ''
    const base = { ...data, fecha_aprobacion: fechaAprobFmt }
    const fmtDia = dia => dia ? format(new Date(dia + 'T00:00:00'), "dd/MM/yyyy") : ''

    // Sin programación: 1 sola fila, sin día/hora — la Sheets API
    // acepta strings vacíos en esas columnas sin problema.
    if (sinProgramacion) {
      return [{ ...base, dia_programacion: '', hora_programacion: '' }]
    }

    if (usaEnvioUnico) {
      return horariosUnico.filter(esHorarioCompleto).map(h => ({
        ...base,
        dia_programacion: fmtDia(h.dia),
        hora_programacion: h.hora,
      }))
    }

    const huerfanas = piezasSinAsignar()
    const avisoHuerfanas = huerfanas.length > 0
      ? `No se mandó: ${huerfanas.map(p => p.nombre_pieza).join(', ')}`
      : null
    const aclaracionesFinal = avisoHuerfanas
      ? (base.aclaraciones?.trim() ? `${base.aclaraciones.trim()} — ${avisoHuerfanas}` : avisoHuerfanas)
      : base.aclaraciones

    return grupos
      .filter(g => g.piezaIds.length > 0)
      .flatMap(g => g.horarios.filter(esHorarioCompleto).map(h => ({
        ...base,
        aclaraciones: aclaracionesFinal,
        dia_programacion: fmtDia(h.dia),
        hora_programacion: h.hora,
      })))
  }

  // Junta en un solo array los avisos que ameritan preguntar "¿continuar
  // igual?" antes de guardar: repeticiones sin día/hora completos (se
  // van a descartar) y, si aplica, piezas sin ningún grupo asignado.
  function construirAvisosPendientes() {
    if (sinProgramacion) return []
    const avisos = []

    const incompletos = usaEnvioUnico
      ? horariosUnico.filter(h => !esHorarioCompleto(h)).length
      : grupos.filter(g => g.piezaIds.length > 0).reduce((acc, g) => acc + g.horarios.filter(h => !esHorarioCompleto(h)).length, 0)
    if (incompletos > 0) {
      avisos.push(`${incompletos} repetición${incompletos > 1 ? 'es' : ''} sin día u hora completos (no se van a registrar)`)
    }

    if (!usaEnvioUnico) {
      const huerfanas = piezasSinAsignar()
      if (huerfanas.length > 0) {
        avisos.push(`Piezas sin grupo asignado: ${huerfanas.map(p => p.nombre_pieza).join(', ')}`)
      }
    }

    return avisos
  }

  async function handleConfirm() {
    setErrorSinFilas(false)
    if (!sinProgramacion && totalEnviosConfigurados === 0) {
      setErrorSinFilas(true)
      return
    }
    const avisos = construirAvisosPendientes()
    if (avisos.length > 0) {
      setConfirmPendientes(avisos)
      return
    }
    await ejecutarConfirm()
  }

  async function ejecutarConfirm() {
    setSaving(true)
    setConfirmPendientes(null)
    await onConfirm(conCantidadPorFila(armarFilas()))
    setSaving(false)
  }

  return (
    <div className="modal-overlay">
      <div className="modal" style={{ maxWidth: '560px' }}>
        <div className="modal-header">
          <div>
            <h2 className="modal-title">Registrar en Google Sheets</h2>
            {pedido?.asunto && (
              <p className="text-muted-sm" style={{ margin: '2px 0 0' }}>{pedido.asunto}</p>
            )}
          </div>
          <button onClick={onClose} className="modal-close"><X size={18} /></button>
        </div>
        <div className="modal-body">
          <p className="text-muted-sm" style={{ marginBottom: '0.75rem' }}>Revisá y editá los datos antes de confirmar el registro.</p>
          <div className="flex flex-col gap-5">

            <div className="flex flex-col gap-2">
              <div className="sheet-section-header-left">
                <span className="sheet-section-badge">1</span>
                <span className="sheet-section-title">Datos del pedido</span>
              </div>
              <div className="flex flex-col gap-2">
                <div className="sheet-field">
                  <label className="field-label">Nombre de campaña</label>
                  <input value={data.nombre_campana} onChange={e => set('nombre_campana', e.target.value)} placeholder="Nombre de campaña…" />
                </div>
                <div className="sheet-field">
                  <label className="field-label">Descripción</label>
                  <input value={data.descripcion} onChange={e => set('descripcion', e.target.value)} placeholder="Descripción…" />
                </div>
                <div className="sheet-grid-2">
                  <div className="sheet-field">
                    <label className="field-label">Fecha pedido</label>
                    <input value={data.fecha_pedido} onChange={e => set('fecha_pedido', e.target.value)} placeholder="Fecha pedido…" />
                  </div>
                  <div className="sheet-field">
                    <label className="field-label">Hora pedido</label>
                    <input value={data.hora_pedido} onChange={e => set('hora_pedido', e.target.value)} placeholder="HH:MM" maxLength={5} />
                  </div>
                </div>
                <div className="sheet-grid-2">
                  <div className="sheet-field">
                    <label className="field-label">Instancia</label>
                    <input value={data.instancia} onChange={e => set('instancia', e.target.value)} placeholder="Instancia…" />
                  </div>
                  <div className="sheet-field">
                    <label className="field-label">Cantidad envíos</label>
                    <input
                      value={data.cantidad_envios}
                      onChange={e => {
                        // Tipear un valor marca la cantidad como editada a mano
                        // (el recálculo automático deja de pisarla); VACIAR el
                        // campo levanta la marca — es el gesto explícito de
                        // "volvé a contar vos", coherente con la regla del
                        // ajuste (un campo vacío es pisable) y con su
                        // comentario ("borrar el campo vuelve a habilitar el
                        // auto"), que sin esto quedaba bloqueado por el flag.
                        setCantidadManual(e.target.value.trim() !== '')
                        set('cantidad_envios', e.target.value)
                      }}
                      placeholder="Cantidad…"
                    />
                    {!sinProgramacion && totalEnviosConfigurados > 1 && (
                      <p className="ap-hint" style={{ margin: '4px 0 0' }}>
                        Se registran {totalEnviosConfigurados} filas; cada una va con 1 envío.
                      </p>
                    )}
                  </div>
                </div>
                <div className="sheet-grid-2">
                  <div className="sheet-field">
                    <label className="field-label">Fecha aprobación</label>
                    <DatePicker value={data.fecha_aprobacion} onChange={val => set('fecha_aprobacion', val)} placeholder="Seleccionar fecha…" />
                  </div>
                  <div className="sheet-field">
                    <label className="field-label">Hora aprobación</label>
                    <input value={data.hora_aprobacion} onChange={e => set('hora_aprobacion', e.target.value)} placeholder="HH:MM" maxLength={5} />
                  </div>
                </div>
                <div className="sheet-field">
                  <label className="field-label">Aclaraciones</label>
                  <input value={data.aclaraciones} onChange={e => set('aclaraciones', e.target.value)} placeholder="Aclaraciones…" />
                </div>
              </div>
            </div>

            <div
              className={`sheet-mode-card${sinProgramacion ? ' activo' : ''}`}
              role="switch"
              aria-checked={sinProgramacion}
              tabIndex={0}
              onClick={() => toggleSinProgramacion(!sinProgramacion)}
              onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggleSinProgramacion(!sinProgramacion) } }}
            >
              <div className="sheet-mode-card-icon">
                <svg width="16" height="16" viewBox="0 0 18 18" fill="none"><rect x="2.5" y="4" width="13" height="11.5" rx="2" stroke="currentColor" strokeWidth="1.4" /><path d="M2.5 7.2H15.5" stroke="currentColor" strokeWidth="1.4" /><path d="M4 11.5L14 3" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" /></svg>
              </div>
              <div className="sheet-mode-card-body">
                <div className="sheet-mode-card-title">Sin programación de envío</div>
                <div className="sheet-mode-card-desc">El entregable es solo el HTML; el cliente lo envía por su propia plataforma. Oculta la sección de programación de abajo.</div>
              </div>
              <div className="sheet-switch-track"><div className="sheet-switch-thumb" /></div>
            </div>

            <div className="flex flex-col gap-2">
              <div className="sheet-section-header">
                <div className="sheet-section-header-left">
                  <span className="sheet-section-badge">2</span>
                  <span className="sheet-section-title">Programación de envío</span>
                </div>
                <span className="sheet-section-pill">Condicional</span>
              </div>

              <div className="sheet-schedule-wrap">
                <div className={`sheet-schedule-box${sinProgramacion ? ' deshabilitado' : ''}`}>
                  {errorSinFilas && !sinProgramacion && (
                    <p className="sheet-inline-warning">
                      <svg width="14" height="14" viewBox="0 0 15 15" fill="none"><path d="M7.5 1.5L14 13H1L7.5 1.5Z" stroke="#92400e" strokeWidth="1.3" strokeLinejoin="round" /><path d="M7.5 6V9.2" stroke="#92400e" strokeWidth="1.3" strokeLinecap="round" /><circle cx="7.5" cy="11.2" r="0.8" fill="#92400e" /></svg>
                      No hay ningún día u horario completo cargado — completá al menos uno para poder registrar el pedido.
                    </p>
                  )}

                  {tieneMultiplesPiezas && (
                    <div className="sheet-field">
                      <label className="field-label">¿Todas las piezas se configuran el mismo día y horario?</label>
                      <div className="sheet-toggle-mismo-dia">
                        <button type="button"
                          className={`sheet-toggle-opcion${modoProgramacion === 'mismo' ? ' activo' : ''}`}
                          onClick={() => setModoProgramacion('mismo')}>
                          Sí, mismo día y horario
                        </button>
                        <button type="button"
                          className={`sheet-toggle-opcion${modoProgramacion === 'distinto' ? ' activo' : ''}`}
                          onClick={() => setModoProgramacion('distinto')}>
                          No, varía por pieza
                        </button>
                      </div>
                    </div>
                  )}

                  {usaEnvioUnico ? (
                    <ListaHorarios horarios={horariosUnico} onChange={setHorariosUnico} />
                  ) : (
                    <div className="sheet-grupos-wrap">
                      {grupos.map(grupo => (
                        <FilaGrupo
                          key={grupo.id}
                          grupo={grupo}
                          piezasDisponibles={piezasConNombre.filter(p => !piezasAsignadasEnOtroGrupo(grupo.id).has(p.id))}
                          onChange={nuevo => actualizarGrupo(grupo.id, nuevo)}
                          onEliminar={() => eliminarGrupo(grupo.id)}
                          puedeEliminar={grupos.length > 1}
                        />
                      ))}
                      <button type="button" className="sheet-btn-agregar-grupo" onClick={agregarGrupo}>
                        <Plus size={14} /> Agregar grupo
                      </button>
                      <p className="ap-hint" style={{ margin: 0 }}>
                        Se va a registrar una fila en el Sheet por cada grupo con piezas asignadas (y una más por cada repetición de día/horario que le agregues) — el resto de los datos del pedido se repite igual en todas.
                      </p>
                    </div>
                  )}
                </div>

                {sinProgramacion && (
                  <div className="sheet-schedule-overlay">
                    <div className="sheet-schedule-overlay-pill">
                      <svg width="13" height="13" viewBox="0 0 14 14" fill="none"><circle cx="7" cy="7" r="6" stroke="var(--text-muted)" strokeWidth="1.3" /><path d="M3 3L11 11" stroke="var(--text-muted)" strokeWidth="1.3" /></svg>
                      No aplica en este modo
                    </div>
                  </div>
                )}
              </div>
            </div>

            <div
              className={`sheet-mode-card sheet-mode-card-warning${data.fueraDeHora ? ' activo' : ''}`}
              role="switch"
              aria-checked={data.fueraDeHora}
              tabIndex={0}
              onClick={() => set('fueraDeHora', !data.fueraDeHora)}
              onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); set('fueraDeHora', !data.fueraDeHora) } }}
            >
              <div className="sheet-mode-card-icon">
                <svg width="16" height="16" viewBox="0 0 18 18" fill="none"><circle cx="9" cy="9" r="6.7" stroke="currentColor" strokeWidth="1.4" /><path d="M9 5.5V9.3L11.5 10.8" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" /></svg>
              </div>
              <div className="sheet-mode-card-body">
                <div className="sheet-mode-card-title">Pedido fuera de hora</div>
                <div className="sheet-mode-card-desc">Pinta la fila en naranja dentro del Google Sheet para que el equipo lo priorice.</div>
              </div>
              <div className="sheet-switch-track"><div className="sheet-switch-thumb" /></div>
            </div>

          </div>
          <div className="modal-footer" style={{ marginTop: '1.25rem', flexDirection: 'column', alignItems: 'stretch', gap: '0.5rem' }}>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem' }}>
              <button onClick={onClose} className="btn-secondary">Cancelar</button>
              <button onClick={handleConfirm} disabled={saving} className="btn-primary"
                style={{ width: 'auto', opacity: saving ? 0.6 : 1 }}>
                {saving ? 'Registrando…' : 'Confirmar y registrar'}
              </button>
            </div>
          </div>
        </div>
      </div>

      <ConfirmModal
        open={!!confirmPendientes}
        variant="warning"
        title="Hay datos sin completar"
        message={confirmPendientes ? `${confirmPendientes.join('. ')}. ¿Continuar igual?` : ''}
        confirmLabel="Continuar igual"
        cancelLabel="Volver a completar"
        onConfirm={ejecutarConfirm}
        onCancel={() => setConfirmPendientes(null)}
      />
    </div>
  )
}
