"use client";

import { CalendarDays, ChevronDown, Download, FileSpreadsheet, FileText, FileType2, Sheet } from "lucide-react";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { View } from "@/lib/timetable";

const FORMATS = [
  { format: "pdf", label: "PDF", hint: "to print or share", Icon: FileText },
  { format: "xlsx", label: "Excel", hint: ".xlsx", Icon: FileSpreadsheet },
  { format: "docx", label: "Word", hint: ".docx", Icon: FileType2 },
  { format: "csv", label: "CSV", hint: "plain data", Icon: Sheet },
  { format: "ics", label: "Calendar", hint: "Outlook, Google", Icon: CalendarDays },
] as const;

const VIEW_NAME: Record<View, string> = { room: "Room", instructor: "Instructor", subject: "Subject", group: "Student group" };

/** The download link for one format and scope; the server sends it as a file, so the page stays where it is. */
export function exportHref(runId: number, format: string, scope: { view: View; key: string } | null) {
  const q = new URLSearchParams({ format, ...(scope ? { scope: "view", view: scope.view, key: scope.key } : { scope: "all" }) });
  return `/api/scheduling/runs/${runId}/export?${q}`;
}

/**
 * Export: the timetable on screen in PDF, Excel, Word, CSV or Calendar, either just what the page shows (one room, instructor, subject
 * or student group, as a week) or the whole timetable.
 */
export function ExportMenu({ runId, view, choice, choiceLabel }: { runId: number; view: View; choice: string | null; choiceLabel: string | null }) {
  const scope = choice ? { view, key: choice } : null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className="inline-flex h-9 items-center gap-2 rounded-lg border bg-card px-3 text-sm font-medium hover:bg-muted">
        <Download className="size-4" /> Export <ChevronDown className="size-4 text-muted-foreground" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-72">
        {scope && (
          <>
            <DropdownMenuGroup>
              <DropdownMenuLabel className="truncate">This view: {VIEW_NAME[view]} {choiceLabel ?? choice}</DropdownMenuLabel>
              {FORMATS.map(({ format, label, hint, Icon }) => (
                <DropdownMenuItem key={`v-${format}`} render={<a href={exportHref(runId, format, scope)} download />}>
                  <Icon /> {label} <span className="ml-auto text-xs text-muted-foreground">{hint}</span>
                </DropdownMenuItem>
              ))}
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
          </>
        )}
        <DropdownMenuGroup>
          <DropdownMenuLabel>Whole timetable (every section)</DropdownMenuLabel>
          {FORMATS.map(({ format, label, hint, Icon }) => (
            <DropdownMenuItem key={`a-${format}`} render={<a href={exportHref(runId, format, null)} download />}>
              <Icon /> {label} <span className="ml-auto text-xs text-muted-foreground">{hint}</span>
            </DropdownMenuItem>
          ))}
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
