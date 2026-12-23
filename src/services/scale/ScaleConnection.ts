import type { ConnectionMethod, RawPacket, ScaleDevice } from "@/types/scale";

export interface ScaleConnectionListener {
  /** Bytes actually received from the device. */
  onPacket?(packet: RawPacket): void;
  /** The link dropped without disconnect() being called. */
  onLost?(reason: string): void;
  /** A recoverable receive error; some data may be missing. */
  onWarning?(message: string): void;
}

/** Common contract for every transport (BLE, serial, Wi-Fi). */
export interface ScaleConnection {
  readonly method: ConnectionMethod;
  /** Opens the browser's device chooser. Must be called from a user gesture. */
  selectDevice(): Promise<ScaleDevice>;
  /** Opens the data link to the selected device. */
  connect(): Promise<void>;
  /** Closes the link. Safe to call repeatedly or when not connected. */
  disconnect(): Promise<void>;
  /** Returns an unsubscribe function. */
  subscribe(listener: ScaleConnectionListener): () => void;
}

export class NotImplementedError extends Error {
  constructor(feature: string) {
    super(`${feature} is not implemented yet.`);
    this.name = "NotImplementedError";
  }
}

export abstract class BaseScaleConnection implements ScaleConnection {
  abstract readonly method: ConnectionMethod;
  private readonly listeners = new Set<ScaleConnectionListener>();
  /** Set by subclasses, so that every packet records where it came from. */
  protected deviceName = "Unknown device";

  abstract selectDevice(): Promise<ScaleDevice>;
  abstract connect(): Promise<void>;
  abstract disconnect(): Promise<void>;

  subscribe(listener: ScaleConnectionListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  protected emitPacket(packet: Omit<RawPacket, "method" | "timestamp" | "deviceName">): void {
    const full: RawPacket = {
      ...packet,
      method: this.method,
      deviceName: this.deviceName,
      timestamp: Date.now(),
    };
    this.listeners.forEach((listener) => listener.onPacket?.(full));
  }

  protected emitLost(reason: string): void {
    this.listeners.forEach((listener) => listener.onLost?.(reason));
  }

  protected emitWarning(message: string): void {
    this.listeners.forEach((listener) => listener.onWarning?.(message));
  }
}
