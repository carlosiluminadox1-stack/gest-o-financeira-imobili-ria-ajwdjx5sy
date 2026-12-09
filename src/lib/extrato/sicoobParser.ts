import { ExtratoItemRaw, ExtratoParseResult, parseValorPtBr, sugerirCategoria } from './types'

/**
 * Parser do extrato SICOOB (SISBR).
 *
 * REGRA DE OURO (bug de novembro/2026): CADA movimentação "DD/MM HISTÓRICO
 * VALOR C|D" do extrato é UM lançamento individual — nunca mesclar linhas
 * vizinhas, nunca somar valores de movimentações diferentes.
 *
 * Estrutura REAL do PDF SICOOB (SISBR):
 *   04/11 PIX EMIT.OUTRA IF
 *   Pagamento Pix
 *   ***.857.376-**
 *   DOC.: Pix
 *   05/11 PIX EMIT.OUTRA IF 1.600,00D
 *
 * Três formatos que o extrator de PDF pode produzir:
 *  (a) data+histórico numa linha e VALOR na linha SEGUINTE (caso mais comum
 *      do SISBR, o valor vem isolado: "2.841,04C");
 *  (b) tudo numa linha só: "05/11 PIX EMIT.OUTRA IF 1.600,00D";
 *  (c) multi-coluna: duas colunas do PDF agrupadas na mesma linha —
 *      "17/11 PIX REC.OUTRA IF 3.120,63C 4.436,85C" — cada valor C/D fecha
 *      um lançamento próprio, em ordem de leitura.
 *
 * Regra de pareamento (a): quando uma linha termina num valor C/D solto, ele
 * pertence à movimentação com data PENDENTE mais próxima ANTERIOR. Com
 * isso as linhas nunca se mesclam: um valor C/D só fecha UM lançamento.
 */
const DATA_INICIO_REGEX = /(\d{2}\/\d{2})/
// Valor com sinal C/D no fim da linha: "1.495,02C" | "81,00C" | "40,00D"
const VALOR_FIM_REGEX = /(-?[\d.]*\d,\d{2})\s*([CD])\s*$/i

/**
 * Linhas de saldo ou ignoradas: NÃO são movimentações financeiras
 */
const IGNORE_PATTERNS = [
  /SALDO ANTERIOR/i,
  /SALDO BLOQ\.?\s*ANTERIOR/i,
  /SALDO DO DIA/i,
  /SALDO BLOQUEADO/i,
  /SALDO DISPON/i,
  /SALDO EM CONTA/i,
  /SALDO FINAL/i,
  /CHEQUE ESPECIAL CONTRATADO/i,
]

/** Ruído de cabeçalho multi-página / multi-coluna que nunca é complemento */
const NOISE_PATTERNS = [
  /^SICOOB$/i,
  /^SISTEMA DE COOPERATIVAS/i,
  /^PLATAFORMA DE SERVI/i,
  /^EXTRATO CONTA CORRENTE/i,
  /^EXTRATO DE CONTA/i,
  /HISTÓRICO DE MOVIMENTAÇÃO/i,
  /^DATA\s+HISTÓRICO$/i,
  /^COOP\./i,
  /^CONTA:/i,
  /^PER[IÍ]ODO:/i,
  /^P[ÁA]GINA\s/i,
  /^\d{2}\/\d{2}\/\d{4}$/,
  /^\d{2}:\d{2}:\d{2}$/,
  /^---$/,
]

/** Seção de corte: a partir destes padrões tudo deve ser descartado */
const STOP_PATTERNS = [
  /^RESUMO/i,
  /^\(\s*\+\s*\)/,
  /^\(\s*-\s*\)/,
  /^\(\s*=\s*\)/,
  /^ENCARGOS VENCIDOS/i,
  /^ENCARGOS A VENCER/i,
  /^OUTRAS INFORMA/i,
  /EXTRATOS EMITIDOS AT/i,
  /^SAC:\s*0800/i,
  /^OUVIDORIA SICOOB/i,
  /^VENCIMENTO CHEQUE/i,
]

/** Complementos inúteis que não entram na descrição */
function isComplementoUtil(c: string): boolean {
  const lower = c.toLowerCase().trim()
  if (!lower) return false
  if (lower.startsWith('doc.:')) return false
  if (lower === 'recebimento pix' || lower === 'pagamento pix') return false
  if (lower === 'pix recebido' || lower === 'pix enviado') return false
  if (lower === 'transferência pix' || lower === 'transferencia pix') return false
  return true
}

interface MovAberta {
  dataStr: string
  historico: string
}

export function parseSicoobText(
  fullText: string,
  anoFallback?: number,
  categoriasCadastradas?: Array<{ nome: string; tipo: string; ativo?: boolean }>,
): ExtratoParseResult {
  const lines = fullText
    .split(/\r?\n/)
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter((l) => l.length > 0)

  let anoInferido = anoFallback || new Date().getFullYear()
  let conta = ''
  let empresa = ''
  let dataInicio = ''
  let dataFim = ''
  const avisos: string[] = []

  // 1. Cabeçalho: "PERÍODO: 01/11/2026 - 30/11/2026" define o ano
  for (const line of lines) {
    const periodoMatch = line.match(
      /PER[IÍ]ODO:\s*(\d{2}\/\d{2}\/(\d{4}))\s*-\s*(\d{2}\/\d{2}\/(\d{4}))/i,
    )
    if (periodoMatch) {
      dataInicio = periodoMatch[1]
      dataFim = periodoMatch[3]
      anoInferido = parseInt(periodoMatch[4], 10)
      break
    }
  }

  // "CONTA: 38.818-1 / ALFA EMPREENDIMENTOS & IMOBILIARIA LTDA"
  for (const line of lines) {
    const contaMatch = line.match(/CONTA:\s*([0-9.-]+)\s*\/?\s*(.*)/i)
    if (contaMatch) {
      conta = contaMatch[1].trim()
      if (contaMatch[2]) empresa = contaMatch[2].trim()
      break
    }
  }

  // 2. Extrair movimentações — cada valor C/D fecha UM lançamento
  const itens: ExtratoItemRaw[] = []
  let movAberta: MovAberta | null = null
  let complementosPendentes: string[] = []

  const fechaMovimentacao = (
    mov: MovAberta,
    valor: number,
    sinal: 'C' | 'D',
    complementos: string[],
  ) => {
    const tipo = sinal === 'C' ? ('entrada' as const) : ('saida' as const)
    const [dia, mes] = mov.dataStr.split('/')
    const dataIso = `${anoInferido}-${mes.padStart(2, '0')}-${dia.padStart(2, '0')}`

    const filteredComps = complementos.filter(isComplementoUtil)
    const descricaoCompleta =
      filteredComps.length > 0 ? `${mov.historico} - ${filteredComps.join(' | ')}` : mov.historico

    // Documento numérico se houver ("DOC.: 22838796")
    let docEncontrado: string | undefined
    for (const c of complementos) {
      const docMatch = c.match(/DOC\.?:\s*([^\s]+)/i)
      if (docMatch && !/pix/i.test(docMatch[1])) {
        docEncontrado = docMatch[1]
        break
      }
    }

    const categoria = sugerirCategoria(descricaoCompleta, tipo, categoriasCadastradas)

    itens.push({
      id: `sicoob-${itens.length + 1}-${mov.dataStr}-${sinal}-${valor.toFixed(2)}`,
      dataStr: mov.dataStr,
      dataIso,
      descricao: descricaoCompleta,
      detalhesComplementares: complementos.length > 0 ? complementos.join('\n') : undefined,
      valor,
      tipo,
      sinal,
      documento: docEncontrado,
      categoriaSugerida: categoria,
      status: 'Pago',
      selecionado: true,
      isDuplicado: false,
    })
  }

  for (const line of lines) {
    // Seção de corte (RESUMO, encargos, rodapé)
    if (STOP_PATTERNS.some((p) => p.test(line))) break

    // Ruído de cabeçalho multi-página / multi-coluna
    if (NOISE_PATTERNS.some((p) => p.test(line))) continue

    // Saldo solto (ex: "30/11 SALDO DO DIA 1.859,83") — descarta a pendente
    if (IGNORE_PATTERNS.some((p) => p.test(line))) {
      if (/SALDO DO DIA|SALDO ANTERIOR/i.test(line)) movAberta = null
      continue
    }

    // Linha que fecha uma movimentação: termina em valor C/D
    const valorMatch = line.match(VALOR_FIM_REGEX)
    const dataMatch = line.match(DATA_INICIO_REGEX)

    if (valorMatch) {
      const valor = parseValorPtBr(valorMatch[1])
      const sinal = valorMatch[2].toUpperCase() as 'C' | 'D'

      if (movAberta) {
        // Caso (a): valor na linha seguinte à data+histórico
        fechaMovimentacao(movAberta, valor, sinal, complementosPendentes)
        complementosPendentes = []
        movAberta = null
      } else if (dataMatch) {
        // Caso (b): tudo numa linha — "05/11 PIX EMIT... 1.600,00D"
        const historico = line
          .slice(0, line.indexOf(valorMatch[0]))
          .replace(/^\d{2}\/\d{2}\s*/, '')
          .trim()
        fechaMovimentacao({ dataStr: dataMatch[1], historico }, valor, sinal, complementosPendentes)
        complementosPendentes = []
      }
      // Valor C/D sem data e sem movimentação pendente = ruído de layout — ignore
      continue
    }

    // Linha com data mas SEM valor: abre (ou reabre) uma movimentação pendente
    if (dataMatch) {
      // Caso (c) multi-coluna: "17/11 PIX REC... 3.120,63C 4.436,85C" já
      // caiu acima (termina em C/D). Aqui só entra data+histórico puro.
      const historico = line.replace(/^\d{2}\/\d{2}\s*/, '').trim()
      if (historico) {
        movAberta = { dataStr: dataMatch[1], historico }
        complementosPendentes = []
      }
      continue
    }

    // Linha sem data nem valor: complemento da movimentação pendente
    complementosPendentes.push(line)
  }

  // Totais
  const qtdEntradas = itens.filter((it) => it.tipo === 'entrada').length
  const qtdSaidas = itens.filter((it) => it.tipo === 'saida').length
  const totalEntradas = itens
    .filter((it) => it.tipo === 'entrada')
    .reduce((sum, it) => sum + it.valor, 0)
  const totalSaidas = itens
    .filter((it) => it.tipo === 'saida')
    .reduce((sum, it) => sum + it.valor, 0)

  if (itens.length === 0) {
    avisos.push('Nenhuma movimentação identificada no formato SICOOB. Verifique o arquivo.')
  }

  return {
    bancoDetectado: 'SICOOB',
    periodoExtrato: {
      inicio: dataInicio,
      fim: dataFim,
      anoInferido,
    },
    conta,
    empresa,
    itens,
    totalEntradas: Math.round(totalEntradas * 100) / 100,
    totalSaidas: Math.round(totalSaidas * 100) / 100,
    qtdEntradas,
    qtdSaidas,
    avisos,
  }
}
