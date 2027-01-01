"use client";

/**
 * Scheduler chat sessions (NU-125, NU-126). The Scheduler chat is still a scripted preview, so a session is only where it got to: which
 * step, when. Each is kept in this browser for the signed-in person, so switching tabs, refreshing or losing the connection doesn't start
 * it over, and the sessions are listed under Recent chats. When the real Scheduler worker replaces the preview, its conversations move
 * to the server like Digi's.
 */
import { useSyncExternalStore } from "react";

export type SchedulerSession = { id: string; turn: number; step: number; updatedAt: number };

export const STEP_NAMES = ["Previous term data", "New term changes", "Build the draft", "Resolve clashes", "Answer pending questions", "Mark final and export"];
export const MAX_SESSIONS = 10;

/** "Scheduler chat · Build the draft": what the sidebar and the page call a session. */
export const sessionTitle = (s: Pick<SchedulerSession, "step">) => `Scheduler chat · ${STEP_NAMES[s.step] ?? STEP_NAMES[0]}`;

/** Sessions read back from storage, newest first; anything broken is dropped rather than trusted. */
export function parseSessions(raw: string | null): SchedulerSession[] {
  try {
    const v = JSON.parse(raw ?? "[]");
    if (!Array.isArray(v)) return [];
    return v.filter((s): s is SchedulerSession => typeof s?.id === "string" && /^[\w-]{1,40}$/.test(s.id)
      && Number.isInteger(s.turn) && s.turn >= 0 && s.turn < 50 && Number.isInteger(s.step) && s.step >= 0 && s.step < STEP_NAMES.length
      && Number.isFinite(s.updatedAt))
      .sort((a, b) => b.updatedAt - a.updatedAt).slice(0, MAX_SESSIONS);
  } catch { return []; }
}

/** Adds or updates one session, newest first, keeping at most MAX_SESSIONS. */
export function upsert(list: SchedulerSession[], s: SchedulerSession): SchedulerSession[] {
  return [s, ...list.filter((x) => x.id !== s.id)].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, MAX_SESSIONS);
}

/* ---------- the browser's copy, one list a signed-in person ---------- */
const listeners = new Set<() => void>();
const key = (who: string) => `scheduler-chat-sessions:${who}`;
const cache = new Map<string, { raw: string | null; list: SchedulerSession[] }>();
function read(who: string): SchedulerSession[] {
  const raw = window.localStorage.getItem(key(who));
  const hit = cache.get(who);
  if (hit && hit.raw === raw) return hit.list;   // the same array while nothing changed, as useSyncExternalStore needs
  const list = parseSessions(raw);
  cache.set(who, { raw, list });
  return list;
}
const NONE: SchedulerSession[] = [];

export function useSchedulerSessions(who: string): SchedulerSession[] {
  return useSyncExternalStore(
    (cb) => { listeners.add(cb); window.addEventListener("storage", cb); return () => { listeners.delete(cb); window.removeEventListener("storage", cb); }; },
    () => (who ? read(who) : NONE),
    () => NONE,
  );
}

export function saveSession(who: string, s: SchedulerSession) {
  if (!who) return;
  window.localStorage.setItem(key(who), JSON.stringify(upsert(read(who), s)));
  listeners.forEach((l) => l());
}

export function removeSession(who: string, id: string) {
  if (!who) return;
  window.localStorage.setItem(key(who), JSON.stringify(read(who).filter((x) => x.id !== id)));
  listeners.forEach((l) => l());
}

export const newSessionId = () => `s-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
