"use client";

import { useMemo, useState } from "react";
import { Check, Gift, MapPin, Plus, Trash2, User } from "lucide-react";
import type { Character } from "@/lib/character-types";
import { SHOPPING_REGIONS, resolveShoppingRegion } from "@/lib/shopping-engine";
import type { ShoppingAddress, ShoppingRegionId } from "@/lib/shopping-types";

type ShoppingAddressModalProps = {
  open: boolean;
  addresses: ShoppingAddress[];
  characters: Character[];
  defaultRegionId: ShoppingRegionId;
  customRegionName?: string;
  customCurrencySymbol?: string;
  selectedAddressId?: string;
  onSelect?: (address: ShoppingAddress) => void;
  onSaveAddresses: (addresses: ShoppingAddress[]) => void;
  onClose: () => void;
};

type AddressFormDraft = {
  id?: string;
  ownerType: "user" | "character";
  characterId: string;
  label: string;
  recipientName: string;
  phone: string;
  regionId: ShoppingRegionId;
  detail: string;
  isDefault: boolean;
};

export function ShoppingAddressModal({
  open,
  addresses,
  characters,
  defaultRegionId,
  customRegionName,
  customCurrencySymbol,
  selectedAddressId,
  onSelect,
  onSaveAddresses,
  onClose,
}: ShoppingAddressModalProps) {
  const [editing, setEditing] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [draft, setDraft] = useState<AddressFormDraft>(() => ({
    ownerType: "user",
    characterId: characters[0]?.id ?? "",
    label: "家",
    recipientName: "",
    phone: "",
    regionId: defaultRegionId,
    detail: "",
    isDefault: addresses.length === 0,
  }));

  const sortedAddresses = useMemo(() => {
    return [...addresses].sort((a, b) => {
      if (a.isDefault && !b.isDefault) return -1;
      if (!a.isDefault && b.isDefault) return 1;
      return b.createdAt.localeCompare(a.createdAt);
    });
  }, [addresses]);

  if (!open) return null;

  function openNewForm(ownerType: "user" | "character") {
    const firstChar = characters[0];
    setDraft({
      ownerType,
      characterId: ownerType === "character" ? (firstChar?.id ?? "") : "",
      label: ownerType === "character" ? "惊喜收件" : "家",
      recipientName: ownerType === "character" ? (firstChar?.name ?? "") : "",
      phone: "",
      regionId: defaultRegionId,
      detail: "",
      isDefault: ownerType === "user" && addresses.length === 0,
    });
    setFormError(null);
    setEditing(true);
  }

  function openEditForm(addr: ShoppingAddress) {
    setDraft({
      id: addr.id,
      ownerType: addr.ownerType,
      characterId: addr.characterId ?? "",
      label: addr.label,
      recipientName: addr.recipientName,
      phone: addr.phone,
      regionId: addr.regionId,
      detail: addr.detail,
      isDefault: Boolean(addr.isDefault),
    });
    setFormError(null);
    setEditing(true);
  }

  function handleSaveDraft() {
    const recipientName = draft.recipientName.trim();
    const detail = draft.detail.trim();
    if (!recipientName) {
      setFormError("请填写收件人姓名。");
      return;
    }
    if (!detail) {
      setFormError("请填写详细收货地址。");
      return;
    }
    if (draft.ownerType === "character" && !draft.characterId) {
      setFormError("请选择要关联的角色，以便支持惊喜送达。");
      return;
    }

    const region = resolveShoppingRegion(draft.regionId, customRegionName, customCurrencySymbol);
    const nextItem: ShoppingAddress = {
      id: draft.id || `addr_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      ownerType: draft.ownerType,
      characterId: draft.ownerType === "character" ? draft.characterId : undefined,
      label: draft.label.trim() || (draft.ownerType === "character" ? "TA的地址" : "家"),
      recipientName,
      phone: draft.phone.trim(),
      regionId: draft.regionId,
      regionName: region.name,
      detail,
      isDefault: draft.isDefault,
      createdAt: new Date().toISOString(),
    };

    let nextList = draft.id
      ? addresses.map(item => (item.id === draft.id ? { ...nextItem, createdAt: item.createdAt } : item))
      : [nextItem, ...addresses];

    if (nextItem.isDefault) {
      nextList = nextList.map(item => ({
        ...item,
        isDefault: item.id === nextItem.id,
      }));
    }

    onSaveAddresses(nextList);
    setEditing(false);
    setFormError(null);
  }

  function handleDelete(id: string) {
    const nextList = addresses.filter(item => item.id !== id);
    onSaveAddresses(nextList);
  }

  function handleSetDefault(id: string) {
    onSaveAddresses(
      addresses.map(item => ({
        ...item,
        isDefault: item.id === id,
      })),
    );
  }

  return (
    <div className="cp-shopping-translation-overlay" role="presentation" onClick={onClose}>
      <div
        className="cp-shopping-translation-sheet"
        role="dialog"
        aria-modal="true"
        aria-label="地址簿"
        onClick={event => event.stopPropagation()}
        style={{ maxHeight: "82vh", display: "flex", flexDirection: "column", overflow: "hidden" }}
      >
        <div className="cp-shopping-translation-head" style={{ flexShrink: 0 }}>
          <span>{editing ? (draft.id ? "编辑收货地址" : "新增收货地址") : "收货地址簿"}</span>
          <button type="button" onClick={editing ? () => setEditing(false) : onClose}>
            {editing ? "返回列表" : "Close"}
          </button>
        </div>

        {editing ? (
          <div style={{ display: "flex", flexDirection: "column", gap: "12px", overflowY: "auto", paddingRight: "2px" }}>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px" }}>
              {([
                { id: "user" as const, label: "我的收货地址", icon: User },
                { id: "character" as const, label: "角色地址（可惊喜送达）", icon: Gift },
              ]).map(tab => {
                const active = draft.ownerType === tab.id;
                const Icon = tab.icon;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => {
                      const firstChar = characters[0];
                      setDraft(curr => ({
                        ...curr,
                        ownerType: tab.id,
                        characterId: tab.id === "character" ? (curr.characterId || firstChar?.id || "") : "",
                        recipientName: tab.id === "character" && !curr.recipientName ? (firstChar?.name ?? "") : curr.recipientName,
                        label: tab.id === "character" ? "惊喜收件" : "家",
                      }));
                    }}
                    style={{
                      border: active ? "1px solid #1c1c1e" : "1px solid #e8e8eb",
                      background: active ? "#1c1c1e" : "#fff",
                      color: active ? "#fff" : "#3f3f46",
                      borderRadius: "14px",
                      padding: "9px 10px",
                      fontSize: "calc(11.5px*var(--app-text-scale,1))",
                      fontWeight: active ? 700 : 500,
                      display: "inline-flex",
                      alignItems: "center",
                      justifyContent: "center",
                      gap: "6px",
                    }}
                  >
                    <Icon size={14} />
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </div>

            {draft.ownerType === "character" && (
              <label style={{ display: "flex", flexDirection: "column", gap: "5px" }}>
                <span style={{ fontSize: "calc(11px*var(--app-text-scale,1))", color: "#666", fontWeight: 600 }}>关联角色</span>
                <select
                  value={draft.characterId}
                  onChange={event => {
                    const cid = event.target.value;
                    const picked = characters.find(c => c.id === cid);
                    setDraft(curr => ({
                      ...curr,
                      characterId: cid,
                      recipientName: picked ? picked.name : curr.recipientName,
                    }));
                  }}
                  style={{ height: "38px", border: "1px solid #e8e8e8", borderRadius: "12px", padding: "0 10px", fontSize: "calc(12.5px*var(--app-text-scale,1))", color: "#222", background: "#fff" }}
                >
                  {characters.length === 0 ? (
                    <option value="">暂无可用角色</option>
                  ) : (
                    characters.map(c => (
                      <option key={c.id} value={c.id}>{c.name}</option>
                    ))
                  )}
                </select>
              </label>
            )}

            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" }}>
              <label style={{ display: "flex", flexDirection: "column", gap: "5px" }}>
                <span style={{ fontSize: "calc(11px*var(--app-text-scale,1))", color: "#666", fontWeight: 600 }}>收件人</span>
                <input
                  value={draft.recipientName}
                  onChange={e => setDraft(curr => ({ ...curr, recipientName: e.target.value }))}
                  placeholder="例如：林晓 / 角色名"
                  style={{ height: "36px", border: "1px solid #e8e8e8", borderRadius: "12px", padding: "0 10px", fontSize: "calc(12.5px*var(--app-text-scale,1))", color: "#222", outline: "none" }}
                />
              </label>
              <label style={{ display: "flex", flexDirection: "column", gap: "5px" }}>
                <span style={{ fontSize: "calc(11px*var(--app-text-scale,1))", color: "#666", fontWeight: 600 }}>地址标签</span>
                <input
                  value={draft.label}
                  onChange={e => setDraft(curr => ({ ...curr, label: e.target.value }))}
                  placeholder="家 / 公司 / 宿舍 / 工作室"
                  style={{ height: "36px", border: "1px solid #e8e8e8", borderRadius: "12px", padding: "0 10px", fontSize: "calc(12.5px*var(--app-text-scale,1))", color: "#222", outline: "none" }}
                />
              </label>
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" }}>
              <label style={{ display: "flex", flexDirection: "column", gap: "5px" }}>
                <span style={{ fontSize: "calc(11px*var(--app-text-scale,1))", color: "#666", fontWeight: 600 }}>所在地区</span>
                <select
                  value={draft.regionId}
                  onChange={e => setDraft(curr => ({ ...curr, regionId: e.target.value as ShoppingRegionId }))}
                  style={{ height: "36px", border: "1px solid #e8e8e8", borderRadius: "12px", padding: "0 10px", fontSize: "calc(12.5px*var(--app-text-scale,1))", color: "#222", background: "#fff" }}
                >
                  {SHOPPING_REGIONS.map(region => (
                    <option key={region.id} value={region.id}>
                      {region.flag} {region.id === "CUSTOM" && customRegionName ? customRegionName : region.name}
                    </option>
                  ))}
                </select>
              </label>
              <label style={{ display: "flex", flexDirection: "column", gap: "5px" }}>
                <span style={{ fontSize: "calc(11px*var(--app-text-scale,1))", color: "#666", fontWeight: 600 }}>联系电话（选填）</span>
                <input
                  value={draft.phone}
                  onChange={e => setDraft(curr => ({ ...curr, phone: e.target.value }))}
                  placeholder="138****0000"
                  style={{ height: "36px", border: "1px solid #e8e8e8", borderRadius: "12px", padding: "0 10px", fontSize: "calc(12.5px*var(--app-text-scale,1))", color: "#222", outline: "none" }}
                />
              </label>
            </div>

            <label style={{ display: "flex", flexDirection: "column", gap: "5px" }}>
              <span style={{ fontSize: "calc(11px*var(--app-text-scale,1))", color: "#666", fontWeight: 600 }}>详细地址与门牌备注</span>
              <textarea
                rows={3}
                value={draft.detail}
                onChange={e => setDraft(curr => ({ ...curr, detail: e.target.value }))}
                placeholder="省市区/街道/小区门牌号，或放前台/快递柜备注"
                style={{ border: "1px solid #e8e8e8", borderRadius: "12px", padding: "10px", fontSize: "calc(12.5px*var(--app-text-scale,1))", color: "#222", outline: "none", resize: "vertical" }}
              />
            </label>

            <label style={{ display: "flex", alignItems: "center", gap: "8px", fontSize: "calc(12px*var(--app-text-scale,1))", color: "#444", cursor: "pointer" }}>
              <input
                type="checkbox"
                checked={draft.isDefault}
                onChange={e => setDraft(curr => ({ ...curr, isDefault: e.target.checked }))}
                style={{ accentColor: "#18181b" }}
              />
              <span>设为默认收货地址</span>
            </label>

            {formError && (
              <div style={{ fontSize: "calc(12px*var(--app-text-scale,1))", color: "#b91c1c", background: "#fef2f2", borderRadius: "12px", padding: "8px 12px" }}>
                {formError}
              </div>
            )}

            <div style={{ display: "flex", gap: "10px", marginTop: "4px" }}>
              <button type="button" onClick={() => setEditing(false)} style={{ flex: 1, border: "1px solid #eee", background: "#fff", color: "#555", borderRadius: "16px", padding: "10px 0", fontSize: "calc(13px*var(--app-text-scale,1))", fontWeight: 600 }}>
                取消
              </button>
              <button type="button" onClick={handleSaveDraft} style={{ flex: 1.4, border: "none", background: "#1c1c1e", color: "#fff", borderRadius: "16px", padding: "10px 0", fontSize: "calc(13px*var(--app-text-scale,1))", fontWeight: 600 }}>
                保存地址
              </button>
            </div>
          </div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: "10px", overflow: "hidden", flex: 1, minHeight: 0 }}>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px", flexShrink: 0 }}>
              <button
                type="button"
                onClick={() => openNewForm("user")}
                style={{ border: "1px solid #e4e4e7", background: "#fff", color: "#18181b", borderRadius: "14px", padding: "9px 10px", fontSize: "calc(12px*var(--app-text-scale,1))", fontWeight: 600, display: "inline-flex", alignItems: "center", justifyContent: "center", gap: "6px" }}
              >
                <Plus size={14} />
                <span>新建我的地址</span>
              </button>
              <button
                type="button"
                onClick={() => openNewForm("character")}
                disabled={characters.length === 0}
                style={{ border: "1px solid #e4e4e7", background: characters.length === 0 ? "#f4f4f5" : "#1c1c1e", color: characters.length === 0 ? "#a1a1aa" : "#fff", borderRadius: "14px", padding: "9px 10px", fontSize: "calc(12px*var(--app-text-scale,1))", fontWeight: 600, display: "inline-flex", alignItems: "center", justifyContent: "center", gap: "6px" }}
              >
                <Gift size={14} />
                <span>新建角色地址</span>
              </button>
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: "10px", overflowY: "auto", flex: 1, minHeight: 0, paddingRight: "2px" }}>
              {sortedAddresses.length === 0 ? (
                <div style={{ padding: "28px 12px", textAlign: "center", color: "#888", fontSize: "calc(12.5px*var(--app-text-scale,1))", lineHeight: 1.6 }}>
                  <MapPin size={26} style={{ margin: "0 auto 8px", color: "#ccc" }} />
                  <div>暂无保存的收货地址</div>
                  <div style={{ fontSize: "calc(11px*var(--app-text-scale,1))", color: "#aaa", marginTop: "4px" }}>添加角色地址后，下单时即可开启「惊喜送达」</div>
                </div>
              ) : (
                sortedAddresses.map(addr => {
                  const isSelected = selectedAddressId === addr.id;
                  const region = resolveShoppingRegion(addr.regionId, customRegionName, customCurrencySymbol);
                  return (
                    <div
                      key={addr.id}
                      onClick={() => {
                        if (onSelect) {
                          onSelect(addr);
                          onClose();
                        }
                      }}
                      style={{
                        border: isSelected ? "1.5px solid #1c1c1e" : "1px solid #e8e8eb",
                        borderRadius: "16px",
                        padding: "12px 14px",
                        background: "#fff",
                        cursor: onSelect ? "pointer" : "default",
                        display: "flex",
                        flexDirection: "column",
                        gap: "6px",
                      }}
                    >
                      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px" }}>
                        <div style={{ display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap", minWidth: 0 }}>
                          <strong style={{ fontSize: "calc(13px*var(--app-text-scale,1))", color: "#222" }}>{addr.recipientName}</strong>
                          {addr.phone && <span style={{ fontSize: "calc(11px*var(--app-text-scale,1))", color: "#888" }}>{addr.phone}</span>}
                          <span style={{ fontSize: "calc(10px*var(--app-text-scale,1))", padding: "2px 7px", borderRadius: "10px", background: addr.ownerType === "character" ? "#1c1c1e" : "#f2f2f4", color: addr.ownerType === "character" ? "#fff" : "#3f3f46", fontWeight: 600 }}>
                            {addr.ownerType === "character" ? `🎁 ${addr.label}` : addr.label}
                          </span>
                          {addr.isDefault && (
                            <span style={{ fontSize: "calc(10px*var(--app-text-scale,1))", padding: "2px 7px", borderRadius: "10px", background: "#f2f2f4", color: "#18181b", fontWeight: 600 }}>
                              默认
                            </span>
                          )}
                        </div>
                        {isSelected && <Check size={16} color="#18181b" strokeWidth={2.6} />}
                      </div>

                      <div style={{ fontSize: "calc(12px*var(--app-text-scale,1))", color: "#555", lineHeight: 1.45 }}>
                        <span>{region.flag} {addr.regionName} · </span>
                        <span>{addr.detail}</span>
                      </div>

                      <div style={{ display: "flex", alignItems: "center", justifyContent: "flex-end", gap: "10px", paddingTop: "4px", borderTop: "1px dashed #f2f2f2" }}>
                        {!addr.isDefault && (
                          <button
                            type="button"
                            onClick={e => { e.stopPropagation(); handleSetDefault(addr.id); }}
                            style={{ border: "none", background: "transparent", color: "#666", fontSize: "calc(11px*var(--app-text-scale,1))", padding: "2px 4px" }}
                          >
                            设为默认
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={e => { e.stopPropagation(); openEditForm(addr); }}
                          style={{ border: "none", background: "transparent", color: "#18181b", fontSize: "calc(11px*var(--app-text-scale,1))", fontWeight: 600, padding: "2px 4px" }}
                        >
                          编辑
                        </button>
                        <button
                          type="button"
                          onClick={e => { e.stopPropagation(); handleDelete(addr.id); }}
                          style={{ border: "none", background: "transparent", color: "#dc2626", fontSize: "calc(11px*var(--app-text-scale,1))", padding: "2px 4px", display: "inline-flex", alignItems: "center", gap: "2px" }}
                        >
                          <Trash2 size={12} />
                          <span>删除</span>
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
