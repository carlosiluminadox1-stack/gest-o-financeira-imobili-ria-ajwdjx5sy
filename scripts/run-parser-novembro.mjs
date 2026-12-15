/**
 * Diagnóstico e teste do parser SICOOB contra a fixture do extrato REAL de
 * novembro/2026 (76 movimentações: 22 créditos / 54 débitos).
 *
 * Rodar com:  bun scripts/run-parser-novembro.ts
 * (Bun roda TypeScript nativamente — o parser real é importado, sem fixture
 * duplicada; nada é gravado no banco de dados).
 */
import { FIXTURE } from '../tests/sicoobParser.test'
import { parseSicoobText } from '../src/lib/extrato/sicoobParser'

const result = parseSicoobText(FIXTURE.join('\n'), 2026)
const creditos = result.itens.filter((i) => i.sinal === 'C')
const debitos = result.itens.filter((i) => i.sinal === 'D')

let falhas = 0
const check = (label, got, want) => {
  const ok = String(got) === String(want)
  console.log(`${ok ? 'OK     ' : 'FALHOU '} ${label}: ${got} (esperado ${want})`)
  if (!ok) falhas++
}

console.log('=== TESTE DO PARSER SICOOB (fixture novembro/2026) ===')
check('quantidade de movimentações', result.itens.length, 76)
check('créditos', creditos.length, 22)
check('débitos', debitos.length, 54)
check('total entradas', result.totalEntradas.toFixed(2), '53507.74')
check('total saídas', result.totalSaidas.toFixed(2), '55812.12')
check('saldo inicial', result.conciliacao.saldoInicial, 4164.21)
check('saldo final informado', result.conciliacao.saldoFinalInformado, 1859.83)
check('diferença de conciliação', result.conciliacao.diferenca, 0)
check('conciliado', result.conciliacao.conciliado, true)

console.log('\nAvisos do parser:')
if (result.avisos.length === 0) console.log('  (nenhum)')
result.avisos.forEach((a) => console.log(`  - ${a}`))

console.log(`\nItens extraídos (${result.itens.length}):`)
result.itens.forEach((i, idx) =>
  console.log(
    `${String(idx + 1).padStart(2, '0')} ${i.dataStr} ${i.sinal} ${i.valor.toFixed(2).padStart(9)} ${i.descricao.slice(0, 55)}`,
  ),
)

if (falhas > 0) {
  console.log(`\n>>> ${falhas} verificação(ões) FALHARAM.`)
  process.exit(1)
}
console.log('\n>>> Todas as verificações passaram.')
