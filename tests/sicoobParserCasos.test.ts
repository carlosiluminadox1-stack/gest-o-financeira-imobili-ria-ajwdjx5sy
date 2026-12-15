import { describe, it, expect } from 'vitest'
import { parseSicoobText } from '../src/lib/extrato/sicoobParser'

/**
 * Casos REAIS que faziam o importador perder movimentações no extrato SICOOB
 * (diagnóstico da rodada anterior). Cada teste cobre um padrão do PDF real:
 *   1. cabeçalho de página colado no MEIO de uma movimentação;
 *   2. quebra de página entre o histórico e o valor;
 *   3. mudança de página entre duas movimentações completas;
 *   4. movimentações legítimas idênticas (mesma data+valor) — ambas extraídas;
 *   5. valor C/D isolado sem movimentação aberta — lançamento autônomo;
 *   6. linha aberta seguida de linha datada+valor — dois lançamentos distintos;
 *   7. movimentação sem valor — sinalizada por aviso, nunca descarte silencioso.
 */
const PAGINA = ['SICOOB', 'EXTRATO CONTA CORRENTE', 'COOP.: 4149-1', 'CONTA: 38.818-1', 'PÁGINA 2']

describe('parser SICOOB — casos reais que causavam perdas', () => {
  it('cabeçalho de página colado no meio da movimentação não a quebra (Britannia)', () => {
    const txt = [
      ...PAGINA,
      'PERÍODO: 01/11/2026 - 30/11/2026',
      '18/11 PIX RECEB.OUTRA IF',
      'Pix recebido',
      'Britannia Textil S a',
      '41.929.639 0001-33',
      'SICOOB',
      'EXTRATO CONTA CORRENTE',
      'PÁGINA 3',
      'DOC.: Pix',
      '1.706,99C',
      '18/11 SALDO DO DIA 4.302,84C',
      'RESUMO',
    ].join('\n')
    const r = parseSicoobText(txt, 2026)
    const item = r.itens.find((i) => i.valor === 1706.99)
    expect(item, 'crédito Britannia deve existir após cabeçalho no meio').toBeDefined()
    expect(item?.sinal).toBe('C')
    expect(item?.dataIso).toBe('2026-11-18')
    expect(item?.participante).toBe('Britannia Textil S a')
    expect(item?.cpfCnpj).toBe('41.929.639 0001-33')
    expect(r.itens.some((i) => i.valor === 4302.84)).toBe(false)
  })

  it('quebra de página entre histórico e valor: valor isolado fecha a movimentação', () => {
    const txt = [
      ...PAGINA,
      'PERÍODO: 01/11/2026 - 30/11/2026',
      '04/11 DB.TR.C.DIF.TIT.INT',
      'FAV.: NEWTON ANTONIO LISBOA JUNIOR',
      'SICOOB',
      'EXTRATO CONTA CORRENTE',
      'PÁGINA 2',
      'DATA HISTÓRICO',
      'Transferência Pix',
      'DOC.: 22670826',
      '1.170,00D',
      'RESUMO',
    ].join('\n')
    const r = parseSicoobText(txt, 2026)
    expect(r.itens).toHaveLength(1)
    expect(r.itens[0].valor).toBe(1170)
    expect(r.itens[0].sinal).toBe('D')
    expect(r.itens[0].participante).toBe('NEWTON ANTONIO LISBOA JUNIOR')
  })

  it('mudança de página entre duas movimentações completas não mescla nem perde', () => {
    const txt = [
      ...PAGINA,
      'PERÍODO: 01/11/2026 - 30/11/2026',
      '09/11 PIX REC.OUTRA IF MT 4.142,70C',
      'Recebimento Pix',
      'SICOOB',
      'EXTRATO CONTA CORRENTE',
      'PÁGINA 2',
      'DATA HISTÓRICO',
      '09/11 PIX EMIT.OUTRA IF 20.010,24D',
      'Pagamento Pix',
      'RESUMO',
    ].join('\n')
    const r = parseSicoobText(txt, 2026)
    expect(r.itens).toHaveLength(2)
    expect(r.itens[0]).toMatchObject({ valor: 4142.7, sinal: 'C', dataIso: '2026-11-09' })
    expect(r.itens[1]).toMatchObject({ valor: 20010.24, sinal: 'D', dataIso: '2026-11-09' })
  })

  it('movimentações legítimas idênticas (mesma data+valor) — ambas extraídas', () => {
    const txt = [
      ...PAGINA,
      'PERÍODO: 01/11/2026 - 30/11/2026',
      '23/11 PIX EMIT.OUTRA IF 200,00D',
      'Pix enviado',
      'Posto Sete de Setembro LTDA',
      '23/11 PIX EMIT.OUTRA IF 200,00D',
      'Pix enviado',
      'Posto Sete de Setembro LTDA',
      'RESUMO',
    ].join('\n')
    const r = parseSicoobText(txt, 2026)
    expect(r.itens).toHaveLength(2)
    r.itens.forEach((i) => expect(i.valor).toBe(200))
  })

  it('valor C/D isolado sem movimentação aberta vira lançamento autônomo + aviso', () => {
    const txt = [
      ...PAGINA,
      'PERÍODO: 01/11/2026 - 30/11/2026',
      '16/11 PIX RECEB.OUTRA IF 1.100,00C',
      'Pix recebido',
      'SAMUEL RENDINEI DE ANDRADE',
      '2.000,00D',
      'RESUMO',
    ].join('\n')
    const r = parseSicoobText(txt, 2026)
    expect(r.itens.some((i) => i.valor === 1100 && i.sinal === 'C')).toBe(true)
    // o valor solto NÃO é descartado: vira lançamento autônomo com a última data vista
    const autonomo = r.itens.find((i) => i.valor === 2000)
    expect(autonomo, 'valor isolado não pode ser descartado').toBeDefined()
    expect(autonomo?.sinal).toBe('D')
    expect(autonomo?.dataIso).toBe('2026-11-16')
    expect(r.avisos.some((a) => /aut[ôo]nomo/i.test(a))).toBe(true)
  })

  it('linha aberta + linha datada com valor = DOIS lançamentos (valor não é atribuído à aberta)', () => {
    const txt = [
      ...PAGINA,
      'PERÍODO: 01/11/2026 - 30/11/2026',
      '04/11 PIX EMIT.OUTRA IF',
      'Pagamento Pix',
      '49.412.749 0001-35',
      '04/11 PIX REC.OUTRA IF MT 2.841,04C',
      'Recebimento Pix',
      '1.170,00D',
      'RESUMO',
    ].join('\n')
    const r = parseSicoobText(txt, 2026)
    expect(r.itens).toHaveLength(2)
    // a linha datada+valor é um lançamento novo e completo
    expect(r.itens.find((i) => i.valor === 2841.04)).toMatchObject({ sinal: 'C' })
    // o valor isolado seguinte fecha a movimentação ABERTA (PIX EMITIDO), não a 2.841,04
    expect(r.itens.find((i) => i.valor === 1170)).toMatchObject({
      sinal: 'D',
      descricao: expect.stringContaining('PIX EMIT.OUTRA IF'),
    })
  })

  it('movimentação sem valor é sinalizada por aviso (nunca descarte silencioso)', () => {
    const txt = [
      ...PAGINA,
      'PERÍODO: 01/11/2026 - 30/11/2026',
      '13/11 PIX EMIT.OUTRA IF',
      'Pagamento Pix',
      '13/11 PIX EMIT.OUTRA IF 128,00D',
      'RESUMO',
    ].join('\n')
    const r = parseSicoobText(txt, 2026)
    expect(r.itens.some((i) => i.valor === 128)).toBe(true)
    expect(
      r.avisos.some((a) => /n[ãa]o possui valor/i.test(a) && /PIX EMIT/.test(a)),
      'ausência de valor deve gerar aviso explícito',
    ).toBe(true)
  })
})
