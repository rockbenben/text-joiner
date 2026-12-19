import { PRESET_KEYS, type BuiltinPreset } from "./joinerPresetsDefs";

export const JOINER_EXPORT_FORMATS = {
  txt: "text/plain;charset=utf-8",
  csv: "text/csv;charset=utf-8",
  tsv: "text/tab-separated-values;charset=utf-8",
  md: "text/markdown;charset=utf-8",
  json: "application/json",
  sql: "application/sql",
} as const;

export type JoinerExportFormat = keyof typeof JOINER_EXPORT_FORMATS;
type PresetKey = (typeof PRESET_KEYS)[number];

const presetFormats: Record<PresetKey, JoinerExportFormat> = {
  presetCsv: "csv",
  presetQuotedCsv: "csv",
  presetTsv: "tsv",
  presetMarkdownList: "md",
  presetMarkdownLink: "md",
  presetJsonArray: "json",
  presetSqlIn: "sql",
  presetSqlValues: "sql",
};

export function matchJoinerPreset(
  presets: BuiltinPreset[],
  preferred: string,
  settings: Pick<BuiltinPreset, "template" | "lineSeparator" | "prefix" | "suffix">,
): PresetKey | undefined {
  const matches = presets.filter((p) => {
    if (p.template !== settings.template || p.lineSeparator !== settings.lineSeparator) return false;
    // A prefix/suffix is often used for a CSV/TSV header. JSON and SQL wrappers
    // are syntax, so arbitrary changes there must not trigger automatic escaping.
    const format = presetFormats[p.key];
    return format !== "json" && format !== "sql" || p.prefix === settings.prefix && p.suffix === settings.suffix;
  });
  return (matches.find((p) => p.key === preferred) ?? matches[0])?.key;
}

export const joinerPresetFormat = (key: PresetKey | undefined): JoinerExportFormat => key ? presetFormats[key] : "txt";

const quoteDelimited = (value: string, separator: "," | "\t", force = false) =>
  force || value.includes(separator) || /["\r\n]/.test(value) ? '"' + value.replaceAll('"', '""') + '"' : value;

export function joinerValueEncoder(key: PresetKey | undefined): ((value: string) => string) | undefined {
  switch (key) {
    case "presetCsv":
      return (value) => quoteDelimited(value, ",");
    case "presetQuotedCsv":
      // The existing template already surrounds each placeholder with quotes.
      return (value) => value.replaceAll('"', '""');
    case "presetTsv":
      return (value) => quoteDelimited(value, "\t");
    case "presetJsonArray":
      // Retain the preset's human-readable layout while escaping each string value.
      return (value) => JSON.stringify(value).slice(1, -1);
    case "presetSqlIn":
    case "presetSqlValues":
      return (value) => value.replaceAll("'", "''");
    default:
      return undefined;
  }
}

export function joinerHeaderLine(key: PresetKey | undefined, values: string[]): string | undefined {
  if (key !== "presetCsv" && key !== "presetQuotedCsv" && key !== "presetTsv") return undefined;
  if (!values.some((value) => value.trim())) return undefined;
  const delimiter = key === "presetTsv" ? "\t" : ",";
  return values.map((value) => quoteDelimited(value, delimiter, key === "presetQuotedCsv")).join(delimiter);
}
