"use client";

import { useState, useEffect, Suspense } from "react";
import { DotsThreeVertical, Gear, House, GraduationCap, BuildingOffice, Plus } from "@phosphor-icons/react/dist/ssr";
import { useLanguage } from "@/context/LanguageContext";
import PanelCommunity from "@/components/PanelCommunity";

type Category = "neighbors" | "schools" | "corporate";

const categories = [
  { id: "neighbors" as Category, label: "Neighbors", Icon: House },
  { id: "schools" as Category, label: "Schools", Icon: GraduationCap },
  { id: "corporate" as Category, label: "Corporate", Icon: BuildingOffice },
];

type Chat = {
  id: string;
  name: string;
  description: string | null;
  is_private: number;
  member_count: number;
  member_ids: string[];
};

type Community = {
  key: string;
  description: string;
  category: Category | null;
  chats: Chat[];
};

function CommunitiesContent() {
  const { t } = useLanguage();
  const [isDropdownOpen, setIsDropdownOpen] = useState(false);
  const [isPanelOpen, setIsPanelOpen] = useState(false);
  const [selectedCategory, setSelectedCategory] = useState<Category | null>(null);
  const [panelMode, setPanelMode] = useState<"community" | "group">("community");
  const [activeCommunity, setActiveCommunity] = useState<Community | null>(null);
  const [communities, setCommunities] = useState<Community[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  const fetchCommunities = async () => {
    const token = localStorage.getItem("session");
    if (!token) { setIsLoading(false); return; }
    try {
      const res = await fetch("/api/chats", { headers: { Authorization: `Bearer ${token}` } });
      const data = (await res.json()) as { success: boolean; chats: Chat[] };
      if (!data.success) return;
      const communityChats = data.chats.filter((c) => !c.is_private && (c.name === "Announcement" || c.name === "Moderation") && c.description);
      const grouped = new Map<string, Community>();
      for (const chat of communityChats) {
        const raw = chat.description as string;
        // description di DB itu 1 kolom JSON: {"description": "...", "category": "..."}
        // Data lama masih polos, jadi fallback ke polos biar gak rusak.
        let display = raw;
        let cat: Category | null = null;
        try {
          const parsed = JSON.parse(raw) as { description?: string; category?: Category | null };
          if (parsed && typeof parsed.description === "string") {
            display = parsed.description;
            cat = parsed.category ?? null;
          }
        } catch {}
        const key = raw;
        const existing = grouped.get(key);
        if (existing) existing.chats.push(chat);
        else grouped.set(key, { key, description: display, category: cat, chats: [chat] });
      }
      setCommunities(Array.from(grouped.values()));
    } catch (e) { console.error(e); } finally { setIsLoading(false); }
  };

  useEffect(() => { fetchCommunities(); }, []);

  const openPanelForNewCommunity = (category: Category | null) => {
    setSelectedCategory(category);
    setActiveCommunity(null);
    setPanelMode("community");
    setIsPanelOpen(true);
  };

  const openPanelForGroup = (community: Community) => {
    setSelectedCategory(community.category);
    setActiveCommunity(community);
    setPanelMode("group");
    setIsPanelOpen(true);
  };

  const handleCreated = () => {
    setIsPanelOpen(false);
    setActiveCommunity(null);
    fetchCommunities();
  };

  return (
    <div className="flex-1 flex flex-col min-h-0 bg-white dark:bg-zinc-950 transition-colors">
      <div className="flex-none bg-white/90 dark:bg-zinc-950/90 backdrop-blur-md border-b border-gray-200 dark:border-zinc-800 px-4 py-3 flex items-center justify-between transition-colors">
        <h1 className="text-xl font-bold text-gray-900 dark:text-zinc-50 transition-colors">{t("navCommunity")}</h1>
        <div className="flex items-center gap-2">
          
          {communities.length > 0 && (
            <button onClick={() => openPanelForNewCommunity(null)} className="bg-black dark:bg-white text-white dark:text-black p-1.5 rounded-md transition hover:bg-gray-800 dark:hover:bg-gray-200" aria-label="New Community">
              <Plus size={20} weight="bold" />
            </button>
          )}
          <div className="relative">
            <button onClick={() => setIsDropdownOpen(!isDropdownOpen)} className="text-gray-600 dark:text-zinc-400 hover:text-gray-900 dark:hover:text-zinc-50 p-1 transition-colors">
              <DotsThreeVertical size={24} weight="bold" />
            </button>
            {isDropdownOpen && (
              <div className="absolute right-0 mt-2 w-44 bg-white dark:bg-zinc-900 rounded-lg shadow-lg border border-gray-200 dark:border-zinc-800 z-50 overflow-hidden flex flex-col py-1 transition-colors">
                <a href="/settings" onClick={() => setIsDropdownOpen(false)} className="w-full flex items-center gap-2 px-4 py-2 text-sm text-gray-700 dark:text-zinc-300 hover:bg-gray-100 dark:hover:bg-zinc-800 transition-colors">
                  <Gear size={16} /> {t("settings")}
                </a>
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto min-h-0 pb-20 md:pb-0 bg-white dark:bg-zinc-950 transition-colors">
        <div className="max-w-2xl mx-auto bg-white dark:bg-zinc-950 transition-colors">
          {isLoading ? (
            <div className="p-8 text-center text-gray-500 dark:text-zinc-400">Loading...</div>
          ) : communities.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-6 py-16 px-4">
              <div className="flex items-start justify-center gap-6 sm:gap-10">
                {categories.map(({ id, label, Icon }) => (
                  <button key={id} onClick={() => openPanelForNewCommunity(id)} className="flex flex-col items-center gap-2 active:scale-95 transition">
                    <span className="w-14 h-14 rounded-full bg-gray-100 dark:bg-zinc-800 flex items-center justify-center text-gray-700 dark:text-zinc-200">
                      <Icon size={26} weight="bold" />
                    </span>
                    <span className="text-xs font-medium text-gray-600 dark:text-zinc-400 text-center leading-tight max-w-[80px]">{label}</span>
                  </button>
                ))}
              </div>
              <p className="text-center text-gray-500 dark:text-zinc-400 text-sm">{t("noCommunitiesYet")}</p>
              <button onClick={() => openPanelForNewCommunity(null)} className="bg-black dark:bg-white text-white dark:text-black px-6 py-3 rounded-full font-semibold active:scale-95 transition">
                Start Communities
              </button>
            </div>
          ) : (
            <div className="flex flex-col py-4">
              {/* 3 tombol plus setelah create communities pertama kali: 1 per category */}
              <div className="flex items-start justify-center gap-6 sm:gap-10 px-4 pb-4">
                {categories.map(({ id, label, Icon }) => (
                  <button key={id} onClick={() => openPanelForNewCommunity(id)} className="flex flex-col items-center gap-2 active:scale-95 transition" aria-label={`New ${label} community`}>
                    <span className="w-14 h-14 rounded-full bg-gray-100 dark:bg-zinc-800 flex items-center justify-center text-gray-700 dark:text-zinc-200 relative">
                      <Icon size={26} weight="bold" />
                      <span className="absolute -bottom-1 -right-1 w-5 h-5 rounded-full bg-black dark:bg-white text-white dark:text-black flex items-center justify-center">
                        <Plus size={12} weight="bold" />
                      </span>
                    </span>
                    <span className="text-xs font-medium text-gray-600 dark:text-zinc-400 text-center leading-tight max-w-[80px]">{label}</span>
                  </button>
                ))}
              </div>
              {communities.map((community) => (
                <div key={community.key} className="flex flex-col border-b border-gray-100 dark:border-zinc-800/50 last:border-0">
                  <div className="flex items-center gap-3 px-4 py-3">
                    <span className="w-10 h-10 rounded-full bg-gray-100 dark:bg-zinc-800 flex items-center justify-center font-bold text-gray-600 dark:text-zinc-300 shrink-0">
                      {community.description[0]?.toUpperCase()}
                    </span>
                    <div className="flex-1 min-w-0">
                      
                      <p className="text-sm font-semibold text-gray-900 dark:text-zinc-100 truncate">{community.description}</p>
                      <p className="text-xs text-gray-500 dark:text-zinc-400 truncate">{community.chats.length} groups • {community.chats[0]?.member_count ?? 0} members</p>
                    </div>
                    
                    <button onClick={() => openPanelForGroup(community)} className="w-8 h-8 rounded-full bg-gray-100 dark:bg-zinc-800 flex items-center justify-center text-gray-700 dark:text-zinc-300 hover:bg-gray-200 dark:hover:bg-zinc-700 active:scale-95 transition" aria-label="Add group to this community">
                      <Plus size={16} weight="bold" />
                    </button>
                  </div>
                  <div className="pl-14 pr-4 pb-3 flex flex-col">
                    {community.chats.map((chat) => (
                      <a key={chat.id} href={`/chats/${chat.id}`} className="py-2 flex items-center gap-3 hover:bg-gray-50 dark:hover:bg-zinc-900 rounded-lg px-2 transition-colors">
                        {/* Avatar 2 group default: Announcement + Moderation */}
                        <span className="w-9 h-9 rounded-full bg-gray-100 dark:bg-zinc-800 flex items-center justify-center font-bold text-gray-600 dark:text-zinc-300 shrink-0">
                          {chat.name[0]?.toUpperCase()}
                        </span>
                        <span className="flex-1 text-sm text-gray-900 dark:text-zinc-100 font-medium">{chat.name}</span>
                        <span className="text-xs text-gray-500 dark:text-zinc-400">{chat.member_count} members</span>
                      </a>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      <PanelCommunity
        isOpen={isPanelOpen}
        onClose={() => setIsPanelOpen(false)}
        category={selectedCategory}
        mode={panelMode}
        defaultDescription={activeCommunity?.key ?? null}
        onCreated={handleCreated}
      />
    </div>
  );
}

export default function CommunitiesPage() {
  return <Suspense fallback={<div className="fixed inset-0 z-[9999] bg-white dark:bg-zinc-950 transition-colors" />}><CommunitiesContent /></Suspense>;
}
