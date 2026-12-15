/**
 * Diagnóstico do parser SICOOB — Etapa de extração REAL.
 *
 * Pega o PDF real de novembro/2026 (src/assets/jan-26-3889a.pdf), extrai o
 * texto integral de TODAS as páginas (pdfjs-dist), roda o parser sobre esse
 * texto REAL e imprime:
 *   - quantidade extraída × referência oficial (76 = 22C + 54D);
 *   - totais × referência (53.507,74 / 55.812,12 / saldos 4.164,21→1.859,83);
 *   - lista de movimentações do padrão oficial que NÃO apareceram (com motivo
 *     provável: data não reconhecida, descrição quebrada, C/D invertido);
 *   - avisos do parser (nenhum descarte silencioso).
 *
 * NÃO grava nada no banco de dados — só lê e imprime.
 * Uso: node scripts/diag-parser.mjs
 */
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const require = createRequire(import.meta.url)

const pdfPath = process.argv[2] || path.join(__dirname, '..', 'src', 'assets', 'jan-26-3889a.pdf')

// ---- 1. Extração do texto REAL (pdfjs-dist, todas as páginas) ----
const pdfjs = await import((await import.meta.resolve?.('pdfjs-dist')) ?? 'pdfjs-dist')
const data = new Uint8Array(readFileSync(pdfPath))
const doc = await pdfjs.getDocument({ data, useSystemFonts: true }).promise

console.log(`=== EXTRAÇÃO DO TEXTO REAL: ${path.basename(pdfPath)} (${doc.numPages} páginas) ===`)
const linhas = []
for (let p = 1; p <= doc.numPages; p++) {
  const page = await doc.getPage(p)
  const tc = await page.getTextContent()
  // Agrupa itens por linha (y arredondado) preservando a ordem de leitura (x)
  const rows = new Map()
  for (const item of tc.items) {
    if (!item.str?.trim()) continue
    const y = Math.round(item.transform[5])
    if (!rows.has(y)) rows.set(y, [])
    rows.get(y).push({ x: item.transform[4], s: item.str })
  }
  const ys = [...rows.keys()].sort((a, b) => b - a)
  for (const y of ys) {
    const segs = rows.get(y).sort((a, b) => a.x - b.x)
    let line = ''
    let lastEnd = null
    for (const seg of segs) {
      if (lastEnd !== null && seg.x - lastEnd > 1.5) line += ' '
      line += seg.s
      lastEnd = seg.x + seg.s.length * 4.5
    }
    linhas.push(line.replace(/\s+/g, ' ').trim())
  }
  linhas.push(`--- fim página ${p} ---`)
}
const fullText = linhas.join('\n')
console.log(`linhas extraídas: ${linhas.length}`)

// ---- 2. Parser sobre o texto REAL ----
const { parseSicoobText } = await import(
  path.join(__dirname, '..', 'src', 'lib', 'extrato', 'sicoobParser.ts')
)
const result = parseSicoobText(fullText, 2026)
const creditos = result.itens.filter((i) => i.sinal === 'C')
const debitos = result.itens.filter((i) => i.sinal === 'D')

const REF = { total: 76, creditos: 22, debitos: 54, entradas: 53507.74, saidas: 55812.12 }
const ok = (v, ref) => Math.abs(v - ref) < 0.005

console.log('\n=== RESULTADO SOBRE O TEXTO REAL ===')
console.log(
  `movimentações: ${result.itens.length} (esperado ${REF.total}) ${ok(result.itens.length, REF.total) ? '✅' : '❌'}`,
)
console.log(
  `créditos: ${creditos.length} (esperado ${REF.creditos}) ${ok(creditos.length, REF.creditos) ? '✅' : '❌'}`,
)
console.log(
  `débitos: ${debitos.length} (esperado ${REF.debitos}) ${ok(debitos.length, REF.debitos) ? '✅' : '❌'}`,
)
console.log(
  `total entradas: ${result.totalEntradas.toFixed(2)} (esperado ${REF.entradas.toFixed(2)}) ${ok(result.totalEntradas, REF.entradas) ? '✅' : '❌'}`,
)
console.log(
  `total saídas: ${result.totalSaidas.toFixed(2)} (esperado ${REF.saidas.toFixed(2)}) ${ok(result.totalSaidas, REF.saidas) ? '✅' : '❌'}`,
)
console.log(
  `conciliação: saldo inicial ${result.conciliacao.saldoInicial} + créditos − débitos → calculado ${result.conciliacao.saldoFinalCalculado} vs informado ${result.conciliacao.saldoFinalInformado} = diferença ${result.conciliacao.diferenca} (esperado 0,00) ${result.conciliacao.conciliado ? '✅' : '❌'}`,
)

// ---- 3. Valores de referência que NÃO apareceram (lista da auditoria) ----
const refCreditos = [
  21716.47, 4436.85, 4398.19, 4142.7, 3994.05, 3120.63, 2841.04, 2542.03, 2183.77, 1706.99, 1636.02,
  1100, 1000, 2000,
]
const refDebitos = [20010.24, 3959.26, 3994.05, 1380, 1313.3, 1215, 1170, 1080, 990]
const faltando = []
for (const v of refCreditos) {
  if (!creditos.some((i) => ok(i.valor, v))) faltando.push({ valor: v, esperado: 'crédito' })
}
for (const v of refDebitos) {
  if (!debitos.some((i) => ok(i.valor, v))) faltando.push({ valor: v, esperado: 'débito' })
}
console.log('\n=== MOVIMENTAÇÕES DE REFERÊNCIA AUSENTES NA EXTRAÇÃO ===')
if (faltando.length === 0) console.log('  (nenhuma — todos os valores de referência presentes)')
faltando.forEach((f) => console.log(`  - ${f.valor.toFixed(2)} (${f.esperado})`))

// ---- 4. Casos suspeitos na extração real ----
console.log('\n=== AVISOS DO PARSER (nenhum descarte silencioso) ===')
if (result.avisos.length === 0) console.log('  (nenhum)')
result.avisos.forEach((a) => console.log(`  - ${a}`))

const tiposInvertidos = result.itens.filter(
  (i) => /pix receb/i.test(i.descricao) && i.sinal === 'D',
)
console.log(`\nitens com "PIX RECEB" classificados como débito: ${tiposInvertidos.length}`)
tiposInvertidos.forEach((i) =>
  console.log(`  - ${i.dataStr} ${i.valor.toFixed(2)} ${i.descricao.slice(0, 60)}`),
)

console.log('\n=== ITENS EXTRAÍDOS DO TEXTO REAL ===')
result.itens.forEach((i, idx) =>
  console.log(
    `${String(idx + 1).padStart(2, '0')} ${i.dataStr} ${i.sinal} ${i.valor.toFixed(2).padStart(9)} ${i.descricao.slice(0, 60)}`,
  ),
)

if (
  !ok(result.itens.length, REF.total) ||
  !ok(result.totalEntradas, REF.entradas) ||
  !ok(result.totalSaidas, REF.saidas) ||
  !result.conciliacao.conciliado
) {
  console.log('\n>>> EXTRAÇÃO DIVERGE DA REFERÊNCIA — ver itens faltantes e avisos acima.')
  process.exit(1)
}
console.log(
  '\n>>> EXTRAÇÃO CONFERE COM A REFERÊNCIA OFICIAL (76 = 22C + 54D, conciliação R$ 0,00).',
)
