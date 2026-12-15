"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Download, Image as ImageIcon, Loader2, Upload } from "lucide-react";
import { formatBytes } from "@/lib/data-management/backup";
import {
  downloadImageBackupZip,
  inspectImageBackupSummary,
  restoreImageBackupZip,
  type ImageBackupRange,
  type ImageBackupSummary,
} from "@/lib/image-backup";

export function ImageBackupPanel({ onNotice }: { onNotice?: (message: string) => void }) {
  const [summary, setSummary] = useState<ImageBackupSummary | null>(null);
  const [range, setRange] = useState<ImageBackupRange>("all");
  const [busy, setBusy] = useState<"export" | "import" | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const refreshSummary = useCallback(async () => {
    const next = await inspectImageBackupSummary();
    setSummary(next);
  }, []);

  useEffect(() => {
    void refreshSummary();
  }, [refreshSummary]);

  const handleExport = async () => {
    if (busy) return;
    setBusy("export");
    try {
      const manifest = await downloadImageBackupZip(range);
      onNotice?.(`图片专项备份已导出（共 ${manifest.totalCount} 张，${formatBytes(manifest.totalBytes)}）`);
    } catch (error) {
      onNotice?.(error instanceof Error ? error.message : "图片专项备份导出失败");
    } finally {
      setBusy(null);
    }
  };

  const handleImportFile = async (file?: File | null) => {
    if (!file || busy) return;
    setBusy("import");
    try {
      const result = await restoreImageBackupZip(file, { overwrite: true });
      await refreshSummary();
      onNotice?.(`图片专项备份已恢复：成功写入 ${result.restored} 张图片${result.skipped ? `（跳过 ${result.skipped} 张）` : ""}`);
    } catch (error) {
      onNotice?.(error instanceof Error ? error.message : "图片专项备份恢复失败");
    } finally {
      setBusy(null);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  return (
    <div className="data-section">
      <h3 className="m-0 mx-2 mb-2 ts-14 font-semibold tracking-wide text-stone-500 uppercase">Image Backup</h3>
      <div className="menu-group">
        <div className="menu-item data-readonly-item">
          <span className="card-icon" style={{ "--icon-color": "#0EA5E9" } as React.CSSProperties}>
            <ImageIcon size={20} strokeWidth={1.8} />
          </span>
          <div className="menu-label-group">
            <span className="menu-label">图片专项备份与恢复</span>
            <span className="menu-desc">
              {summary
                ? `当前本机共 ${summary.totalCount} 张图片资产（约 ${formatBytes(summary.totalBytes)}），包含相册/朋友圈/主题壁纸/参考图（${summary.themeImageCount} 张）与 AI 生图缓存（${summary.mediaCacheImageCount} 张）。可与轻量文字备份配合分开导出。`
                : "正在扫描本机图片资产…"}
            </span>
          </div>
        </div>
        <div className="menu-item data-readonly-item data-image-range-item">
          <div className="menu-label-group">
            <span className="menu-label">图片专项导出范围</span>
            <span className="menu-desc">角色参考图、头像、壁纸与主题图标始终完整保留；可按时间范围筛选聊天与动态图片。</span>
          </div>
          <div className="data-image-range-options" role="group" aria-label="图片专项导出范围">
            {([
              { value: "all", label: "全部图片" },
              { value: "7d", label: "最近7天" },
              { value: "3d", label: "最近3天" },
            ] as const).map((option) => (
              <button
                key={option.value}
                type="button"
                className={`ui-btn data-image-range-button ${range === option.value ? "ui-btn-primary" : "ui-btn-outline"}`}
                onClick={() => setRange(option.value)}
                disabled={Boolean(busy)}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>
        <div className="data-menu-actions">
          <button
            type="button"
            className={`ui-btn ui-btn-primary ${busy === "export" ? "is-busy" : ""}`}
            onClick={() => void handleExport()}
            disabled={Boolean(busy)}
          >
            {busy === "export" ? <><Loader2 size={16} className="animate-spin" /> 打包图片中…</> : <><Download size={16} /> 导出图片备份包</>}
          </button>
          <button
            type="button"
            className={`ui-btn ui-btn-outline ${busy === "import" ? "is-busy" : ""}`}
            onClick={() => fileInputRef.current?.click()}
            disabled={Boolean(busy)}
          >
            {busy === "import" ? <><Loader2 size={16} className="animate-spin" /> 恢复图片中…</> : <><Upload size={16} /> 导入图片备份包</>}
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".zip,application/zip"
            className="hidden"
            onChange={(e) => void handleImportFile(e.target.files?.[0])}
          />
        </div>
      </div>
    </div>
  );
}
