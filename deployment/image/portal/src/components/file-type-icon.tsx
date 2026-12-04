/**
 * A small file icon in the colour people know each file type by: a page with a folded corner and a label (PDF red, Excel green, Word blue,
 * CSV grey, Calendar purple). Drawn here, not the vendors' own logos.
 */
const TYPES = {
  pdf: { label: "PDF", color: "#D93025" },
  xlsx: { label: "XLS", color: "#1D7044" },
  docx: { label: "DOC", color: "#2B5797" },
  csv: { label: "CSV", color: "#6B7280" },
  ics: { label: "ICS", color: "#6D4AFF" },
} as const;

export type FileType = keyof typeof TYPES;

export function FileTypeIcon({ type, className }: { type: FileType; className?: string }) {
  const { label, color } = TYPES[type];
  return (
    <svg viewBox="0 0 24 28" aria-hidden="true" className={className ?? "size-6 shrink-0"}>
      <path d="M3 1.5h12l6 6v17a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2v-21a2 2 0 0 1 2-2Z" fill="#fff" stroke={color} strokeOpacity=".45" />
      <path d="M15 1.5v4a2 2 0 0 0 2 2h4" fill="none" stroke={color} strokeOpacity=".45" />
      <rect x="0" y="14" width="19" height="9" rx="1.5" fill={color} />
      <text x="9.5" y="20.8" textAnchor="middle" fontSize="6.2" fontWeight="700" fontFamily="ui-sans-serif, system-ui, sans-serif" fill="#fff">{label}</text>
    </svg>
  );
}
