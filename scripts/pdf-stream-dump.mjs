import { inflateSync } from 'node:zlib'
import { readFileSync } from 'node:fs'

const buf = readFileSync('src/assets/jan-26-3889a.pdf')

// Procurar streams
const str = buf.toString('latin1')
let idx = 0
let streamIdx = 0
const allStrings = []

while (true) {
  const i1 = str.indexOf('stream\r\n', idx)
  const i2 = str.indexOf('stream\n', idx)
  let useIdx = -1
  let skip = 0
  if (i1 !== -1 && i2 !== -1) {
    useIdx = Math.min(i1, i2)
    skip = useIdx === i1 ? 8 : 7
  } else if (i1 !== -1) {
    useIdx = i1
    skip = 8
  } else if (i2 !== -1) {
    useIdx = i2
    skip = 7
  } else {
    break
  }

  const start = useIdx + skip
  const end = str.indexOf('endstream', start)
  if (end === -1) break

  const streamBuf = buf.subarray(start, end)
  try {
    const decompressed = inflateSync(streamBuf)
    const decompStr = decompressed.toString('latin1')
    console.log(`Stream ${streamIdx}: decompressed ${decompStr.length} bytes`)
    // Extrair comandos de texto PDF: (texto) Tj ou [ ... ] TJ
    const textPieces = []
    const tjRegex = /\(([^)]*)\)\s*Tj/g
    let m
    while ((m = tjRegex.exec(decompStr)) !== null) {
      textPieces.push(m[1])
    }
    const tjArrayRegex = /\[([^\]]*)\]\s*TJ/g
    while ((m = tjArrayRegex.exec(decompStr)) !== null) {
      const inner = m[1]
      const innerPieces = []
      const pRegex = /\(([^)]*)\)/g
      let pm
      while ((pm = pRegex.exec(inner)) !== null) {
        innerPieces.push(pm[1])
      }
      if (innerPieces.length) textPieces.push(innerPieces.join(''))
    }
    console.log(`  Pedaços de texto: ${textPieces.length}`)
    console.log(`  Amostra: ${textPieces.slice(0, 10).join(' | ')}`)
    allStrings.push(...textPieces)
  } catch (e) {
    console.log(`Stream ${streamIdx}: não descomprimiu (${e.message})`)
  }
  streamIdx++
  idx = end + 9
}

console.log(`Total de pedaços de texto: ${allStrings.length}`)
console.log('Todos os textos:\n' + allStrings.join('\n'))
