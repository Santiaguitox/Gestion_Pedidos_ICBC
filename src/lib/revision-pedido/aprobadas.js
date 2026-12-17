import { supabase } from '@/lib/supabase'
import { idPieza } from '@/lib/revision-pedido/versiones'

// Ids (query string) de las piezas que ya figuran aprobadas en algún pedido.
// Si la consulta falla devuelve vacío: es una ayuda, no bloquea nada.
export async function buscarAprobadas(piezas) {
  try {
    const filtros = piezas
      .map(p => idPieza(p.url).replace(/^\?/, ''))
      .filter(s => /^[A-Za-z0-9+/=_-]{12,}$/.test(s))
      .map(s => `link_online.ilike.%${s}%`)
    if (!filtros.length) return new Set()
    const { data, error } = await supabase.from('entregable').select('link_online').eq('aprobado', true).or(filtros.join(','))
    if (error || !data) return new Set()
    return new Set(data.map(d => idPieza(d.link_online)))
  } catch {
    return new Set()
  }
}
