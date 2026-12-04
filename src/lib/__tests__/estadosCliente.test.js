import { describe, it, expect } from 'vitest'
import { estaDelLadoDelCliente } from '@/lib/estadosCliente.js'

describe('estaDelLadoDelCliente', () => {
  it('esperando respuesta y caducado son del lado del cliente', () => {
    expect(estaDelLadoDelCliente({ estados: ['esperando_respuesta'] })).toBe(true)
    expect(estaDelLadoDelCliente({ estados: ['caducado'] })).toBe(true)
    expect(estaDelLadoDelCliente({ estados: ['en_diseno', 'caducado'] })).toBe(true)
  })
  it('el resto de los estados es nuestro', () => {
    expect(estaDelLadoDelCliente({ estados: ['en_diseno', 'validando_entregable', 'finalizado'] })).toBe(false)
    expect(estaDelLadoDelCliente({ estados: [] })).toBe(false)
    expect(estaDelLadoDelCliente({})).toBe(false)
    expect(estaDelLadoDelCliente(null)).toBe(false)
  })
})
