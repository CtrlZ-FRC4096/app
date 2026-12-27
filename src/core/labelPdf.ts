/**
 * The label sheets as a PDF, for iPhones and iPads. Apps opened from the Home
 * Screen there can't print a page: window.print() does nothing. They can
 * share a file though, and the Share menu has Print, so there the Print
 * button makes this instead. The sizes match labels.css: Avery 5163.
 *
 * A PDF is plain text: numbered objects (pages, and what to draw on them),
 * then a list of where each one starts. Lengths are in points, 72 to an inch,
 * from the bottom left of the page.
 */
import { makeQr } from '../modules/scouting/qr'
import { sheetsOf, titleSize, type PrintLabel } from './labels'
import { thisDevice } from './push'

const INCH = 72
const PAGE = { width: 8.5 * INCH, height: 11 * INCH }
const LABEL = { width: 4 * INCH, height: 2 * INCH, gap: 0.188 * INCH, top: 0.5 * INCH, side: 0.156 * INCH, inside: 0.125 * INCH }
const CODE = 1.75 * INCH
const TEXT_LEFT = LABEL.inside + CODE + 0.1 * INCH
const TEXT_WIDTH = LABEL.width - TEXT_LEFT - LABEL.inside
const TITLE_POINTS = { short: 36, medium: 24, long: 15 }
const NOTE_POINTS = 9

/** How wide each letter of Helvetica Bold is, from space to ~, in thousandths of the text size. Every PDF reader has this font. */
const WIDTHS = [
  278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 333, 333, 584, 584, 584, 611,
  975, 722, 722, 722, 722, 667, 611, 778, 722, 278, 556, 722, 611, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 333, 278, 333, 584, 556,
  333, 556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556, 278, 889, 611, 611, 611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500, 389, 280, 389, 584,
]
const widthOf = (text: string, points: number) => [...text].reduce((sum, c) => sum + (WIDTHS[c.charCodeAt(0) - 32] ?? 722), 0) * (points / 1000)

/** Split text into lines that fit: between words, or inside a word that's too long by itself. */
export function wrap(text: string, points: number, width: number): string[] {
  const lines: string[] = []
  let line = ''
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const longer = line ? `${line} ${word}` : word
    if (widthOf(longer, points) <= width) {
      line = longer
      continue
    }
    if (line) lines.push(line)
    line = ''
    for (const letter of word) {
      if (line && widthOf(line + letter, points) > width) {
        lines.push(line)
        line = ''
      }
      line += letter
    }
  }
  return line ? [...lines, line] : lines
}

/** Punctuation phones type that the PDF's letters keep at other numbers. */
const CURLY: Record<string, number> = { '‘': 0x91, '’': 0x92, '“': 0x93, '”': 0x94, '–': 0x96, '—': 0x97 }

/** Text as a PDF writes it. A letter the font doesn't have, like an emoji, becomes "?". */
function pdfText(text: string): string {
  const letters = [...text].map((c) => {
    const code = CURLY[c] ?? c.codePointAt(0)!
    return (code >= 32 && code < 127) || (code >= 160 && code < 256) || c in CURLY ? code : 63
  })
  return `<${letters.map((code) => code.toString(16).padStart(2, '0')).join('')}>`
}

const n = (value: number) => String(Math.round(value * 1000) / 1000)

/** The drawing instructions for one label, whose top left corner is at (left, top). */
function drawLabel(label: PrintLabel, left: number, top: number): string {
  const out: string[] = []
  const code = makeQr(label.link)
  if (code) {
    // 4 clear squares on each side, which scanners need.
    const square = CODE / (code.size + 8)
    const x0 = left + LABEL.inside + 4 * square
    const y0 = top - LABEL.inside - 4 * square
    code.modules.forEach((row, y) => {
      // A run of dark squares is one bar, so no hairline gaps show between them.
      for (let x = 0; x < row.length; x++) {
        if (!row[x]) continue
        const start = x
        while (row[x + 1]) x++
        out.push(`${n(x0 + start * square)} ${n(y0 - (y + 1) * square)} ${n((x + 1 - start) * square)} ${n(square)} re`)
      }
    })
    out.push('f')
  }
  const points = TITLE_POINTS[titleSize(label.title) ?? 'short']
  const lines = [
    ...wrap(label.title, points, TEXT_WIDTH).map((text) => ({ text, font: 'B', points, height: points * 1.05 })),
    ...wrap(label.note, NOTE_POINTS, TEXT_WIDTH).map((text) => ({ text, font: 'R', points: NOTE_POINTS, height: NOTE_POINTS * 1.3 })),
  ]
  let y = top - LABEL.height / 2 + lines.reduce((sum, line) => sum + line.height, 0) / 2
  for (const line of lines) {
    out.push(`BT /${line.font} ${line.points} Tf ${n(left + TEXT_LEFT)} ${n(y - line.points * 0.8)} Td ${pdfText(line.text)} Tj ET`)
    y -= line.height
  }
  return out.join('\n')
}

/** The label sheets as the text of a PDF, one page for each sheet. */
export function labelsPdf(labels: PrintLabel[]): string {
  const pages = sheetsOf(labels).map((sheet) =>
    sheet
      .map((label, i) => drawLabel(label, LABEL.side + (i % 2) * (LABEL.width + LABEL.gap), PAGE.height - LABEL.top - Math.floor(i / 2) * LABEL.height))
      .join('\n'),
  )
  const font = (name: string) => `<< /Type /Font /Subtype /Type1 /BaseFont /${name} /Encoding /WinAnsiEncoding >>`
  // Objects 1 to 4, then two for each page: the page, and its drawing.
  const objects = [
    // PrintScaling None asks for full size, so the labels line up with the sheet.
    '<< /Type /Catalog /Pages 2 0 R /ViewerPreferences << /PrintScaling /None >> >>',
    `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${5 + i * 2} 0 R`).join(' ')}] /MediaBox [0 0 ${PAGE.width} ${PAGE.height}] >>`,
    font('Helvetica-Bold'),
    font('Helvetica'),
    ...pages.flatMap((drawing, i) => [
      `<< /Type /Page /Parent 2 0 R /Resources << /Font << /B 3 0 R /R 4 0 R >> >> /Contents ${6 + i * 2} 0 R >>`,
      `<< /Length ${drawing.length} >>\nstream\n${drawing}\nendstream`,
    ]),
  ]
  let pdf = '%PDF-1.4\n'
  const starts = objects.map((object, i) => {
    const start = pdf.length
    pdf += `${i + 1} 0 obj\n${object}\nendobj\n`
    return start
  })
  const list = pdf.length
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${starts.map((start) => `${String(start).padStart(10, '0')} 00000 n \n`).join('')}`
  return `${pdf}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${list}\n%%EOF\n`
}

/** Whether the Print button opens the Share menu with a PDF here, instead of printing: iPhones and iPads. */
export function sharesLabels(): boolean {
  return thisDevice().ios && typeof navigator.canShare === 'function' && navigator.canShare({ files: [new File([''], 'labels.pdf', { type: 'application/pdf' })] })
}

/**
 * Print the labels. Call it straight from a tap: iPhones only open the Share
 * menu then. Gives what to tell the person if it couldn't, or null.
 */
export async function printLabels(labels: PrintLabel[]): Promise<string | null> {
  if (!sharesLabels()) {
    window.print()
    return null
  }
  try {
    await navigator.share({ files: [new File([labelsPdf(labels)], 'Ctrl-Z labels.pdf', { type: 'application/pdf' })] })
    return null
  } catch (error) {
    // They closed the Share menu.
    if ((error as { name?: string }).name === 'AbortError') return null
    return "Couldn't open the Share menu. Try again, or open the app on a computer to print."
  }
}
