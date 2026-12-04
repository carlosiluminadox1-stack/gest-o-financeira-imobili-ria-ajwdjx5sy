import { ClientResponseError } from 'pocketbase'

export type FieldErrors = Record<string, string>

export function extractFieldErrors(error: unknown): FieldErrors {
  if (!(error instanceof ClientResponseError)) return {}
  const data = error.response?.data
  if (!data || typeof data !== 'object') return {}
  const errors: FieldErrors = {}
  for (const [field, detail] of Object.entries(data)) {
    if (
      detail &&
      typeof detail === 'object' &&
      'message' in detail &&
      typeof (detail as { message: unknown }).message === 'string'
    ) {
      errors[field] = (detail as { message: string }).message
    }
  }
  return errors
}

export function getErrorMessage(error: unknown): string {
  if (!(error instanceof ClientResponseError)) {
    return error instanceof Error ? error.message : 'An unexpected error occurred.'
  }
  const msgs = Object.values(extractFieldErrors(error))
  return msgs.length > 0 ? msgs.join(' ') : error.message || 'An unexpected error occurred.'
}

// Rótulos em português dos campos usados pelo PocketBase nas coleções do app
const CAMPOS_PT: Record<string, string> = {
  titulo_imovel: 'Descrição do imóvel',
  cliente: 'Cliente',
  corretor: 'Corretor responsável',
  captador: 'Captador',
  captadores: 'Captadores',
  valor_vgv: 'Valor do imóvel (VGV)',
  percentual_comissao: '% da comissão',
  valor_comissao: 'Valor da comissão',
  data_venda: 'Data de competência',
  data_recebimento: 'Data de recebimento',
  status: 'Status',
  user: 'Usuário',
  situacao_recebimento: 'Situação do recebimento',
  valor_recebido: 'Valor recebido',
  forma_pagamento: 'Forma de pagamento',
  tipo_venda: 'Tipo de negociação',
  is_valor_fixo: 'Modo valor fixo',
  codigo_referencia: 'Código de referência',
  valor_previsto_imobiliaria: 'Previsto líquido da imobiliária',
  venda: 'Venda',
  parte: 'Parte da comissão',
  percentual: 'Percentual',
  valor: 'Valor',
  descricao: 'Descrição',
  data: 'Data',
  data_competencia: 'Data de competência',
  data_vencimento: 'Data de vencimento',
  categoria: 'Categoria',
  observacoes: 'Observações',
}

// Traduz as mensagens de validação cruas do PocketBase
function traduzDetalhe(msg: string): string {
  const m = msg.toLowerCase()
  if (
    m.includes('cannot be blank') ||
    m.includes('não pode ficar em branco') ||
    m.includes('cannot be empty') ||
    m.includes('empty')
  ) {
    return 'campo obrigatório não preenchido'
  }
  if (m.includes('invalid value') || m.includes('valor inválido')) {
    return 'valor inválido para este campo'
  }
  if (m.includes('not exist') || m.includes('no rows') || m.includes('relation')) {
    return 'registro relacionado não encontrado'
  }
  return msg
}

/**
 * Converte um erro do PocketBase em mensagem amigável em português,
 * indicando qual campo falhou na validação.
 */
export function getSaveErrorMessage(error: unknown, contexto: string): string {
  if (!(error instanceof ClientResponseError)) {
    return error instanceof Error && error.message
      ? error.message
      : `Erro ao salvar ${contexto}. Tente novamente.`
  }

  const fieldErrors = extractFieldErrors(error)
  const partes = Object.entries(fieldErrors).map(([campo, msg]) => {
    const nome = CAMPOS_PT[campo] || campo
    return `${nome}: ${traduzDetalhe(msg)}`
  })

  if (partes.length > 0) {
    return `Não foi possível salvar ${contexto}. ${partes.join('. ')}.`
  }
  if (error.status === 400) {
    return `Não foi possível salvar ${contexto}. Verifique os campos obrigatórios e os valores informados.`
  }
  if (error.status === 403) {
    return `Você não tem permissão para salvar ${contexto}.`
  }
  if (error.status === 0) {
    return 'Falha de conexão com o servidor. Verifique sua internet e tente novamente.'
  }
  return error.message || `Erro ao salvar ${contexto}. Tente novamente.`
}
