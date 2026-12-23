import type { ConnectionState } from "@/hooks/useScaleConnections";
import type { ConnectionStatus, SupportStatus } from "@/types/scale";
import { SUPPORT_LABELS } from "./CompatibilityCard";
import { StatusBadge, type Tone } from "./StatusBadge";
import { BUTTON_PRIMARY, BUTTON_SECONDARY } from "./styles";

export const CONNECTION_LABELS: Record<ConnectionStatus, { label: string; tone: Tone }> = {
  disconnected: { label: "Disconnected", tone: "neutral" },
  selecting: { label: "Waiting for device selection", tone: "warning" },
  "device-selected": { label: "Selected, not connected", tone: "warning" },
  connecting: { label: "Connecting", tone: "warning" },
  connected: { label: "Connected", tone: "success" },
  lost: { label: "Connection Lost", tone: "danger" },
  error: { label: "Error", tone: "danger" },
};

interface ConnectionCardProps {
  title: string;
  method: string;
  support: SupportStatus;
  state: ConnectionState;
  explanation: string;
  /** When set, the connect button is disabled and this reason is shown. */
  blockedReason: string | null;
  connectLabel?: string;
  disconnectLabel?: string;
  onConnect: () => void;
  onDisconnect: () => void;
  /** Transport-specific settings. */
  children?: React.ReactNode;
}

export function ConnectionCard({
  title,
  method,
  support,
  state,
  explanation,
  blockedReason,
  connectLabel = "Connect",
  disconnectLabel = "Disconnect",
  onConnect,
  onDisconnect,
  children,
}: ConnectionCardProps) {
  const connection = CONNECTION_LABELS[state.status];
  const busy = state.status === "selecting" || state.status === "connecting";
  const canConnect = !blockedReason && !busy && state.status !== "connected";
  const canDisconnect =
    state.status !== "disconnected" && state.status !== "selecting";

  return (
    <article className="flex flex-col gap-4 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
      <div>
        <h3 className="font-semibold">{title}</h3>
        <p className="text-sm text-slate-500">{method}</p>
      </div>

      <dl className="space-y-2 text-sm">
        <div className="flex items-center justify-between gap-3">
          <dt className="text-slate-500">Support</dt>
          <dd>
            <StatusBadge tone={SUPPORT_LABELS[support].tone}>
              {SUPPORT_LABELS[support].label}
            </StatusBadge>
          </dd>
        </div>
        <div className="flex items-center justify-between gap-3">
          <dt className="text-slate-500">Status</dt>
          <dd className="text-right" aria-live="polite">
            <StatusBadge tone={connection.tone}>{connection.label}</StatusBadge>
          </dd>
        </div>
        <div className="flex items-start justify-between gap-3">
          <dt className="shrink-0 text-slate-500">Device</dt>
          <dd className="min-w-0 text-right break-words">
            {state.device ? (
              <>
                {state.device.name}
                <span className="block font-mono text-xs break-all text-slate-500">
                  {state.device.id}
                </span>
              </>
            ) : (
              "None"
            )}
          </dd>
        </div>
      </dl>

      <p className="text-sm text-slate-600">{explanation}</p>

      {children}

      {blockedReason && (
        <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          {blockedReason}
        </p>
      )}
      {state.message && (
        <p
          role="status"
          className={`text-sm break-words ${
            state.status === "error" || state.status === "lost" ? "text-red-700" : "text-slate-600"
          }`}
        >
          {state.message}
        </p>
      )}

      <div className="mt-auto flex gap-2">
        <button
          type="button"
          onClick={onConnect}
          disabled={!canConnect}
          className={`flex-1 ${BUTTON_PRIMARY}`}
        >
          {connectLabel}
        </button>
        <button
          type="button"
          onClick={onDisconnect}
          disabled={!canDisconnect}
          className={`flex-1 ${BUTTON_SECONDARY}`}
        >
          {state.status === "connecting" ? "Cancel" : disconnectLabel}
        </button>
      </div>
    </article>
  );
}
