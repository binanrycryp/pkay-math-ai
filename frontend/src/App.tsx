import { useCallback, useEffect, useState } from "react";
import { Menu } from "lucide-react";
import { Composer } from "./components/bolt/Composer";
import { Conversation } from "./components/bolt/Conversation";
import { DrawModal } from "./components/bolt/DrawModal";
import { EmptyState } from "./components/bolt/EmptyState";
import type { ModelOption } from "./components/bolt/ModelSelector";
import { Rail, type NavKey } from "./components/bolt/Rail";
import { SearchDialog } from "./components/bolt/SearchDialog";
import { SecondaryPanel } from "./components/bolt/SecondaryPanel";
import { useChatStream } from "./hooks/useChatStream";
import {
  deleteConversation,
  health,
  listConversations,
  type ConversationSummary,
} from "./lib/api";

interface Health {
  rag_chunks: number;
  llm_mode: string;
  model: string;
}

export default function App() {
  const chat = useChatStream();
  const [input, setInput] = useState("");
  const [model, setModel] = useState("");
  const [models, setModels] = useState<ModelOption[]>([]);
  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [drawOpen, setDrawOpen] = useState(false);
  const [info, setInfo] = useState<Health | null>(null);

  // dual sidebar: the rail is permanent, the contextual panel starts collapsed
  const [nav, setNav] = useState<NavKey | null>(null);
  const [panelOpen, setPanelOpen] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);

  useEffect(() => {
    health()
      .then((h) => {
        setInfo(h);
        setModel((prev) => prev || h.model);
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
  }, []);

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

  const send = useCallback(
    (text: string) => {
      const trimmed = text.trim();
      if (!trimmed) return;
      setInput("");
      setMobileNavOpen(false);
      chat.handleSubmit(trimmed, { model: model || undefined }).then(refreshConversations);
    },
    [chat, model, refreshConversations],
  );

  const newChat = () => {
    chat.reset();
    setInput("");
    setMobileNavOpen(false);
  };

  const openConversation = (id: string) => {
    setMobileNavOpen(false);
    if (id === chat.conversationId) return;
    void chat.loadConversation(id);
  };

  const removeConversation = async (id: string) => {
    const ok = await deleteConversation(id);
    if (!ok) return;
    if (id === chat.conversationId) newChat();
    void refreshConversations();
  };

  /** rail click: same icon collapses the panel, another icon swaps its content */
  const selectNav = (key: NavKey) => {
    if (mobileNavOpen) {
      setNav(key);
      return;
    }
    if (nav === key && panelOpen) {
      setPanelOpen(false);
      return;
    }
    setNav(key);
    setPanelOpen(true);
  };

  const openMobileNav = () => {
    setNav((prev) => prev ?? "home");
    setMobileNavOpen(true);
  };

  const panelProps = {
    conversations,
    activeId: chat.conversationId,
    onNewChat: newChat,
    onSelectConversation: openConversation,
    onDeleteConversation: removeConversation,
    onPrompt: send,
    models,
    model,
    onModelChange: setModel,
    onOpenCanvas: () => setDrawOpen(true),
    onOpenSearch: () => setSearchOpen(true),
    info,
  };

  const isEmpty = chat.messages.length === 0;
  const showPanel = panelOpen && nav !== null;

  return (
    <div className="bg-page flex h-dvh overflow-hidden">
      {/* primary navigation rail — always visible on desktop */}
      <Rail
        className="hidden lg:flex"
        active={nav}
        open={panelOpen}
        onSelect={selectNav}
        onOpenCanvas={() => setDrawOpen(true)}
      />

      {/* secondary contextual panel — animates its width, so main resizes with it */}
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

      {/* one full-height column: header · scroller · docked composer */}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        <main className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
          {/* no navbar: only a floating menu button for the mobile drawer */}
          <button
            type="button"
            onClick={openMobileNav}
            aria-label="បើករបារចំហៀង"
            data-testid="mobile-menu"
            className="border-line bg-field/80 text-primary hover:bg-field absolute top-3 left-3 z-30 grid size-9 cursor-pointer place-items-center rounded-lg border backdrop-blur-sm lg:hidden"
          >
            <Menu className="size-5" aria-hidden />
          </button>

          {isEmpty ? (
            <EmptyState onPickSuggestion={send} ragChunks={info?.rag_chunks} />
          ) : (
            <Conversation
              messages={chat.messages}
              toolStatus={chat.toolStatus}
              onAskMore={send}
              isLoading={chat.isLoading}
            />
          )}

          {/* 16px on phones (plus the device safe area), 32px from md up */}
          <div
            data-testid="composer-dock"
            className="shrink-0 px-3 pt-1 pb-[max(1rem,env(safe-area-inset-bottom))] sm:px-4 md:pb-[max(2rem,env(safe-area-inset-bottom))]"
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
              onModelChange={setModel}
              placeholder={isEmpty ? "សួរខ្ញុំបានគ្រប់យ៉ាង…" : "សួរបន្ថែម…"}
              autoFocus={isEmpty}
            />
          </div>
        </main>
      </div>

      {/* mobile: the rail + panel travel together in an overlay drawer */}
      {mobileNavOpen ? (
        <div className="fixed inset-0 z-50 flex lg:hidden" data-testid="mobile-nav">
          <div
            className="bg-page/80 absolute inset-0 backdrop-blur-sm"
            onClick={() => setMobileNavOpen(false)}
            aria-hidden
          />
          <div className="animate-rise relative flex h-full w-[308px] max-w-[86vw]">
            <Rail
              active={nav}
              open
              onSelect={selectNav}
              onOpenCanvas={() => setDrawOpen(true)}
            />
            <div className="border-line/50 h-full min-w-0 flex-1 border-r p-2">
              <SecondaryPanel nav={nav} {...panelProps} />
            </div>
          </div>
        </div>
      ) : null}

      <SearchDialog
        open={searchOpen}
        onClose={() => setSearchOpen(false)}
        conversations={conversations}
        onSelect={openConversation}
      />

      <DrawModal
        open={drawOpen}
        onClose={() => setDrawOpen(false)}
        onSubmit={(blob, note) => {
          setDrawOpen(false);
          setInput("");
          chat.handleImageSubmit(note, blob).then(refreshConversations);
        }}
      />
    </div>
  );
}
