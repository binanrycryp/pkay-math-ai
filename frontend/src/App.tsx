import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Composer } from "./components/bolt/Composer";
import { EmptyState } from "./components/bolt/EmptyState";
import type { ModelOption } from "./components/bolt/ModelSelector";
import { Rail, type NavKey } from "./components/bolt/Rail";
import { SecondaryPanel } from "./components/bolt/SecondaryPanel";

// The thread view pulls in KaTeX + react-markdown (~300 kB), the canvas pulls in
// its own drawing code, and the search dialog is rarely opened: all three load on
// demand so a cold start on a low-end phone stays fast.
const Conversation = lazy(() =>
  import("./components/bolt/Conversation").then((m) => ({ default: m.Conversation })),
);
const DrawModal = lazy(() =>
  import("./components/bolt/DrawModal").then((m) => ({ default: m.DrawModal })),
);
const SearchDialog = lazy(() =>
  import("./components/bolt/SearchDialog").then((m) => ({ default: m.SearchDialog })),
);
import { BiometricGate } from "./components/mobile/BiometricGate";
import { BottomSheet } from "./components/mobile/BottomSheet";
import { MobileSettings } from "./components/mobile/MobileSettings";
import { MobileTabBar, type MobileTab } from "./components/mobile/MobileTabBar";
import { MobileTopBar } from "./components/mobile/MobileTopBar";
import { OfflineBanner } from "./components/mobile/OfflineBanner";
import { useChatStream } from "./hooks/useChatStream";
import {
  clearToken,
  deleteConversation,
  health,
  invalidateConversations,
  listConversations,
  type ConversationSummary,
} from "./lib/api";
import { useBackHandler } from "./lib/backButton";
import { useNetworkStatus } from "./lib/network";
import { exportTextFile, listenDeepLinks, notify, shareText } from "./lib/platform";
import { useSettings } from "./lib/settings";

interface Health {
  rag_chunks: number;
  llm_mode: string;
  model: string;
}

const SHEET_TITLES: Record<Exclude<MobileTab, "chat">, string> = {
  library: "បណ្ណាល័យថ្នាក់",
  history: "ប្រវត្តិសិក្សា",
  settings: "ការកំណត់",
};

const TAB_TO_NAV: Record<Exclude<MobileTab, "chat">, NavKey> = {
  library: "grades",
  history: "history",
  settings: "settings",
};

/** Placeholder while the markdown/KaTeX chunk is fetched. */
function ThreadSkeleton() {
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 px-4 py-6" aria-hidden>
      <div className="bg-field/40 h-24 w-full animate-pulse rounded-xl" />
      <div className="bg-field/30 h-16 w-3/4 animate-pulse rounded-xl" />
      <div className="bg-field/20 h-16 w-2/3 animate-pulse rounded-xl" />
    </div>
  );
}

export default function App() {
  const chat = useChatStream();
  const [settings, updateSettings] = useSettings();
  const online = useNetworkStatus();

  const [input, setInput] = useState("");
  const [model, setModel] = useState("");
  const [models, setModels] = useState<ModelOption[]>([]);
  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [drawOpen, setDrawOpen] = useState(false);
  const [info, setInfo] = useState<Health | null>(null);

  // desktop: permanent rail + contextual panel
  const [nav, setNav] = useState<NavKey | null>(null);
  const [panelOpen, setPanelOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);

  // mobile: bottom tabs + one bottom sheet
  const [sheet, setSheet] = useState<Exclude<MobileTab, "chat"> | null>(null);

  const [locked, setLocked] = useState(false);

  /* ------------------------------------------------------------- bootstrap */

  const refreshHealth = useCallback(() => {
    health()
      .then((h) => {
        setInfo(h);
        setModel((prev) => prev || settings.model || h.model);
        const options: ModelOption[] = [
          {
            id: h.model,
            label: h.model,
            hint: h.llm_mode === "demo" ? "demo responder" : "default",
          },
        ];
        if (h.llm_mode !== "demo") {
          for (const extra of ["gpt-4o-mini", "gpt-4o"]) {
            if (extra !== h.model) options.push({ id: extra, label: extra, hint: "OpenAI-compatible" });
          }
        }
        setModels(options);
      })
      .catch(() => setInfo(null));
  }, [settings.model]);

  useEffect(() => {
    refreshHealth();
  }, [refreshHealth]);

  // Lock once, when the stored preference first loads. Toggling the switch later in
  // Settings must not slam the gate over the sheet the user is looking at.
  const lockApplied = useRef(false);
  useEffect(() => {
    if (lockApplied.current) return;
    if (settings.biometricLock) setLocked(true);
    lockApplied.current = true;
  }, [settings.biometricLock]);

  const refreshConversations = useCallback(async () => {
    try {
      setConversations(await listConversations());
    } catch {
      /* history is best-effort */
    }
  }, []);

  useEffect(() => {
    refreshConversations();
  }, [refreshConversations, chat.conversationId]);

  /* ---------------------------------------------------------------- actions */

  const send = useCallback(
    (text: string) => {
      const trimmed = text.trim();
      if (!trimmed) return;
      setInput("");
      setSheet(null);
      chat
        .handleSubmit(trimmed, { model: model || undefined })
        .then(() => {
          invalidateConversations();
          return refreshConversations();
        })
        .catch(() => refreshConversations());
    },
    [chat, model, refreshConversations],
  );

  const newChat = useCallback(() => {
    chat.reset();
    setInput("");
    setSheet(null);
  }, [chat]);

  const openConversation = (id: string) => {
    setSheet(null);
    if (id === chat.conversationId) return;
    void chat.loadConversation(id);
  };

  const removeConversation = async (id: string) => {
    const ok = await deleteConversation(id);
    if (!ok) return;
    if (id === chat.conversationId) newChat();
    void refreshConversations();
  };

  const selectNav = (key: NavKey) => {
    if (nav === key && panelOpen) {
      setPanelOpen(false);
      return;
    }
    setNav(key);
    setPanelOpen(true);
  };

  const pickTab = (tab: MobileTab) => {
    if (tab === "chat") {
      setSheet(null);
      return;
    }
    setSheet((prev) => (prev === tab ? null : tab));
  };

  const changeModel = (id: string) => {
    setModel(id);
    void updateSettings({ model: id });
  };

  const exportChat = () => {
    if (chat.messages.length === 0) return;
    const body = chat.messages
      .map((m) => `${m.role === "user" ? "## សិស្ស" : "## Pkay Math AI"}\n\n${m.content}`)
      .join("\n\n---\n\n");
    const stamp = new Date().toISOString().slice(0, 10);
    void exportTextFile(`pkay-chat-${stamp}.md`, `# Pkay Math AI\n\n${body}\n`);
  };

  const signOut = async () => {
    await clearToken();
    invalidateConversations();
    setConversations([]);
    chat.reset();
    setSheet(null);
  };

  /* ------------------------------------------------------- back + lifecycle */

  const backRef = useRef<() => void>(() => {});
  const hasThread = chat.messages.length > 0;
  backRef.current = () => {
    if (drawOpen) return setDrawOpen(false);
    if (searchOpen) return setSearchOpen(false);
    if (sheet) return setSheet(null);
    if (hasThread) return newChat();
  };
  const backActive = drawOpen || searchOpen || Boolean(sheet) || hasThread;
  const onBack = useCallback(() => backRef.current(), []);
  useBackHandler(backActive, onBack);

  useEffect(() => {
    if (sheet) setNav(TAB_TO_NAV[sheet]);
  }, [sheet]);

  useEffect(() => {
    const unlisten = listenDeepLinks({
      onConversation: (id) => void chat.loadConversation(id),
      onNewChat: () => newChat(),
    });
    return () => {
      void unlisten.then((off) => off());
    };
  }, [chat, newChat]);

  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState !== "visible") return;
      refreshHealth();
      void refreshConversations();
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
    };
  }, [refreshHealth, refreshConversations]);

  // A finished answer while the app is in the background raises a notification.
  const wasLoading = useRef(false);
  useEffect(() => {
    if (wasLoading.current && !chat.isLoading && document.hidden && settings.notifyOnFinish) {
      const last = [...chat.messages].reverse().find((m) => m.role === "assistant");
      const preview = (last?.content ?? "").replace(/\s+/g, " ").slice(0, 90);
      void notify("ចម្លើយរួចរាល់", preview || "Pkay Math AI បានបញ្ចប់ការគណនា");
    }
    wasLoading.current = chat.isLoading;
  }, [chat.isLoading, chat.messages, settings.notifyOnFinish]);

  /* ------------------------------------------------------------- rendering */

  const panelProps = {
    conversations,
    activeId: chat.conversationId,
    onNewChat: newChat,
    onSelectConversation: openConversation,
    onDeleteConversation: removeConversation,
    onPrompt: send,
    models,
    model,
    onModelChange: changeModel,
    onOpenCanvas: () => setDrawOpen(true),
    onOpenSearch: () => setSearchOpen(true),
    info,
  };

  const isEmpty = chat.messages.length === 0;
  const showPanel = panelOpen && nav !== null;
  const activeTab: MobileTab = sheet ?? "chat";
  const subtitle = useMemo(() => {
    if (hasThread) return `${chat.messages.length} សារ`;
    if (info) return `ថ្នាក់ទី ៧–១២ · ${info.rag_chunks} កថាខណ្ឌ`;
    return "ថ្នាក់ទី ៧–១២";
  }, [hasThread, chat.messages.length, info]);

  return (
    <div className="bg-page flex h-dvh flex-col overflow-hidden">
      <div className="flex min-h-0 flex-1">
        {/* desktop navigation rail */}
        <Rail
          className="hidden lg:flex"
          active={nav}
          open={panelOpen}
          onSelect={selectNav}
          onOpenCanvas={() => setDrawOpen(true)}
        />

        {/* desktop contextual panel */}
        <div
          data-testid="panel-slot"
          data-open={showPanel ? "true" : "false"}
          className={`hidden shrink-0 overflow-hidden transition-[width] duration-200 ease-out lg:block ${
            showPanel ? "w-[268px]" : "w-0"
          }`}
        >
          <div
            className={`h-full p-2 transition-opacity duration-200 ${
              showPanel ? "opacity-100" : "opacity-0"
            }`}
          >
            <SecondaryPanel nav={nav} {...panelProps} />
          </div>
        </div>

        {/* one full-height column: app bar · thread · docked composer */}
        <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
          <MobileTopBar subtitle={subtitle} onNewChat={newChat} offline={!online} />
          <OfflineBanner show={!online} onRetry={refreshHealth} />

          <main className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
            {isEmpty ? (
              <EmptyState onPickSuggestion={send} ragChunks={info?.rag_chunks} />
            ) : (
              <Suspense fallback={<ThreadSkeleton />}>
                <Conversation
                  messages={chat.messages}
                  toolStatus={chat.toolStatus}
                  onAskMore={send}
                  isLoading={chat.isLoading}
                />
              </Suspense>
            )}

            {/* phones sit on the tab bar, lg keeps the 32px desktop dock */}
            <div
              data-testid="composer-dock"
              className="shrink-0 px-3 pt-1 pb-2 sm:px-4 lg:pb-[max(2rem,env(safe-area-inset-bottom))]"
            >
              <Composer
                value={input}
                onChange={setInput}
                onSubmit={() => send(input)}
                onStop={chat.stop}
                onOpenCanvas={() => setDrawOpen(true)}
                isLoading={chat.isLoading}
                models={models}
                model={model}
                onModelChange={changeModel}
                placeholder={isEmpty ? "សួរខ្ញុំបានគ្រប់យ៉ាង…" : "សួរបន្ថែម…"}
                autoFocus={isEmpty}
              />
            </div>
          </main>
        </div>
      </div>

      <MobileTabBar active={activeTab} onSelect={pickTab} />

      <BottomSheet
        open={sheet !== null}
        title={sheet ? SHEET_TITLES[sheet] : ""}
        onClose={() => setSheet(null)}
      >
        {sheet === "settings" ? (
          <MobileSettings
            info={info}
            settings={settings}
            onChange={(patch) => void updateSettings(patch)}
            onSignOut={() => void signOut()}
            onShareApp={() =>
              void shareText(
                "Pkay Math AI — គ្រូគណិតវិទ្យា និងគីមីវិទ្យាខ្មែរ ថ្នាក់ទី ៧–១២",
                "Pkay Math AI",
              )
            }
            onExportChat={exportChat}
            canExport={hasThread}
          />
        ) : sheet ? (
          <SecondaryPanel nav={TAB_TO_NAV[sheet]} variant="sheet" {...panelProps} />
        ) : null}
      </BottomSheet>

      {searchOpen ? (
        <Suspense fallback={null}>
          <SearchDialog
            open={searchOpen}
            onClose={() => setSearchOpen(false)}
            conversations={conversations}
            onSelect={openConversation}
          />
        </Suspense>
      ) : null}

      {drawOpen ? (
        <Suspense fallback={null}>
          <DrawModal
            open={drawOpen}
            onClose={() => setDrawOpen(false)}
            onSubmit={(blob, note) => {
              setDrawOpen(false);
              setInput("");
              chat
                .handleImageSubmit(note, blob)
                .then(() => refreshConversations())
                .catch(() => refreshConversations());
            }}
          />
        </Suspense>
      ) : null}

      <BiometricGate locked={locked} onUnlock={() => setLocked(false)} />
    </div>
  );
}
