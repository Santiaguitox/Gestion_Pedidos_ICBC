// Estados en los que el pedido está del lado del cliente: no hay nada
// pendiente de nuestra parte. El filtro "Nuestros" del Dashboard los oculta.
// (Las estadísticas de tiempo de espera usan solo 'esperando_respuesta':
// ver las funciones SQL de estadísticas.)
//
// Módulo puro.
export const ESTADOS_DEL_LADO_DEL_CLIENTE = ['esperando_respuesta', 'caducado']

export const estaDelLadoDelCliente = pedido =>
  (pedido?.estados ?? []).some(e => ESTADOS_DEL_LADO_DEL_CLIENTE.includes(e))
