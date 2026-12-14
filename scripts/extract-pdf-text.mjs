/**
 * Script de uma execução: extrai o texto bruto do PDF SICOOB (jan-26-3889a.pdf)
 * sem dependências externas — infla os streams FlateDecode e junta as strings
 * dos operadores de texto (Tj/TJ). Saída: scripts/pdf-extractido.txt
 * Uso: node scripts/extract-pdf-text.mjs
 */
import { readFileSync, writeFileSync } from 'node:fs'
import zlib from 'node:zlib'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const pdfPath = process.argv[2] || path.join(__dirname, '..', 'src', 'assets', 'jan-26-3889a.pdf')

const buf = readFileSync(pdfPath)
const latin1 = buf.toString('latin1')

// Localiza todos os blocos stream ... endstream
const parts = []
const re = /stream\r?\n?/g
let m
while ((m = re.exec(latin1)) !== null) {
  const start = m.index + m[0].length
  const end = latin1.indexOf('endstream', start)
  if (end === -1) continue
  parts.push(latin1.slice(start, end))
}

console.log('streams encontrados:', parts.length)

const chunks = []
let ok = 0
for (const p of parts) {
  const bytes = Buffer.from(p, 'latin1')
  let out = null
  try {
    out = zlib.inflateSync(bytes)
  } catch {
    try {
      out = zlib.inflateRawSync(bytes)
    } catch {
      /* não é flate */
    }
  }
  if (out) {
    ok++
    chunks.push(out.toString('latin1'))
  }
}
console.log('streams inflados:', ok)

const content = chunks.join('\n')

// Extrai strings dos operadores de texto: (xxx) Tj e [(a) -12 (b)] TJ
const lines = []
const tjRe = /\((?:[^()\\]|\\.)*\)\s*Tj|\[(?:[^\]\\]|\\.)*\]\s*TJ/g
let t
const sb = []
let lastY = null
while ((t = tjRe.exec(content)) !== null) {
  const seg = t[0]
  const strs = [...seg.matchAll(/\((?:[^()\\]|\\.)*\)/g)].map((s) =>
    s[0]
      .slice(1, -1)
      .replace(/\\([()\\])/g, '$1')
      .replace(/\\(\d{1,3})/g, (_, d) => String.fromCharCode(parseInt(d, 8))),
  )
  if (strs.length) sb.push(strs.join(''))
}

writeFileSync(path.join(__dirname, 'pdf-extractido.txt'), sb.join('\n'), 'utf8')
console.log('segmentos de texto:', sb.length)
console.log('primeiras 30 linhas:')
console.log(sb.slice(0, 30).join('\n'))
