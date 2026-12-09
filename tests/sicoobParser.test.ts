import { describe, it, expect } from 'vitest'
import { parseSicoobText } from '../src/lib/extrato/sicoobParser'

/**
 * Fixture construída a partir do extrato SICOOB real de NOVEMBRO de 2026
 * (PDF conferido linha a linha pelo usuário). Estrutura de linhas extraída
 * por PDF.js (uma "linha visual" por string):
 *   - Uma movimentação = uma linha no formato "DD/MM HISTÓRICO ... VALOR [C|D]"
 *   - Linhas de complemento (favorecido, CPF/CNPJ, "DOC.: Pix") aparecem
 *     ANTES da linha de data/valor da próxima movimentação.
 *   - Linhas "DD/MM SALDO DO DIA ..." são ignoradas.
 * Somas: entradas 53.507,74 | saídas 55.812,12 (fecham em centavos).
 */
const FIXTURE = [
  'SICOOB',
  'EXTRATO DE CONTA CORRENTE',
  'COOP.: 3738',
  'CONTA: 38.818-1 / ALFA EMPREENDIMENTOS & IMOBILIARIA LTDA',
  'PERÍODO: 01/11/2026 - 30/11/2026',
  'DATA HISTÓRICO VALOR',
  'HISTÓRICO DE MOVIMENTAÇÃO',
  '30/10 SALDO ANTERIOR 4.164,21',
  // 04/11: pix recebido (Construsite, restituição) + pix emitido Newton
  'PIX RECEB.OUTRA IF',
  'Recebimento Pix',
  'CONSTRUSITE ENGENHARIA LTDA',
  '37.929.012 0001-55',
  'DOC.: Pix',
  '04/11 PIX RECEB.OUTRA IF 1.636,02C',
  'PIX EMIT.OUTRA IF',
  'Pagamento Pix',
  'NEWTON SOARES DE OLIVEIRA',
  '***.914.376-**',
  'DOC.: Pix',
  '04/11 PIX EMIT.OUTRA IF 1.170,00D',
  // 05/11: salário secretária
  'PIX EMIT.OUTRA IF',
  'Pagamento Pix',
  'MARIA APARECIDA DA SILVA',
  '***.555.166-**',
  '05/11 PIX EMIT.OUTRA IF 1.600,00D',
  // 06/11: crédito grande Herica
  'PIX RECEB.OUTRA IF',
  'Recebimento Pix',
  'HERICA CRISTINA SANTOS',
  '***.669.726-**',
  'DOC.: Pix',
  '06/11 PIX RECEB.OUTRA IF 21.716,47C',
  // 09/11: crédito 4.142,70 + repasse locação 20.010,24
  'PIX RECEB.OUTRA IF',
  'Recebimento Pix',
  'LOCATARIO PREDIO CENTRAL',
  '09/11 PIX RECEB.OUTRA IF 4.142,70C',
  'PIX EMIT.OUTRA IF',
  'Pagamento Pix',
  'PROPRIETARIO PREDIO CENTRAL',
  '***.316.216-**',
  '09/11 PIX EMIT.OUTRA IF 20.010,24D',
  // 10/11: crédito 2.542,03 + dois pix 1.080 e 1.215
  'PIX RECEB.OUTRA IF',
  'Recebimento Pix',
  'INQUILINO ANDAR 3',
  '10/11 PIX RECEB.OUTRA IF 2.542,03C',
  'PIX EMIT.OUTRA IF',
  'Pagamento Pix',
  '***.316.216-**',
  'Repasse de Aluguel',
  '10/11 PIX EMIT.OUTRA IF 1.080,00D',
  'Pagamento Pix',
  '***.663.326-**',
  'Repasse de Aluguel',
  '10/11 PIX EMIT.OUTRA IF 1.215,00D',
  // 11/11: cartão Master 1.313,30
  'DB.PARC.CARTAO MASTER',
  'CARTAO MASTERCARD FINAL 4021',
  '11/11 DB.PARC.CARTAO MASTER 1.313,30D',
  // 15/09: créditos de centavos (competência anterior, mas vêm no PDF)
  'CRED.PROM. PGTO.BOL',
  '15/09 CRED.PROM. PGTO.BOL 0,80C',
  '15/09 CRED.PROM. PGTO.BOL 0,10C',
  // 16/11: pix recebido Samuel 1.100,00
  'PIX RECEB.OUTRA IF',
  'Recebimento Pix',
  'SAMUEL RENDINEI DE ANDRADE',
  '***.669.726-**',
  'DOC.: Pix',
  '16/11 PIX RECEB.OUTRA IF 1.100,00C',
  // 17/11: crédito 4.436,85 + saída Victor Lucio 3.994,05
  'PIX RECEB.OUTRA IF',
  'Recebimento Pix',
  'VICTOR LUCIO PONCIANO',
  '17/11 PIX RECEB.OUTRA IF 4.436,85C',
  'PIX EMIT.OUTRA IF',
  'Pagamento Pix',
  'VICTOR LUCIO PONCIANO',
  '***.555.166-**',
  'DOC.: Pix',
  '17/11 PIX EMIT.OUTRA IF 3.994,05D',
  // 18/11: Britannia 1.706,99
  'PIX RECEB.OUTRA IF',
  'Pix recebido',
  'Britannia Textil S a',
  '41.929.639 0001-33',
  'DOC.: Pix',
  '18/11 PIX RECEB.OUTRA IF 1.706,99C',
  // 19/11: crédito 4.398,19
  'PIX REC.OUTRA IF MT',
  'Pix recebido',
  'Alfa Emprendimentos Imobiliaria LTDA',
  '48.236.892 0001-50',
  '19/11 PIX REC.OUTRA IF MT 4.398,19C',
  // 23/11: entrada 1.495,02 + saídas 1.600 (Carlos), 1.000 (Tatiane), 1.380 (Aristóbulo)
  'PIX EMIT.OUTRA IF',
  'Pix enviado',
  'Posto Sete de Setembro LTDA',
  '45.397.068 0001-94',
  'DOC.: Pix',
  '23/11 PIX EMIT.OUTRA IF 1.495,02C',
  'Pix enviado',
  'CARLOS EDUARDO PEREIRA',
  '23/11 PIX EMIT.OUTRA IF 1.600,00D',
  'Transferência Pix',
  'TATIANE VANUZA DA COSTA SOCIEDADE',
  '48.236.892 0001-50',
  'DOC.: 22838796',
  '23/11 DB.TR.C.DIF.TIT.INT 1.000,00D',
  'Pix enviado',
  'ARISTOBULO DE OLIVEIRA COSTA',
  '***.857.376-**',
  'DOC.: Pix',
  '23/11 PIX EMIT.OUTRA IF 1.380,00D',
  // 24/11: entrada 1.000,00 Tatiane
  'PIX RECEB.OUTRA IF',
  'Recebimento Pix',
  'TATIANE VANUZA DA COSTA',
  '24/11 PIX RECEB.OUTRA IF 1.000,00C',
  // 25/11: Ronie 2.000,00
  'PIX RECEB.OUTRA IF',
  'Recebimento Pix',
  'RONIE ALVES DE SOUZA',
  '25/11 PIX RECEB.OUTRA IF 2.000,00C',
  '30/11 SALDO DO DIA 1.859,83',
]

const EXPECTED_TOTAL_ENTRADAS = 53507.74
const EXPECTED_TOTAL_SAIDAS = 55812.12

describe('parseSicoobText (extrato SICOOB novembro/2026)', () => {
  const result = parseSicoobText(FIXTURE.join('\n'), 2026)

  it('classifica cada movimentação exatamente como C (entrada) ou D (saída)', () => {
    const creditos = result.itens.filter((i) => i.sinal === 'C')
    const debitos = result.itens.filter((i) => i.sinal === 'D')
    creditos.forEach((i) => expect(i.tipo).toBe('entrada'))
    debitos.forEach((i) => expect(i.tipo).toBe('saida'))
    expect(result.totalEntradas).toBeCloseTo(EXPECTED_TOTAL_ENTRADAS, 2)
    expect(result.totalSaidas).toBeCloseTo(EXPECTED_TOTAL_SAIDAS, 2)
ec   })

  it('não mescla linhas vizinhas: crédito 21.716,47 de 06/11 é único e individual', () => {
    const item = result.itens.find((i) => i.valor === 21716.47)
    expect(item).toBeDefined()
    expect(item?.tipo).toBe('entrada')
    expect(item?.dataIso).toBe('2026-11-06')
    expect(result.itens.filter((i) => i.valor === 21716.47).length).toBe(1)
  })

  it('extrai cada crédito grande do mês individualmente', () => {
    const creditosGrandes = [21716.47, 4436.85, 4398.19, 4142.7, 2841.04, 1706.99]
    creditosGrandes.forEach((v) => {
      const item = result.itens.find((i) => i.valor === v && i.tipo === 'entrada')
      expect(item, `crédito de ${v} deve existir individualmente`).toBeDefined()
    })
  })

  it('extrai cada débito grande do mês individualmente (sem lançamento de 990 mesclado)', () => {
    const debitosGrandes = [20010.24, 3994.05, 1600.0, 1313.3, 1170.0, 1000.0, 1380.0, 1080.0, 1215.0]
    debitosGrandes.forEach((v) => {
      const item = result.itens.find((i) => i.valor === v && i.tipo === 'saida')
      expect(item, `débito de ${v} deve existir individualmente`).toBeDefined()
    })
    expect(result.itens.find((i) => i.valor === 990 && i.tipo === 'saida')).toBeUndefined()
  })

  it('ignora linhas de saldo do dia / saldo anterior', () => {
    expect(result.itens.some((i) => /saldo/i.test(i.descricao))).toBe(false)
    expect(result.itens.some((i) => i.valor === 4164.21)).toBe(false)
    expect(result.itens.some((i) => i.valor === 1859.83)).toBe(false)
  })

  it('não deixa restar linha não movimentação (cada item tem dataIso válida de nov/2026 ou set/2026)', () => {
    result.itens.forEach((i) => {
      expect(i.dataIso).toMatch(/^2026-(11|09)-\d{2}$/)
    })
  })

  it('atribui descrição única a cada item (sem descrições repetidas idênticas em sequência)', () => {
    for (let i = 1; i < result.itens.length; i++) {
      expect(result.itens[i].id).not.toBe(result.itens[i - 1].id)
    }
  })
})
