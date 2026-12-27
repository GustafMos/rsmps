// electron-builder afterPack hook: seal the unsigned Mac app with an ad-hoc signature. macOS ties an allowed microphone or
// camera to the app's signature. Without a seal over the bundle it could not keep the answer and asked every time. The
// outer signature names a requirement by bundle id alone (the default is the hash of this exact build), so the answer also
// survives updates. A build with a real certificate is signed by electron-builder afterwards and is left alone here.
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';

export const REQUIREMENT = 'designated => identifier "rip.scorpy.rsmps"';

export default async function macSeal({ electronPlatformName, appOutDir, packager }) {
  // a universal build packs x64 and arm64 into "-temp" folders first: only the merged app is sealed
  if (electronPlatformName !== 'darwin' || appOutDir.endsWith('-temp') || process.env.CSC_LINK || process.env.CSC_NAME) return;
  const app = join(appOutDir, `${packager.appInfo.productFilename}.app`);
  const sign = (...args) => execFileSync('/usr/bin/codesign', ['--force', '--sign', '-', ...args, app], { stdio: 'inherit' });
  sign('--deep'); // everything inside
  sign('--requirements', `=${REQUIREMENT}`); // then the app itself again, with the lasting requirement
}
