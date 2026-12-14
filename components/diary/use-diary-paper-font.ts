"use client";

import { useEffect, type CSSProperties } from "react";

export function useDiaryPaperFont(
  fontDataUrl: string | null,
  fontScale = 1,
  fontFamily = "AIPhoneDiaryEntryUserFont",
): CSSProperties {
  useEffect(() => {
    if (typeof document === "undefined") return;
    const styleId = `ai-phone-font-${fontFamily}`;
    let node = document.getElementById(styleId) as HTMLStyleElement | null;
    if (!fontDataUrl) {
      if (node) node.textContent = "";
      return;
    }
    if (!node) {
      node = document.createElement("style");
      node.id = styleId;
      document.head.append(node);
    }
    node.textContent = `@font-face{font-family:"${fontFamily}";src:url("${fontDataUrl}");font-display:swap;}`;
  }, [fontDataUrl, fontFamily]);

  const scale = Number.isFinite(fontScale) && fontScale > 0 ? fontScale : 1;
  const style: CSSProperties & Record<string, string> = {
    "--diary-entry-font-scale": String(scale),
  };
  if (fontDataUrl) {
    style["--diary-entry-font-family"] = `"${fontFamily}", "NoteWall Ximai", var(--app-font-family)`;
  }
  return style;
}
