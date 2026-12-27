/** What to print on one label. */
export interface PrintLabel {
  key: string
  /** The big text: a bin's name or a battery's number. */
  title: string
  /** The small line under it. */
  note: string
  /** The full web address its QR code opens. */
  link: string
}

/** How many labels are on one sheet of Avery 5163. */
export const LABELS_PER_SHEET = 10

/** The labels split into sheets of ten. */
export function sheetsOf<T>(labels: T[]): T[][] {
  const sheets: T[][] = []
  for (let at = 0; at < labels.length; at += LABELS_PER_SHEET) sheets.push(labels.slice(at, at + LABELS_PER_SHEET))
  return sheets
}

/** The size class for a title, so long ones fit. */
export function titleSize(title: string): 'long' | 'medium' | undefined {
  if (title.length > 16) return 'long'
  return title.length > 7 ? 'medium' : undefined
}
