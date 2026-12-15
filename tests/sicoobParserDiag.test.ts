import { describe, it, expect } from 'vitest'
import { parseSicoobText } from '../src/lib/extrato/sicoobParser'
import { extractRealExtratoText } from './helpers/extractRealPdf'

/**
 * Diagnóstico integrado sobre o PDF REAL de novembro/2026, rodando no
 * `vitest run` (executado pelo run_qa). Tudo em memória: nada é gravado no
 * banco de dados. Uso do __dirname: `this` do describe é o contexto do
 * arquivo (vitest fornece import.meta.url).
 */

const REF = {
  total: 76,
  creditos: 22,
  debitos: 54,
  entradas: 53507.74,
  saidas: 55812.12,
  saldoInicial: 4164.21,
  saldoFinal: 1859.83,
}

let fullText: string
let result: ReturnType<typeof parseSicoobText>
try {
  fullText = await extractRealExtratoText()
  result = parseSicoobText(fullText, 2026)
} catch (err) {
  console.error('FALHA ao extrair o PDF real:', err)
}

describe('parser SICOOB sobre o PDF REAL de novembro/2026', () => {
  it('extrai exatamente 76 movimentações (22 créditos + 54 débitos)', () => {
    const creditos = result.itens.filter((i) => i.sinal === 'C')
    const debitos = result.itens.filter((i) => i.sinal === 'D')
    console.log(
      `[diag] itens=${result.itens.length} C=${creditos.length} D=${debitos.length} entradas=${result.totalEntradas} saidas=${result.totalSaidas} conciliado=${result.conciliacao.conciliado}`,
    )
    expect(result.itens).toHaveLength(REF.total)
    expect(creditos).toHaveLength(REF.creditos)
    expect(debitos).toHaveLength(REF.debitos)
  })

  it('totais oficiais fecham em centavos e conciliação é R$ 0,00', () => {
    expect(result.totalEntradas).toBeCloseTo(REF.entradas, 2)
    expect(result.totalSaidas).toBeCloseTo(REF.saidas, 2)
    expect(result.conciliacao.saldoInicial).toBeCloseTo(REF.saldoInicial, 2)
    expect(result.conciliacao.saldoFinalInformado).toBeCloseTo(REF.saldoFinal, 2)
    expect(result.conciliacao.saldoFinalCalculado).toBeCloseTo(REF.saldoFinal, 2)
    expect(result.conciliacao.diferenca).toBeCloseTo(0, 2)
    expect(result.conciliacao.conciliado).toBe(true)
  })

  it('nenhum valor de referência da auditoria falta', () => {
    const refCreditos = [21716.47, 4436.85, 4398.19, 4142.7, 3120.63, 2841.04, 2542.03, 2183.77, 1706.99, 1636.02]
    const refDebitos = [20010.24, 3959.26, 3994.05, 1380, 1313.3, 1215, 1170, 1080, 990]
    const creditos = result.itens.filter((i) => i.sinal === 'C')
    const debitos = result.itens.filter((i) => i.sinal === 'D')
    const faltando = [
      ...refCreditos.filter((v) => !creditos.some((i) => Math.abs(i.valor - v) < 0.005)),
      ...refDebitos.filter((v) => !debitos.some((i) => Math.abs(i.valor - v) < 0.005)),
    ]
    // Diagnóstico detalhado: lista TODAS as movimentações extraídas (para
    // comparar com o extrato) e os avisos do parser (motivo das perdas).
    console.log('[diag] === ITENS EXTRAÍDOS ===')
    result.itens.forEach((i, idx) =>
      console.log(
        `[diag] ${String(idx + 1).padStart(2, '0')} ${i.dataStr} ${i.sinal} ${i.valor.toFixed(2).padStart(9)} ${i.descricao.slice(0, 70)}`,
      ),
    )
    console.log('[diag] === AVISOS DO PARSER ===')
    if (result.avisos.length === 0) console.log('[diag] (nenhum aviso)')
    result.avisos.forEach((a) => console.log(`[diag] aviso: ${a}`))
    console.log('[diag] === LINHAS DO TEXTO REAL (para confronto) ===')
    fullText.split('\n').forEach((l, idx) => console.log(`[diag] L${String(idx + 1).padStart(3, '0')}: ${l}`))
    if (faltando.length > 0) {
      console.log('[diag] FALTANDO:', faltando.join(', '))
    }
    expect(faltando).toHaveLength(0)
  })

  it('nenhum item é saldo, cabeçalho ou inválido', () => {
    result.itens.forEach((i) => {
      expect(i.valor).toBeGreaterThan(0)
      expect(i.dataIso).toMatch(/^2026-11-\d{2}$/)
      expect(i.descricao.toLowerCase()).not.toContain('saldo')
      expect(i.sinal).toMatch(/^[CD]$/)
    })
  })
})
