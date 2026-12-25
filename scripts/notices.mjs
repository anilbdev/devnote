/** Writes the licences of everything that ends up in the extension to one file. */
import { readdir, readFile, writeFile } from "node:fs/promises";

/** Packages published without their licence file. The texts come from their repositories. */
const MISSING = [
  [/^@excalidraw\/excalidraw$/, "licenses/excalidraw.txt"],
  [/^@radix-ui\//, "licenses/radix-ui.txt"],
  [/^fastdom$/, "licenses/fastdom.txt"],
];

/** `metafiles` are what esbuild reports about each bundle. */
export async function writeNotices(metafiles, file) {
  const inputs = metafiles.flatMap(({ outputs }) =>
    Object.values(outputs).flatMap((output) => Object.keys(output.inputs)),
  );
  const folders = inputs.map((input) => /^.*node_modules\/(?:@[^/]+\/)?[^/]+/.exec(input)?.[0]);
  const packages = new Map();
  for (const folder of new Set(folders.filter(Boolean))) {
    const { name, version } = JSON.parse(await readFile(`${folder}/package.json`, "utf8"));
    packages.set(`${name} ${version}`, await licenseOf(name, folder));
  }
  // Packages with the same text share one entry.
  const byText = Map.groupBy([...packages.keys()].sort(), (name) => packages.get(name));
  const sections = [...byText].map(([text, names]) => `${names.join("\n")}\n\n${text}`);
  sections.push(`Fonts\n\n${await readFile("licenses/fonts.txt", "utf8")}`);
  const line = `\n\n${"-".repeat(80)}\n\n`;
  const intro = "This extension includes the following third-party software and fonts.";
  await writeFile(file, `${[intro, ...sections.map((section) => section.trim())].join(line)}\n`);
}

async function licenseOf(name, folder) {
  const files = await readdir(folder);
  const own = files.filter((file) => /^(licen[sc]e|copying|notice)/i.test(file)).sort();
  const paths = own.map((file) => `${folder}/${file}`);
  if (paths.length === 0) {
    const known = MISSING.find(([pattern]) => pattern.test(name));
    if (!known) throw new Error(`${name} has no licence file. Add its text to licenses/ and scripts/notices.mjs.`);
    paths.push(known[1]);
  }
  const texts = await Promise.all(paths.map((path) => readFile(path, "utf8")));
  return texts.map((text) => text.replaceAll("\r\n", "\n").trim()).join("\n\n");
}
