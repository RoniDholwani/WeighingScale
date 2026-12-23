"use client";

import { useBrowserCapabilities } from "@/hooks/useBrowserCapabilities";
import { EVENT_LIMITS, useScaleConnections } from "@/hooks/useScaleConnections";
import type { BrowserCapabilities, ConnectionStatus, SupportStatus } from "@/types/scale";
import { BleExplorer } from "./BleExplorer";
import { BleSettings } from "./BleSettings";
import { CompatibilityCard } from "./CompatibilityCard";
import { ConnectionCard } from "./ConnectionCard";
import { DataConsole } from "./DataConsole";
import { DiagnosticReport } from "./DiagnosticReport";
import { SerialSettings } from "./SerialSettings";
import { WeightDisplay } from "./WeightDisplay";

const INSECURE_REASON =
  "This page is not a secure context. Open it on http://localhost or over HTTPS; a plain http:// network address hides this API.";

function toSupport(available: boolean | undefined): SupportStatus {
  if (available === undefined) return "unknown";
  return available ? "supported" : "unsupported";
}

function detectionLines(
  capabilities: BrowserCapabilities | null,
  build: (detected: BrowserCapabilities) => string[],
): string[] {
  return capabilities ? build(capabilities) : ["Detecting..."];
}

/** Why a chooser-based API cannot be used, or null if it can. */
function apiBlockedReason(
  capabilities: BrowserCapabilities | null,
  available: boolean | undefined,
  apiName: string,
): string | null {
  if (!capabilities) return "Checking browser support...";
  if (available) return null;
  if (!capabilities.secureContext) return INSECURE_REASON;
  return `${apiName} is not available in this browser. Try a current version of Chrome or Edge.`;
}

export function Dashboard() {
  const capabilities = useBrowserCapabilities();
  const scale = useScaleConnections();
  const { connections, events, latestReading, connectedSince, ble, serial } = scale;
  const bleBlocked =
    apiBlockedReason(capabilities, capabilities?.bluetooth, "Web Bluetooth") ??
    (capabilities?.bluetoothAdapter === false
      ? "No usable Bluetooth adapter. Check that this device has Bluetooth and that it is switched on."
      : null);

  const states = Object.values(connections);
  const overallStatus: ConnectionStatus =
    (["connected", "connecting", "selecting", "device-selected", "lost", "error"] as const).find(
      (status) => states.some((state) => state.status === status),
    ) ?? "disconnected";
  const serialStatus = connections.serial.status;
  const serialHasPort = connections.serial.device !== null;
  const bleLocked = ["selecting", "connecting", "connected"].includes(connections.ble.status);
  // One link at a time, so the live weight can only come from one scale.
  const serialActive = ["connecting", "connected"].includes(serialStatus);
  const bleActive = ["selecting", "connecting", "connected"].includes(connections.ble.status);
  const canReconnectBle =
    connections.ble.device !== null &&
    (connections.ble.status === "lost" || connections.ble.status === "error");

  const source =
    (["ble", "serial"] as const).find((method) => connections[method].status === "connected") ??
    latestReading?.method ??
    null;
  const sourceConnected = source !== null && connections[source].status === "connected";
  // Never show one scale's weight under another scale's name.
  const reading = latestReading?.method === source ? latestReading : null;
  return (
    <main className="mx-auto max-w-6xl space-y-8 px-4 py-6 sm:px-6 sm:py-8">
      <section aria-labelledby="compatibility-heading">
        <h2 id="compatibility-heading" className="mb-3 text-lg font-semibold">
          Browser Compatibility
        </h2>
        <div className="grid gap-4 md:grid-cols-3">
          <CompatibilityCard
            name="Web Bluetooth"
            status={toSupport(capabilities?.bluetooth)}
            description="Bluetooth Low Energy (GATT) devices only. It cannot reach Bluetooth Classic scales."
            detection={detectionLines(capabilities, (detected) => [
              `navigator.bluetooth: ${detected.bluetooth ? "available" : "undefined"}`,
              `adapter: ${
                detected.bluetoothAdapter === null
                  ? "not reported"
                  : detected.bluetoothAdapter
                    ? "available"
                    : "unavailable"
              }`,
              `secure context: ${detected.secureContext ? "yes" : "no"}`,
            ])}
          />
          <CompatibilityCard
            name="Web Serial"
            status={toSupport(capabilities?.serial)}
            description="Serial ports, including paired Bluetooth Classic SPP devices where the browser and OS allow it. Support for the API alone does not guarantee Bluetooth access."
            detection={detectionLines(capabilities, (detected) => [
              `navigator.serial: ${detected.serial ? "available" : "undefined"}`,
              `secure context: ${detected.secureContext ? "yes" : "no"}`,
            ])}
          />
          <CompatibilityCard
            name="Wi-Fi / Network"
            status="unknown"
            description="Scale compatibility is unknown until its network protocol is identified. Being online does not mean a scale can be reached."
            detection={detectionLines(capabilities, (detected) => [
              `navigator.onLine: ${detected.online}`,
              `WebSocket: ${detected.webSocket ? "available" : "undefined"}`,
              "scale protocol: not tested",
            ])}
          />
        </div>
      </section>

      <section aria-labelledby="connection-heading">
        <h2 id="connection-heading" className="mb-3 text-lg font-semibold">
          Device Connection
        </h2>
        <div className="grid gap-4 md:grid-cols-3">
          <ConnectionCard
            title="Bluetooth Low Energy (BLE)"
            method="Web Bluetooth"
            support={toSupport(capabilities?.bluetooth)}
            state={connections.ble}
            blockedReason={
              bleBlocked ?? (serialActive ? "Disconnect the serial port first." : null)
            }
            explanation="Connect opens the device chooser, opens a GATT connection and lists its services."
            connectLabel={canReconnectBle ? "Reconnect" : "Connect"}
            disconnectLabel={canReconnectBle ? "Clear selection" : "Disconnect"}
            onConnect={() =>
              void (canReconnectBle && connections.ble.device
                ? ble.reconnect(connections.ble.device)
                : ble.connect())
            }
            onDisconnect={() => void ble.disconnect()}
          >
            <BleSettings value={ble.extraUuids} disabled={bleLocked} onChange={ble.setExtraUuids} />
          </ConnectionCard>
          <ConnectionCard
            title="Bluetooth Serial (SPP)"
            method="Web Serial"
            support={toSupport(capabilities?.serial)}
            state={connections.serial}
            blockedReason={
              apiBlockedReason(capabilities, capabilities?.serial, "Web Serial") ??
              (bleActive && serialHasPort ? "Disconnect the BLE device first." : null)
            }
            explanation="Pair the scale in the operating system first. Choose its port, set the baud rate, then open it."
            connectLabel={serialHasPort ? "Open port" : "Connect"}
            disconnectLabel={
              serialHasPort && serialStatus !== "connected" ? "Clear selection" : "Disconnect"
            }
            onConnect={() => void (serialHasPort ? serial.openPort() : serial.choosePort())}
            onDisconnect={() => void serial.disconnect()}
          >
            <SerialSettings
              baudRate={serial.baudRate}
              baudLocked={serialActive}
              framing={serial.framing}
              onBaudRateChange={serial.setBaudRate}
              onFramingChange={serial.setFraming}
            />
          </ConnectionCard>
          <ConnectionCard
            title="Wi-Fi / Network"
            method="HTTP, WebSocket or local gateway (to be decided)"
            support="unknown"
            state={connections.wifi}
            blockedReason="Pending Protocol Discovery: the scale's network protocol is not yet known."
            explanation="A web page cannot open raw TCP connections, so the integration depends on what the scale offers."
            onConnect={() => {}}
            onDisconnect={() => {}}
          />
        </div>
      </section>

      {connections.ble.status === "connected" && (
        <BleExplorer
          services={ble.services}
          subscribed={ble.subscribed}
          busy={ble.busy}
          notice={ble.notice}
          onRead={(id) => void ble.read(id)}
          onStart={(id) => void ble.startNotifications(id)}
          onStop={(id) => void ble.stopNotifications(id)}
        />
      )}

      <WeightDisplay
        status={source ? connections[source].status : overallStatus}
        source={source}
        deviceName={source ? (connections[source].device?.name ?? reading?.deviceName ?? null) : null}
        reading={reading}
        connectedSince={sourceConnected ? (connectedSince[source] ?? null) : null}
        lastDataAt={source ? (scale.lastData[source] ?? null) : null}
        lastRejectedAt={source ? (scale.lastRejected[source] ?? null) : null}
      />

      <DataConsole
        events={events}
        errors={scale.errorLog}
        limit={scale.eventLimit}
        limits={EVENT_LIMITS}
        onLimitChange={scale.setEventLimit}
        onClear={scale.clearEvents}
      />

      <DiagnosticReport
        capabilities={capabilities}
        connections={connections}
        bleServices={ble.services}
        serial={{ baudRate: serial.baudRate, framing: serial.framing }}
        stats={scale.stats}
      />
    </main>
  );
}
