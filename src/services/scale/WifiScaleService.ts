import type { ScaleDevice, WifiScaleConfig } from "@/types/scale";
import { BaseScaleConnection, NotImplementedError } from "./ScaleConnection";

/**
 * Pending protocol discovery. Browsers cannot open raw TCP/UDP sockets, so this
 * will talk HTTP or WebSocket, either to the scale or to a local gateway.
 * No address or endpoint is assumed; it must come from `configure()`.
 */
export class WifiScaleService extends BaseScaleConnection {
  readonly method = "wifi";
  private config: WifiScaleConfig | null = null;

  configure(config: WifiScaleConfig): void {
    this.config = config;
  }

  async selectDevice(): Promise<ScaleDevice> {
    if (!this.config) throw new NotImplementedError("Wi-Fi scale setup");
    return { id: this.config.url, name: `Wi-Fi scale (${this.config.transport})` };
  }

  async connect(): Promise<void> {
    throw new NotImplementedError("Wi-Fi data connection (pending protocol discovery)");
  }

  async disconnect(): Promise<void> {}
}
