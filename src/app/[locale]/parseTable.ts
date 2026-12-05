import { readDelimitedRows } from "@/app/utils/delimitedText";

export const parseTable = (text: string): string[][] =>
  Array.from(readDelimitedRows(text, "\t"), (row) => row.cells);
