import { toLines } from "./joinColumns";

export interface JoinerColumnDraft {
  text: string;
  escaped?: boolean;
}

// Show one table row per editor line without losing a line break inside a cell.
// Escape backslashes too, so a literal "\n" remains different from a newline.
const encodeCell = (value: string) => value.replaceAll("\\", "\\\\").replaceAll("\r", "\\r").replaceAll("\n", "\\n");

export function makeJoinerColumnDraft(cells: string[]): JoinerColumnDraft {
  const escaped = cells.some((cell) => /[\r\n]/.test(cell));
  const text = (escaped ? cells.map(encodeCell) : cells).join("\n");
  // toLines ignores one terminal newline. Represent a real empty final cell
  // with one more separator, including a column containing only an empty cell.
  return { text: cells.length && cells[cells.length - 1] === "" ? text + "\n" : text, escaped };
}

export function joinerColumnCells(draft: JoinerColumnDraft | undefined): string[] {
  const lines = toLines(draft?.text ?? "");
  if (!draft?.escaped) return lines;
  return lines.map((line) => line.replace(/\\([\\rn])/g, (_, ch: string) => ch === "n" ? "\n" : ch === "r" ? "\r" : "\\"));
}
