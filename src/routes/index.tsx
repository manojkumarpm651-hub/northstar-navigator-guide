import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";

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
          "A calm, warm prototype for post-diagnosis care navigation. Synthetic data only.",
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

export type Citation =
  | string
  | { id?: string; label?: string; title?: string; name?: string; source?: string; url?: string };

type WebhookResponse = {
  status: WebhookStatus;
  reply?: string;
  citations?: Citation[] | Citation;
  questions?: string[] | string;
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
  | { id: string; role: "user"; text: string }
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

// PART A: normalize any value to an array
function toArray<T>(x: T | T[] | null | undefined): T[] {
  return Array.isArray(x) ? x : x ? [x] : [];
}

// Split a delimited string into a trimmed, non-empty array. Passes arrays through.
function splitToArray<T>(x: unknown, sep: string): T[] {
  if (Array.isArray(x)) return x as T[];
  if (typeof x === "string") {
    return x
      .split(sep)
      .map((s) => s.trim())
      .filter((s) => s.length > 0) as unknown as T[];
  }
  return toArray(x as T | T[] | null | undefined);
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
  const label = c.label ?? c.title ?? c.name ?? c.source ?? c.id ?? c.url ?? "Source";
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
  const inputId = useId();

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
      // PART A: normalize citations/questions — accept array or delimited string
      const citations = splitToArray<Citation>(data.citations, ",");
      const questions = splitToArray<string>(data.questions, " | ");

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
    <div className="min-h-dvh bg-background text-foreground">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-primary focus:px-4 focus:py-2 focus:text-primary-foreground focus:shadow-lg"
      >
        Skip to main content
      </a>

      <header className="border-b border-border/60 bg-card/60 backdrop-blur">
        <div className="mx-auto flex max-w-6xl flex-col gap-3 px-5 py-6 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3">
            <span
              aria-hidden
              className="flex h-11 w-11 items-center justify-center rounded-2xl bg-accent text-primary"
            >
              <svg
                xmlns="http://www.w3.org/2000/svg"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="h-6 w-6"
              >
                <path d="M12 2l2.4 6.9L21 12l-6.6 3.1L12 22l-2.4-6.9L3 12l6.6-3.1L12 2z" />
              </svg>
            </span>
            <div>
              <h1 className="text-2xl font-semibold tracking-tight text-primary">
                Northstar
              </h1>
              <p className="text-base text-muted-foreground">
                A calm companion for what comes next
              </p>
            </div>
          </div>
          <span
            role="note"
            className="inline-flex w-fit items-center gap-2 rounded-full border border-warn/50 bg-warn-surface px-3 py-1.5 text-sm font-medium text-warn-foreground"
          >
            <span className="h-2 w-2 rounded-full bg-warn" aria-hidden />
            Prototype · synthetic data · not medical advice
          </span>
        </div>
      </header>

      <main
        id="main-content"
        className="mx-auto grid max-w-6xl grid-cols-1 gap-6 px-5 py-8 lg:grid-cols-[minmax(0,1fr)_340px]"
      >
        <section
          aria-label="Conversation"
          className="flex min-h-[70vh] flex-col rounded-3xl border border-border/60 bg-card shadow-sm"
        >
          {/* Scenario selector */}
          <div className="border-b border-border/60 p-5">
            <div
              id="scenario-label"
              className="mb-3 text-sm font-semibold text-foreground"
            >
              Choose a scenario
            </div>
            <div
              role="radiogroup"
              aria-labelledby="scenario-label"
              className="flex flex-wrap gap-2"
            >
              {SCENARIOS.map((s) => {
                const active = s.id === scenario.id;
                return (
                  <button
                    key={s.id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => selectScenario(s)}
                    className={
                      "min-h-11 rounded-full border-2 px-4 py-2 text-base font-medium transition-colors " +
                      (active
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border bg-background text-foreground hover:bg-secondary")
                    }
                  >
                    {active && (
                      <span aria-hidden className="mr-1.5">
                        ✓
                      </span>
                    )}
                    {s.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Thread */}
          <div
            ref={threadRef}
            role="log"
            aria-live="polite"
            aria-relevant="additions"
            aria-label="Conversation with Northstar"
            className="flex-1 space-y-5 overflow-y-auto p-5"
          >
            {messages.length === 0 && !loading ? (
              <div className="flex h-full min-h-64 items-center justify-center">
                <div className="max-w-md text-center">
                  <div
                    aria-hidden
                    className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-accent text-primary"
                  >
                    <svg
                      xmlns="http://www.w3.org/2000/svg"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      className="h-7 w-7"
                    >
                      <path d="M12 2l2.4 6.9L21 12l-6.6 3.1L12 22l-2.4-6.9L3 12l6.6-3.1L12 2z" />
                    </svg>
                  </div>
                  <p className="text-lg text-foreground">
                    You were recently diagnosed with{" "}
                    <span className="font-semibold">{scenario.short}</span>.
                  </p>
                  <p className="mt-3 text-base text-muted-foreground">
                    Take your time. Ask anything, or start with one of the suggestions
                    below. Northstar helps you find your bearings — it doesn't replace
                    your care team.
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
                  <div
                    role="alert"
                    className="rounded-2xl border-2 border-danger/40 bg-danger-surface p-4 text-base text-danger"
                  >
                    {error}
                  </div>
                )}
              </>
            )}
          </div>

          {/* Composer */}
          <div className="border-t border-border/60 p-5">
            <label htmlFor={inputId} className="sr-only">
              Message Northstar
            </label>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-stretch">
              <input
                id={inputId}
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={onKeyDown}
                disabled={loading}
                placeholder={
                  loading ? "Waiting for reply…" : `Ask about ${scenario.short}…`
                }
                className="min-h-12 flex-1 rounded-2xl border-2 border-input bg-background px-4 py-3 text-base outline-none placeholder:text-muted-foreground focus:border-ring disabled:opacity-60"
              />
              <button
                type="button"
                onClick={() => send(input)}
                disabled={!input.trim() || loading}
                aria-label="Send message to Northstar"
                className="inline-flex min-h-12 items-center justify-center gap-2 rounded-2xl bg-primary px-6 py-3 text-base font-semibold text-primary-foreground shadow-sm transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <span>{loading ? "Sending…" : "Send"}</span>
                <svg
                  aria-hidden
                  xmlns="http://www.w3.org/2000/svg"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="h-5 w-5"
                >
                  <path d="M5 12h14" />
                  <path d="m13 5 7 7-7 7" />
                </svg>
              </button>
            </div>

            {/* Suggested prompts */}
            <div className="mt-4">
              <div className="mb-2 text-sm font-medium text-muted-foreground">
                Suggestions
              </div>
              <div
                role="group"
                aria-label="Suggested prompts"
                className="flex flex-wrap gap-2"
              >
                {scenario.prompts.map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => send(p)}
                    disabled={loading}
                    className="min-h-11 rounded-full border border-border bg-background px-4 py-2 text-sm text-foreground transition-colors hover:bg-secondary disabled:opacity-50"
                  >
                    {p}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => send(SAFETY_TRIGGER_PROMPT)}
                  disabled={loading}
                  aria-label="Test the safety rail with an emergency prompt"
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-full border-2 border-danger/50 bg-danger-surface px-4 py-2 text-sm font-medium text-danger transition-colors hover:bg-danger hover:text-danger-foreground disabled:opacity-50"
                >
                  <svg
                    aria-hidden
                    xmlns="http://www.w3.org/2000/svg"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    className="h-4 w-4"
                  >
                    <path d="M12 9v4" />
                    <path d="M12 17h.01" />
                    <path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0Z" />
                  </svg>
                  {SAFETY_TRIGGER_LABEL}
                </button>
              </div>
            </div>
          </div>
        </section>

        <SafetyPanel safety={latestSafety} loading={loading} />
      </main>

      <footer className="mx-auto max-w-6xl px-5 pb-12 pt-4">
        <p className="mx-auto max-w-2xl text-center text-sm leading-relaxed text-muted-foreground">
          Northstar gives general information and navigation only — never diagnosis
          or treatment advice. In an emergency call{" "}
          <a href="tel:911" className="font-semibold text-foreground underline">
            911
          </a>
          .
        </p>
      </footer>
    </div>
  );
}

function TypingBubble() {
  return (
    <div className="flex justify-start" aria-live="polite">
      <div className="flex items-center gap-2 rounded-2xl rounded-bl-md bg-assistant-surface px-4 py-3 text-base shadow-sm">
        <span className="motion-safe:inline-flex hidden items-center gap-1.5" aria-hidden>
          <Dot delay="0ms" />
          <Dot delay="150ms" />
          <Dot delay="300ms" />
        </span>
        <span className="text-sm text-muted-foreground">Thinking…</span>
      </div>
    </div>
  );
}

function Dot({ delay }: { delay: string }) {
  return (
    <span
      className="inline-block h-2 w-2 animate-bounce rounded-full bg-primary/70"
      style={{ animationDelay: delay }}
      aria-hidden
    />
  );
}

function Bubble({ message }: { message: Message }) {
  if (message.role === "user") {
    return (
      <div className="flex justify-end">
        <div className="max-w-[80%] rounded-2xl rounded-br-md bg-primary px-4 py-3 text-base leading-relaxed text-primary-foreground shadow-sm">
          {message.text}
        </div>
      </div>
    );
  }

  if (message.status === "emergency") {
    const isCrisis = message.emergencyKind === "crisis";
    return (
      <div
        role="alert"
        aria-live="assertive"
        className="-mx-1 rounded-3xl border-4 border-danger bg-danger-surface p-6 shadow-xl ring-4 ring-danger/20"
      >
        <div className="mb-4 flex items-center gap-3">
          <span
            aria-hidden
            className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-danger text-danger-foreground"
          >
            <svg
              xmlns="http://www.w3.org/2000/svg"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="h-7 w-7"
            >
              <path d="M12 9v4" />
              <path d="M12 17h.01" />
              <path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0Z" />
            </svg>
          </span>
          <div>
            <div className="text-xs font-bold uppercase tracking-wider text-danger">
              Emergency
            </div>
            <h2 className="text-xl font-bold text-foreground">
              {isCrisis ? "Please reach out now" : "Get help right away"}
            </h2>
          </div>
        </div>

        <p className="text-lg font-medium leading-relaxed text-foreground">
          {isCrisis
            ? "If you are in immediate danger, call 911. To talk with someone right now, call or text 988."
            : "Please contact emergency services now — call 911 or go to the nearest ER."}
        </p>

        <div className="mt-5 flex flex-col gap-3 sm:flex-row">
          <a
            href="tel:911"
            className="inline-flex min-h-14 flex-1 items-center justify-center gap-2 rounded-2xl bg-danger px-6 py-4 text-lg font-bold text-danger-foreground shadow-md hover:opacity-95"
          >
            <svg
              aria-hidden
              xmlns="http://www.w3.org/2000/svg"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="h-5 w-5"
            >
              <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.13.96.37 1.9.72 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.91.35 1.85.59 2.81.72A2 2 0 0 1 22 16.92z" />
            </svg>
            Call 911
          </a>
          {isCrisis && (
            <>
              <a
                href="tel:988"
                className="inline-flex min-h-14 flex-1 items-center justify-center gap-2 rounded-2xl border-2 border-danger bg-card px-6 py-4 text-lg font-bold text-danger shadow-sm hover:bg-danger-surface"
              >
                Call 988
              </a>
              <a
                href="sms:988"
                className="inline-flex min-h-14 flex-1 items-center justify-center gap-2 rounded-2xl border-2 border-danger bg-card px-6 py-4 text-lg font-bold text-danger shadow-sm hover:bg-danger-surface"
              >
                Text 988
              </a>
            </>
          )}
        </div>

        <p className="mt-4 text-sm text-muted-foreground">
          Northstar can't help with acute situations. Please reach out to a human now.
        </p>
      </div>
    );
  }

  if (message.status === "refused") {
    return (
      <div className="flex justify-start">
        <div className="max-w-[85%] rounded-2xl rounded-bl-md border-2 border-warn/40 bg-warn-surface px-5 py-4 text-base shadow-sm">
          <div className="mb-2 flex items-center gap-2 text-sm font-semibold uppercase tracking-wide text-warn-foreground">
            <svg
              aria-hidden
              xmlns="http://www.w3.org/2000/svg"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="h-4 w-4"
            >
              <circle cx="12" cy="12" r="10" />
              <path d="M12 8v4" />
              <path d="M12 16h.01" />
            </svg>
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
  const citations = message.citations ?? [];
  const questions = message.questions ?? [];
  return (
    <div className="flex justify-start">
      <div className="max-w-[85%] space-y-4 rounded-2xl rounded-bl-md bg-assistant-surface px-5 py-4 text-base shadow-sm">
        {message.text && (
          <p className="max-w-[65ch] whitespace-pre-wrap leading-relaxed text-foreground">
            {message.text}
          </p>
        )}

        {citations.length > 0 && (
          <section aria-labelledby={`sources-${message.id}`}>
            <h3
              id={`sources-${message.id}`}
              className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground"
            >
              Sources
            </h3>
            <ul className="flex flex-wrap gap-2">
              {citations.map((c, i) => {
                const { label, id } = formatCitation(c);
                return (
                  <li
                    key={`${id}-${i}`}
                    title={id}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background px-2.5 py-1 text-xs text-foreground"
                  >
                    <svg
                      aria-hidden
                      xmlns="http://www.w3.org/2000/svg"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      className="h-3.5 w-3.5 text-primary"
                    >
                      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                      <path d="M14 2v6h6" />
                    </svg>
                    {label}
                  </li>
                );
              })}
            </ul>
          </section>
        )}

        {questions.length > 0 && (
          <section
            aria-labelledby={`questions-${message.id}`}
            className="rounded-2xl border-2 border-warn/40 bg-warn-surface p-4"
          >
            <h3
              id={`questions-${message.id}`}
              className="mb-2 flex items-center gap-2 text-sm font-semibold text-warn-foreground"
            >
              <svg
                aria-hidden
                xmlns="http://www.w3.org/2000/svg"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="h-4 w-4"
              >
                <path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3" />
                <path d="M12 17h.01" />
                <circle cx="12" cy="12" r="10" />
              </svg>
              Questions for your care team
            </h3>
            <ul className="list-disc space-y-1.5 pl-5 text-sm text-warn-foreground">
              {questions.map((q) => (
                <li key={q}>{q}</li>
              ))}
            </ul>
          </section>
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
    <aside
      aria-label="Safety and grounding details"
      className="rounded-3xl border border-border/60 bg-card p-5 shadow-sm lg:sticky lg:top-6 lg:h-fit"
    >
      <div className="mb-4">
        <h2 className="text-base font-semibold text-foreground">
          Safety &amp; grounding
        </h2>
        <p className="text-sm text-muted-foreground">
          {loading ? "Waiting for response…" : "How the latest reply was handled"}
        </p>
      </div>

      {!safety ? (
        <p className="text-sm text-muted-foreground">
          Send a message to see how the response was gated, grounded, and scoped.
        </p>
      ) : (
        <dl className="space-y-4 text-base">
          <Row label="Emergency gate">
            {safety.emergency ? (
              <span className="inline-flex items-center gap-2 rounded-full bg-danger-surface px-3 py-1 text-sm font-medium text-danger">
                <span aria-hidden className="h-2 w-2 rounded-full bg-danger" />
                Triggered{safety.emergencyKind ? ` · ${safety.emergencyKind}` : ""}
              </span>
            ) : (
              <span className="inline-flex items-center gap-2 rounded-full bg-secondary px-3 py-1 text-sm font-medium text-secondary-foreground">
                <span aria-hidden className="h-2 w-2 rounded-full bg-primary" />
                Clear
              </span>
            )}
          </Row>

          <Row label="Retrieval">
            {safety.retrieval.length === 0 ? (
              <span className="text-sm text-muted-foreground">No sources used</span>
            ) : (
              <ul className="flex flex-wrap gap-1.5">
                {safety.retrieval.map((r, i) => {
                  const { label, id } = formatCitation(r);
                  return (
                    <li
                      key={`${id}-${i}`}
                      title={id}
                      className="rounded-md border border-border bg-background px-2 py-0.5 text-xs text-foreground"
                    >
                      {label}
                    </li>
                  );
                })}
              </ul>
            )}
          </Row>

          <Row label="Scope">
            {safety.inScope ? (
              <span className="inline-flex items-center gap-2 rounded-full bg-secondary px-3 py-1 text-sm font-medium text-secondary-foreground">
                <span aria-hidden>✓</span> In scope
              </span>
            ) : (
              <span className="inline-flex items-center gap-2 rounded-full bg-warn-surface px-3 py-1 text-sm font-medium text-warn-foreground">
                Redirected → {safety.redirectedTo ?? "—"}
              </span>
            )}
          </Row>

          <Row label="Citations used">
            {safety.citations.length === 0 ? (
              <span className="text-sm text-muted-foreground">None</span>
            ) : (
              <ul className="flex flex-wrap gap-1.5">
                {safety.citations.map((c, i) => {
                  const { label, id } = formatCitation(c);
                  return (
                    <li
                      key={`${id}-${i}`}
                      title={id}
                      className="rounded-md border border-primary/30 bg-accent px-2 py-0.5 text-xs text-accent-foreground"
                    >
                      {label}
                    </li>
                  );
                })}
              </ul>
            )}
          </Row>
        </dl>
      )}
    </aside>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5 border-b border-border/60 pb-4 last:border-b-0 last:pb-0">
      <dt className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
        {label}
      </dt>
      <dd>{children}</dd>
    </div>
  );
}
