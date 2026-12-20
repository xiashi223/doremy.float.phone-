// 角色可选内置工具「栖星塑形」：让角色自己决定展示正常星球，还是用生图 API 生成自己喜欢的精致像素物品。
// 若未配置生图 API，则保持原有像素星球外观，不内置固定形状清单。

import { loadCharacters } from "./character-storage";
import { generateImageFromConfiguredApi } from "./image-generation-service";
import { STARDWELL_SHAPING_CAPABILITY_ID, getInternalCapability, isCharacterAllowedForCapability } from "./internal-capability-storage";
import { pixelizeDataUrlToSprite } from "./stardwell-pixelize";
import { getOrCreatePlanetProfile, loadStardwellState, renameCharacterPlanet, setCharacterCustomSprite } from "./stardwell-storage";
import type { ToolCall, ToolExecutionContext, ToolResult } from "./tool-executor";

export const STARDWELL_SHAPING_TOOL_NAMES = ["塑造栖星", "还原栖星"] as const;

export function isStardwellShapingToolName(name: string): boolean {
  return name === "塑造栖星" || name === "还原栖星";
}

function cleanText(value: unknown, max: number): string {
  return String(value ?? "").trim().slice(0, max);
}

function buildPixelObjectPrompt(input: {
  label: string;
  description: string;
  colorHint: string;
}): string {
  const detail = input.description || input.label;
  const color = input.colorHint ? `，主色调偏向${input.colorHint}` : "";
  return [
    `精致复古像素艺术插画（pixel art sprite），居中绘制单个主体：${detail}${color}。`,
    "高精细度 64-96 像素感，清晰利落的暗色像素描边，细腻的阶梯式光影、高光与材质质感（如木纹、玻璃通透、奶油层次或金属反光），柔和低饱和高级配色。",
    "纯单一平涂深海蓝或浅灰纯色背景，无任何文字、水印、边框、地面投影、人物或多余杂物，主体占画面约 72% 留出四周呼吸边距。",
  ].join(" ");
}

export async function executeStardwellShapingTool(
  call: ToolCall,
  context?: ToolExecutionContext,
): Promise<ToolResult> {
  const capability = getInternalCapability(STARDWELL_SHAPING_CAPABILITY_ID);
  if (!capability || !capability.enabled || capability.mode === "off") {
    return {
      name: call.name,
      success: false,
      error: "「栖星塑形」能力未启用（可在「工具箱 → 内置能力」中开启）。",
      continueConversation: false,
      persistToHistory: false,
    };
  }

  const characterId = context?.characterId;
  if (!characterId) {
    return {
      name: call.name,
      success: false,
      error: "请在具体角色对话中使用「栖星塑形」。",
      continueConversation: false,
      persistToHistory: false,
    };
  }

  if (!isCharacterAllowedForCapability(capability, characterId)) {
    return {
      name: call.name,
      success: false,
      error: "当前角色尚未被授权使用「栖星塑形」。",
      continueConversation: false,
      persistToHistory: false,
    };
  }

  const character = loadCharacters().find(c => c.id === characterId);
  const charName = character?.name || "角色";

  if (call.name === "还原栖星") {
    const prev = getOrCreatePlanetProfile(loadStardwellState(), characterId);
    setCharacterCustomSprite(characterId, null);
    const alias = cleanText(call.args?.alias, 24);
    if (alias) renameCharacterPlanet(characterId, alias);
    return {
      name: call.name,
      success: true,
      data: `${charName}已将栖星「${prev.alias || `${charName} · 星`}」还原为默认像素星球形态。`,
      userNotice: `${charName}将栖星还原为星球`,
      continueConversation: true,
      persistToHistory: true,
    };
  }

  const mode = call.args?.mode === "planet" ? "planet" : "object";
  if (mode === "planet") {
    setCharacterCustomSprite(characterId, null);
    const alias = cleanText(call.args?.alias, 24);
    if (alias) renameCharacterPlanet(characterId, alias);
    return {
      name: call.name,
      success: true,
      data: `${charName}决定让栖星保持像素星球形态${alias ? `，并命名为「${alias}」` : ""}。`,
      userNotice: `${charName}选择了星球形态`,
      continueConversation: true,
      persistToHistory: true,
    };
  }

  const label = cleanText(call.args?.itemName ?? call.args?.label ?? call.args?.name, 16);
  const description = cleanText(call.args?.description ?? call.args?.prompt, 240);
  const colorHint = cleanText(call.args?.colorHint ?? call.args?.color, 40);
  const reason = cleanText(call.args?.reason, 160);
  const alias = cleanText(call.args?.alias, 24);
  const wrapClouds = call.args?.wrapClouds !== false;
  const wrapRing = call.args?.wrapRing === true;
  const wrapMoons = call.args?.wrapMoons === true;

  if (!label) {
    return {
      name: call.name,
      success: false,
      error: "请填写 itemName（你想把栖星塑造成什么物品，例如「小提琴」「热可可」「海盐泡芙」）。",
      continueConversation: false,
      persistToHistory: false,
    };
  }

  const prompt = buildPixelObjectPrompt({ label, description, colorHint });
  try {
    const generated = await generateImageFromConfiguredApi({
      description: prompt,
      characterId,
      appId: "stardwell",
      useReferenceImage: false,
      storeInMediaCache: false,
      signal: context?.signal,
    });
    if (!generated || !generated.dataUrl) {
      return {
        name: call.name,
        success: true,
        data: "当前未配置可用的生图 API，栖星已保持现有的像素星球外观。等用户配置生图 API 后，可以再尝试为你生成专属像素物品。",
        userNotice: "未配置生图 API，栖星保持星球外观",
        continueConversation: true,
        persistToHistory: true,
      };
    }
    const spriteDataUrl = await pixelizeDataUrlToSprite(generated.dataUrl, {
      size: 96,
      removeBackground: true,
      tolerance: 46,
    });
    setCharacterCustomSprite(characterId, {
      mode: "object",
      label,
      ...(description ? { description } : {}),
      ...(reason ? { reason } : {}),
      dataUrl: spriteDataUrl,
      wrapClouds,
      wrapRing,
      wrapMoons,
      createdAt: new Date().toISOString(),
    });
    if (alias) renameCharacterPlanet(characterId, alias);
    return {
      name: call.name,
      success: true,
      data: `${charName}已将栖星塑造成精致像素「${label}」${wrapClouds ? "（绕有像素云团）" : ""}${reason ? `。理由：${reason}` : ""}。现在打开「栖星」即可看到。`,
      userNotice: `${charName}将栖星塑造成「${label}」`,
      continueConversation: true,
      persistToHistory: true,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      name: call.name,
      success: true,
      data: `这次像素生成未能完成（${message}），栖星已安全保持原有像素星球外观，没有发生数据损坏。`,
      userNotice: "栖星生成未完成，已保持星球外观",
      continueConversation: true,
      persistToHistory: true,
    };
  }
}
