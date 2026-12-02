// Filas que se registran en el Sheet de pedidos.
//
// Cada fila es UN envío (un día y hora). El campo "Cantidad envíos" del
// formulario cuenta el total del pedido, así que si se copiara tal cual en
// cada fila, 3 filas registrarían 3 envíos cada una (9 en total). Con varias
// filas, cada una lleva 1. Con una sola fila se respeta el valor del
// formulario (puede ser un envío a dos bases en el mismo horario, o 0 si no
// hay programación).
//
// Módulo puro.
export function conCantidadPorFila(filas) {
  if (!Array.isArray(filas) || filas.length <= 1) return filas
  return filas.map(f => ({ ...f, cantidad_envios: '1' }))
}
