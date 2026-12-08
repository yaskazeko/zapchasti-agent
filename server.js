#!/usr/bin/env node
'use strict';

// MCP-сервер на stdio без зависимостей. Его запускает OpenCode.
const readline = require('readline');
const { createStore } = require('./lib/store');
const { loadConfig } = require('./lib/config');
const { compress } = require('./lib/photos');
const { readPhoto } = require('./lib/vision');
const { createTools } = require('./lib/tools');

const config = loadConfig();
const tools = createTools({ ...config, store: createStore(config.dataDir), compress, readPhoto });

async function callTool({ name, arguments: args = {} }) {
  try {
    const tool = tools.find(item => item.name === name);
    if (!tool) throw new Error(`Нет инструмента ${name}`);
    return { content: [{ type: 'text', text: JSON.stringify(await tool.run(args)) }] };
  } catch (error) {
    return { isError: true, content: [{ type: 'text', text: error.message }] };
  }
}

const handlers = {
  initialize: params => ({ protocolVersion: params?.protocolVersion || '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'bamper', version: '1.0.0' } }),
  ping: () => ({}),
  'tools/list': () => ({ tools: tools.map(({ name, description, inputSchema }) => ({ name, description, inputSchema })) }),
  'tools/call': callTool
};

const send = message => process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`);

async function handle(line) {
  let message;
  try {
    message = JSON.parse(line);
  } catch {
    return send({ id: null, error: { code: -32700, message: 'Parse error' } });
  }
  if (message.id === undefined) return undefined;
  const handler = handlers[message.method];
  if (!handler) return send({ id: message.id, error: { code: -32601, message: 'Method not found' } });
  return send({ id: message.id, result: await handler(message.params) });
}

// Вызовы идут по очереди, чтобы два запроса не взяли одни и те же фото.
let queue = Promise.resolve();
readline.createInterface({ input: process.stdin }).on('line', line => {
  if (line.trim()) queue = queue.then(() => handle(line)).catch(error => console.error('[bamper]', error.message));
});
