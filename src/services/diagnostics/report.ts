import type {
  BleServiceInfo,
  BrowserCapabilities,
  ConnectionMethod,
  ConnectionStatus,
  ScaleDevice,
  SerialFraming,
} from "@/types/scale";
import type { EnvironmentInfo } from "./environment";

export const UNAVAILABLE = "Unavailable";

export interface ReportInput {
  now: number;
  environment: EnvironmentInfo | null;
  capabilities: BrowserCapabilities | null;
  connections: Record<ConnectionMethod, { status: ConnectionStatus; device: ScaleDevice | null }>;
  bleServices: BleServiceInfo[];
  serial: { baudRate: number; framing: SerialFraming };
  stats: { received: number; parsed: number; lastMessageAt: number | null };
}

const availability = (value: boolean | undefined) =>
  value === undefined ? UNAVAILABLE : value ? "Available" : "Not available";

export function buildDiagnosticReport({
  now,
  environment,
  capabilities,
  connections,
  bleServices,
  serial,
  stats,
}: ReportInput) {
  const active = (["ble", "serial", "wifi"] as const).find(
    (method) => connections[method].status === "connected",
  );
  const { ble, serial: serialLink } = connections;

  return {
    format: "scaleconnect-report",
    version: 1,
    generatedAt: new Date(now).toISOString(),
    browser: environment?.browser ?? UNAVAILABLE,
    platform: environment?.platform ?? UNAVAILABLE,
    userAgent: environment?.userAgent ?? UNAVAILABLE,
    secureContext: capabilities ? capabilities.secureContext : UNAVAILABLE,
    webBluetooth: availability(capabilities?.bluetooth),
    webSerial: availability(capabilities?.serial),
    connectionType: active ?? "None",
    bluetooth: {
      status: ble.status,
      device: ble.device ?? UNAVAILABLE,
      services: bleServices.length > 0 ? bleServices : UNAVAILABLE,
    },
    serial: {
      status: serialLink.status,
      device: serialLink.device ?? UNAVAILABLE,
      configuration: serialLink.device
        ? { ...serial, dataBits: 8, parity: "none", stopBits: 1 }
        : UNAVAILABLE,
    },
    messagesReceived: stats.received,
    weightsParsed: stats.parsed,
    lastMessageAt: stats.lastMessageAt
      ? new Date(stats.lastMessageAt).toISOString()
      : UNAVAILABLE,
  };
}

export type DiagnosticReport = ReturnType<typeof buildDiagnosticReport>;
