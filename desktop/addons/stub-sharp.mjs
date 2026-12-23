// sharp is not in the desktop app. src/cli/encode.ts (add-ons) and the picture code behind src/mcp (assistant connection) import it for
// stills that the app never makes this way, so both bundles get this stub.
export default function sharp() {
  throw new Error('sharp is not available in the desktop app');
}
