#!/usr/bin/env node
'use strict';

// Работает всё время: страница съёмки и обновление CSV на Google Drive.
const { createCamera } = require('./camera');
const { createChat } = require('./lib/chat');
const { loadConfig } = require('./lib/config');
const { createDrive } = require('./lib/drive');
const { createStore } = require('./lib/store');
const { createSync } = require('./lib/sync');

const CHECK_MS = 5000;
const RETRY_MS = 2 * 60 * 1000;

async function main() {
  const config = loadConfig();
  const sync = createSync({ ...config, store: createStore(config.dataDir), drive: createDrive(config.remote) });
  if (process.argv.includes('--restore')) return console.log(await sync.restore());

  // Вход без пароля включён только на телефоне, где страница доступна с самого телефона.
  const openChat = process.env.CHAT_LOGIN ? createChat({ ...config, projectDir: __dirname }) : null;
  createCamera({ ...config, openChat: openChat && (() => openChat()) }).listen(config.cameraPort, config.cameraHost);
  const tick = async () => {
    let delay = CHECK_MS;
    try {
      if (await sync.syncOnce()) console.log('CSV на Google Drive обновлён');
    } catch (error) {
      console.error(`CSV не обновлён: ${error.message}. Повтор через 2 минуты`);
      delay = RETRY_MS;
    }
    setTimeout(tick, delay);
  };
  return tick();
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
