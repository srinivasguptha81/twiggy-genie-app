import { createApp } from "./app.ts";

// Lazily create app so module initialization catches errors cleanly per request
let cachedApp: ReturnType<typeof createApp> | null = null;

function getApp() {
  if (!cachedApp) {
    cachedApp = createApp();
  }
  return cachedApp;
}

export default function handler(req: Parameters<ReturnType<typeof createApp>>[0], res: Parameters<ReturnType<typeof createApp>>[1]) {
  return getApp()(req, res);
}
