import { EventEmitter } from "node:events";

export interface UserEvent {
  type: "order_update" | "cart_update" | "group_update";
  payload: unknown;
  timestamp: string;
}

class UserEventBus {
  private emitter = new EventEmitter();

  constructor() {
    this.emitter.setMaxListeners(200);
  }

  emit(userId: string, event: Omit<UserEvent, "timestamp">): void {
    this.emitter.emit(`user:${userId}`, {
      ...event,
      timestamp: new Date().toISOString(),
    } satisfies UserEvent);
  }

  subscribe(userId: string, handler: (event: UserEvent) => void): () => void {
    const channel = `user:${userId}`;
    this.emitter.on(channel, handler);
    return () => {
      this.emitter.off(channel, handler);
    };
  }
}

export const userEventBus = new UserEventBus();
