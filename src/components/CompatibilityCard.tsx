import type { SupportStatus } from "@/types/scale";
import { StatusBadge, type Tone } from "./StatusBadge";

export const SUPPORT_LABELS: Record<SupportStatus, { label: string; tone: Tone }> = {
  supported: { label: "Supported", tone: "success" },
  unsupported: { label: "Not Supported", tone: "danger" },
  unknown: { label: "Unknown", tone: "warning" },
};

interface CompatibilityCardProps {
  name: string;
  status: SupportStatus;
  description: string;
  detection: string[];
}

export function CompatibilityCard({ name, status, description, detection }: CompatibilityCardProps) {
  const { label, tone } = SUPPORT_LABELS[status];

  return (
    <article className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex items-start justify-between gap-3">
        <h3 className="font-semibold">{name}</h3>
        <StatusBadge tone={tone}>{label}</StatusBadge>
      </div>
      <p className="text-sm text-slate-600">{description}</p>
      <ul className="mt-auto space-y-1 rounded-lg bg-slate-50 px-3 py-2 font-mono text-xs break-words text-slate-700">
        {detection.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
    </article>
  );
}
