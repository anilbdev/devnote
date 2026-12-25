import { cp, rm } from "node:fs/promises";
import { build } from "esbuild";
import { writeNotices } from "./scripts/notices.mjs";

await rm("dist", { recursive: true, force: true });
const bundles = await Promise.all([
  build({
    entryPoints: ["src/extension.ts"],
    outfile: "dist/extension.js",
    bundle: true,
    metafile: true,
    platform: "node",
    format: "cjs",
    target: "node20",
    external: ["vscode"],
  }),
  build({
    entryPoints: { main: "webview/main.tsx" },
    outdir: "dist/webview",
    bundle: true,
    metafile: true,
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
  // Nobody can pick this font in Excalidraw, and this old release of it is under the GPL.
  filter: (source) => !source.endsWith("Liberation"),
});
await writeNotices(bundles.map(({ metafile }) => metafile), "ThirdPartyNotices.txt");
