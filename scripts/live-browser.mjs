/** A headless browser without WebGPU for the live page scripts: Playwright's Chromium (software GL) or a Firefox from /opt/ff. */
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';

export async function loadPlaywright() {
  const require = createRequire(import.meta.url);
  for (const at of ['playwright', process.env.PLAYWRIGHT_PATH, '/opt/node-tools/node_modules/playwright']) {
    if (!at) continue;
    try {
      return require(at);
    } catch {
      /* next */
    }
  }
  try {
    return require(`${execFileSync('npm', ['root', '-g']).toString().trim()}/playwright`);
  } catch {
    throw new Error('Playwright is not installed (set PLAYWRIGHT_PATH)');
  }
}

export function launch(playwright, name = 'chromium') {
  if (name === 'firefox') return playwright.firefox.launch({ headless: true });
  return playwright.chromium.launch({
    headless: true,
    args: ['--disable-features=WebGPU', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
  });
}
