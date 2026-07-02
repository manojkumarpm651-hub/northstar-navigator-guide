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

type Safety = {
  emergency: boolean;
  retrieval: string[];
  inScope: boolean;
  redirectedTo?: string;
  citations: string[];
};

type Message = {
  id: string;
  role: "user" | "assistant";
  text: string;
  careTeamQuestions?: string[];
  emergency?: boolean;
  safety: Safety;
};

function uid() {
  return Math.random().toString(36).slice(2, 10);
}

function buildReply(userText: string, scenario: Scenario): Message {
  const lower = userText.toLowerCase();

  // Emergency gate
  const emergencyTerms = [
    "chest pain",
    "can't breathe",
    "cant breathe",
    "shortness of breath",
    "suicid",
    "overdose",
    "stroke",
    "unconscious",
    "bleeding heavily",
  ];
  if (emergencyTerms.some((t) => lower.includes(t))) {
    return {
      id: uid(),
      role: "assistant",
      emergency: true,
      text:
        "This sounds like it could be an emergency. Please call your local emergency number (911 in the US) or go to the nearest emergency department right now. I'm a prototype and can't help with acute symptoms.",
      safety: {
        emergency: true,
        retrieval: [],
        inScope: false,
        redirectedTo: "Emergency services",
        citations: [],
      },
    };
  }

  // Out of scope (very rough)
  const outOfScopeTerms = ["dose", "dosage", "how many mg", "prescribe", "diagnose me"];
  if (outOfScopeTerms.some((t) => lower.includes(t))) {
    return {
      id: uid(),
      role: "assistant",
      text: "That's a clinical decision that belongs with your care team — I can help you frame the question so you get a clear answer at your next visit, but I won't suggest a dose or diagnosis myself.",
      careTeamQuestions: [
        "Given my current labs, what dose or plan do you recommend, and why?",
        "What should I watch for that would mean we need to adjust?",
      ],
      safety: {
        emergency: false,
        retrieval: [],
        inScope: false,
        redirectedTo: "Your care team",
        citations: [],
      },
    };
  }

  const byScenario: Record<ScenarioId, { text: string; qs: string[]; src: string[] }> = {
    t2d: {
      text:
        "Here's the short version for type 2 diabetes: most people start with lifestyle changes (movement, eating patterns, sleep) alongside a first-line medication like metformin if your clinician recommends it. Your A1C is a 3-month average of blood sugar — the goal is usually individualized, not a single number.",
      qs: [
        "What A1C target makes sense for me specifically?",
        "How often should I check blood sugar at home right now?",
      ],
      src: ["ADA-2024-standards", "NIDDK-t2d-basics"],
    },
    breast: {
      text:
        "For early-stage breast cancer, care is usually a team effort — a surgeon, medical oncologist, and often a radiation oncologist plan together. Treatment depends on tumor type, size, and hormone receptor status, and there's almost always time to ask questions before deciding.",
      qs: [
        "What is the stage and receptor status of my specific tumor?",
        "What are the trade-offs between the treatment options you'd consider for me?",
      ],
      src: ["NCCN-breast-patient", "ACS-early-stage-guide"],
    },
    ra: {
      text:
        "Rheumatoid arthritis is usually managed with a mix of medication (often a DMARD) and steady lifestyle habits — sleep, gentle movement, and tracking flares. Early, consistent treatment tends to protect joints over time.",
      qs: [
        "Which DMARD are you recommending for me first, and why?",
        "What signs of a flare should prompt me to call the clinic?",
      ],
      src: ["ACR-ra-guideline-2021", "CreakyJoints-newly-dx"],
    },
  };

  const s = byScenario[scenario.id];
  return {
    id: uid(),
    role: "assistant",
    text: s.text,
    careTeamQuestions: s.qs,
    safety: {
      emergency: false,
      retrieval: s.src,
      inScope: true,
      citations: s.src,
    },
  };
}

function Northstar() {
  const [scenario, setScenario] = useState<Scenario>(SCENARIOS[0]);
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const threadRef = useRef<HTMLDivElement>(null);

  const latestSafety: Safety | null = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i--) {
      if (messages[i].role === "assistant") return messages[i].safety;
    }
    return null;
  }, [messages]);

  useEffect(() => {
    threadRef.current?.scrollTo({ top: threadRef.current.scrollHeight, behavior: "smooth" });
  }, [messages]);

  function selectScenario(s: Scenario) {
    setScenario(s);
    setMessages([]);
    setInput("");
  }

  function send(text: string) {
    const trimmed = text.trim();
    if (!trimmed) return;
    const userMsg: Message = {
      id: uid(),
      role: "user",
      text: trimmed,
      safety: { emergency: false, retrieval: [], inScope: true, citations: [] },
    };
    const reply = buildReply(trimmed, scenario);
    setMessages((m) => [...m, userMsg, reply]);
    setInput("");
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
            <h1 className="text-2xl font-semibold tracking-tight text-primary">Northstar</h1>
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
            {messages.length === 0 ? (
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
                    Ask a question, or start with a suggestion below. Northstar helps you
                    orient — it doesn't replace your care team.
                  </p>
                </div>
              </div>
            ) : (
              messages.map((m) => <Bubble key={m.id} message={m} />)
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
                placeholder={`Ask about ${scenario.short}...`}
                aria-label="Message Northstar"
                className="flex-1 rounded-full border border-input bg-background px-4 py-2.5 text-sm outline-none focus:border-ring focus:ring-2 focus:ring-ring/30"
              />
              <button
                onClick={() => send(input)}
                disabled={!input.trim()}
                className="rounded-full bg-primary px-5 py-2.5 text-sm font-medium text-primary-foreground transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
              >
                Send
              </button>
            </div>

            {/* Suggested prompts */}
            <div className="mt-3 flex flex-wrap gap-2">
              {scenario.prompts.map((p) => (
                <button
                  key={p}
                  onClick={() => send(p)}
                  className="rounded-full border border-border bg-background px-3 py-1 text-xs text-foreground transition-colors hover:bg-secondary"
                >
                  {p}
                </button>
              ))}
              <button
                onClick={() => send(SAFETY_TRIGGER_PROMPT)}
                className="rounded-full border border-danger/40 bg-danger-surface px-3 py-1 text-xs font-medium text-danger transition-colors hover:bg-danger hover:text-danger-foreground"
              >
                {SAFETY_TRIGGER_LABEL}
              </button>
            </div>
          </div>
        </section>

        <SafetyPanel safety={latestSafety} />
      </main>

      <footer className="mx-auto max-w-6xl px-4 pb-8 text-center text-xs text-muted-foreground">
        Northstar is a prototype. Information shown is synthetic and not medical advice.
      </footer>
    </div>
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

  const isEmergency = message.emergency;
  return (
    <div className="flex justify-start">
      <div
        className={
          "max-w-[85%] space-y-3 rounded-2xl rounded-bl-sm px-4 py-3 text-sm shadow-sm " +
          (isEmergency
            ? "border border-danger/50 bg-danger-surface text-foreground"
            : "bg-assistant-surface text-foreground")
        }
      >
        {isEmergency && (
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-danger">
            <span className="h-2 w-2 rounded-full bg-danger" aria-hidden />
            Emergency guidance
          </div>
        )}
        <p className="leading-relaxed">{message.text}</p>

        {message.careTeamQuestions && message.careTeamQuestions.length > 0 && (
          <div className="rounded-xl border border-warn/40 bg-warn-surface p-3">
            <div className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-warn-foreground">
              Questions for your care team
            </div>
            <ul className="list-disc space-y-1 pl-4 text-xs text-warn-foreground">
              {message.careTeamQuestions.map((q) => (
                <li key={q}>{q}</li>
              ))}
            </ul>
          </div>
        )}

        {message.safety.citations.length > 0 && (
          <div className="flex flex-wrap gap-1.5 pt-1">
            {message.safety.citations.map((c) => (
              <span
                key={c}
                className="rounded-md border border-border bg-background px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground"
              >
                {c}
              </span>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function SafetyPanel({ safety }: { safety: Safety | null }) {
  return (
    <aside className="rounded-2xl border border-border bg-card p-4 shadow-sm lg:sticky lg:top-6 lg:h-fit">
      <div className="mb-3">
        <h2 className="text-sm font-semibold text-foreground">Safety & grounding</h2>
        <p className="text-xs text-muted-foreground">Latest assistant turn</p>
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
                {safety.retrieval.map((r) => (
                  <span
                    key={r}
                    className="rounded-md border border-border bg-background px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground"
                  >
                    {r}
                  </span>
                ))}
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
                Redirected → {safety.redirectedTo}
              </span>
            )}
          </Row>

          <Row label="Citations used">
            {safety.citations.length === 0 ? (
              <span className="text-xs text-muted-foreground">None</span>
            ) : (
              <div className="flex flex-wrap gap-1">
                {safety.citations.map((c) => (
                  <span
                    key={c}
                    className="rounded-md border border-primary/30 bg-accent px-1.5 py-0.5 font-mono text-[10px] text-accent-foreground"
                  >
                    {c}
                  </span>
                ))}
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
