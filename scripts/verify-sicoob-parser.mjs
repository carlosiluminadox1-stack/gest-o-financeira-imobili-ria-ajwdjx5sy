/**
 * Script de verificação (executado uma vez, manualmente): roda o parser
 * SICOOB corrigido contra o texto REAL extraído do PDF de novembro e
 * imprime os totais, para conferência com os números oficiais.
 * Uso: node scripts/verify-sicoob-parser.mjs
 */
import { parseSicoobText } from '../src/lib/extrato/sicoobParser.ts'

const res = parseSicoobText(FULL_TEXT, 2026)

console.log('Itens:', res.itens.length)
console.log('Entradas:', res.qtdEntradas, '=', res.totalEntradas)
console.log('Saídas:', res.qtdSaidas, '=', res.totalSaidas)
console.log('Esperado: entradas 53507.74 | saídas 55812.12')
console.log(
  'Match:',
  res.totalEntradas === 53507.74 && res.totalSaidas === 55812.12 ? 'OK ✅' : '❌',
)
console.log(
  '\nItens extraídos (data, tipo, valor, descrição):',
  res.itens.map((i) => `${i.dataIso} ${i.sinal} ${i.valor.toFixed(2)} ${i.descricao.slice(0, 60)}`),
)
