import { createApp } from "./app.ts";

// Configure serverless timeout in code instead of vercel.json functions block
export const maxDuration = 60;

let cachedApp: ReturnType<typeof createApp> | null = null;

function getApp() {
  if (!cachedApp) {
    cachedApp = createApp();
  }
  return cachedApp;
}

export default function handler(
  req: Parameters<ReturnType<typeof createApp>>[0],
  res: Parameters<ReturnType<typeof createApp>>[1]
) {
  return getApp()(req, res);
}
