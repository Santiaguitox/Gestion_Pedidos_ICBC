// Trabajo en curso de "Desde pedido", en memoria del módulo: sobrevive al
// cierre y reapertura del modal (el componente se desmonta), pero no a una
// recarga de la página.
let borrador = null

export const leerBorrador = () => borrador
export const guardarBorrador = valor => { borrador = valor }
export const borrarBorrador = () => { borrador = null }
export const hayBorradorPedido = () => borrador !== null
