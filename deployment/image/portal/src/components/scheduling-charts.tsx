"use client";

import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";

/*
 * Small SVG charts for the scheduling dashboard. No chart library: three shapes, each with a hover read-out.
 * Series colours are the validated categorical slots, in fixed order (light / dark): set on a parent with VIZ below.
 */
export const VIZ = "[--s1:#257de0] [--s2:#f47230] [--s3:#00b894] [--s4:#f2a600] dark:[--s1:#338ced] dark:[--s2:#e76624] dark:[--s3:#00a888] dark:[--s4:#d28e05]";
export const SERIES = ["var(--s1)", "var(--s2)", "var(--s3)", "var(--s4)"];

/** One ratio against its whole, as a ring with the headline inside. */
export function Ring({ value, of, color, children }: { value: number; of: number; color: string; children: React.ReactNode }) {
  const r = 52, c = 2 * Math.PI * r, p = of ? Math.min(1, value / of) : 0;
  return (
    <div className="relative mx-auto size-40">
      <svg viewBox="0 0 120 120" className="size-full -rotate-90">
        <circle cx="60" cy="60" r={r} fill="none" strokeWidth="10" className="stroke-muted" />
        <circle cx="60" cy="60" r={r} fill="none" strokeWidth="10" strokeLinecap="round" stroke={color}
          strokeDasharray={`${c * p} ${c}`} className="transition-[stroke-dasharray] duration-700" />
      </svg>
      <div className="absolute inset-0 grid place-items-center text-center">{children}</div>
    </div>
  );
}

/** A whole split into a few parts. Hovering a slice or its legend row picks it out. */
export function Donut({ parts, total, label }: { parts: { label: string; n: number }[]; total: number; label: string }) {
  const [on, setOn] = useState<number | null>(null);
  const r = 48, c = 2 * Math.PI * r, gap = 2;
  const lens = parts.map((p) => (total ? (p.n / total) * c : 0));
  const arcs = lens.map((len, i) => ({ i, len: Math.max(0, len - gap), offset: -lens.slice(0, i).reduce((a, b) => a + b, 0) }));
  const shown = on === null ? null : parts[on];
  return (
    <div className="flex w-full min-w-0 items-center gap-4">
      <div className="relative size-28 shrink-0 2xl:size-36">
        <svg viewBox="0 0 120 120" className="size-full -rotate-90">
          {arcs.map((a) => (
            <circle key={a.i} cx="60" cy="60" r={r} fill="none" strokeWidth={on === a.i ? 16 : 13} stroke={SERIES[a.i]}
              strokeDasharray={`${a.len} ${c}`} strokeDashoffset={a.offset} onMouseEnter={() => setOn(a.i)} onMouseLeave={() => setOn(null)}
              className={cn("cursor-default transition-all", on !== null && on !== a.i && "opacity-40")} />
          ))}
        </svg>
        <div className="pointer-events-none absolute inset-0 grid place-items-center text-center">
          <div>
            <div className="text-2xl font-semibold tabular-nums">{shown ? shown.n : total}</div>
            <div className="max-w-20 text-[11px] leading-tight text-muted-foreground">{shown ? shown.label : label}</div>
          </div>
        </div>
      </div>
      <ul className="flex min-w-0 flex-1 flex-col gap-1.5 text-sm">
        {parts.map((p, i) => (
          <li key={p.label} onMouseEnter={() => setOn(i)} onMouseLeave={() => setOn(null)}
            className={cn("flex items-center gap-2 rounded-md px-1.5 py-0.5 transition", on === i && "bg-muted")}>
            <span className="size-2.5 shrink-0 rounded-full" style={{ background: SERIES[i] }} />
            <span className="min-w-0 leading-tight">{p.label}</span>
            <span className="ml-auto shrink-0 pl-1 text-xs tabular-nums text-muted-foreground">{total ? Math.round((p.n / total) * 100) : 0}%</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/* ---------- health across timetables: area with grade bands ---------- */

const BANDS = [
  { from: 85, to: 100, label: "Healthy", fill: "fill-emerald-500/[0.07]", text: "fill-emerald-700 dark:fill-emerald-400" },
  { from: 60, to: 85, label: "Needs work", fill: "fill-amber-500/[0.07]", text: "fill-amber-700 dark:fill-amber-400" },
  { from: 0, to: 60, label: "Poor", fill: "fill-red-500/[0.06]", text: "fill-red-700 dark:fill-red-400" },
];
const gradeOf = (n: number) => (n >= 85 ? "Healthy" : n >= 60 ? "Needs work" : "Poor");

/** A smooth path through the points (monotone in x, so it never overshoots between timetables). */
function smooth(pts: [number, number][]) {
  if (pts.length < 2) return pts.length ? `M${pts[0]![0]},${pts[0]![1]}` : "";
  let d = `M${pts[0]![0]},${pts[0]![1]}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const [x0, y0] = pts[i]!, [x1, y1] = pts[i + 1]!, mx = (x0 + x1) / 2;
    d += ` C${mx},${y0} ${mx},${y1} ${x1},${y1}`;
  }
  return d;
}

function useWidth() {
  const [w, setW] = useState(0);
  const [el, setEl] = useState<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(Math.round(e!.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, [el]);
  return [setEl, w] as const;
}

/** Overall health, timetable by timetable: where each one sits against the grade bands. Hover to read; click to pick. */
export function HealthTrend({ points, picked, onPick }: { points: { id: number; label: string; short: string; n: number }[]; picked?: number; onPick?: (id: number) => void }) {
  const [ref, W] = useWidth();
  const [on, setOn] = useState<number | null>(null);
  const H = 190, L = 30, R = 14, T = 14, B = 26;
  const lo = Math.max(0, Math.min(50, Math.floor((Math.min(...points.map((p) => p.n)) - 10) / 10) * 10));
  const x = (i: number) => (points.length < 2 ? (L + W - R) / 2 : L + (i * (W - L - R)) / (points.length - 1));
  const y = (n: number) => T + ((100 - n) / (100 - lo)) * (H - T - B);
  const pts = points.map((p, i) => [x(i), y(p.n)] as [number, number]);
  const line = smooth(pts);
  const area = pts.length > 1 ? `${line} L${x(points.length - 1)},${H - B} L${x(0)},${H - B} Z` : "";
  const ticks = [100, 85, 60, lo].filter((v, i, a) => v >= lo && a.indexOf(v) === i);
  const sel = points.findIndex((p) => p.id === picked);
  const hot = on ?? -1;
  const first = points[0], last = points[points.length - 1];
  const colW = (W - L - R) / Math.max(1, points.length - 1);

  return (
    <div ref={ref} className="relative w-full">
      {W > 0 && (
        <svg width={W} height={H} className="block overflow-visible" onMouseLeave={() => setOn(null)}>
          <defs>
            <linearGradient id="health-fill" x1="0" x2="0" y1="0" y2="1">
              <stop offset="0%" stopColor="var(--s1)" stopOpacity="0.28" />
              <stop offset="100%" stopColor="var(--s1)" stopOpacity="0" />
            </linearGradient>
            <style>{`@keyframes health-draw{from{stroke-dashoffset:1}to{stroke-dashoffset:0}}@keyframes health-fade{from{opacity:0}to{opacity:1}}`}</style>
          </defs>

          {BANDS.filter((b) => b.to > lo).map((b) => {
            const top = y(b.to), bot = y(Math.max(lo, b.from));
            return (
              <g key={b.label}>
                <rect x={L} y={top} width={W - L - R} height={bot - top} className={b.fill} />
                {bot - top > 14 && <text x={W - R - 6} y={bot - 5} textAnchor="end" className={cn("text-[10px] font-medium", b.text)} opacity={0.75}>{b.label}</text>}
              </g>
            );
          })}
          {ticks.map((v) => (
            <g key={v}>
              <line x1={L} x2={W - R} y1={y(v)} y2={y(v)} className="stroke-border" strokeDasharray={v === lo ? undefined : "3 4"} />
              <text x={L - 6} y={y(v) + 3} textAnchor="end" className="fill-muted-foreground text-[10px] tabular-nums">{v}</text>
            </g>
          ))}

          {area && <path d={area} fill="url(#health-fill)" style={{ animation: "health-fade .9s ease-out both" }} />}
          <path d={line} fill="none" stroke="var(--s1)" strokeWidth="2.5" strokeLinecap="round" pathLength={1} strokeDasharray="1 1"
            style={{ animation: "health-draw 1s ease-out both" }} />

          {hot >= 0 && <line x1={x(hot)} x2={x(hot)} y1={T} y2={H - B} className="stroke-foreground/30" />}
          {points.map((p, i) => (
            <g key={p.id} style={{ animation: `health-fade .3s ${0.6 + i * 0.08}s ease-out both` }}>
              <circle cx={x(i)} cy={y(p.n)} r={hot === i || sel === i ? 6 : 4} fill={sel === i ? "var(--s1)" : "var(--card)"} stroke="var(--s1)" strokeWidth="2.5" className="transition-all" />
              <text x={x(i)} y={H - 8} textAnchor={i === 0 && points.length > 1 ? "start" : i === points.length - 1 && points.length > 1 ? "end" : "middle"}
                className={cn("text-[10px]", sel === i ? "fill-foreground font-medium" : "fill-muted-foreground")}>{p.short}</text>
            </g>
          ))}
          {last && points.length > 1 && hot !== points.length - 1 && (
            <text x={x(points.length - 1) - 8} y={y(last.n) - 10} textAnchor="end" className="fill-foreground text-[11px] font-semibold tabular-nums">{last.n}</text>
          )}
          {first && points.length > 1 && hot !== 0 && (
            <text x={x(0) + 8} y={y(first.n) + 16} className="fill-muted-foreground text-[11px] font-medium tabular-nums">{first.n}</text>
          )}

          {points.map((p, i) => (
            <rect key={p.id} x={x(i) - colW / 2} y={0} width={colW} height={H} fill="transparent"
              onMouseEnter={() => setOn(i)} onClick={() => onPick?.(p.id)} className={onPick ? "cursor-pointer" : ""} />
          ))}
        </svg>
      )}
      {hot >= 0 && points[hot] && (
        <div className="pointer-events-none absolute z-10 rounded-lg border bg-popover px-2.5 py-1.5 text-xs whitespace-nowrap shadow-md"
          style={{ left: x(hot), top: Math.max(0, y(points[hot].n) - 58), transform: `translateX(${hot === 0 ? "-10%" : hot === points.length - 1 ? "-90%" : "-50%"})` }}>
          <div className="font-medium">{points[hot].label}</div>
          <div className="mt-0.5 flex items-center gap-2 text-muted-foreground">
            <span className="text-foreground tabular-nums font-semibold">{points[hot].n}</span> {gradeOf(points[hot].n)}
            {hot > 0 && points[hot].n !== points[hot - 1]!.n && (
              <span className={points[hot].n > points[hot - 1]!.n ? "text-emerald-700 dark:text-emerald-400" : "text-red-700 dark:text-red-400"}>
                {points[hot].n > points[hot - 1]!.n ? "+" : ""}{points[hot].n - points[hot - 1]!.n} vs before
              </span>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/** A small score ring for a table row. */
export function MiniRing({ value, color, large }: { value: number; color: string; large?: boolean }) {
  const r = 15, c = 2 * Math.PI * r;
  return (
    <span className={cn("relative grid shrink-0 place-items-center", large ? "size-14" : "size-9")}>
      <svg viewBox="0 0 36 36" className="absolute inset-0 -rotate-90">
        <circle cx="18" cy="18" r={r} fill="none" strokeWidth="3" className="stroke-muted" />
        <circle cx="18" cy="18" r={r} fill="none" strokeWidth="3" strokeLinecap="round" stroke={color} strokeDasharray={`${(c * value) / 100} ${c}`} />
      </svg>
      <span className={cn("font-semibold tabular-nums", large ? "text-base" : "text-[11px]")}>{value}</span>
    </span>
  );
}
