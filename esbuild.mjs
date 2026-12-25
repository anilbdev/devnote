import { cp, rm } from "node:fs/promises";
import { build } from "esbuild";

await rm("dist", { recursive: true, force: true });
await Promise.all([
  build({
    entryPoints: ["src/extension.ts"],
    outfile: "dist/extension.js",
    bundle: true,
    platform: "node",
    format: "cjs",
    target: "node20",
    external: ["vscode"],
  }),
  build({
    entryPoints: { main: "webview/main.tsx" },
    outdir: "dist/webview",
    bundle: true,
    splitting: true,
    minify: true,
    format: "esm",
    target: "es2022",
    jsx: "automatic",
    define: { "process.env.NODE_ENV": '"production"', "process.env.IS_PREACT": '"false"' },
    external: ["*.woff2"],
    conditions: ["production"],
    logLevel: "warning",
  }),
]);
// Bundled so that diagrams look right without an internet connection.
await cp("node_modules/@excalidraw/excalidraw/dist/prod/fonts", "dist/webview/fonts", {
  recursive: true,
});
