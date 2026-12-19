"use client";

import { useState } from "react";
import type { GroupCoupGame, GroupCoupResult, GroupCoupRpsChoice } from "@/lib/group-admin";

export type GroupUsurpModalProps = {
  mode: "challenge" | "defend";
  challengerName: string;
  defenderName: string;
  winTitle: string;
  loseTitle: string;
  onResolve: (game: GroupCoupGame, rpsChoice?: GroupCoupRpsChoice) => GroupCoupResult;
  onClose: () => void;
};

export function GroupUsurpModal({
  mode,
  challengerName,
  defenderName,
  winTitle,
  loseTitle,
  onResolve,
  onClose,
}: GroupUsurpModalProps) {
  const [game, setGame] = useState<GroupCoupGame>("dice");
  const [rpsChoice, setRpsChoice] = useState<GroupCoupRpsChoice>("rock");
  const [result, setResult] = useState<GroupCoupResult | null>(null);

  const handlePlay = () => {
    const res = onResolve(game, game === "rps" ? rpsChoice : undefined);
    setResult(res);
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-dialog" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 360 }}>
        <span className="modal-header-title">
          {mode === "challenge" ? "⚔️ 发起谋权篡位" : "🛡️ 群友发起造反 · 应战"}
        </span>
        <p className="menu-desc text-center" style={{ margin: "4px 0 8px" }}>
          {challengerName} 挑战 {defenderName}
          <br />
          胜者头衔「{winTitle}」 · 败者头衔「{loseTitle}」
        </p>

        {!result ? (
          <div className="flex flex-col gap-3 w-full">
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                className={`ui-btn ${game === "dice" ? "ui-btn-primary" : "ui-btn-ghost"}`}
                onClick={() => setGame("dice")}
              >
                🎲 骰子比大小
              </button>
              <button
                type="button"
                className={`ui-btn ${game === "rps" ? "ui-btn-primary" : "ui-btn-ghost"}`}
                onClick={() => setGame("rps")}
              >
                ✊ 石头剪刀布
              </button>
            </div>

            {game === "rps" && (
              <div className="grid grid-cols-3 gap-2">
                {([
                  { id: "rock", label: "✊ 石头" },
                  { id: "scissors", label: "✌️ 剪刀" },
                  { id: "paper", label: "🖐 布" },
                ] as const).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className={`ui-btn ${rpsChoice === item.id ? "ui-btn-success" : "ui-btn-outline"}`}
                    onClick={() => setRpsChoice(item.id)}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            )}

            <div className="flex gap-2 w-full mt-1">
              <button type="button" className="ui-btn ui-btn-ghost flex-1" onClick={onClose}>
                取消
              </button>
              <button type="button" className="ui-btn ui-btn-danger flex-1" onClick={handlePlay}>
                开始对决！
              </button>
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-3 w-full">
            <div
              className="rounded-xl p-3 text-center"
              style={{
                background: result.draw
                  ? "var(--c-input)"
                  : result.won
                    ? "rgba(16, 185, 129, 0.14)"
                    : "rgba(239, 68, 68, 0.14)",
                border: "1px solid var(--c-card-border, rgba(128,128,128,.2))",
              }}
            >
              <div className="text-base font-bold" style={{ marginBottom: 4 }}>
                {result.draw ? "🤝 打成平手！" : result.won ? "👑 挑战成功！职位互换" : "💀 挑战失败！"}
              </div>
              <div className="text-xs opacity-80">
                {challengerName}（{result.challengerDetail}） vs {defenderName}（{result.defenderDetail}）
              </div>
              <div className="text-xs mt-2 leading-relaxed">{result.noticeText}</div>
            </div>
            <div className="flex gap-2 w-full">
              {result.draw && (
                <button type="button" className="ui-btn ui-btn-primary flex-1" onClick={() => setResult(null)}>
                  再战一局
                </button>
              )}
              <button type="button" className="ui-btn ui-btn-success flex-1" onClick={onClose}>
                完成
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
