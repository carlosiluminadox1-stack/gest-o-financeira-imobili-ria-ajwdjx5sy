// Mapa de categorias salvo ao ZERAR um mês no Fluxo de Caixa: a migration grava
// (tipo|dia|valor → categoria) para reaplicar, por casamento valor+tipo+dia, as
// categorias nos lançamentos reimportados pela tela de importação. Só categorias
// — as descrições voltam a ser as originais do extrato.
export interface ExtratoCategoriasMap {
  id: string
  user: string
  mes: string // 'YYYY-MM'
  chave: string // 'entrada|2026-11-05|427.06' ou 'saida|...'
  categoria: string
  aplicado: boolean
  created: string
  updated: string
}
