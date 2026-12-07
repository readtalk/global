"use client";

import { useState, useEffect } from "react";
import { ArrowLeft } from "@phosphor-icons/react/dist/ssr";

type Category = "neighbors" | "schools" | "corporate";

type MutualUser = { id: string; username: string; yourname: string; avatar: string | null; };

type PanelCommunityProps = {
  isOpen: boolean;
  onClose: () => void;
  category?: Category | null;
  mode?: "community" | "group";
  defaultDescription?: string | null;
  onCreated?: () => void;
};

const categoryOptions: { id: Category; label: string }[] = [
  { id: "neighbors", label: "Neighbors" },
  { id: "schools", label: "Schools" },
  { id: "corporate", label: "Corporate" },
];

export default function PanelCommunity({ isOpen, onClose, category, mode = "community", defaultDescription, onCreated }: PanelCommunityProps) {
  const isGroupMode = mode === "group";
  const [description, setDescription] = useState("");
  const [groupName, setGroupName] = useState("");
  const [selectedCategory, setSelectedCategory] = useState<Category | null>(category ?? null);
  const [mutuals, setMutuals] = useState<MutualUser[]>([]);
  const [moderatorIds, setModeratorIds] = useState<Set<string>>(new Set());
  const [memberIds, setMemberIds] = useState<Set<string>>(new Set());
  const [isCreating, setIsCreating] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setSelectedCategory(category ?? null);
      // defaultDescription itu raw JSON dari kolom description. Parse biar input UI tetap polos.
      // Data lama polos -> fallback polos.
      let displayDesc = defaultDescription ?? "";
      if (isGroupMode && defaultDescription) {
        try {
          const parsed = JSON.parse(defaultDescription) as { description?: string };
          if (parsed && typeof parsed.description === "string") displayDesc = parsed.description;
        } catch {}
      }
      setDescription(isGroupMode ? displayDesc : "");
      setGroupName("");
      setModeratorIds(new Set());
      setMemberIds(new Set());
    }
  }, [isOpen, category, isGroupMode, defaultDescription]);

  useEffect(() => {
    if (!isOpen) return;
    const token = localStorage.getItem("session");
    if (!token) return;
    fetch("/api/users/mutual", { headers: { Authorization: `Bearer ${token}` } })
      .then((r) => r.json() as Promise<{ success: boolean; users: MutualUser[] }>)
      .then((d) => { if (d.success) setMutuals(d.users); })
      .catch(() => {});
  }, [isOpen]);

  if (!isOpen) return null;

  // Invite checklist: Moderator vs Member itu mati satu ketika user pilih salah satu.
  // Pilih Moderator -> Member-nya mati. Pilih Member -> Moderator-nya mati.
  const toggleModerator = (id: string) => {
    const nextMod = new Set(moderatorIds);
    const nextMem = new Set(memberIds);
    if (nextMod.has(id)) nextMod.delete(id);
    else {
      nextMod.add(id);
      nextMem.delete(id);
    }
    setModeratorIds(nextMod);
    setMemberIds(nextMem);
  };

  const toggleMember = (id: string) => {
    const nextMem = new Set(memberIds);
    const nextMod = new Set(moderatorIds);
    if (nextMem.has(id)) nextMem.delete(id);
    else {
      nextMem.add(id);
      nextMod.delete(id);
    }
    setMemberIds(nextMem);
    setModeratorIds(nextMod);
  };

  const createOneGroup = async (token: string, name: string, desc: string) => {
    const allMemberIds = Array.from(new Set([...Array.from(memberIds), ...Array.from(moderatorIds)]));
    const res = await fetch("/api/chats", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        name,
        description: desc,
        is_private: 0,
        member_ids: allMemberIds,
        moderator_ids: Array.from(moderatorIds),
      }),
    });
    const data = (await res.json()) as { success: boolean; error?: string };
    if (!data.success) throw new Error(data.error || "Failed to create group");
  };

  const handleCreate = async () => {
    const token = localStorage.getItem("session");
    if (!token) return;
    const desc = description.trim();
    if (!desc) return;
    // Category cukup di UI, tapi isinya dikirim bareng ke kolom description.
    // Mirip socials: di UI misah, di DB 1 kolom JSON.
    // Format yang dikirim: {"description": "...", "category": "neighbors"|"schools"|"corporate"|null}
    // Kolom description di DO itu TEXT, jadi bisa nampung JSON ini.
    setIsCreating(true);
    try {
      if (isGroupMode) {
        if (!groupName.trim()) return;
        // Group mode: kirim raw JSON dari community-nya apa adanya, biar grouping tetap nyambung.
        // desc di input itu display polos, jadi pakai defaultDescription (raw JSON) kalau ada.
        await createOneGroup(token, groupName.trim(), defaultDescription ?? desc);
      } else {
        // Community mode: bungkus description + category jadi 1 JSON ke kolom description.
        const descToSend = JSON.stringify({ description: desc, category: selectedCategory ?? null });
        await createOneGroup(token, "Announcement", descToSend);
        await createOneGroup(token, "Moderation", descToSend);
      }
      onCreated?.();
      onClose();
    } catch (e) { console.error(e); alert("Failed to create community"); } finally { setIsCreating(false); }
  };

  const canCreate = isGroupMode ? !!description.trim() && !!groupName.trim() : !!description.trim();

  return (
    <>
      <div className="fixed inset-0 bg-black/40 backdrop-blur-sm z-40 transition-opacity md:hidden" onClick={onClose} />
      <div className="fixed top-0 right-0 h-full w-full md:w-[60vw] bg-white dark:bg-zinc-950 z-50 transform transition-transform duration-300 ease-in-out flex flex-col transition-colors md:shadow-none shadow-2xl border-l border-gray-200 dark:border-zinc-800">
        <div className="flex items-center gap-4 p-4 border-b border-gray-200 dark:border-zinc-800 transition-colors">
          <button onClick={onClose} className="md:hidden p-2 -ml-2 hover:bg-gray-100 dark:hover:bg-zinc-900 rounded-full transition-colors">
            <ArrowLeft size={20} weight="bold" className="text-gray-600 dark:text-zinc-400" />
          </button>
          <h2 className="text-lg font-bold text-gray-900 dark:text-zinc-50">{isGroupMode ? "New Group" : "New Community"}</h2>
        </div>

        <div className="flex-1 overflow-y-auto p-4 flex flex-col gap-5">
          <div>
            <p className="text-xs font-semibold text-gray-500 dark:text-zinc-400 uppercase tracking-wider mb-2">Description</p>
            <input
              autoFocus={!isGroupMode}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              disabled={isGroupMode}
              placeholder="Enter community description..."
              className="w-full px-3 py-2.5 text-sm bg-gray-100 dark:bg-zinc-800 text-gray-900 dark:text-zinc-100 rounded-lg outline-none disabled:opacity-60"
            />
            {isGroupMode && <p className="text-xs text-gray-500 dark:text-zinc-400 mt-1">Description is already the default for this community.</p>}
          </div>

          {isGroupMode && (
            <div>
              <p className="text-xs font-semibold text-gray-500 dark:text-zinc-400 uppercase tracking-wider mb-2">Group Name</p>
              <input
                autoFocus
                value={groupName}
                onChange={(e) => setGroupName(e.target.value)}
                placeholder="Group name..."
                className="w-full px-3 py-2.5 text-sm bg-gray-100 dark:bg-zinc-800 text-gray-900 dark:text-zinc-100 rounded-lg outline-none"
              />
            </div>
          )}

          {!isGroupMode && (
            <div>
              <p className="text-xs font-semibold text-gray-500 dark:text-zinc-400 uppercase tracking-wider mb-2">Category</p>
              <div className="flex flex-col gap-2">
                {categoryOptions.map((c) => (
                  <label key={c.id} className="flex items-center gap-3 p-3 rounded-lg bg-gray-50 dark:bg-zinc-900 cursor-pointer">
                    <input type="checkbox" checked={selectedCategory === c.id} onChange={() => setSelectedCategory(selectedCategory === c.id ? null : c.id)} className="w-4 h-4 accent-black dark:accent-white" />
                    <span className="text-sm font-medium text-gray-900 dark:text-zinc-100">{c.label}</span>
                  </label>
                ))}
              </div>
            </div>
          )}

          <div>
            <p className="text-xs font-semibold text-gray-500 dark:text-zinc-400 uppercase tracking-wider mb-2">Invite Friends</p>
            {mutuals.length === 0 ? (
              <p className="text-sm text-gray-500 dark:text-zinc-400">No mutuals yet.</p>
            ) : (
              <div className="flex flex-col">
                {mutuals.map((m) => (
                  <div key={m.id} className="flex items-center gap-3 p-2.5 hover:bg-gray-50 dark:hover:bg-zinc-900 rounded-lg">
                    <div className="w-9 h-9 rounded-full bg-gray-200 dark:bg-zinc-800 flex items-center justify-center text-gray-600 dark:text-zinc-400 font-bold shrink-0 overflow-hidden">
                      {m.avatar ? <img src={m.avatar} alt={m.username} className="w-full h-full object-cover" /> : m.username?.[0]?.toUpperCase()}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-semibold text-gray-900 dark:text-zinc-100 truncate">{m.yourname}</p>
                      <p className="text-xs text-gray-500 dark:text-zinc-400 truncate">@{m.username}</p>
                    </div>
                    <label className="flex items-center gap-1.5 text-xs font-medium text-gray-700 dark:text-zinc-300 cursor-pointer">
                      <input type="checkbox" checked={moderatorIds.has(m.id)} onChange={() => toggleModerator(m.id)} className="w-4 h-4 accent-black dark:accent-white" />
                      Moderator
                    </label>
                    <label className="flex items-center gap-1.5 text-xs font-medium text-gray-700 dark:text-zinc-300 cursor-pointer">
                      <input type="checkbox" checked={memberIds.has(m.id)} onChange={() => toggleMember(m.id)} className="w-4 h-4 accent-black dark:accent-white" />
                      Member
                    </label>
                  </div>
                ))}
              </div>
            )}
            <p className="text-xs text-gray-500 dark:text-zinc-400 mt-2">First 2 groups created: Announcement + Moderation.</p>
          </div>
        </div>

        <div className="p-4 border-t border-gray-200 dark:border-zinc-800 flex justify-end gap-2">
          <button onClick={onClose} className="px-4 py-2 text-sm font-semibold text-gray-600 dark:text-zinc-400">Cancel</button>
          <button onClick={handleCreate} disabled={!canCreate || isCreating} className="px-5 py-2 text-sm font-semibold bg-black dark:bg-white text-white dark:text-black rounded-full disabled:opacity-40">
            {isGroupMode ? "Create Group" : "Create Community"}
          </button>
        </div>
      </div>
    </>
  );
}
