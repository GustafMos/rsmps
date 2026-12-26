// The app's one entry point. The same program is the editor and, started with --wallpaper, the live wallpaper (docs/WALLPAPER.md).
// The await matters: Electron raises `ready` only after the entry module has loaded, so each side does its pre-ready work first.
if (process.argv.includes('--wallpaper')) await import('./wallpaper.mjs');
else await import('./main.mjs');
