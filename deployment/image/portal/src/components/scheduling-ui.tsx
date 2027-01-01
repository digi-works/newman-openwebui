import type { LucideIcon } from "lucide-react";
import type { Source } from "@/lib/term-data";
import { cn } from "@/lib/utils";

/* Shared look for the scheduling pages (Dashboard, Term data): page header, cards with an icon, and status tones. */

export const TONE = {
  green: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300",
  red: "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300",
  blue: "bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-300",
  grey: "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300",
  amber: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300",
};

export const SHADOW = "shadow-[0_1px_2px_rgba(0,0,0,0.03),0_4px_16px_-8px_rgba(0,0,0,0.06)]";

/** A Scheduler page's title, with the term button and other actions on the right. No breadcrumb (NU-84): the term button says which term. */
export function PageHeader({ title, sub, actions }: { title: string; sub?: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <header className="flex flex-wrap items-end gap-4">
      <div className="mr-auto min-w-0">
        <h1 className="text-3xl font-semibold tracking-tight">{title}</h1>
        {sub && <p className="mt-1 text-sm text-muted-foreground">{sub}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}

/** The icon badge used on every scheduling card: a crisp tile with a fine border, soft shadow and a top highlight. */
export function IconBadge({ icon: Icon, className }: { icon: LucideIcon; className?: string }) {
  return (
    <span className={cn(
      "relative grid size-8 shrink-0 place-items-center rounded-[10px] border border-black/[0.07] bg-gradient-to-b from-white to-slate-50 text-slate-700",
      "shadow-[0_1px_2px_rgba(15,23,42,0.06),inset_0_1px_0_rgba(255,255,255,0.9)]",
      "dark:border-white/10 dark:from-white/[0.08] dark:to-white/[0.02] dark:text-slate-200 dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]",
      className,
    )}>
      <Icon className="size-4" strokeWidth={1.75} />
    </span>
  );
}

export function Panel({ icon: Icon, title, sub, action, className, children }: {
  icon: LucideIcon; title: string; sub?: React.ReactNode; action?: React.ReactNode; className?: string; children: React.ReactNode;
}) {
  return (
    <section className={cn("flex min-w-0 flex-col rounded-2xl border bg-card", SHADOW, className)}>
      <header className="flex items-start gap-3 px-5 pt-4">
        <IconBadge icon={Icon} />
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-semibold leading-tight">{title}</h2>
          {sub && <p className="mt-0.5 truncate text-xs text-muted-foreground">{sub}</p>}
        </div>
        {action}
      </header>
      <div className="flex flex-1 flex-col px-5 pt-3 pb-5">{children}</div>
    </section>
  );
}

/* The four data sources, drawn the same way everywhere: real solid blue, estimated light striped blue, mock soft violet, missing soft coral. */
const STRIPES = "repeating-linear-gradient(135deg, color-mix(in oklab, var(--s1) 38%, transparent) 0 3px, color-mix(in oklab, var(--s1) 18%, transparent) 3px 6px)";
export const SOURCE_STYLE: Record<Source, React.CSSProperties> = {
  real: { background: "var(--s1)" },
  estimated: { background: STRIPES },
  mock: { background: "#b4a5f5" },
  missing: { background: "#f4877f" },
};
export const Swatch = ({ source, className }: { source: Source; className?: string }) => (
  <span className={cn("inline-block h-2 w-3.5 shrink-0 rounded-full", className)} style={SOURCE_STYLE[source]} />
);
