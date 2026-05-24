"use client";

// Full-viewport title slide. The first frame of the demo: scroll past
// it to reveal the live app. The background grid of pulsing dots is
// pure CSS — meant to read as "swarm of agents thinking."

export function Hero() {
  return (
    <section className="relative min-h-screen flex flex-col overflow-hidden border-b border-zinc-900">
      <SwarmBackdrop />

      <nav className="relative z-10 flex items-center justify-between px-6 md:px-10 py-6">
        <div className="flex items-center gap-2.5">
          <span className="relative inline-flex w-2.5 h-2.5">
            <span className="absolute inset-0 rounded-full bg-white opacity-75 animate-ping" />
            <span className="relative w-2.5 h-2.5 rounded-full bg-white" />
          </span>
          <span className="text-sm font-medium tracking-tight">
            Synthetic Labs
          </span>
        </div>
        <div className="hidden md:flex items-center gap-5 text-[11px] mono text-zinc-500">
          <span>v0.1 · live demo</span>
          <span className="text-zinc-300">scroll ↓</span>
        </div>
      </nav>

      <div className="relative z-10 flex-1 flex flex-col justify-center px-6 md:px-10 max-w-[1400px] mx-auto w-full">
        <div className="space-y-8 md:space-y-10 max-w-5xl">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full border border-zinc-800 bg-black/40 backdrop-blur text-[11px] mono text-zinc-400 w-fit">
            <span
              className="inline-block w-1.5 h-1.5 rounded-full"
              style={{ background: "var(--color-ok)" }}
            />
            rehearse any decision in a synthetic world
          </div>

          <h1 className="text-5xl md:text-7xl lg:text-[88px] leading-[0.95] font-semibold tracking-tight">
            <span className="block text-white">Synthetic Labs.</span>
            <span className="block text-zinc-500">
              A/B test the decisions
            </span>
            <span className="block text-zinc-500">
              you{" "}
              <span className="text-white italic">can&rsquo;t actually ship.</span>
            </span>
          </h1>

          <p className="text-lg md:text-2xl text-zinc-300 max-w-3xl leading-snug">
            We spin up a virtual reality of AI customers — each with a
            backstory, a budget, and a community — let them argue,
            persuade, and flip across rounds, then hand you a single
            committed recommendation in three minutes.
          </p>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 md:gap-5 pt-2">
            <Stat
              k="3 min"
              v="from a sentence to a recommendation"
            />
            <Stat
              k="0 lines"
              v="of per-decision code (the architect designs the world)"
            />
            <Stat
              k="every label"
              v="flows from the recipe (genericity is the proof)"
            />
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-4">
            <a
              href="#run"
              className="inline-flex items-center gap-2 px-5 py-2.5 bg-white text-black rounded-md text-sm font-medium hover:bg-zinc-200"
            >
              Run a live decision
              <span aria-hidden>↓</span>
            </a>
            <span className="text-[11px] mono text-zinc-500">
              or scroll to see a saved run render in real time
            </span>
          </div>
        </div>
      </div>

      <div className="relative z-10 pb-8 px-6 md:px-10 max-w-[1400px] mx-auto w-full flex items-end justify-between text-[10px] mono text-zinc-600">
        <span>
          architect · sampler · comparator · synthesizer · judge
        </span>
        <span className="hidden md:inline">
          a generic engine. one Gemini call to design the world; one to
          render the verdict.
        </span>
      </div>
    </section>
  );
}

function Stat({ k, v }: { k: string; v: string }) {
  return (
    <div className="border-l-2 border-zinc-800 pl-4">
      <div className="text-2xl md:text-3xl font-semibold text-white tracking-tight">
        {k}
      </div>
      <div className="text-[11px] md:text-xs text-zinc-500 mt-1 leading-snug">
        {v}
      </div>
    </div>
  );
}

// 12×6 grid of small dots that randomly pulse — reads as "agents
// thinking in parallel." Pure CSS animation, no JS rAF cost. Each dot
// has a deterministic delay derived from its index so the pattern is
// stable across renders.
function SwarmBackdrop() {
  const cols = 24;
  const rows = 12;
  const cells = Array.from({ length: cols * rows }, (_, i) => i);
  return (
    <>
      <div
        aria-hidden
        className="absolute inset-0 pointer-events-none"
        style={{
          background:
            "radial-gradient(ellipse at 50% 0%, rgba(96,165,250,0.10) 0%, transparent 60%)",
        }}
      />
      <div
        aria-hidden
        className="absolute inset-0 grid pointer-events-none opacity-50"
        style={{
          gridTemplateColumns: `repeat(${cols}, 1fr)`,
          gridTemplateRows: `repeat(${rows}, 1fr)`,
          padding: "8%",
        }}
      >
        {cells.map((i) => {
          const delay = ((i * 137) % 4000) / 1000;
          const dur = 3 + ((i * 53) % 25) / 10;
          return (
            <span
              key={i}
              className="hero-dot"
              style={{
                animationDelay: `${delay}s`,
                animationDuration: `${dur}s`,
              }}
            />
          );
        })}
      </div>
      <div
        aria-hidden
        className="absolute inset-x-0 bottom-0 h-32 pointer-events-none"
        style={{
          background:
            "linear-gradient(180deg, transparent 0%, var(--background) 100%)",
        }}
      />
    </>
  );
}
