import { AlertTriangle, Check, X, RotateCcw } from 'lucide-react'
import { resumirResultados } from '@/lib/revision/ejecutarRevision'

const BLOQUES = [
  'estructuraHTML', 'clasesCSS', 'legal', 'links', 'dominioImagenes',
  'altImagenes', 'dimensiones', 'pesoImagenes', 'pesoHTML',
]
const MAX_ITEMS = 4

// Del resultado completo de la revisión de emails, solo lo que hay para
// comentarle al programador: errores, advertencias y ortografía.
function hallazgos(res) {
  const out = []
  for (const k of BLOQUES) {
    const b = res[k]
    if (!b || b.ok) continue
    out.push({
      clave: k,
      titulo: b.tipo,
      grave: !b.advertencia,
      detalle: b.detalle,
      items: [...(b.checks || []).filter(c => !c.ok), ...(b.ia?.checks || []).filter(c => !c.ok)],
    })
  }
  const obsoletas = res.resumenTemplates || []
  if (obsoletas.length) {
    out.push({
      clave: 'obsoletas',
      titulo: 'Estructuras obsoletas detectadas',
      grave: true,
      detalle: '',
      items: obsoletas.flatMap(t => t.errores.map(e => ({ detalle: `${e.tipo}: ${e.detalle}`, ref: e.ref }))),
    })
  }
  const orto = [...(res.ortografia?.hallazgos || []), ...(res.ortografia?.obsoletos || [])]
  if (orto.length) out.push({ clave: 'ortografia', titulo: 'Ortografía y redacción', grave: false, detalle: '', items: orto })
  return out.sort((a, b) => b.grave - a.grave)
}

export function AnalisisCorto({ analisis, onAnalizar, onIr }) {
  if (!analisis || analisis.estado === 'cargando') {
    return (
      <div className="rp-analisis-estado" aria-live="polite">
        <span className="rp-spinner" aria-hidden="true" />
        {analisis?.mensaje || 'Analizando el código de la pieza...'}
      </div>
    )
  }
  if (analisis.estado === 'error') {
    return (
      <div className="rp-analisis-estado">
        <span>No se pudo analizar la pieza.</span>
        <button type="button" className="rp-btn-sec" onClick={onAnalizar}><RotateCcw size={14} />Reintentar</button>
      </div>
    )
  }

  const { ok, total } = resumirResultados(analisis.resultados)
  const lista = hallazgos(analisis.resultados)
  return (
    <>
      <div className="rp-analisis-puntaje">
        <strong>{ok}<span>/ {total}</span></strong> pruebas superadas
      </div>
      {!lista.length && (
        <div className="rp-analisis-ok"><Check size={16} strokeWidth={3} />No hay nada para comentarle al programador.</div>
      )}
      {lista.map(h => {
        const Icono = h.grave ? X : AlertTriangle
        return (
          <div key={h.clave} className={`rp-hallazgo ${h.grave ? 'grave' : 'aviso'}`}>
            <div className="rp-hallazgo-titulo"><Icono size={15} strokeWidth={2.5} />{h.titulo}</div>
            {h.detalle && <p>{h.detalle}</p>}
            {h.items.length > 0 && (
              <ul>
                {h.items.slice(0, MAX_ITEMS).map((it, i) => {
                  const texto = typeof it === 'string' ? it : it.detalle
                  const ref = typeof it === 'string' ? null : it.ref
                  return (
                    <li key={i}>
                      {ref
                        ? <button type="button" title="Ver en la pieza" onClick={() => onIr(ref)}>{texto}</button>
                        : texto}
                    </li>
                  )
                })}
                {h.items.length > MAX_ITEMS && <li className="rp-hallazgo-mas">y {h.items.length - MAX_ITEMS} más</li>}
              </ul>
            )}
          </div>
        )
      })}
    </>
  )
}
