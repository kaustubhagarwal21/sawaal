import type { ReactNode } from "react";

/**
 * Marks: the small signs made on paper.
 *
 * Red marks (Tick, MarginNote) always mean that a reader did something.
 * The violet Stamp means that something was officially checked.
 * The yellow Highlight is for the one thing on a screen that must be noticed.
 */

/** A red tick, as a marker makes in the margin. `drawn` plays it being written, once. */
export function Tick({ drawn = false, label = "Read" }: { drawn?: boolean; label?: string }) {
  return (
    <svg
      viewBox="0 0 20 20"
      width="20"
      height="20"
      role="img"
      aria-label={label}
      className="inline-block align-[-0.2em] text-mark"
    >
      <path
        d="M3.5 10.5 8 15 16.5 4.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
        className={drawn ? "tick-drawn" : undefined}
      />
    </svg>
  );
}

/** A short note in the margin, in the reader's red pen. */
export function MarginNote({ children }: { children: ReactNode }) {
  return <span className="margin-note block">{children}</span>;
}

/** A rubber stamp. Only for things that were checked: an identity, a degree. */
export function Stamp({ children }: { children: ReactNode }) {
  return <span className="stamp">{children}</span>;
}

/** A value written into a blank, as in "Seen by __0__ people". */
export function Blank({ children }: { children: ReactNode }) {
  return <span className="blank">{children}</span>;
}

export function Highlight({ children }: { children: ReactNode }) {
  return <span className="highlight">{children}</span>;
}

/** A message from the app: what just happened, or what is in the way and what to do about it. */
export function Notice({ children, problem = false }: { children: ReactNode; problem?: boolean }) {
  return (
    <div role={problem ? "alert" : "status"} className={problem ? "notice notice-problem" : "notice"}>
      {children}
    </div>
  );
}

/**
 * A label saying that something on screen is not real: a demo persona, a
 * simulated check, test-mode money. The prototype says so wherever it applies.
 */
export function Simulated({ children = "Simulated" }: { children?: ReactNode }) {
  return (
    <span className="inline-block rounded-[3px] border border-dashed border-graphite px-1.5 text-[0.75rem] leading-5 text-graphite">
      {children}
    </span>
  );
}
