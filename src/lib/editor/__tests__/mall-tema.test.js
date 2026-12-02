import { describe, it, expect } from 'vitest'
import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'
import { importarReferencia } from '../pedido/referencia.js'
import { TEMAS } from '../constantes.js'

// Pieza semanal de Mall real (2026): contenido sobre #0d131a, sin marcadores del editor.
const dir = path.dirname(fileURLToPath(import.meta.url))
const ref = fs.readFileSync(path.join(dir, 'mall-semanal.ref.html'), 'utf8')

describe('tema Mall al importar', () => {
  it('reconoce una pieza semanal de Mall por su fondo #0d131a', () => {
    expect(TEMAS.mall.bgContenido).toBe('#0d131a')
    expect(importarReferencia(ref).resultado.tema).toBe('mall')
  })
  it('sigue reconociendo el fondo anterior #2e2f31', () => {
    const vieja = ref.replace(/#0d131a/gi, '#2e2f31')
    expect(importarReferencia(vieja).resultado.tema).toBe('mall')
  })
  it('si el fondo no coincide con ningún tema, decide la marca del header', () => {
    const otroNegro = ref.replace(/#0d131a/gi, '#101010')
    expect(importarReferencia(otroNegro).resultado.tema).toBe('mall')
  })
  it('una pieza ICBC común no pasa a Mall', () => {
    const icbc = fs.readFileSync(path.join(dir, '../pedido/__tests__/charla.ref.html'), 'utf8')
    expect(importarReferencia(icbc).resultado.tema).not.toBe('mall')
  })
})
