/** How many labels are on one sheet of Avery 5163. */
export const LABELS_PER_SHEET = 10

/** The labels split into sheets of ten. */
export function sheetsOf<T>(labels: T[]): T[][] {
  const sheets: T[][] = []
  for (let at = 0; at < labels.length; at += LABELS_PER_SHEET) sheets.push(labels.slice(at, at + LABELS_PER_SHEET))
  return sheets
}
