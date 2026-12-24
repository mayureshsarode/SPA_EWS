import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router";
import { ChevronRight, MessageSquare, Search, Send } from "lucide-react";
import { api } from "../lib/api";

interface Person {
  id: string;
  name: string;
  about: string;
  lastMessage?: string;
  lastMessageAt?: string;
  unreadCount: number;
}

interface Message {
  id: string;
  content: string;
  isMine: boolean;
  createdAt: string;
}

const REFRESH_MS = 5000;

const initials = (name: string) => name.split(" ").map((n) => n[0]).join("").slice(0, 2);

function timeText(value: string) {
  const date = new Date(value);
  const time = date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  return date.toDateString() === new Date().toDateString() ? time : `${date.toLocaleDateString()} ${time}`;
}

/** People with a conversation first (latest on top), then everyone else who can be written to. */
async function loadPeople(): Promise<Person[]> {
  const [contacts, conversations] = await Promise.all([api("/chat/contacts"), api("/chat/conversations")]);
  const about = new Map<string, string>(contacts.data.map((c: any) => [c.id, c.about]));
  const people: Person[] = conversations.data.map((c: any) => ({
    id: c.partnerId,
    name: c.partner.name,
    about: about.get(c.partnerId) ?? (c.partner.role === "STUDENT" ? "Student" : "Staff"),
    lastMessage: c.lastMessage,
    lastMessageAt: c.lastMessageAt,
    unreadCount: c.unreadCount,
  }));
  const known = new Set(people.map((p) => p.id));
  return [...people, ...contacts.data.filter((c: any) => !known.has(c.id)).map((c: any) => ({ ...c, unreadCount: 0 }))];
}

/** Conversation list and messages, used by the student and faculty portals. */
export function ChatWindow({ emptyText }: { emptyText: string }) {
  const [searchParams] = useSearchParams();
  const requested = searchParams.get("with");
  const requestedName = searchParams.get("name");
  const [people, setPeople] = useState<Person[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(requested);
  const [messages, setMessages] = useState<Message[]>([]);
  const [text, setText] = useState("");
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (requested) setSelectedId(requested);
  }, [requested]);

  // Loads now, then checks for new messages while the page is visible
  useEffect(() => {
    let active = true;
    const refresh = async () => {
      try {
        if (selectedId) {
          const res = await api(`/chat/messages/${selectedId}`);
          if (!active) return;
          setMessages((prev) => (prev.at(-1)?.id === res.data.at(-1)?.id && prev.length === res.data.length ? prev : res.data));
          if (res.data.some((m: any) => !m.isMine && !m.isRead)) await api(`/chat/read/${selectedId}`, { method: "PUT" });
        }
        const list = await loadPeople();
        if (!active) return;
        setPeople(list);
        setError("");
      } catch (err: any) {
        if (active) setError(err.message || "Messages could not be loaded");
      } finally {
        if (active) setLoading(false);
      }
    };
    setMessages([]);
    refresh();
    const timer = setInterval(() => {
      if (!document.hidden) refresh();
    }, REFRESH_MS);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [selectedId]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "nearest" });
  }, [messages]);

  const selected =
    people.find((p) => p.id === selectedId) ??
    (selectedId && !loading ? { id: selectedId, name: requestedName ?? "Conversation", about: "", unreadCount: 0 } : null);
  const visible = people.filter((p) => p.name.toLowerCase().includes(query.toLowerCase()));

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    const content = text.trim();
    if (!content || !selectedId || sending) return;
    setSending(true);
    try {
      const res = await api("/chat/send", { method: "POST", body: JSON.stringify({ receiverId: selectedId, content }) });
      setMessages((prev) => [...prev, res.data]);
      setText("");
    } catch (err: any) {
      alert(err.message || "The message was not sent");
    } finally {
      setSending(false);
    }
  };

  return (
    <div
      className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden flex"
      style={{ height: "calc(100vh - 240px)", minHeight: "480px" }}
    >
      {/* People */}
      <div className={`w-full md:w-80 border-r border-slate-200 dark:border-slate-800 flex-col ${selected ? "hidden md:flex" : "flex"}`}>
        <div className="p-4 border-b border-slate-200 dark:border-slate-800 relative">
          <Search className="w-4 h-4 absolute left-7 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search people..."
            aria-label="Search people"
            className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-sm text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />
        </div>
        <div className="flex-1 overflow-y-auto">
          {error && <p className="p-4 text-sm text-rose-600 dark:text-rose-400">{error}</p>}
          {!error && !loading && visible.length === 0 && (
            <p className="p-6 text-center text-sm text-slate-500 dark:text-slate-400">{query ? "Nobody found" : emptyText}</p>
          )}
          {visible.map((p) => (
            <button
              key={p.id}
              onClick={() => setSelectedId(p.id)}
              className={`w-full text-left p-4 border-b border-slate-100 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors flex items-start gap-3 ${
                selectedId === p.id ? "bg-indigo-50 dark:bg-indigo-950/20" : ""
              }`}
            >
              <div className="w-10 h-10 rounded-full bg-gradient-to-br from-indigo-500 to-violet-500 flex items-center justify-center text-white text-sm font-bold flex-shrink-0">
                {initials(p.name)}
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-sm text-slate-900 dark:text-white truncate">{p.name}</span>
                  {p.lastMessageAt && <span className="text-xs text-slate-500 dark:text-slate-400 flex-shrink-0">{timeText(p.lastMessageAt)}</span>}
                </div>
                <div className="text-xs font-medium text-indigo-600 dark:text-indigo-400">{p.about}</div>
                {p.lastMessage && <div className="text-xs text-slate-500 dark:text-slate-400 truncate">{p.lastMessage}</div>}
              </div>
              {p.unreadCount > 0 && (
                <span className="min-w-5 h-5 px-1 rounded-full bg-indigo-600 text-white text-[10px] font-bold flex items-center justify-center">{p.unreadCount}</span>
              )}
            </button>
          ))}
        </div>
      </div>

      {/* Messages */}
      {selected ? (
        <div className="flex-1 min-w-0 flex flex-col">
          <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex items-center gap-3">
            <button onClick={() => setSelectedId(null)} aria-label="Back to people" className="md:hidden p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800">
              <ChevronRight className="w-5 h-5 text-slate-600 dark:text-slate-400 rotate-180" />
            </button>
            <div>
              <div className="font-semibold text-slate-900 dark:text-white">{selected.name}</div>
              <div className="text-xs text-slate-500 dark:text-slate-400">{selected.about}</div>
            </div>
          </div>
          <div className="flex-1 overflow-y-auto p-4 space-y-3">
            {!loading && !error && messages.length === 0 && (
              <p className="text-center text-sm text-slate-500 dark:text-slate-400 py-8">No messages yet. Write the first one below.</p>
            )}
            {messages.map((m) => (
              <div key={m.id} className={`flex ${m.isMine ? "justify-end" : "justify-start"}`}>
                <div
                  className={`max-w-[75%] px-4 py-3 rounded-2xl ${
                    m.isMine
                      ? "bg-gradient-to-r from-indigo-600 to-violet-600 text-white rounded-br-md"
                      : "bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-white rounded-bl-md"
                  }`}
                >
                  <p className="text-sm whitespace-pre-wrap break-words">{m.content}</p>
                  <div className={`text-xs mt-1 ${m.isMine ? "text-indigo-200" : "text-slate-500 dark:text-slate-400"}`}>{timeText(m.createdAt)}</div>
                </div>
              </div>
            ))}
            <div ref={endRef} />
          </div>
          <form onSubmit={send} className="p-4 border-t border-slate-200 dark:border-slate-800 flex items-center gap-3">
            <input
              value={text}
              onChange={(e) => setText(e.target.value)}
              maxLength={2000}
              placeholder="Type a message..."
              aria-label="Message"
              className="flex-1 min-w-0 px-4 py-3 rounded-xl bg-slate-100 dark:bg-slate-800 text-sm text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
            <button type="submit" disabled={sending || !text.trim()} aria-label="Send" className="p-3 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 text-white hover:shadow-lg shadow-indigo-500/20 transition-all disabled:opacity-50">
              <Send className="w-5 h-5" />
            </button>
          </form>
        </div>
      ) : (
        <div className="hidden md:flex flex-1 items-center justify-center text-slate-500 dark:text-slate-400 text-center">
          <div>
            <MessageSquare className="w-12 h-12 mx-auto mb-3 opacity-50" />
            <p className="font-medium">Select a person to start</p>
          </div>
        </div>
      )}
    </div>
  );
}
