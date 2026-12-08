'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');

/** Папки агента. Всё лежит внутри одной папки, доступ к памяти телефона не нужен. */
function loadConfig(env = process.env) {
  const dataDir = env.BAMPER_DATA || path.join(os.homedir(), 'bamper-data');
  const config = {
    dataDir, photosDir: path.join(dataDir, 'inbox'), exportDir: path.join(dataDir, 'export'),
    remote: env.BAMPER_REMOTE || 'gdrive:Zapchasti',
    origin: env.CHAT_ORIGIN || 'http://127.0.0.1:49374',
    cameraHost: env.CAMERA_HOST || '127.0.0.1', cameraPort: Number(env.CAMERA_PORT || 14380)
  };
  for (const dir of [config.photosDir, config.exportDir]) fs.mkdirSync(dir, { recursive: true });
  return config;
}

module.exports = { loadConfig };
