/**
 * Validação off-line do parser SICOOB contra o PDF REAL de novembro/2026.
 * Extrai o texto (scripts/extract-pdf-text.mjs) e roda parseSicoobText,
 * imprimindo o relatório de conciliação.
 * Uso: node scripts/run-parser-novembro.mjs [caminho-do-pdf]
 */
import { readFileSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const pdfArg = process.argv[2]
const pdfPath = pdfArg
  ? path.resolve(pdfArg)
  : path.join(__dirname, '..', 'src', 'assets', 'jan-26-3889a.pdf')

// 1. extrai texto usando o mesmo script de extração (sem coordenadas Y)
execFileSync('node', [path.join(__dirname, 'extract-pdf-text.mjs'), pdfPath], {
  stdio: 'inherit',
})
const raw = readFileSync(path.join(__dirname, 'pdf-extractido.txt'), 'utf8')

// 2. roda o parser TS via esbuild (empacota num bundle temp e executa)
const tmp = mkdtempSync(path.join(os.tmpdir(), 'sicoob-'))
const entry = path.join(tmp, 'run.ts')
writeFileSync(
  entry,
  `
import { readFileSync } from 'node:fs'
import { parseSicoobText } from '${path.join(__dirname, '..', 'src', 'lib', 'extrato', 'sicoobParser').replace(/\\/g, '/')}'
const texto = readFileSync(${JSON.stringify(path.join(__dirname, 'pdf-extractido.txt'))}, 'utf8')
const res = parseSicoobText(texto, 2026)
const c = res.conciliacao
console.log(JSON.stringify({
  banco: res.bancoDetectado,
  qtdItens: res.itens.length,
  qtdEntradas: res.qtdEntradas, totalEntradas: res.totalEntradas,
  qtdSaidas: res.qtdSaidas, totalSaidas: res.totalSaidas,
  conciliacao: c,
  avisos: res.avisos,
}, null, 2))
`,
)
const outJs = path.join(tmp, 'run.js')
execFileSync(
  path.join(__dirname, '..', 'node_modules', '.bin', 'esbuild') +
    (process.platform === 'win32' ? '.cmd' : ''),
  [entry, '--bundle', '--platform=node', '--format=esm', '--outfile=' + outJs],
  { stdio: 'inherit', shell: process.platform === 'win32' },
)
execFileSync('node', [outJs], { stdio: 'inherit' })
rmSync(tmp, { recursive: true, force: true })
