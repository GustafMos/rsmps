/**
 * Vite plugin: a local stand-in for the Crowd Cameras relay (crowd-relay/), same paths and messages, rooms kept in memory.
 * The relay itself is vite-plugins/crowd-relay-core.ts (shared with the desktop app's built-in relay); this file only plugs it into Vite
 * and serves the phone pages through Vite's HTML transform.
 * Works in plain `npm run dev` and, through the https front of phone-link.ts, in `npm run dev:lan` (so phones can use it).
 */
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';
import type { Plugin } from 'vite';
import { createCrowdRelay } from './crowd-relay-core';

export function crowdRelay(): Plugin {
  return {
    name: 'rsmps-crowd-relay',
    configureServer(server) {
      const relay = createCrowdRelay({
        readPage: async (page, url) => {
          const file = page === 'wall' ? 'crowd-relay/phone/wall.html' : 'crowd-relay/phone/index.html';
          const html = await readFile(resolve(server.config.root, file), 'utf8');
          return server.transformIndexHtml(page === 'wall' ? '/wall.html' : '/crowd.html', html, url);
        },
      });
      server.httpServer?.on('close', () => relay.close());
      server.middlewares.use((req, res, next) => {
        if (!relay.handle(req, res)) next();
      });
      server.httpServer?.on('upgrade', (req: IncomingMessage, socket: Duplex, head: Buffer) => {
        relay.upgrade(req, socket, head);
      });
    },
  };
}
