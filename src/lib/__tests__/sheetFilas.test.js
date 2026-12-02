import { describe, it, expect } from 'vitest'
import { conCantidadPorFila } from '@/lib/sheetFilas.js'

const fila = (dia, extra = {}) => ({ nombre_campana: 'X', cantidad_envios: '3', dia_programacion: dia, hora_programacion: '8:00', ...extra })

describe('conCantidadPorFila', () => {
  it('con 3 filas, cada una registra 1 envío (no 3)', () => {
    const r = conCantidadPorFila([fila('10/12/2026'), fila('10/12/2026'), fila('23/12/2026')])
    expect(r.map(f => f.cantidad_envios)).toEqual(['1', '1', '1'])
    expect(r.map(f => f.dia_programacion)).toEqual(['10/12/2026', '10/12/2026', '23/12/2026'])
    expect(r[0].nombre_campana).toBe('X')
  })
  it('con una sola fila respeta el valor del formulario', () => {
    expect(conCantidadPorFila([fila('10/12/2026', { cantidad_envios: '2' })])[0].cantidad_envios).toBe('2')
    expect(conCantidadPorFila([fila('', { cantidad_envios: '0' })])[0].cantidad_envios).toBe('0')
  })
  it('no toca los originales ni falla con vacío', () => {
    const a = [fila('1'), fila('2')]
    conCantidadPorFila(a)
    expect(a[0].cantidad_envios).toBe('3')
    expect(conCantidadPorFila([])).toEqual([])
  })
})
