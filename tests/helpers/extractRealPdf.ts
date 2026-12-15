/**
 * Extração de texto do PDF REAL (jan-26-3889a.pdf) com o MESMO algoritmo do
 * app (PDF.js, agrupamento por Y — espelhado de extratoProcessor.ts), para
 * usar nos testes do parser. Somente leitura: nada é gravado no banco.
 */
import { readFileSync } from 'node:fs'
import path from 'node:path'

const PDF_PATH = path.join(__dirname, '..', 'src', 'assets', 'jan-26-3889a.pdf')

export async function extractRealExtratoText(): Promise<string> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
  pdfjs.GlobalWorkerOptions.workerSrc = ''

  const data = new Uint8Array(readFileSync(PDF_PATH))
  const doc = await pdfjs.getDocument({ data, useSystemFonts: true }).promise

  const fullLines: string[] = []
  for (let pageNum = 1; pageNum <= doc.numPages; pageNum++) {
    const page = await doc.getPage(pageNum)
    const textContent = await page.getTextContent()
    const lineBuckets: { y: number; text: string }[] = []
    for (const item of textContent.items || []) {
      const str = item.str || ''
      if (!str.trim() && str !== ' ') continue
      const y = item.transform ? Math.round(item.transform[5]) : 0
      const bucket = lineBuckets.find((b) => Math.abs(b.y - y) <= 3)
      if (bucket) {
        bucket.text += (bucket.text.endsWith(' ') || str.startsWith(' ') ? '' : ' ') + str
      } else {
        lineBuckets.push({ y, text: str })
      }
    }
    lineBuckets.sort((a, b) => b.y - a.y)
    for (const lb of lineBuckets) {
      const clean = lb.text.trim()
      if (clean) fullLines.push(clean)
    }
  }
  return fullLines.join('\n')
}
