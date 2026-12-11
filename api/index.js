import { connectDatabase } from '../server/src/config/db.js';
import { createApp } from '../server/src/app.js';

let appPromise = null;

async function getApp() {
  if (!appPromise) {
    appPromise = connectDatabase().then(() => createApp(null));
  }
  return appPromise;
}

export default async function handler(req, res) {
  try {
    const app = await getApp();
    return app(req, res);
  } catch (err) {
    appPromise = null;
    console.error('Vercel handler error:', err);
    return res.status(500).json({ error: err.message || 'Internal server error' });
  }
}
