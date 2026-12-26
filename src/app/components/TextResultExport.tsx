"use client";

import { useId, useMemo } from "react";
import { Button, Dropdown, Space } from "antd";
import { DownOutlined, DownloadOutlined, ExclamationCircleOutlined } from "@ant-design/icons";
import { useTranslations } from "next-intl";
import { useComputation } from "@/app/hooks/useComputation";
import { run } from "@/app/lib/computation/validateJson";
import { useFileExport } from "@/app/hooks/useFileExport";
import styles from "./textResultExport.module.css";

type Props<F extends string> = {
  content: string;
  baseName: string;
  formats: Record<F, string>;
  format: F;
  onFormatChange: (format: F) => void;
  automatic?: { label: string; selected: boolean; onSelect: () => void };
  invalidJsonMessage: string;
  hint?: string;
};

export default function TextResultExport<F extends string>({
  content, baseName, formats, format, onFormatChange, automatic, invalidJsonMessage, hint,
}: Props<F>) {
  const t = useTranslations("common");
  const exportFile = useFileExport();
  const id = useId();
  const fileName = `${baseName}.${format}`;
  const input = useMemo(() => ({ source: format === "json" ? content : "" }), [content, format]);
  const { data: invalid, notice: validation } = useComputation("validateJson", run, input);
  const notice = invalid ? invalidJsonMessage : hint;
  const items = (Object.keys(formats) as F[]).map((key) => ({
    key,
    label: <bdi dir="ltr">.{key}</bdi>,
    onClick: () => onFormatChange(key),
  }));

  const exportDisabled = !content || invalid || !!validation;

  return (
    <>
      <Space.Compact size="small" className={styles.controls}>
        <Button
          type="primary"
          className="result-export-btn"
          icon={<DownloadOutlined aria-hidden />}
          aria-label={t("exportFile")}
          aria-describedby={notice ? `${id} ${id}-notice` : id}
          title={fileName}
          disabled={exportDisabled}
          onClick={() => void exportFile(content, fileName, formats[format])}>
          {t("exportFile")} <bdi id={id} dir="ltr">.{format}</bdi>
        </Button>
        <Dropdown
          trigger={["click"]}
          disabled={!content}
          autoFocus
          menu={{
            selectable: true,
            selectedKeys: [automatic?.selected ? "auto" : format],
            items: automatic ? [{ key: "auto", label: automatic.label, onClick: automatic.onSelect }, ...items] : items,
          }}>
          <Button
            type="primary"
            className="result-export-btn"
            disabled={!content}
            aria-label={t("exportFormat")}
            aria-haspopup="menu"
            title={t("exportFormat")}
            icon={<DownOutlined aria-hidden />}
          />
        </Dropdown>
      </Space.Compact>
      {validation}
      {notice && (
        <span className={`${styles.notice}${invalid ? ` ${styles.noticeInvalid}` : ""}`} role="status" id={`${id}-notice`}>
          {invalid && <ExclamationCircleOutlined aria-hidden />}
          {notice}
        </span>
      )}
    </>
  );
}
