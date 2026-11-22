import { cn, initials } from "@/lib/utils";

export function Card({ className, children }: { className?: string; children: React.ReactNode }) {
  return (
    <div
      className={cn(
        "rounded-2xl border border-line dark:border-line-dark bg-surface dark:bg-surface-dark shadow-card",
        className
      )}
    >
      {children}
    </div>
  );
}

type BadgeTone = "neutral" | "accent" | "success" | "warning" | "danger";

const TONE_STYLES: Record<BadgeTone, string> = {
  neutral: "bg-bg dark:bg-white/5 text-ink-muted dark:text-ink-dark-muted",
  accent: "bg-accent-50 dark:bg-accent/15 text-accent-700 dark:text-accent-400",
  success: "bg-success-soft text-success dark:bg-emerald-400/15 dark:text-emerald-300",
  warning: "bg-warning-soft text-warning dark:bg-amber-400/15 dark:text-amber-300",
  danger: "bg-danger-soft text-danger dark:bg-red-400/15 dark:text-red-300",
};

const DOT_STYLES: Record<BadgeTone, string> = {
  neutral: "bg-ink-muted/60 dark:bg-ink-dark-muted/60",
  accent: "bg-accent dark:bg-accent-400",
  success: "bg-success dark:bg-emerald-300",
  warning: "bg-warning dark:bg-amber-300",
  danger: "bg-danger dark:bg-red-300",
};

export function Badge({
  tone = "neutral",
  dot = true,
  className,
  children,
}: {
  tone?: BadgeTone;
  dot?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium",
        TONE_STYLES[tone],
        className
      )}
    >
      {dot && <span className={cn("h-1.5 w-1.5 shrink-0 rounded-full", DOT_STYLES[tone])} />}
      {children}
    </span>
  );
}

export function Avatar({ name, size = 36 }: { name: string; size?: number }) {
  return (
    <div
      className="flex shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-accent-50 to-accent-100 font-mono font-medium text-accent-700 dark:from-accent/25 dark:to-accent/10 dark:text-accent-400"
      style={{ width: size, height: size, fontSize: size * 0.38 }}
      aria-hidden="true"
    >
      {initials(name) || "?"}
    </div>
  );
}
