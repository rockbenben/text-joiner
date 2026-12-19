"use client";
import React, { useMemo, useState, useRef, useEffect } from "react";
import { App, Button, Input, InputNumber, Modal, Popconfirm, Segmented, Select, Switch, Tooltip, type GetRef } from "antd";
import {
  ClearOutlined,
  CloseOutlined,
  CopyOutlined,
  DownloadOutlined,
  ExportOutlined,
  ImportOutlined,
  MergeCellsOutlined,
  MinusOutlined,
  PlusOutlined,
  SaveOutlined,
} from "@ant-design/icons";
import { useTranslations } from "next-intl";
import StatsFooter from "@/app/components/StatsFooter";
import { useLocalStorage } from "@/app/hooks/useLocalStorage";
import { useCopyToClipboard } from "@/app/hooks/useCopyToClipboard";
import { useTextStats } from "@/app/hooks/useTextStats";
import { usePresetCollection } from "@/app/hooks/usePresetCollection";
import { useFileExport } from "@/app/hooks/useFileExport";
import { parseEscapeChars } from "@/app/utils";
import styles from "./textJoiner.module.css";
import { joinCellsWithMeta, joinColumns, toLines, type JoinOptions } from "./joinColumns";
import { serializeJoinerConfig, parseJoinerConfig, MAX_COLUMNS, type JoinerPreset, type JoinerSettings } from "./joinerConfig";
import { buildPresets, JOINER_EXAMPLES, type BuiltinPreset, type JoinerExample } from "./joinerPresetsDefs";
import { extendTemplate } from "./extendTemplate";
import { parseTable } from "./parseTable";
import { joinerColumnCells, makeJoinerColumnDraft, type JoinerColumnDraft } from "./joinerColumnDraft";
import { JOINER_EXPORT_FORMATS, joinerHeaderLine, joinerPresetFormat, joinerValueEncoder, matchJoinerPreset, type JoinerExportFormat } from "./joinerExport";

const { TextArea } = Input;

const countFormatter = new Intl.NumberFormat("en-US");

const TextJoiner = () => {
  const t = useTranslations("TextJoiner");
  const tCommon = useTranslations("common");
  const { copyToClipboard } = useCopyToClipboard();
  const { message } = App.useApp();
  const exportFile = useFileExport();
  const [presetModalOpen, setPresetModalOpen] = useState(false);
  const [presetName, setPresetName] = useState("");
  const [exportChoice, setExportChoice] = useState<"auto" | JoinerExportFormat>("auto");
  const [includeHeader, setIncludeHeader] = useState(false);
  const [headerNames, setHeaderNames] = useState<string[]>([]);

  const [columnCount, setColumnCount] = useLocalStorage("text-joiner-columnCount", 2);
  // 列内容不持久化（可能是大文本），刷新即清
  const [columnValues, setColumnValues] = useState<JoinerColumnDraft[]>([]);
  const [template, setTemplate] = useLocalStorage("text-joiner-template", "{1},{2}");
  const [alignMode, setAlignMode] = useLocalStorage<"pad" | "truncate">("text-joiner-alignMode", "pad");
  const [skipEmptyRows, setSkipEmptyRows] = useLocalStorage("text-joiner-skipEmptyRows", true);
  const [lineSeparator, setLineSeparator] = useLocalStorage("text-joiner-lineSeparator", "\\n");
  const [prefix, setPrefix] = useLocalStorage("text-joiner-prefix", "");
  const [suffix, setSuffix] = useLocalStorage("text-joiner-suffix", "");
  // 当前"活"的内置预设 key（空=无）。驱动 chip 高亮 + 改列数时模板联动重生。
  const [activeBuiltinKey, setActiveBuiltinKey] = useLocalStorage("text-joiner-activeBuiltinKey", "");
  // For identical one-column CSV/TSV shapes, retain the last explicit preset choice.
  const [preferredBuiltin, setPreferredBuiltin] = useLocalStorage("text-joiner-preferredBuiltin", "");
  // Excel/表格粘贴自动拆列。默认开（常见诉求）；关掉则含 Tab 文本整块进单框（逃生舱）。
  const [autoSplitPaste, setAutoSplitPaste] = useLocalStorage("text-joiner-autoSplitPaste", true);
  const [firstRowHeader, setFirstRowHeader] = useLocalStorage("text-joiner-firstRowHeader", false);

  // 点 {N} 芯片把占位符插到模板光标处：需拿到 textarea DOM 读/写选区
  const templateRef = useRef<GetRef<typeof TextArea>>(null);
  const pendingCaret = useRef<number | null>(null);

  // 渲染始终以 cols 为准：columnCount 越界钳到 1..MAX，缺位的内容取空串
  const colCount = Math.min(Math.max(columnCount, 1), MAX_COLUMNS);
  const cols = useMemo(() => Array.from({ length: colCount }, (_, i) => columnValues[i]?.text ?? ""), [colCount, columnValues]);
  const cellColumns = useMemo(() => Array.from({ length: colCount }, (_, i) => joinerColumnCells(columnValues[i])), [colCount, columnValues]);
  const hasEscapedColumn = columnValues.slice(0, colCount).some((column) => column?.escaped);
  const presets = useMemo(() => buildPresets(cols.length), [cols.length]);
  const matchedPreset = useMemo(
    () => matchJoinerPreset(presets, activeBuiltinKey || preferredBuiltin, { template, lineSeparator, prefix, suffix }),
    [presets, activeBuiltinKey, preferredBuiltin, template, lineSeparator, prefix, suffix],
  );
  const autoFormat = joinerPresetFormat(matchedPreset);
  const exportFormat = exportChoice === "auto" ? autoFormat : exportChoice;
  const canAddHeader = autoFormat === "csv" || autoFormat === "tsv";
  const headerLine = includeHeader ? joinerHeaderLine(matchedPreset, cols.map((_, i) => headerNames[i] ?? "")) : undefined;

  const usedPlaceholders = useMemo(() => {
    const set = new Set<number>();
    const re = /\{(\d+)\}/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(template)) !== null) {
      const idx = Number(m[1]);
      if (idx >= 1 && idx <= colCount) set.add(idx);
    }
    return set;
  }, [template, colCount]);

  // 已解转义的最终选项（UI 层负责 parseEscapeChars，纯函数收到字面值）
  const options: JoinOptions = useMemo(
    () => ({
      template, alignMode, skipEmptyRows, lineSeparator: parseEscapeChars(lineSeparator),
      prefix: parseEscapeChars(prefix), suffix: parseEscapeChars(suffix),
      encodeValue: joinerValueEncoder(matchedPreset), headerLine,
    }),
    [template, alignMode, skipEmptyRows, lineSeparator, prefix, suffix, matchedPreset, headerLine],
  );

  const lineCounts = useMemo(() => cellColumns.map((cells) => cells.length), [cellColumns]);
  const hasContent = cellColumns.some((cells) => cells.some((cell) => cell.trim()));
  const hasRowMismatch = hasContent && cols.length > 1 && new Set(lineCounts).size > 1;

  // 实时结果：有内容且模板非空才计算；空结果的三种成因由输出区分别提示
  const joined = useMemo(
    () => (hasContent && template ? joinCellsWithMeta(cellColumns, options) : { text: "", rowCount: 0 }),
    [hasContent, template, cellColumns, options],
  );
  const result = joined.text;
  const resultStats = useTextStats(result);

  // 命名自定义模板(模板 + 连接符 + 前缀 + 后缀四件套)的增删改查。编辑字段后不自动清
  // active(同 PromptPresetPicker),由「更新」按钮显式回存。
  const joinerStore = usePresetCollection<JoinerPreset>("text-joiner-presets", "text-joiner-activePresetId");
  const saveJoinerPreset = (name: string) => joinerStore.add({ id: String(Date.now()), name, template, lineSeparator, prefix, suffix });
  const loadJoinerPreset = (id: string) => {
    if (!id) return joinerStore.setActiveId("");
    const p = joinerStore.items.find((x) => x.id === id);
    if (!p) return;
    setTemplate(p.template);
    setLineSeparator(p.lineSeparator);
    setPrefix(p.prefix);
    setSuffix(p.suffix);
    setActiveBuiltinKey("");
    setPreferredBuiltin("");
    joinerStore.setActiveId(id);
  };
  const updateJoinerPreset = () => {
    if (joinerStore.activeId) joinerStore.update(joinerStore.activeId, { template, lineSeparator, prefix, suffix });
  };

  const handleExportConfig = () => {
    const settings: JoinerSettings = { template, alignMode, skipEmptyRows, lineSeparator, prefix, suffix, columnCount: cols.length };
    void exportFile(serializeJoinerConfig(joinerStore.items, settings), "text-joiner-config.json", "application/json");
  };

  const handleImportConfig = () => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".json";
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) return;
      try {
        const cfg = parseJoinerConfig(await file.text());
        joinerStore.setItems(cfg.presets);
        joinerStore.setActiveId(""); // 旧 active 可能指向已不存在的模板
        setActiveBuiltinKey(""); // 导入应用自己的模板，脱离活内置预设
        setPreferredBuiltin("");
        const s = cfg.settings;
        setTemplate(s.template);
        setAlignMode(s.alignMode);
        setSkipEmptyRows(s.skipEmptyRows);
        setLineSeparator(s.lineSeparator);
        setPrefix(s.prefix);
        setSuffix(s.suffix);
        setColumnCount(s.columnCount);
        message.success(t("importSuccess"));
      } catch (e) {
        message.error(t("importFailed", { error: e instanceof Error ? e.message : String(e) }));
      }
    };
    input.click();
  };

  const handleSavePreset = () => {
    if (!presetName.trim()) {
      message.error(t("presetNameRequired"));
      return;
    }
    saveJoinerPreset(presetName.trim());
    setPresetModalOpen(false);
    message.success(t("presetSaved"));
  };

  const setColumnValue = (index: number, value: string) =>
    setColumnValues((prev) => {
      const next = [...prev];
      next[index] = { text: value, escaped: value !== "" && prev[index]?.escaped };
      return next;
    });

  const getTemplateEl = (): HTMLTextAreaElement | null => templateRef.current?.resizableTextArea?.textArea ?? null;

  // 点 {N} 芯片插入占位符：聚焦时插到光标处（替换选区），未聚焦则追加到末尾。
  // 记下目标光标位，待 template 提交后由 effect 恢复焦点与光标，方便连续插/编辑。
  const insertPlaceholder = (n: number) => {
    const token = `{${n}}`;
    const el = getTemplateEl();
    const focused = !!el && document.activeElement === el;
    const start = focused ? el.selectionStart : template.length;
    const end = focused ? el.selectionEnd : template.length;
    pendingCaret.current = start + token.length;
    setTemplate(template.slice(0, start) + token + template.slice(end));
    setActiveBuiltinKey(""); // 手动编辑，脱离活内置预设
  };

  useEffect(() => {
    const pos = pendingCaret.current;
    if (pos == null) return;
    pendingCaret.current = null;
    const el = getTemplateEl();
    if (el) {
      el.focus();
      el.setSelectionRange(pos, pos);
    }
  }, [template]);

  // 从 Excel/表格复制的多列是 TSV（列 Tab、行换行）。粘贴内容含 Tab 即当整张表：
  // 拆列铺到各列框、列数联动（模板随之扩/截）。不含 Tab 的普通粘贴走默认（进单框）。
  // 整表粘贴一律从第 1 列铺起（与粘到哪个框无关），并替换现有各列内容。
  const handleColumnPaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    if (!autoSplitPaste) return;
    const text = e.clipboardData.getData("text");
    if (!text.includes("\t")) return;
    const grid = parseTable(text);
    const srcWidth = grid.reduce((max, row) => Math.max(max, row.length), 0);
    if (srcWidth < 2) return; // Tab inside a quoted cell is not a column separator.
    e.preventDefault();
    const width = Math.min(srcWidth, MAX_COLUMNS);
    // Only consume a header when the user opts in, never infer it from text.
    const rows = firstRowHeader ? grid.slice(1) : grid;
    const headings = firstRowHeader ? grid[0].slice(0, width) : [];
    setHeaderNames(headings);
    setIncludeHeader(firstRowHeader);
    setColumnValues(Array.from({ length: width }, (_, j) => makeJoinerColumnDraft(rows.map((r) => r[j] ?? ""))));
    changeColumnCount(width); // 复用列数联动：内置预设重生 / 手打模板按形状扩截
    if (srcWidth > MAX_COLUMNS) message.warning(t("pasteClamped", { count: srcWidth, max: MAX_COLUMNS }));
    else message.success(t("pasteSuccess", { rows: rows.length, cols: width }));
  };

  const applyBuiltin = (p: BuiltinPreset) => {
    setTemplate(p.template);
    setLineSeparator(p.lineSeparator);
    setPrefix(p.prefix);
    setSuffix(p.suffix);
    setPreferredBuiltin(p.key);
    setActiveBuiltinKey(p.key); // 该内置预设变"活"（高亮 + 后续随列数联动）
    joinerStore.setActiveId(""); // 内置与自定义互斥，避免「更新」误覆盖自定义
  };

  // 改列数：设新值后，若有活内置预设，按新列数重生其四字段（模板联动）。
  const changeColumnCount = (n: number) => {
    const clamped = Math.min(Math.max(n, 1), MAX_COLUMNS);
    setColumnCount(clamped);
    if (activeBuiltinKey) {
      const p = buildPresets(clamped).find((x) => x.key === activeBuiltinKey);
      if (p) applyBuiltin(p);
    } else {
      // 手打/自定义模板：可生成形状则随列数扩/截（不动连接符/前后缀）。
      // 直接 setter，不经模板 onChange，故不改 activeBuiltinKey（本分支下已空）。
      const nextTemplate = extendTemplate(template, clamped);
      if (nextTemplate !== template) setTemplate(nextTemplate);
    }
  };

  // 预设行内预览：用每列 2 行的样例跑一遍，展示实际产出形状（a1/a2、b1/b2…）
  const previewColumns = (n: number) => Array.from({ length: n }, (_, i) => `${String.fromCharCode(97 + i)}1\n${String.fromCharCode(97 + i)}2`);

  const presetPreview = (p: BuiltinPreset) =>
    joinColumns(previewColumns(cols.length), {
      template: p.template,
      alignMode: "pad",
      skipEmptyRows: false,
      lineSeparator: parseEscapeChars(p.lineSeparator),
      prefix: parseEscapeChars(p.prefix),
      suffix: parseEscapeChars(p.suffix),
    });

  const examplePreviews = useMemo(
    () =>
      JOINER_EXAMPLES.map((ex) => {
        const preset = buildPresets(ex.columns.length).find((p) => p.key === ex.presetKey);
        const full = preset
          ? joinColumns(ex.columns, {
              template: preset.template,
              alignMode: "pad",
              skipEmptyRows: true,
              lineSeparator: parseEscapeChars(preset.lineSeparator),
              prefix: parseEscapeChars(preset.prefix),
              suffix: parseEscapeChars(preset.suffix),
            })
          : "";
        const lines = full.split("\n");
        const previewLines = lines.slice(0, 3);
        const preview = lines.length > 3 ? [...previewLines, "…"].join("\n") : previewLines.join("\n");
        const maxRows = Math.max(...ex.columns.map((c) => toLines(c).length));
        return {
          ...ex,
          colCount: ex.columns.length,
          rowCount: maxRows,
          preview,
        };
      }),
    [],
  );

  const applyExample = (ex: JoinerExample) => {
    const nextCols = ex.columns.length;
    const preset = buildPresets(nextCols).find((p) => p.key === ex.presetKey);
    setColumnCount(nextCols);
    setColumnValues(ex.columns.map((text) => ({ text })));
    setHeaderNames([]);
    setIncludeHeader(false);
    if (preset) applyBuiltin(preset);
  };

  const colsGridTier = colCount <= 4 ? String(colCount) : "many";

  return (
    <div className={styles.surface}>
      <div className={styles.workspace}>
        {/* ── Tier 1: Full-width Columns Deck ─────────────────────────────────── */}
        <section className={styles.deck} aria-label={t("columnsTitle")}>
          <div className={styles.head}>
            <span className={styles.paneTitle}>
              <span className={styles.titleDot} aria-hidden />
              {t("columnsTitle")}
            </span>
            {hasRowMismatch && <span className={styles.mismatchPill}>{t("rowsMismatch")}</span>}
            <span className={styles.spacer} />
            <div className={styles.tools}>
              {/* 减小列数不截断内容：超出列休眠保留，调回即恢复，输出只读取前 N 列 */}
              <div className={styles.stepper}>
                <span className={styles.stepperLabel}>{t("columnCount")}</span>
                <div className={styles.stepperGroup}>
                  <button
                    type="button"
                    className={styles.stepperBtn}
                    disabled={colCount <= 1}
                    onClick={() => changeColumnCount(colCount - 1)}
                    aria-label={t("removeColumn")}
                  >
                    <MinusOutlined aria-hidden />
                  </button>
                  <InputNumber
                    size="small"
                    variant="borderless"
                    controls={false}
                    min={1}
                    max={MAX_COLUMNS}
                    precision={0}
                    value={colCount}
                    onChange={(value) => changeColumnCount(value ?? 1)}
                    className={styles.stepperInput}
                    aria-label={t("columnCount")}
                  />
                  <button
                    type="button"
                    className={styles.stepperBtn}
                    disabled={colCount >= MAX_COLUMNS}
                    onClick={() => changeColumnCount(colCount + 1)}
                    aria-label={t("addColumn")}
                  >
                    <PlusOutlined aria-hidden />
                  </button>
                </div>
              </div>
              <Button
                type="text"
                danger
                size="small"
                icon={<ClearOutlined aria-hidden />}
                disabled={!hasContent && !headerNames.some(Boolean)}
                onClick={() => {
                  setColumnValues([]);
                  setHeaderNames([]);
                  setIncludeHeader(false);
                }}
                aria-label={tCommon("clearAll")}
              >
                {tCommon("clearAll")}
              </Button>
            </div>
          </div>

          <div className={styles.deckBody}>
            <div className={styles.columnsGrid} data-cols={colsGridTier}>
              {cols.map((val, i) => {
                const colNum = i + 1;
                const isUsed = usedPlaceholders.has(colNum);
                return (
                  <div key={i} className={styles.colCard}>
                    <div className={styles.colHead}>
                      <Tooltip title={t("insertPlaceholder", { num: colNum })}>
                        <button
                          type="button"
                          className={`${styles.colBadge} ${isUsed ? styles.colBadgeUsed : ""}`}
                          aria-label={t("insertPlaceholder", { num: colNum })}
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => insertPlaceholder(colNum)}
                        >
                          {`{${colNum}}`}
                        </button>
                      </Tooltip>
                      <div className={styles.colMeta}>
                        <span className={styles.colCount}>{tCommon("lineCount", { count: lineCounts[i] })}</span>
                        {val !== "" && (
                          <button
                            type="button"
                            className={styles.colClearBtn}
                            aria-label={t("clearColumn", { num: colNum })}
                            onClick={() => setColumnValue(i, "")}
                          >
                            <CloseOutlined aria-hidden />
                          </button>
                        )}
                      </div>
                    </div>
                    <div className={styles.colAreaWrap}>
                      <TextArea
                        variant="borderless"
                        rows={colCount > 4 ? 4 : 5}
                        className={styles.colArea}
                        value={val}
                        onChange={(e) => setColumnValue(i, e.target.value)}
                        onPaste={handleColumnPaste}
                        aria-describedby={columnValues[i]?.escaped ? "tj-multiline-note" : undefined}
                        dir="auto"
                        placeholder={t("columnPlaceholder", { num: colNum })}
                        aria-label={`{${colNum}}`}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className={styles.deckFooter}>
            <label className={styles.pasteToggle}>
              <Switch size="small" checked={autoSplitPaste} onChange={setAutoSplitPaste} aria-label={t("autoSplitPaste")} />
              <span>{t("pasteHint")}</span>
            </label>
            {autoSplitPaste && (
              <label className={styles.pasteToggle}>
                <Switch size="small" checked={firstRowHeader} onChange={setFirstRowHeader} aria-label={t("pastedHeader")} />
                <span>{t("pastedHeader")}</span>
              </label>
            )}
            {hasEscapedColumn && (
              <span id="tj-multiline-note" className={styles.pasteNote}>{t("multilineCells")}</span>
            )}
          </div>
        </section>

        {/* ── Tier 2: Split Live Workbench ────────────────────────────────────── */}
        <div className={styles.workbench}>
          {/* Left Pane: Template, Presets, Assembly & Row Handling */}
          <section className={`${styles.pane} ${styles.paneEditor}`}>
            <div className={styles.head}>
              <span className={styles.paneTitle}>
                <span className={styles.titleDot} aria-hidden />
                {t("template")}
              </span>
              <span className={styles.spacer} />
              <span className={styles.tools}>
                <Button
                  type="text"
                  size="small"
                  icon={<SaveOutlined aria-hidden />}
                  disabled={!template.trim()}
                  onClick={() => {
                    setPresetName("");
                    setPresetModalOpen(true);
                  }}
                  aria-label={t("presetSaveAs")}
                >
                  {t("presetSaveAs")}
                </Button>
                <Tooltip title={t("importConfig")}>
                  <Button size="small" type="text" icon={<ImportOutlined aria-hidden />} onClick={handleImportConfig} aria-label={t("importConfig")} />
                </Tooltip>
                <Tooltip title={t("exportConfig")}>
                  <Button size="small" type="text" icon={<ExportOutlined aria-hidden />} onClick={handleExportConfig} aria-label={t("exportConfig")} />
                </Tooltip>
              </span>
            </div>

            <div className={styles.editorBody}>
              {/* 8 Built-in Presets */}
              <div className={styles.presetRow}>
                {presets.map((p) => {
                  const active = activeBuiltinKey === p.key;
                  return (
                    <Tooltip key={p.key} title={<pre className="!m-0 !whitespace-pre-wrap !font-mono !text-xs">{presetPreview(p)}</pre>}>
                      <button
                        type="button"
                        aria-pressed={active}
                        className={`${styles.presetPill} ${active ? styles.presetPillActive : ""}`}
                        onClick={() => applyBuiltin(p)}
                      >
                        {t(p.key)}
                      </button>
                    </Tooltip>
                  );
                })}
              </div>

              {/* Focal Monospace Template Box */}
              <div className={styles.templateBox}>
                <TextArea
                  ref={templateRef}
                  variant="borderless"
                  autoSize={{ minRows: 2, maxRows: 6 }}
                  className={styles.area}
                  value={template}
                  onChange={(e) => {
                    setTemplate(e.target.value);
                    setActiveBuiltinKey("");
                  }}
                  dir="auto"
                  aria-label={t("template")}
                />
              </div>

              {/* Quick Placeholder Insertion Chips */}
              <div className={styles.tokenRow}>
                {cols.map((_, i) => {
                  const colNum = i + 1;
                  const isUsed = usedPlaceholders.has(colNum);
                  return (
                    <Tooltip key={colNum} title={t("insertPlaceholder", { num: colNum })}>
                      <button
                        type="button"
                        className={`${styles.tokenChip} ${isUsed ? styles.tokenChipUsed : ""}`}
                        aria-label={t("insertPlaceholder", { num: colNum })}
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => insertPlaceholder(colNum)}
                      >
                        {`{${colNum}}`}
                      </button>
                    </Tooltip>
                  );
                })}
              </div>

              <p className={styles.hint}>{t("templateHint")}</p>

              {/* A1 Sub-section: Assembly + Row Handling */}
              <div className={styles.subSection}>
                <div className={styles.subHeader}>
                  <span className={styles.subTitle}>{t("sectionAssembly")}</span>
                  <span className={styles.assemblyFormula}>{t("assemblyHint")}</span>
                </div>

                {canAddHeader && (
                  <div className={styles.headerRowOptions}>
                    <label className={styles.headerToggle}>
                      <Switch size="small" checked={includeHeader} onChange={setIncludeHeader} aria-label={t("includeHeader")} />
                      {t("includeHeader")}
                    </label>
                    {includeHeader && (
                      <div className={styles.headerInputs}>
                        {cols.map((_, index) => (
                          <TextArea
                            key={index}
                            autoSize={{ minRows: 1, maxRows: 3 }}
                            size="small"
                            value={headerNames[index] ?? ""}
                            aria-label={t("headerColumn", { num: index + 1 })}
                            placeholder={t("headerColumn", { num: index + 1 })}
                            onChange={(event) => {
                              const next = [...headerNames];
                              next[index] = event.target.value;
                              setHeaderNames(next);
                            }}
                          />
                        ))}
                      </div>
                    )}
                  </div>
                )}
                <div className={styles.assemblyFields}>
                  <div className={styles.compactField}>
                    <Tooltip title={tCommon("supportEscapeChars")}>
                      <label htmlFor="tj-line-separator" className={styles.compactLabel}>
                        {t("lineSeparator")}
                      </label>
                    </Tooltip>
                    <Input
                      id="tj-line-separator"
                      size="small"
                      className={styles.monoInput}
                      value={lineSeparator}
                      onChange={(e) => {
                        setLineSeparator(e.target.value);
                        setActiveBuiltinKey("");
                      }}
                      aria-label={t("lineSeparator")}
                    />
                  </div>
                  <div className={styles.compactField}>
                    <Tooltip title={tCommon("supportEscapeChars")}>
                      <label htmlFor="tj-prefix" className={styles.compactLabel}>
                        {t("prefix")}
                      </label>
                    </Tooltip>
                    <Input
                      id="tj-prefix"
                      size="small"
                      className={styles.monoInput}
                      value={prefix}
                      onChange={(e) => {
                        setPrefix(e.target.value);
                        setActiveBuiltinKey("");
                      }}
                      aria-label={t("prefix")}
                      allowClear
                    />
                  </div>
                  <div className={styles.compactField}>
                    <Tooltip title={tCommon("supportEscapeChars")}>
                      <label htmlFor="tj-suffix" className={styles.compactLabel}>
                        {t("suffix")}
                      </label>
                    </Tooltip>
                    <Input
                      id="tj-suffix"
                      size="small"
                      className={styles.monoInput}
                      value={suffix}
                      onChange={(e) => {
                        setSuffix(e.target.value);
                        setActiveBuiltinKey("");
                      }}
                      aria-label={t("suffix")}
                      allowClear
                    />
                  </div>
                </div>

                <div className={styles.subDivider} />

                <div className={styles.rowHandling} role="group" aria-label={t("sectionRows")}>
                  <div className={styles.alignGroup}>
                    <Tooltip title={t("alignModeTooltip")}>
                      <span className={styles.fieldLabel}>{t("alignMode")}</span>
                    </Tooltip>
                    <Segmented
                      size="small"
                      value={alignMode}
                      onChange={(v) => setAlignMode(v as typeof alignMode)}
                      options={[
                        { label: t("alignPad"), value: "pad" },
                        { label: t("alignTruncate"), value: "truncate" },
                      ]}
                    />
                  </div>

                  <Tooltip title={t("skipEmptyRowsTooltip")}>
                    <label className={styles.skipToggle}>
                      <Switch size="small" checked={skipEmptyRows} onChange={setSkipEmptyRows} aria-label={t("skipEmptyRows")} />
                      <span>{t("skipEmptyRows")}</span>
                    </label>
                  </Tooltip>
                </div>
              </div>

              {/* Saved User Templates */}
              {joinerStore.items.length > 0 && (
                <div className={styles.savedSection}>
                  <div className={styles.savedHeader}>
                    <span className={styles.fieldLabel}>{t("myTemplates")}</span>
                    {joinerStore.activeId && (
                      <Button
                        size="small"
                        type="text"
                        icon={<SaveOutlined aria-hidden />}
                        onClick={() => {
                          updateJoinerPreset();
                          message.success(t("presetUpdated"));
                        }}
                      >
                        {t("presetUpdate")}
                      </Button>
                    )}
                  </div>
                  <div className={styles.savedList} role="list" aria-label={t("myTemplates")}>
                    {joinerStore.items.map((item) => {
                      const isActive = item.id === joinerStore.activeId;
                      return (
                        <div key={item.id} role="listitem" className={`${styles.savedChip} ${isActive ? styles.savedChipActive : ""}`}>
                          <button
                            type="button"
                            className={styles.savedChipBtn}
                            title={item.template}
                            onClick={() => {
                              loadJoinerPreset(item.id);
                              setActiveBuiltinKey("");
                            }}
                          >
                            {item.name}
                          </button>
                          <Popconfirm
                            title={t("presetDeleteConfirm")}
                            onConfirm={() => {
                              joinerStore.remove(item.id);
                              message.success(t("presetDeleted"));
                            }}
                          >
                            <button type="button" className={styles.savedChipRemove} aria-label={t("presetDelete")}>
                              ×
                            </button>
                          </Popconfirm>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          </section>

          {/* Right Pane: Live Output / Scenario Examples / Empty Causes */}
          <section className={`${styles.pane} ${styles.paneResult}`}>
            <div className={styles.head}>
              <span className={styles.paneTitle}>
                <span className={styles.titleDotAccent} aria-hidden />
                {tCommon("result")}
              </span>
              {result && joined.rowCount > 0 && (
                <span className={styles.countBadge}>{t("itemCount", { count: countFormatter.format(joined.rowCount) })}</span>
              )}
              <span className={styles.spacer} />
              {result && (
                <span className={styles.tools}>
                  <Button size="small" icon={<CopyOutlined aria-hidden />} onClick={() => copyToClipboard(result)}>
                    {tCommon("copy")}
                  </Button>
                  <Select<"auto" | JoinerExportFormat>
                    size="small"
                    className={styles.exportFormat}
                    aria-label={tCommon("exportFormat")}
                    value={exportChoice}
                    onChange={setExportChoice}
                    options={[
                      { value: "auto", label: t("exportFormatAuto", { ext: autoFormat }) },
                      ...(Object.keys(JOINER_EXPORT_FORMATS) as JoinerExportFormat[]).map((value) => ({ value, label: "." + value })),
                    ]}
                  />
                  <Button type="primary" size="small" icon={<DownloadOutlined aria-hidden />} onClick={() => void exportFile(result, "joined_text." + exportFormat, JOINER_EXPORT_FORMATS[exportFormat])}>
                    {tCommon("exportFile")}
                  </Button>
                </span>
              )}
            </div>

            {result ? (
              <>
                <div className={styles.resultBody}>
                  <TextArea
                    variant="borderless"
                    value={resultStats.isTooLong ? resultStats.displayText : result}
                    readOnly
                    dir="ltr"
                    rows={12}
                    className={styles.resultArea}
                    aria-label={tCommon("result")}
                  />
                </div>
                <div className={styles.foot}>
                  <StatsFooter charCount={resultStats.charCount} lineCount={resultStats.lineCount} isReadOnly={resultStats.isTooLong} />
                </div>
              </>
            ) : (
              <div className={styles.stateBody}>
                <div className={styles.emptyHeader}>
                  <span className={styles.emptyBadge} aria-hidden>
                    <MergeCellsOutlined />
                  </span>
                  <p className={styles.emptyTitle}>{t("emptyTitle")}</p>
                  {!hasContent ? (
                    <p className={styles.emptyHint}>{t("emptyHint")}</p>
                  ) : (
                    <p className={styles.emptyHint}>{template ? t("emptyResult") : t("templateEmptyHint")}</p>
                  )}
                </div>

                {!hasContent && (
                  <div className={styles.exampleGrid}>
                    {examplePreviews.map((ex) => (
                      <button key={ex.key} type="button" className={styles.exampleCard} onClick={() => applyExample(ex)}>
                        <div className={styles.exampleHead}>
                          <span className={styles.exampleLabel}>{t(ex.presetKey)}</span>
                          <span className={styles.exampleMeta}>{`${ex.colCount} × ${ex.rowCount}`}</span>
                        </div>
                        <span className={styles.exampleArrow} aria-hidden>
                          ↓
                        </span>
                        <pre className={styles.exampleOutput}>{ex.preview}</pre>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </section>
        </div>
      </div>

      <Modal title={t("presetSaveAs")} open={presetModalOpen} onOk={handleSavePreset} onCancel={() => setPresetModalOpen(false)} destroyOnHidden>
        <Input placeholder={t("presetNamePlaceholder")} value={presetName} onChange={(e) => setPresetName(e.target.value)} onPressEnter={handleSavePreset} autoFocus />
      </Modal>
    </div>
  );
};

export default TextJoiner;
