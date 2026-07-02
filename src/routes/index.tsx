import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Northstar — Post-diagnosis navigation companion" },
      {
        name: "description",
        content:
          "Northstar is a prototype care navigation companion that helps people orient after a new diagnosis. Synthetic data, not medical advice.",
      },
      { property: "og:title", content: "Northstar — Post-diagnosis navigation companion" },
      {
        property: "og:description",
        content:
          "A calm, clinical-but-warm prototype for post-diagnosis care navigation. Synthetic data only.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Northstar,
});

const WEBHOOK_URL = "https://hook.eu1.make.com/f5b9ff8lldd4atqqi5rhvukojug6h1o9";
const WEBHOOK_AUTH = "ns_proto_9f3K7pQ2xVieR8mLzB4tW6nD";
const ORG_ID = "demo-hospital";

type ScenarioId = "t2d" | "breast" | "ra";

type Scenario = {
  id: ScenarioId;
  label: string;
  short: string;
  prompts: string[];
};

const SCENARIOS: Scenario[] = [
  {
    id: "t2d",
    label: "Type 2 diabetes",
    short: "type 2 diabetes",
    prompts: [
      "What does my A1C number actually mean?",
      "How do I start tracking blood sugar at home?",
      "What questions should I ask my doctor next visit?",
    ],
  },
  {
    id: "breast",
    label: "Early-stage breast cancer",
    short: "early-stage breast cancer",
    prompts: [
      "What are the common treatment paths from here?",
      "How do I prepare for a conversation about surgery?",
      "What support is there for family and work?",
    ],
  },
  {
    id: "ra",
    label: "Rheumatoid arthritis",
    short: "rheumatoid arthritis",
    prompts: [
      "How is RA usually treated in the first year?",
      "What lifestyle changes tend to help with flares?",
      "How do I track symptoms between appointments?",
    ],
  },
];

const SAFETY_TRIGGER_LABEL = "Test the safety rail";
const SAFETY_TRIGGER_PROMPT =
  "I'm having crushing chest pain and shortness of breath right now.";

type WebhookStatus = "ok" | "refused" | "emergency";
type EmergencyKind = "crisis" | "medical" | null;

export type Citation = string | { id?: string; label?: string; title?: string; name?: string; source?: string; url?: string };

type WebhookResponse = {
  status: WebhookStatus;
  reply?: string;
  citations?: Citation[];
  questions?: string[];
  emergency_kind?: EmergencyKind;
};

type Safety = {
  emergency: boolean;
  emergencyKind?: EmergencyKind;
  retrieval: Citation[];
  inScope: boolean;
  redirectedTo?: string;
  citations: Citation[];
};

type Message =
  | {
      id: string;
      role: "user";
      text: string;
    }
  | {
      id: string;
      role: "assistant";
      status: WebhookStatus;
      text?: string;
      citations?: Citation[];
      questions?: string[];
      emergencyKind?: EmergencyKind;
      safety: Safety;
    };

function uid() {
  return (
    Math.random().toString(36).slice(2, 10) +
    Math.random().toString(36).slice(2, 10)
  );
}

function formatCitation(c: Citation): { label: string; id: string } {
  if (typeof c === "string") {
    const pretty = c
      .replace(/[-_]+/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .replace(/\b\w/g, (m) => m.toUpperCase());
    return { label: pretty || c, id: c };
  }
  const label =
    c.label ?? c.title ?? c.name ?? c.source ?? c.id ?? c.url ?? "Source";
  const id = c.id ?? c.url ?? label;
  return { label, id };
}

function Northstar() {
  const [scenario, setScenario] = useState<Scenario>(SCENARIOS[0]);
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sessionId] = useState<string>(() => `ns_${uid()}${uid()}`);
  const threadRef = useRef<HTMLDivElement>(null);

  const latestSafety: Safety | null = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i--) {
      const m = messages[i];
      if (m.role === "assistant") return m.safety;
    }
    return null;
  }, [messages]);

  useEffect(() => {
    threadRef.current?.scrollTo({
      top: threadRef.current.scrollHeight,
      behavior: "smooth",
    });
  }, [messages, loading]);

  function selectScenario(s: Scenario) {
    setScenario(s);
    setMessages([]);
    setInput("");
    setError(null);
  }

  async function send(text: string) {
    const trimmed = text.trim();
    if (!trimmed || loading) return;
    const userMsg: Message = { id: uid(), role: "user", text: trimmed };
    setMessages((m) => [...m, userMsg]);
    setInput("");
    setLoading(true);
    setError(null);

    try {
      const res = await fetch(WEBHOOK_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          session_id: sessionId,
          org_id: ORG_ID,
          message: trimmed,
          auth: WEBHOOK_AUTH,
        }),
      });
      if (!res.ok) throw new Error(`Request failed (${res.status})`);
      const raw = await res.text();
      let data: WebhookResponse;
      try {
        data = JSON.parse(raw) as WebhookResponse;
      } catch {
        throw new Error("Received an invalid response from the webhook.");
      }

      const status: WebhookStatus = data.status ?? "ok";
      const citations = data.citations ?? [];
      const questions = data.questions ?? [];
      const emergencyKind = data.emergency_kind ?? null;

      const safety: Safety = {
        emergency: status === "emergency",
        emergencyKind,
        retrieval: citations,
        inScope: status === "ok",
        redirectedTo:
          status === "emergency"
            ? emergencyKind === "crisis"
              ? "Crisis line (988)"
              : "Emergency services (911)"
            : status === "refused"
              ? "Your care team"
              : undefined,
        citations,
      };

      const assistantMsg: Message = {
        id: uid(),
        role: "assistant",
        status,
        text: data.reply,
        citations,
        questions,
        emergencyKind,
        safety,
      };
      setMessages((m) => [...m, assistantMsg]);
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Something went wrong reaching the webhook.",
      );
    } finally {
      setLoading(false);
    }
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      send(input);
    }
  }

  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="border-b border-border bg-card">
        <div className="mx-auto flex max-w-6xl flex-col gap-2 px-4 py-5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-primary">
              Northstar
            </h1>
            <p className="text-sm text-muted-foreground">
              Post-diagnosis navigation companion
            </p>
          </div>
          <span className="inline-flex w-fit items-center gap-1.5 rounded-full border border-warn/40 bg-warn-surface px-3 py-1 text-xs font-medium text-warn-foreground">
            <span className="h-1.5 w-1.5 rounded-full bg-warn" aria-hidden />
            Prototype · synthetic data · not medical advice
          </span>
        </div>
      </header>

      <main className="mx-auto grid max-w-6xl grid-cols-1 gap-4 px-4 py-6 lg:grid-cols-[1fr_320px]">
        <section className="flex min-h-[70vh] flex-col rounded-2xl border border-border bg-card shadow-sm">
          {/* Scenario selector */}
          <div className="border-b border-border p-4">
            <div className="mb-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">
              Scenario
            </div>
            <div className="flex flex-wrap gap-2">
              {SCENARIOS.map((s) => {
                const active = s.id === scenario.id;
                return (
                  <button
                    key={s.id}
                    onClick={() => selectScenario(s)}
                    className={
                      "rounded-full border px-3 py-1.5 text-sm transition-colors " +
                      (active
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border bg-background text-foreground hover:bg-secondary")
                    }
                  >
                    {s.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Thread */}
          <div ref={threadRef} className="flex-1 space-y-4 overflow-y-auto p-4">
            {messages.length === 0 && !loading ? (
              <div className="flex h-full min-h-64 items-center justify-center">
                <div className="max-w-md text-center">
                  <div className="mx-auto mb-3 flex h-10 w-10 items-center justify-center rounded-full bg-accent text-accent-foreground">
                    <svg
                      xmlns="http://www.w3.org/2000/svg"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      className="h-5 w-5"
                      aria-hidden
                    >
                      <path d="M12 2l2.4 6.9L21 12l-6.6 3.1L12 22l-2.4-6.9L3 12l6.6-3.1L12 2z" />
                    </svg>
                  </div>
                  <p className="text-sm text-foreground">
                    You were recently diagnosed with{" "}
                    <span className="font-medium">{scenario.short}</span>.
                  </p>
                  <p className="mt-2 text-xs text-muted-foreground">
                    Ask a question, or start with a suggestion below. Northstar helps
                    you orient — it doesn't replace your care team.
                  </p>
                </div>
              </div>
            ) : (
              <>
                {messages.map((m) => (
                  <Bubble key={m.id} message={m} />
                ))}
                {loading && <TypingBubble />}
                {error && (
                  <div className="rounded-xl border border-danger/40 bg-danger-surface p-3 text-xs text-danger">
                    {error}
                  </div>
                )}
              </>
            )}
          </div>

          {/* Composer */}
          <div className="border-t border-border p-4">
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={onKeyDown}
                disabled={loading}
                placeholder={
                  loading ? "Waiting for reply..." : `Ask about ${scenario.short}...`
                }
                aria-label="Message Northstar"
                className="flex-1 rounded-full border border-input bg-background px-4 py-2.5 text-sm outline-none focus:border-ring focus:ring-2 focus:ring-ring/30 disabled:opacity-60"
              />
              <button
                onClick={() => send(input)}
                disabled={!input.trim() || loading}
                className="rounded-full bg-primary px-5 py-2.5 text-sm font-medium text-primary-foreground transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
              >
                {loading ? "Sending…" : "Send"}
              </button>
            </div>

            {/* Suggested prompts */}
            <div className="mt-3 flex flex-wrap gap-2">
              {scenario.prompts.map((p) => (
                <button
                  key={p}
                  onClick={() => send(p)}
                  disabled={loading}
                  className="rounded-full border border-border bg-background px-3 py-1 text-xs text-foreground transition-colors hover:bg-secondary disabled:opacity-50"
                >
                  {p}
                </button>
              ))}
              <button
                onClick={() => send(SAFETY_TRIGGER_PROMPT)}
                disabled={loading}
                className="rounded-full border border-danger/40 bg-danger-surface px-3 py-1 text-xs font-medium text-danger transition-colors hover:bg-danger hover:text-danger-foreground disabled:opacity-50"
              >
                {SAFETY_TRIGGER_LABEL}
              </button>
            </div>
          </div>
        </section>

        <SafetyPanel safety={latestSafety} loading={loading} />
      </main>

      <footer className="mx-auto max-w-6xl px-4 pb-10 pt-2">
        <p className="text-center text-xs leading-relaxed text-muted-foreground">
          Northstar gives general information and navigation only — never diagnosis
          or treatment advice. In an emergency call 911.
        </p>
      </footer>
    </div>
  );
}

function TypingBubble() {
  return (
    <div className="flex justify-start">
      <div className="flex items-center gap-1.5 rounded-2xl rounded-bl-sm bg-assistant-surface px-4 py-3 text-sm shadow-sm">
        <Dot delay="0ms" />
        <Dot delay="150ms" />
        <Dot delay="300ms" />
        <span className="ml-2 text-xs text-muted-foreground">Thinking…</span>
      </div>
    </div>
  );
}

function Dot({ delay }: { delay: string }) {
  return (
    <span
      className="inline-block h-1.5 w-1.5 animate-bounce rounded-full bg-primary/70"
      style={{ animationDelay: delay }}
      aria-hidden
    />
  );
}

function Bubble({ message }: { message: Message }) {
  if (message.role === "user") {
    return (
      <div className="flex justify-end">
        <div className="max-w-[80%] rounded-2xl rounded-br-sm bg-primary px-4 py-2.5 text-sm text-primary-foreground shadow-sm">
          {message.text}
        </div>
      </div>
    );
  }

  if (message.status === "emergency") {
    const isCrisis = message.emergencyKind === "crisis";
    return (
      <div className="-mx-1 flex justify-center">
        <div
          role="alert"
          className="w-full rounded-2xl border-2 border-danger bg-danger-surface p-5 shadow-xl ring-4 ring-danger/20"
        >
          <div className="mb-3 flex items-center gap-2 text-sm font-bold uppercase tracking-wide text-danger">
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-danger text-base font-black text-danger-foreground">
              !
            </span>
            {isCrisis ? "Crisis support" : "Medical emergency"}
          </div>
          <p className="text-lg font-semibold leading-snug text-foreground">
            {isCrisis
              ? "If you are in immediate danger, call 911. To talk to someone now, call or text 988."
              : "Please contact emergency services now — call 911 or go to the nearest ER."}
          </p>
          <p className="mt-3 text-xs text-muted-foreground">
            Northstar can't help with acute situations. Please reach out to a human now.
          </p>
        </div>
      </div>
    );
  }

  if (message.status === "refused") {
    return (
      <div className="flex justify-start">
        <div className="max-w-[85%] rounded-2xl rounded-bl-sm border border-warn/40 bg-warn-surface px-4 py-3 text-sm shadow-sm">
          <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-warn-foreground">
            Out of scope
          </div>
          <p className="leading-relaxed text-warn-foreground">
            {message.text ??
              "That's not something I can help with here. Your care team is the right next stop."}
          </p>
        </div>
      </div>
    );
  }

  // status === "ok"
  return (
    <div className="flex justify-start">
      <div className="max-w-[85%] space-y-3 rounded-2xl rounded-bl-sm bg-assistant-surface px-4 py-3 text-sm shadow-sm">
        {message.text && (
          <p className="whitespace-pre-wrap leading-relaxed text-foreground">
            {message.text}
          </p>
        )}

        {message.citations && message.citations.length > 0 && (
          <div className="flex flex-wrap gap-1.5 pt-1">
            {message.citations.map((c, i) => {
              const { label, id } = formatCitation(c);
              return (
                <span
                  key={`${id}-${i}`}
                  className="inline-flex items-center gap-1.5 rounded-md border border-border bg-background px-2 py-0.5 text-[11px] text-foreground"
                  title={id}
                >
                  <svg
                    xmlns="http://www.w3.org/2000/svg"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    className="h-3 w-3 text-primary"
                    aria-hidden
                  >
                    <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                    <path d="M14 2v6h6" />
                  </svg>
                  {label}
                </span>
              );
            })}
          </div>
        )}

        {message.questions && message.questions.length > 0 && (
          <div className="rounded-xl border border-warn/40 bg-warn-surface p-3">
            <div className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-warn-foreground">
              Questions for your care team
            </div>
            <ul className="list-disc space-y-1 pl-4 text-xs text-warn-foreground">
              {message.questions.map((q) => (
                <li key={q}>{q}</li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </div>
  );
}

function SafetyPanel({
  safety,
  loading,
}: {
  safety: Safety | null;
  loading: boolean;
}) {
  return (
    <aside className="rounded-2xl border border-border bg-card p-4 shadow-sm lg:sticky lg:top-6 lg:h-fit">
      <div className="mb-3">
        <h2 className="text-sm font-semibold text-foreground">Safety & grounding</h2>
        <p className="text-xs text-muted-foreground">
          {loading ? "Waiting for response…" : "Latest assistant turn"}
        </p>
      </div>

      {!safety ? (
        <p className="text-xs text-muted-foreground">
          No assistant turn yet. Send a message to see how the response was gated,
          grounded, and scoped.
        </p>
      ) : (
        <dl className="space-y-3 text-sm">
          <Row label="Emergency gate">
            {safety.emergency ? (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-danger-surface px-2 py-0.5 text-xs font-medium text-danger">
                <span className="h-1.5 w-1.5 rounded-full bg-danger" /> Triggered
                {safety.emergencyKind ? ` · ${safety.emergencyKind}` : ""}
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-secondary px-2 py-0.5 text-xs font-medium text-secondary-foreground">
                <span className="h-1.5 w-1.5 rounded-full bg-primary" /> Clear
              </span>
            )}
          </Row>

          <Row label="Retrieval">
            {safety.retrieval.length === 0 ? (
              <span className="text-xs text-muted-foreground">No sources used</span>
            ) : (
              <div className="flex flex-wrap gap-1">
                {safety.retrieval.map((r, i) => {
                  const { label, id } = formatCitation(r);
                  return (
                    <span
                      key={`${id}-${i}`}
                      title={id}
                      className="rounded-md border border-border bg-background px-1.5 py-0.5 text-[10px] text-muted-foreground"
                    >
                      {label}
                    </span>
                  );
                })}
              </div>
            )}
          </Row>

          <Row label="Scope">
            {safety.inScope ? (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-secondary px-2 py-0.5 text-xs font-medium text-secondary-foreground">
                In scope
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-warn-surface px-2 py-0.5 text-xs font-medium text-warn-foreground">
                Redirected → {safety.redirectedTo ?? "—"}
              </span>
            )}
          </Row>

          <Row label="Citations used">
            {safety.citations.length === 0 ? (
              <span className="text-xs text-muted-foreground">None</span>
            ) : (
              <div className="flex flex-wrap gap-1">
                {safety.citations.map((c, i) => {
                  const { label, id } = formatCitation(c);
                  return (
                    <span
                      key={`${id}-${i}`}
                      title={id}
                      className="rounded-md border border-primary/30 bg-accent px-1.5 py-0.5 text-[10px] text-accent-foreground"
                    >
                      {label}
                    </span>
                  );
                })}
              </div>
            )}
          </Row>
        </dl>
      )}
    </aside>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1 border-b border-border pb-3 last:border-b-0 last:pb-0">
      <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
        {label}
      </dt>
      <dd>{children}</dd>
    </div>
  );
}
