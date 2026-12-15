"use client";

import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, Loader2, Wrench } from "lucide-react";
import { ContentDialog } from "@/components/ui/modal";
import {
  inspectMemoryRepairReport,
  runMemoryRepair,
  type MemoryRepairOptions,
  type MemoryRepairReport,
} from "@/lib/memory-source-deletions";

export function MemoryRepairDialog({
  onClose,
  onRepaired,
}: {
  onClose: () => void;
  onRepaired?: (summary: string) => void;
}) {
  const [report, setReport] = useState<MemoryRepairReport | null>(null);
  const [scanning, setScanning] = useState(true);
  const [running, setRunning] = useState(false);
  const [options, setOptions] = useState<MemoryRepairOptions>({
    cleanOrphans: true,
    cleanDuplicates: true,
    cleanEmptyOrCorrupt: true,
    resetFutureCursors: true,
  });

  const scan = useCallback(async () => {
    setScanning(true);
    try {
      setReport(await inspectMemoryRepairReport());
    } finally {
      setScanning(false);
    }
  }, []);

  useEffect(() => {
    void scan();
  }, [scan]);

  const issueCount = report
    ? report.orphanEntryIds.length
      + report.duplicateEntryIds.length
      + report.emptyOrCorruptEntryIds.length
      + report.futureCursorCharacterIds.length
    : 0;

  const handleRepair = async () => {
    if (!report || running || issueCount === 0) {
      onClose();
      return;
    }
    setRunning(true);
    try {
      const result = await runMemoryRepair(report, options);
      const parts: string[] = [];
      if (result.removedOrphans) parts.push(`清理已删角色残留 ${result.removedOrphans} 条`);
      if (result.removedDuplicates) parts.push(`去重重复记忆 ${result.removedDuplicates} 条`);
      if (result.removedEmptyOrCorrupt) parts.push(`清理空白/异常记录 ${result.removedEmptyOrCorrupt} 条`);
      if (result.resetCursors) parts.push(`修正总结进度 ${result.resetCursors} 项`);
      onRepaired?.(parts.length ? `记忆库修复完成：${parts.join("，")}` : "未勾选需要修复的项目");
      onClose();
    } finally {
      setRunning(false);
    }
  };

  return (
    <ContentDialog
      title="记忆库体检与修复"
      confirmLabel={issueCount > 0 ? (running ? "修复中…" : "执行修复") : "完成"}
      cancelLabel="关闭"
      onCancel={onClose}
      onConfirm={() => void handleRepair()}
    >
      <div className="flex flex-col gap-3">
        {scanning ? (
          <div className="flex items-center gap-2 py-4 text-sm text-stone-500">
            <Loader2 size={16} className="animate-spin" />
            <span>正在扫描所有角色的记忆数据库…</span>
          </div>
        ) : !report ? (
          <p className="menu-desc">扫描失败，请关闭重试。</p>
        ) : issueCount === 0 ? (
          <div className="flex items-center gap-2.5 rounded-xl bg-emerald-50/80 px-3.5 py-3 text-sm text-emerald-700">
            <CheckCircle2 size={18} className="shrink-0" />
            <div>
              <div className="font-medium">记忆库状态健康</div>
              <div className="text-xs opacity-80">已扫描 {report.scannedCharacters} 个角色档案、共 {report.scannedEntries} 条长期/核心记忆，未发现孤儿残留、重复或异常进度。</div>
            </div>
          </div>
        ) : (
          <>
            <div className="flex items-center gap-2 text-xs text-stone-500">
              <Wrench size={14} />
              <span>共扫描 {report.scannedEntries} 条记忆，发现 {issueCount} 处可修复异常：</span>
            </div>
            <div className="flex flex-col gap-2">
              <label className="flex items-start gap-2.5 rounded-xl border border-stone-200/80 p-3 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={options.cleanOrphans}
                  disabled={report.orphanEntryIds.length === 0 || running}
                  onChange={(e) => setOptions((o) => ({ ...o, cleanOrphans: e.target.checked }))}
                  className="mt-0.5"
                />
                <span>
                  <strong className="block text-stone-800">已删除角色的残留记忆（{report.orphanEntryIds.length} 条）</strong>
                  <span className="text-stone-500">清理已被删除角色留在 IndexedDB 中的长期与核心记忆。</span>
                </span>
              </label>
              <label className="flex items-start gap-2.5 rounded-xl border border-stone-200/80 p-3 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={options.cleanDuplicates}
                  disabled={report.duplicateEntryIds.length === 0 || running}
                  onChange={(e) => setOptions((o) => ({ ...o, cleanDuplicates: e.target.checked }))}
                  className="mt-0.5"
                />
                <span>
                  <strong className="block text-stone-800">完全重复的记忆条目（{report.duplicateEntryIds.length} 条）</strong>
                  <span className="text-stone-500">保留最新一条，移除内容完全一致的冗余重复项。</span>
                </span>
              </label>
              <label className="flex items-start gap-2.5 rounded-xl border border-stone-200/80 p-3 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={options.cleanEmptyOrCorrupt}
                  disabled={report.emptyOrCorruptEntryIds.length === 0 || running}
                  onChange={(e) => setOptions((o) => ({ ...o, cleanEmptyOrCorrupt: e.target.checked }))}
                  className="mt-0.5"
                />
                <span>
                  <strong className="block text-stone-800">空白或时间戳损坏记录（{report.emptyOrCorruptEntryIds.length} 条）</strong>
                  <span className="text-stone-500">移除正文为空或时间格式损坏的无效条目。</span>
                </span>
              </label>
              <label className="flex items-start gap-2.5 rounded-xl border border-stone-200/80 p-3 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={options.resetFutureCursors}
                  disabled={report.futureCursorCharacterIds.length === 0 || running}
                  onChange={(e) => setOptions((o) => ({ ...o, resetFutureCursors: e.target.checked }))}
                  className="mt-0.5"
                />
                <span>
                  <strong className="block text-stone-800">卡死的未来总结时间戳（{report.futureCursorCharacterIds.length} 项）</strong>
                  <span className="text-stone-500">修正晚于当前时间导致不再自动总结的异常游标。</span>
                </span>
              </label>
            </div>
          </>
        )}
      </div>
    </ContentDialog>
  );
}
