// Used only to run an existing test file with the core switched off: CORE_OFF=1 npx vitest run <file>  (vite.config.ts adds this file as a setup file)
import { setCoreEnabled } from './core';
setCoreEnabled(false);
