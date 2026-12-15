import { describe, it, expect } from 'vitest'
import { parseSicoobText } from '../src/lib/extrato/sicoobParser'

/**
 * Fixture construída a partir do PDF REAL do extrato SICOOB de NOVEMBRO/2026
 * (texto extraído por PDF.js, conferido linha a linha — os totais oficiais
 * fecham em centavos: entradas 53.507,74 · saídas 55.812,12 · saldo final
 * 1.859,83 com saldo anterior 4.164,21).
 *
 * Estrutura real do SISBR:
 *   - movimentação pode ter data+histórico numa linha e VALOR ISOLADO na
 *     linha seguinte ("2.841,04C");
 *   - ou tudo numa linha ("09/11 PIX EMIT.OUTRA IF 20.010,24D");
 *   - multi-coluna agrupa valores: "17/11 PIX REC... 3.120,63C 4.436,85C".
 *   - complementos (favorecido, CPF/CNPJ, "DOC.: Pix") vêm ENTRE linhas.
 *   - "DD/MM SALDO DO DIA xC" fecha a movimentação pendente — ignorado.
 */
export const FIXTURE = [
  'SICOOB',
  'EXTRATO CONTA CORRENTE',
  'COOP.: 4149-1 / SICOOB COOPEMATA',
  'CONTA: 38.818-1 / ALFA EMPREENDIMENTOS & IMOBILIARIA LTDA',
  'PERÍODO: 01/11/2026 - 30/11/2026',
  'DATA HISTÓRICO',
  // 04/11 — PIX EMITIDO sem valor visível na própria linha (valor vem na linha seguinte)
  '04/11 PIX EMIT.OUTRA IF',
  'Pagamento Pix',
  '49.412.749 0001-35',
  'DOC.: Pix',
  '04/11 PIX REC.OUTRA IF MT 2.841,04C',
  'Recebimento Pix',
  'ALFA EMPRENDIMENTOS IMOBILIARIA LTDA',
  '48.236.892 0001-50',
  'DOC.: Pix',
  // 04/11 — débito com valor isolado na linha seguinte
  '04/11 DB.TR.C.DIF.TIT.INT',
  'FAV.: NEWTON ANTONIO LISBOA JUNIOR',
  'Transferência Pix',
  'DOC.: 22670826',
  '1.170,00D',
  // 04/11 — Construsite
  '04/11 PIX RECEB.OUTRA IF',
  'Recebimento Pix',
  'CONSTRUSITE BRASIL',
  '06.988.994 0001-82',
  'Referente a restituicao conforme termo assinado',
  'DOC.: Pix',
  '1.636,02C',
  '04/11 SALDO DO DIA 4.162,08C',
  // 05/11
  '05/11 DÉB.TIT.COMPE.EFETI',
  'DOC.: 22675045',
  '427,06D',
  '05/11 PIX EMIT.OUTRA IF 1.600,00D',
  'Pagamento Pix',
  '***.857.376-**',
  'Salario Secretaria',
  'DOC.: Pix',
  // 06/11 — crédito grande
  '06/11 PIX REC.OUTRA IF MT 21.716,47C',
  'Recebimento Pix',
  'ALFA EMPRENDIMENTOS IMOBILIARIA LTDA',
  'DOC.: Pix',
  '06/11 SALDO DO DIA 25.517,79C',
  // 09/11 — repasse de locação grande + outros
  '09/11 PIX REC.OUTRA IF MT 4.142,70C',
  'Recebimento Pix',
  'DOC.: Pix',
  '09/11 PIX EMIT.OUTRA IF 20.010,24D',
  'Pagamento Pix',
  '***.576.246-**',
  'REPASSE DE LOCACAO',
  'DOC.: Pix',
  '09/11 PIX EMIT.OUTRA IF 786,11D',
  '09/11 PIX EMIT.OUTRA IF 2.000,00D',
  '09/11 PIX EMIT.OUTRA IF 743,13D',
  '09/11 PIX EMIT.OUTRA IF 629,70D',
  // 10/11
  '10/11 PIX REC.OUTRA IF MT 2.542,03C',
  'Recebimento Pix',
  'DOC.: Pix',
  '10/11 PIX EMIT.OUTRA IF',
  'Pagamento Pix',
  '***.316.216-**',
  'Repasse de Aluguel',
  'DOC.: Pix',
  '990,00D',
  '10/11 PIX EMIT.OUTRA IF',
  'Pagamento Pix',
  '***.663.326-**',
  'Repasse de Aluguel',
  'DOC.: Pix',
  '1.080,00D',
  '10/11 PIX EMIT.OUTRA IF',
  'Pagamento Pix',
  '***.545.846-**',
  'Repasse de Aluguel',
  'DOC.: Pix',
  '1.215,00D',
  '10/11 SALDO DO DIA 5.150,34C',
  // 11/11 — cartão Mastercard + pixes
  '11/11 DÉB.CONV.DEM.EMPRES 1.313,30D',
  'DOC.: MASTERCARD',
  '11/11 DÉB.TIT.COMPE.EFETI 47,90D',
  'DOC.: 22735847',
  '11/11 PIX EMIT.OUTRA IF 1.700,00D',
  '11/11 PIX REC.OUTRA IF MT',
  'Recebimento Pix',
  'ALFA EMPRENDIMENTOS IMOBILIARIA LTDA',
  'DOC.: Pix',
  '2.183,77C',
  '11/11 PIX EMIT.OUTRA IF',
  'Pagamento Pix',
  '***.064.716-**',
  'Repasse de Aluguel',
  'DOC.: Pix',
  '883,40D',
  '11/11 PIX EMIT.OUTRA IF',
  'Pagamento Pix',
  '***.679.086-**',
  'Repasse de Aluguel',
  'DOC.: Pix',
  '960,00D',
  '11/11 PIX RECEB.OUTRA IF',
  'Recebimento Pix',
  'Lorrainy Suyang da Silva',
  'DOC.: Pix',
  '39,13C',
  '11/11 PIX RECEB.OUTRA IF 120,00C',
  'Recebimento Pix',
  'Compagno Administracao e Corretagem de S',
  'Repasse Compagno',
  'DOC.: Pix',
  '11/11 PIX EMIT.OUTRA IF 150,00D',
  'Pagamento Pix',
  '***.386.506-**',
  'DOC.: Pix',
  '11/11 SALDO DO DIA',
  // 12/11
  '12/11 PIX EMIT.OUTRA IF',
  'Pagamento Pix',
  '***.337.766-**',
  'Devolucao pgto aluguel',
  'DOC.: Pix',
  '554,71C',
  '12/11 SALDO DO DIA',
  // 13/11
  '13/11 PIX EMIT.OUTRA IF',
  'Pagamento Pix',
  '***.555.166-**',
  'DOC.: Pix',
  '1.000,00D',
  '13/11 CRED.PROM. PGTO.BOL',
  'DOC.: bontitout',
  '0,80C',
  '13/11 DEB.PARC.SUBS/INTEG',
  'DOC.: bontitout',
  '0,80D',
  '13/11 CRED.PROM. PGTO.BOL',
  'DOC.: bonconout',
  '0,40C',
  '13/11 DEB.PARC.SUBS/INTEG',
  'DOC.: bonconout',
  '0,40D',
  '13/11 PIX EMIT.OUTRA IF',
  'Pagamento Pix',
  '13.780.714 0001-01',
  'DOC.: Pix',
  '128,00D',
  '13/11 SALDO DO DIA',
  // 16/11
  '16/11 PIX RECEB.OUTRA IF',
  'Recebimento Pix',
  'SAMUEL RENDINEI DE ANDRADE',
  '***.669.726-**',
  'DOC.: Pix',
  '1.578,41C',
  '16/11 PIX EMIT.OUTRA IF',
  'Pagamento Pix',
  '20.288.809 0001-78',
  'DOC.: Pix',
  '1.100,00C',
  '16/11 COMPRA NAC DEBIT',
  'SUPERMERCADOS BH BARBACENA BRA',
  'DOC.: 500028',
  '40,05D',
  '16/11 PIX REC.OUTRA IF MT',
  'Recebimento Pix',
  'ALFA EMPRENDIMENTOS IMOBILIARIA LTDA',
  '48.236.892 0001-50',
  'DOC.: Pix',
  '81,92D',
  '564,19C',
  '16/11 SALDO DO DIA',
  // 17/11 — multi-coluna: dois valores na mesma linha
  '17/11 PIX REC.OUTRA IF MT',
  'Recebimento Pix',
  'Alfa Emprendimentos Imobiliaria LTDA',
  'DOC.: Pix',
  '3.120,63C',
  '4.436,85C',
  '17/11 PIX EMIT.OUTRA IF',
  'Pix enviado',
  'Victor Lucio Rodrigues',
  '***.168.776-**',
  'Repasse de Aluguel',
  'DOC.: Pix',
  '3.994,05D',
  '17/11 PIX EMIT.OUTRA IF',
  'Pix enviado',
  'Marcia Caetana da Silva',
  '***.734.166-**',
  'Repasse Condominio',
  'DOC.: Pix',
  '508,66D',
  '17/11 PIX EMIT.OUTRA IF',
  'Pix enviado',
  'Maria Luiza Camargo',
  '***.645.156-**',
  'Repasse de Aluguel',
  'DOC.: Pix',
  '108,92D',
  '17/11 DÉB.TIT.COMPE.EFETI',
  'DOC.: 22787553',
  '8,90D',
  '17/11 SALDO DO DIA',
  // 18/11 — Britannia
  '18/11 PIX RECEB.OUTRA IF',
  'Pix recebido',
  'Britannia Textil S a',
  '41.929.639 0001-33',
  'DOC.: Pix',
  '1.706,99C',
  '18/11 SALDO DO DIA 4.302,84C',
  // 19/11
  '19/11 PIX EMIT.OUTRA IF 448,00D',
  'Pix enviado',
  'Priscila Alves de Campos Ferreira',
  'Comissao Priscila',
  'DOC.: Pix',
  '19/11 PIX REC.OUTRA IF MT 4.398,19C',
  'Pix recebido',
  'Alfa Emprendimentos Imobiliaria LTDA',
  'DOC.: Pix',
  '1.000,00D',
  '19/11 PIX EMIT.OUTRA IF',
  'Pix enviado',
  'Sophia Vitoria Paiva da Costa',
  'Comissao de Locacao',
  'DOC.: Pix',
  '70,00D',
  '19/11 SALDO DO DIA 8.183,03C',
  // 23/11
  '23/11 DB.TR.C.DIF.TIT.INT',
  'FAV.: TATIANE VANUZA DA COSTA SOCIEDADE',
  'Transferência Pix',
  'DOC.: 22816008',
  '1.000,00D',
  '23/11 PIX EMIT.OUTRA IF',
  'Pix enviado',
  'Carlos Joarez de Oliveira Junior',
  '***.386.506-**',
  'Divisao de Lucros',
  'DOC.: Pix',
  '1.600,00D',
  '23/11 PIX EMIT.OUTRA IF',
  'Pix enviado',
  'Fabiana Aparecida Soares',
  'Manutencao da Placa',
  'DOC.: Pix',
  '200,00D',
  '23/11 PIX EMIT.OUTRA IF 200,00D',
  'Pix enviado',
  'Posto Sete de Setembro LTDA',
  'DOC.: Pix',
  '23/11 PIX REC.OUTRA IF MT 1.495,02C',
  'Pix recebido',
  'ALFA EMPRENDIMENTOS IMOBILIARIA LTDA',
  'DOC.: Pix',
  '23/11 PIX EMIT.OUTRA IF',
  'Pix enviado',
  'Victor Lucio Rodrigues',
  'Repasse de Aluguel',
  'DOC.: Pix',
  '3.959,26D',
  '23/11 PIX EMIT.OUTRA IF',
  'Pix enviado',
  'Aristobulo de Castro',
  'Repasse de Aluguel',
  'DOC.: Pix',
  '1.380,00D',
  '23/11 PIX RECEB.OUTRA IF 244,07C',
  'Pix recebido',
  'Lorrainy Suyang da Silva',
  'DOC.: Pix',
  '23/11 DB.CONV.TR FD-RFB 594,53D',
  'DOC.: 22831209',
  '1.000,00C',
  '1.489,79C',
  '23/11 DB.TR.C.DIF.TIT.INT',
  'FAV.: TATIANE VANUZA DA COSTA SOCIEDADE',
  'DOC.: 22838796',
  '533,62D',
  '23/11 SALDO DO DIA',
  // 24/11 — Tatiane
  '24/11 CRED.TR.CT.INTERCRE',
  'REM.: TATIANE VANUZA DA COSTA SOCIEDADE',
  'Transferência Pix',
  'DOC.: 3173',
  '1.000,00C',
  '24/11 DB.TR.C.DIF.TIT.INT',
  'FAV.: TATIANE VANUZA DA COSTA SOCIEDADE',
  'DOC.: 22848910',
  '64,92D',
  '24/11 SALDO DO DIA',
  // 25/11 — Ronie
  '25/11 PIX RECEB.OUTRA IF',
  'Pix recebido',
  'Ronie Maroni Rodrigues de Paula',
  '***.434.476-**',
  'DOC.: Pix',
  '2.000,00C',
  '25/11 DÉB.CONV.TELECOMUN. 99,99D',
  'DOC.: 22854608',
  '25/11 DÉB.CONV.TELECOMUN. 110,99D',
  'DOC.: 22854661',
  '25/11 DÉB.CONV.TELECOMUN. 41,63D',
  'DOC.: 22854738',
  '25/11 SALDO DO DIA 3.237,18C',
  // 26/11
  '26/11 PIX RECEB.OUTRA IF 89,03C',
  'Pix recebido',
  'Compagno Seguros e Saude',
  'DOC.: Pix',
  '26/11 PIX EMIT.OUTRA IF 380,00D',
  'Pix enviado',
  'Sophia Vitoria Paiva da Costa',
  'Pgto Sophia',
  'DOC.: Pix',
  '26/11 PIX EMIT.OUTRA IF 231,80D',
  '26/11 PIX EMIT.OUTRA IF 146,93D',
  '26/11 PIX EMIT.OUTRA IF 147,82D',
  '26/11 PIX EMIT.OUTRA IF 148,68D',
  '26/11 PIX EMIT.OUTRA IF 139,60D',
  '26/11 SALDO DO DIA 2.131,38C',
  // 30/11
  '30/11 PIX.EMIT.OUT IF-MSM 20,00D',
  '30/11 PIX REC.OUTRA IF MT 82,74C',
  '30/11 DÉB.TIT.COMPE.EFETI 334,29D',
  'DOC.: 22894382',
  '30/11 SALDO DO DIA 1.859,83C',
  'RESUMO',
  '(+ ) SALDO EM CONTA: 1.859,83C',
  '(=) SALDO DISPONÍVEL: 1.859,83C',
  'SAC: 0800 724 4420',
  'OUVIDORIA SICOOB: 0800 725 0996',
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
  })

  it('não mescla linhas vizinhas: crédito 21.716,47 de 06/11 é único e individual', () => {
    const item = result.itens.find((i) => i.valor === 21716.47)
    expect(item).toBeDefined()
    expect(item?.tipo).toBe('entrada')
    expect(item?.dataIso).toBe('2026-11-06')
    expect(result.itens.filter((i) => i.valor === 21716.47).length).toBe(1)
  })

  it('extrai cada crédito grande do mês individualmente', () => {
    const creditosGrandes = [21716.47, 4436.85, 4398.19, 4142.7, 2841.04, 2542.03, 2183.77, 1706.99, 1636.02, 1495.02, 1100, 1000, 2000]
    creditosGrandes.forEach((v) => {
      const item = result.itens.find((i) => i.valor === v && i.tipo === 'entrada')
      expect(item, `crédito de ${v} deve existir individualmente`).toBeDefined()
    })
  })

  it('extrai cada débito grande do mês individualmente (sem lançamento de 990 mesclado)', () => {
    const debitosGrandes = [20010.24, 3994.05, 1600, 1313.3, 1170, 1080, 1215, 1000, 1380]
    debitosGrandes.forEach((v) => {
      const item = result.itens.find((i) => i.valor === v && i.tipo === 'saida')
      expect(item, `débito de ${v} deve existir individualmente`).toBeDefined()
    })
  })

  it('ignora linhas de saldo do dia / saldo anterior / resumo', () => {
    expect(result.itens.some((i) => /saldo/i.test(i.descricao))).toBe(false)
    expect(result.itens.some((i) => i.valor === 4164.21)).toBe(false)
    expect(result.itens.some((i) => i.valor === 1859.83)).toBe(false)
  })

  it('não deixa restar linha não movimentação (cada item tem dataIso válida de nov/2026)', () => {
    result.itens.forEach((i) => {
      expect(i.dataIso).toMatch(/^2026-11-\d{2}$/)
    })
  })

  it('atribui descrição única a cada item (sem itens duplicados)', () => {
    for (let i = 1; i < result.itens.length; i++) {
      expect(result.itens[i].id).not.toBe(result.itens[i - 1].id)
    }
  })
})
