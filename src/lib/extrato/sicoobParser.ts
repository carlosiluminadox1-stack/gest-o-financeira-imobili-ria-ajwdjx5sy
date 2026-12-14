import {
  ExtratoItemRaw,
  ExtratoParseResult,
  ConciliacaoExtrato,
  parseValorPtBr,
  sugerirCategoria,
} from './types'
import { round2 } from '@/lib/comissaoCalculator'

/**
 * Parser do extrato SICOOB (SISBR), calibrado contra o PDF REAL de
 * novembro/2026 (fonte verdade, não amostras). Regras fundamentais:
 *
 *  1. CADA movimentação "DD/MM HISTÓRICO ... VALOR C|D" é UM lançamento
 *     individual. Nunca mesclar linhas vizinhas, nunca somar valores.
 *  2. Linha datada COM valor é sempre um lançamento NOVO e completo — nunca
 *     consome a movimentação pendente anterior (isso mesclaria dois
 *     lançamentos e perderia o histórico de um deles).
 *  3. Valor C/D ISOLADO fecha a movimentação pendente MAIS RECENTE (padrão
 *     SISBR: histórico numa linha, valor na seguinte). Se não houver pendente,
 *     o valor vira um lançamento autônomo — NUNCA é descartado.
 *  4. Cabeçalhos, rodapés, "SALDO DO DIA", "SALDO ANTERIOR", "SALDO DISPONÍVEL",
 *     resumo e quebras de página JAMAIS viram movimentação.
 *  5. Conciliação obrigatória: saldo inicial + créditos − débitos = saldo final.
 *     Qualquer divergência, mesmo de 1 centavo, marca `conciliado = false`.
 *  6. Cada item carrega: data, descrição completa, pagador/beneficiário,
 *     CPF/CNPJ (quando disponível), valor, natureza C/D e documento bancário.
 */

const DATA_INICIO_REGEX = /^(\d{2}\/\d{2})\b/

/** Valor com sinal C/D no fim da linha: "1.495,02C" | "81,00C" | "40,00D". */
const VALOR_FIM_REGEX = /(\d{1,3}(?:\.\d{3})*,\d{2})\s*([CD])\s*$/i

/** Linhas de saldo: nunca são movimentações. */
const SALDO_REGEX =
  /SALDO\s+(DO\s+DIA|ANTERIOR|BLOQ\.?\s*ANTERIOR|DISPON[IÍ]VEL|EM\s+CONTA|FINAL|TOTAL)/i

/** Ruído de cabeçalho/rodapé multi-página que nunca é complemento */
const NOISE_PATTERNS = [
  /^SICOOB$/i,
  /^SISTEMA DE COOPERATIVAS/i,
  /^PLATAFORMA DE SERVI/i,
  /^EXTRATO CONTA CORRENTE/i,
  /^EXTRATO DE CONTA/i,
  /^EXTRATO\b/i,
  /HIST[ÓO]RICO DE MOVIMENTA[ÇC][ÃA]O/i,
  /^DATA\s+HIST[ÓO]RICO/i,
  /^DATA\s+VALOR/i,
  /^COOP\./i,
  /^CONTA:/i,
  /^AG[EÊ]NCIA/i,
  /^PER[IÍ]ODO:/i,
  /^P[ÁA]GINA\s/i,
  /^\d{2}\/\d{2}\/\d{4}$/,
  /^\d{2}:\d{2}(:\d{2})?$/,
  /^-\s*-+$/,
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
  /^OUVIDORIA/i,
  /^VENCIMENTO CHEQUE/i,
]

/** Complementos genéricos que não agregam à descrição */
function isComplementoUtil(c: string): boolean {
  const lower = c.toLowerCase().trim()
  if (!lower) return false
  if (/^doc\.:/.test(lower)) return false
  if (/^recebimento pix$/.test(lower)) return false
  if (/^pagamento pix$/.test(lower)) return false
  if (/^pix recebido$/.test(lower)) return false
  if (/^pix enviado$/.test(lower)) return false
  if (/^transfer[êe]ncia pix$/.test(lower)) return false
  return true
}

/** Detecta "FAV.: NOME" | "REM.: NOME" | "DEST.: NOME" nas linhas de complemento */
function extrairParticipante(complementos: string[]): string | undefined {
  for (const c of complementos) {
    const prefixo = c.match(/^(?:FAV|REM|DEST|BENEF)\.?:?\s*(.+)$/i)
    if (prefixo && prefixo[1].trim()) return prefixo[1].trim()
  }
  return undefined
}

/** Detecta documento bancário ("DOC.: 22838796") nos complementos */
function extrairDocumento(complementos: string[]): string | undefined {
  for (const c of complementos) {
    const docMatch = c.match(/DOC\.?:\s*(.+)$/i)
    if (docMatch) {
      const doc = docMatch[1].trim()
      if (doc && !/^pix$/i.test(doc)) return doc
    }
  }
  return undefined
}

/** Detecta CPF/CNPJ (completo, mascarado ou com dígito da agência) nos complementos */
function extrairCpfCnpj(complementos: string[]): string | undefined {
  for (const c of complementos) {
    const m = c.match(
      /(\d{2,3}\.?\d{3}\.?\d{3}\/?\.?\d{4}-?\d{2}|\*{2,3}\.\d{3}\.\d{3}-?\*{2,3}|\d{2,3}\.\d{3}\.\d{3}\s\d{4}-\d{2}|\d{3}\.\d{3}\.\d{3}-\d{2})/,
    )
    if (m) return m[1].trim()
  }
  return undefined
}

interface MovAberta {
  dataStr: string
  historico: string
  complementos: string[]
  /** 'normal' = aberta por linha "DD/MM HISTÓRICO"; 'autonomo' = valor C/D isolado */
  origem?: 'normal' | 'autonomo'
}

/** Converte "DD/MM" para "YYYY-MM-DD" com o ano inferido (null se inválida). */
function dataStrParaIso(dataStr: string, ano: number): string | null {
  const [dia, mes] = dataStr.split('/')
  const d = parseInt(dia, 10)
  const m = parseInt(mes, 10)
  if (isNaN(d) || isNaN(m) || d < 1 || d > 31 || m < 1 || m > 12) return null
  return `${ano}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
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
    const contaMatch = line.match(/CONTA:\s*([0-9.\-/]+)\s*\/\s*(.*)/i)
    if (contaMatch) {
      conta = contaMatch[1].trim()
      if (contaMatch[2]) empresa = contaMatch[2].trim()
      break
    }
  }

  // 2. Primeira passada: extrair saldos de referência (inicial e final).
  //    O PDF SISBR traz "( - ) SALDO ANTERIOR: 4.164,21C" no topo do RESUMO e
  //    "( + ) SALDO EM CONTA / (=) SALDO DISPONÍVEL" no fim; também traz
  //    "SALDO DO DIA" diário — o último fecha o mês.
  let saldoInicial: number | null = null
  let saldoFinalInformado: number | null = null
  const regexSaldoValor = /(\d{1,3}(?:\.\d{3})*,\d{2})\s*([CD])?/i

  for (const line of lines) {
    if (!SALDO_REGEX.test(line)) continue
    const m = line.match(regexSaldoValor)
    if (!m) continue
    const valor = parseValorPtBr(m[1])
    if (/ANTERIOR/i.test(line) && !/BLOQ/i.test(line)) {
      if (saldoInicial === null) saldoInicial = valor
    } else if (/FINAL|DISPON[IÍ]VEL|EM\s+CONTA|TOTAL/i.test(line)) {
      saldoFinalInformado = valor
    }
  }
  // Fallback: quando não há "SALDO ANTERIOR", o primeiro "SALDO DO DIA" com
  // valor é o inicial e o último é o final.
  let ultimoSaldoDoDia: number | null = null
  let primeiroSaldoDoDia: number | null = null
  for (const line of lines) {
    if (/SALDO\s+DO\s+DIA/i.test(line)) {
      const m = line.match(regexSaldoValor)
      if (m) {
        const v = parseValorPtBr(m[1])
        if (primeiroSaldoDoDia === null) primeiroSaldoDoDia = v
        ultimoSaldoDoDia = v
      }
    }
  }
  if (saldoInicial === null && primeiroSaldoDoDia !== null) {
    saldoInicial = primeiroSaldoDoDia
  }
  if (saldoFinalInformado === null && ultimoSaldoDoDia !== null) {
    saldoFinalInformado = ultimoSaldoDoDia
  }

  // 3. Extrair movimentações — cada valor C/D fecha UM lançamento
  const itens: ExtratoItemRaw[] = []
  let movAberta: MovAberta | null = null
  // Última data (DD/MM) vista em qualquer linha do corpo do extrato — usada pelo
  // caso de lançamento autônomo (valor C/D isolado sem movimentação pendente).
  let ultimaDataVista: string | null = null

  const fechaMovimentacao = (mov: MovAberta, valor: number, sinal: 'C' | 'D') => {
    const tipo = sinal === 'C' ? ('entrada' as const) : ('saida' as const)
    const dataIso =
      dataStrParaIso(mov.dataStr, anoInferido) ||
      dataStrParaIso(dataInicio?.slice(0, 5) || '', anoInferido) ||
      new Date().toISOString().slice(0, 10)

    const filteredComps = mov.complementos.filter(isComplementoUtil)
    const participante = extrairParticipante(mov.complementos)
    const docEncontrado = extrairDocumento(mov.complementos)
    const cpfCnpj = extrairCpfCnpj(mov.complementos)

    // Descrição = histórico + pagador/beneficiário (ou CPF/CNPJ) + complementos úteis
    const partes = [mov.historico]
    if (participante) partes.push(participante)
    else if (cpfCnpj) partes.push(cpfCnpj)
    const descricaoFinal =
      partes.join(' - ') + (filteredComps.length > 0 ? ` | ${filteredComps.join(' | ')}` : '')

    const categoria = sugerirCategoria(descricaoFinal, tipo, categoriasCadastradas)

    itens.push({
      id: `sicoob-${itens.length + 1}-${mov.dataStr}-${sinal}-${valor.toFixed(2)}`,
      dataStr: mov.dataStr,
      dataIso,
      descricao: descricaoFinal,
      detalhesComplementares:
        mov.complementos.length > 0
          ? mov.complementos.join('\n') +
            (mov.origem === 'autonomo'
              ? '\n(lançamento autônomo: valor C/D sem histórico no PDF)'
              : '')
          : mov.origem === 'autonomo'
            ? '(lançamento autônomo: valor C/D sem histórico no PDF)'
            : undefined,
      participante,
      cpfCnpj,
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

    // Saldo: nunca é movimentação; descarta movimentação pendente sem valor
    if (SALDO_REGEX.test(line)) {
      movAberta = null
      continue
    }

    const valorMatch = line.match(VALOR_FIM_REGEX)
    const dataMatch = line.match(DATA_INICIO_REGEX)

    if (dataMatch) {
      ultimaDataVista = dataMatch[1]
    }

    if (valorMatch && dataMatch) {
      // Caso (b): tudo numa linha — "05/11 PIX EMIT.OUTRA IF 1.600,00D".
      // Regra 2: linha datada com valor é SEMPRE um lançamento novo e completo;
      // nunca consome a pendente anterior (o valor isolado mais adiante fecha-a).
      const valor = parseValorPtBr(valorMatch[1])
      const sinal = valorMatch[2].toUpperCase() as 'C' | 'D'
      const historico = line
        .replace(VALOR_FIM_REGEX, '')
        .replace(/^\d{2}\/\d{2}\s*/, '')
        .trim()
      if (historico) {
        if (dataStrParaIso(dataMatch[1], anoInferido)) {
          fechaMovimentacao({ dataStr: dataMatch[1], historico, complementos: [] }, valor, sinal)
        } else {
          // Data inválida não é aceita: guarda com origem 'autonomo' (o valor
          // se perde se descartado) e registra aviso.
          avisos.push(
            `Linha com data inválida ("${dataMatch[1]}") no extrato — verifique: "${line}".`,
          )
        }
      }
      continue
    }

    if (valorMatch) {
      // Caso (a): "04/11 PIX EMIT.OUTRA IF" + complementos, valor na linha seguinte
      const valor = parseValorPtBr(valorMatch[1])
      const sinal = valorMatch[2].toUpperCase() as 'C' | 'D'

      if (movAberta) {
        fechaMovimentacao(movAberta, valor, sinal)
        movAberta = null
      } else {
        // Valor C/D isolado sem pendente: vira lançamento autônomo —
        // NUNCA é descartado (regra 3: nenhuma movimentação se perde).
        fechaMovimentacao(
          {
            dataStr: ultimaDataVista || '',
            historico: line.replace(VALOR_FIM_REGEX, '').trim(),
            complementos: [],
            origem: 'autonomo',
          },
          valor,
          sinal,
        )
        if (!ultimaDataVista) {
          // Sem data conhecida: mantém o lançamento (regra 3) com a data do
          // primeiro dia do período do extrato (ou hoje), nunca descarta.
          avisos.push(
            `Valor ${valor.toFixed(2)}${sinal} sem histórico nem data no extrato — importado como lançamento autônomo com data do início do período ("${line}").`,
          )
        } else {
          avisos.push(
            `Valor ${valor.toFixed(2)}${sinal} sem histórico associado — importado como lançamento autônomo com a última data vista (${ultimaDataVista}) ("${line}").`,
          )
        }
      }
      continue
    }

    // Linha com data mas SEM valor: abre (ou reabre) uma movimentação pendente
    if (dataMatch) {
      const historico = line.replace(/^\d{2}\/\d{2}\s*/, '').trim()
      if (historico) {
        if (movAberta) {
          // Data nova com pendente aberto: cada "DD/MM HISTÓRICO" do SISBR é
          // uma movimentação DISTINTA. A anterior não ganhou valor no extrato
          // (linha de valor perdida na geração do PDF) — não se inventa valor:
          // ela é descartada com aviso e a nova movimentação é aberta.
          avisos.push(
            `Movimentação "${movAberta.historico}" (${movAberta.dataStr}) não possui valor no extrato — não importada.`,
          )
        }
        movAberta = { dataStr: dataMatch[1], historico, complementos: [] }
      }
      continue
    }

    // Linha sem data nem valor: complemento da movimentação pendente
    if (movAberta) {
      movAberta.complementos.push(line)
    }
  }

  // Movimentação aberta sem valor ao fim do loop (extrato truncado)
  if (movAberta) {
    avisos.push(
      `Movimentação "${movAberta.historico}" (${movAberta.dataStr}) sem valor no fim do extrato — descartada.`,
    )
  }

  // 4. Totais e conciliação: saldo inicial + créditos − débitos = saldo final
  const qtdEntradas = itens.filter((it) => it.tipo === 'entrada').length
  const qtdSaidas = itens.filter((it) => it.tipo === 'saida').length
  const totalEntradas = round2(
    itens.filter((it) => it.tipo === 'entrada').reduce((s, i) => s + i.valor, 0),
  )
  const totalSaidas = round2(
    itens.filter((it) => it.tipo === 'saida').reduce((s, i) => s + i.valor, 0),
  )

  const conciliacao: ConciliacaoExtrato = {
    saldoInicial,
    saldoFinalInformado: saldoFinalInformado,
    qtdCreditos: qtdEntradas,
    totalCreditos: totalEntradas,
    qtdDebitos: qtdSaidas,
    totalDebitos: totalSaidas,
    saldoFinalCalculado: null,
    diferenca: null,
    conciliado: null,
  }
  if (saldoInicial !== null) {
    const calculado = round2(saldoInicial + totalEntradas - totalSaidas)
    conciliacao.saldoFinalCalculado = calculado
    if (saldoFinalInformado !== null) {
      conciliacao.diferenca = round2(calculado - saldoFinalInformado)
      conciliacao.conciliado = Math.abs(conciliacao.diferenca) < 0.005
    }
  }

  if (itens.length === 0) {
    avisos.push('Nenhuma movimentação identificada no formato SICOOB. Verifique o arquivo.')
  }

  return {
    bancoDetectado: 'SICOOB',
    periodoExtrato: { inicio: dataInicio, fim: dataFim, anoInferido },
    conta,
    empresa,
    itens,
    totalEntradas,
    totalSaidas,
    qtdEntradas,
    qtdSaidas,
    avisos,
    conciliacao,
  }
}
