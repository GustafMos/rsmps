// Used only to run an existing test file with the core switched off: npx vitest run --setupFiles ./src/wasm/core-off.setup.ts <file>
import { setCoreEnabled } from './core';
setCoreEnabled(false);
