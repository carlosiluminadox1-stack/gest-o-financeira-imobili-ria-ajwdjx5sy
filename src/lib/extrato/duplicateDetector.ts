/**
 * Controle de duplicidades (ETAPA 2) — compara as movimentações do extrato
 * com as transações já cadastradas usando uma chave composta por:
 *   data + valor + natureza (entrada/saída) + identificação bancária (documento)
 *   + descrição normalizada.
 *
 * Regras (requisitos do usuário):
 * - Correspondência EXATA de todos os campos ⇒ duplicado confirmado
 *   (não gravado de novo; desmarcado por padrão na prévia).
 * - Mesma data + valor + natureza, mas descrição/documento DIFERENTES ⇒
 *   AMARELO "aguardando conferência": duas transações legítimas realizadas no
 *   mesmo dia com o mesmo valor NÃO são descartadas automaticamente — o usuário
 *   decide (marca ou desmarca) antes de confirmar.
 * - Nada é descartado silenciosamente: tudo aparece na prévia com o motivo.
 */

import type { TransacaoTipo } from '@/types'

export type MotivoDuplicidade =
  | 'identico_banco' // data+valor+natureza+doc+descrição idênticos aos já cadastrados
  | 'identico_lote' // item repetido dentro do próprio arquivo
  | 'conferencia_data_valor' // mesma data+valor+natureza, descrição diferente
  | 'conferencia_lote' // mesma data+valor+natureza repetido no lote com descrição diferente

export interface DuplicidadeInfo {
  motivo: MotivoDuplicidade
  chave: string
  chaveFraca: string
  descricaoExistente?: string
  transacaoExistenteId?: string
}

export interface ResultadoDuplicidades {
  mapa: Map<string, DuplicidadeInfo> // item.id -> info
  qtdDuplicadosExatos: number
  qtdConferencia: number
}

export interface ItemExtratoLite {
  id: string
  dataIso: string
  tipo: TransacaoTipo
  valor: number
  descricao: string
  documento?: string
}

/**
 * Forma mínima de uma transação existente usada na comparação.
 * `documento` não existe em Transacao; aqui é opcional e tipado.
 */
export type TransacaoExistenteLite = {
  id: string
  data: string
  tipo: TransacaoTipo
  valor: number
  descricao: string
  documento?: string
}

/** Normaliza texto para comparação: minúsculas, sem acentos, sem pontuação redundante. */
export function normalizarTextoDedup(texto: string): string {
  return (texto || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
}

/** Chave forte: data + valor + natureza + documento + descrição normalizada. */
export function chaveDeduplicacao(item: {
  dataIso: string
  tipo: string
  valor: number
  descricao: string
  documento?: string
}): string {
  return [
    item.dataIso,
    item.tipo,
    item.valor.toFixed(2),
    normalizarTextoDedup(item.documento || ''),
    normalizarTextoDedup(item.descricao || ''),
  ].join('|')
}

/** Chave fraca (ambiguidade): data + valor + natureza, sem descrição/documento. */
export function chaveDeduplicacaoFraca(item: {
  dataIso: string
  tipo: string
  valor: number
}): string {
  return [item.dataIso, item.tipo, item.valor.toFixed(2)].join('|')
}

/**
 * Detecta duplicidades entre os itens do extrato e as transações existentes.
 * Nunca descarta: devolve um mapa item.id -> DuplicidadeInfo para a prévia
 * decidir o que marcar/desmarcar e o que fica "aguardando conferência".
 */
export function detectarDuplicados(
  itens: ItemExtratoLite[],
  transacoesExistentes: TransacaoExistenteLite[],
): ResultadoDuplicidades {
  const mapa = new Map<string, DuplicidadeInfo>()
  let qtdDuplicadosExatos = 0
  let qtdConferencia = 0

  // Índices do banco
  const bancoPorChave = new Map<string, { id: string; descricao: string }>()
  const bancoPorChaveFraca = new Map<string, Array<{ id: string; descricao: string }>>()
  for (const t of transacoesExistentes) {
    const dataIso = (t.data || '').slice(0, 10)
    const item = {
      dataIso,
      tipo: t.tipo,
      valor: t.valor,
      descricao: t.descricao,
      documento: t.documento,
    }
    const key = chaveDeduplicacao(item)
    if (!bancoPorChave.has(key)) {
      bancoPorChave.set(key, { id: t.id, descricao: t.descricao })
    }
    const fk = chaveDeduplicacaoFraca(item)
    const arr = bancoPorChaveFraca.get(fk) || []
    arr.push({ id: t.id, descricao: t.descricao })
    bancoPorChaveFraca.set(fk, arr)
  }

  // Lote: chaves já vistas dentro do próprio arquivo
  const loteVistas = new Map<string, string>() // chave forte -> descrição do 1º
  const loteVistasFraca = new Map<string, string>() // chave fraca -> descrição do 1º

  for (const item of itens) {
    const ck = chaveDeduplicacao(item)
    const fk = chaveDeduplicacaoFraca(item)

    // 1) Duplicado exato contra o banco
    const existente = bancoPorChave.get(ck)
    if (existente) {
      mapa.set(item.id, {
        motivo: 'identico_banco',
        chave: ck,
        chaveFraca: fk,
        descricaoExistente: existente.descricao,
        transacaoExistenteId: existente.id,
      })
      qtdDuplicadosExatos++
      continue
    }

    // 2) Duplicado exato dentro do lote (mesma linha repetida no PDF)
    const noLote = loteVistas.get(ck)
    if (noLote) {
      mapa.set(item.id, {
        motivo: 'identico_lote',
        chave: ck,
        chaveFraca: fk,
        descricaoExistente: noLote,
      })
      qtdDuplicadosExatos++
      continue
    }

    // 3) Ambíguo contra o banco: mesma data+valor+natureza, descrição diferente
    const candidatos = bancoPorChaveFraca.get(fk) || []
    if (candidatos.length > 0) {
      mapa.set(item.id, {
        motivo: 'conferencia_data_valor',
        chave: ck,
        chaveFraca: fk,
        descricaoExistente: candidatos[0].descricao,
        transacaoExistenteId: candidatos[0].id,
      })
      qtdConferencia++
      continue
    }

    // 4) Mesma data+valor+natureza já vista no lote com descrição diferente:
    //    duas transações legítimas podem ser idênticas no mesmo dia — fica
    //    "aguardando conferência", NUNCA descartado automaticamente.
    const noLoteFraca = loteVistasFraca.get(fk)
    if (noLoteFraca) {
      mapa.set(item.id, {
        motivo: 'conferencia_lote',
        chave: ck,
        chaveFraca: fk,
        descricaoExistente: noLoteFraca,
      })
      qtdConferencia++
      continue
    }

    // 5) Nova movimentação: registra no lote para as próximas comparações
    loteVistas.set(ck, item.descricao)
    loteVistasFraca.set(fk, item.descricao)
  }

  return { mapa, qtdDuplicadosExatos, qtdConferencia }
}
