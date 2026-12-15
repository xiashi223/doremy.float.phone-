export type RecoverableImagePayload = {
  b64?: string;
  mimeType?: string;
  revisedPrompt?: string;
  /** 当上游生图已返回图片 URL，但下载转存二进制失败时保留原始 URL 供前端恢复 */
  recoveredUrl?: string;
  downloadError?: string;
};

export class ImageDownloadRecoveryError extends Error {
  readonly recoveredUrl: string;
  readonly revisedPrompt?: string;

  constructor(message: string, recoveredUrl: string, revisedPrompt?: string) {
    super(message);
    this.name = "ImageDownloadRecoveryError";
    this.recoveredUrl = recoveredUrl;
    this.revisedPrompt = revisedPrompt;
  }
}

export async function tryRecoverImageFromUrl(
  url: string,
  signal?: AbortSignal,
): Promise<{ blob: Blob; dataUrl: string; mimeType: string } | null> {
  try {
    const response = await fetch(url, { method: "GET", signal });
    if (!response.ok) return null;
    const blob = await response.blob();
    if (!blob || blob.size === 0) return null;
    const mimeType = blob.type || response.headers.get("content-type") || "image/png";
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(reader.error);
      reader.onload = () => resolve(String(reader.result ?? ""));
      reader.readAsDataURL(blob);
    });
    return { blob, dataUrl, mimeType };
  } catch {
    return null;
  }
}
