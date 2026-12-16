// Just the few Cloudflare types this folder uses (wrangler itself does not need them; they keep editors quiet).
interface DurableObjectStorage {
  get<T = unknown>(key: string): Promise<T | undefined>;
  put(key: string, value: unknown): Promise<void>;
  deleteAll(): Promise<void>;
  setAlarm(time: number): Promise<void>;
  /** SQLite-backed objects only */
  sql: { exec(query: string, ...bindings: unknown[]): { toArray(): unknown[]; one(): Record<string, any> } };
}
interface DurableObjectState {
  storage: DurableObjectStorage;
  blockConcurrencyWhile<T>(fn: () => Promise<T>): Promise<T>;
  acceptWebSocket(ws: WebSocket): void;
  getWebSockets(): WebSocket[];
}
interface WebSocket {
  serializeAttachment(value: unknown): void;
  deserializeAttachment(): unknown;
  accept(): void;
}
declare class WebSocketPair {
  0: WebSocket;
  1: WebSocket;
}
interface DurableObjectStub {
  fetch(input: Request | string, init?: RequestInit): Promise<Response>;
}
interface DurableObjectNamespace {
  idFromName(name: string): unknown;
  get(id: unknown): DurableObjectStub;
}
interface Fetcher {
  fetch(input: Request | string, init?: RequestInit): Promise<Response>;
}
interface ResponseInit {
  webSocket?: WebSocket | null;
}
