/** Colours for code, also when it does not say which language it is in. */
import hljs from "highlight.js/lib/common";
import dart from "highlight.js/lib/languages/dart";
import dockerfile from "highlight.js/lib/languages/dockerfile";
import powershell from "highlight.js/lib/languages/powershell";
import scala from "highlight.js/lib/languages/scala";

for (const [name, language] of Object.entries({ dart, dockerfile, powershell, scala })) {
  hljs.registerLanguage(name, language);
}
hljs.registerAliases(["python2", "python3", "py2", "py3"], { languageName: "python" });
hljs.registerAliases(["terminal"], { languageName: "bash" });

/** What a guess may choose from. With more languages, short code is often taken for a rare one. */
const LIKELY = "python javascript typescript java csharp cpp go rust php sql bash json xml".split(" ");
/** Guessing tries each of these, so it only looks at the start. */
const GUESS_FROM = 2000;
const MIN_RELEVANCE = 4;

/** Python has few signs that the guess below knows in short code, so these are looked for first. */
const PYTHON = [
  /^\s*(async )?(def|class) \w+.*:\s*(#.*)?$/m,
  /^\s*(if|elif|for|while|with|except|try|else)\b[^{;]*:\s*(#.*)?$/m,
  /^from [\w.]+ import /m,
  /^import [\w.]+( as \w+)?(, [\w.]+)*$/m,
  /^\s*print\(.*\)\s*$/m,
];
const SHELL = /^\s*(\$ )?(sudo|git|npm|npx|yarn|pnpm|pip3?|docker|kubectl|curl|wget|cd|mkdir|brew|apt(-get)?|chmod|ssh|export) \S/;

/** Guesses are kept, because a block is rendered again each time it is scrolled to. */
const guesses = new Map<string, string | undefined>();

export function guessLanguage(code: string): string | undefined {
  const start = code.slice(0, GUESS_FROM);
  if (guesses.has(start)) return guesses.get(start);
  const language = guess(start);
  if (guesses.size > 1000) guesses.clear();
  guesses.set(start, language);
  return language;
}

function guess(code: string): string | undefined {
  if (PYTHON.some((sign) => sign.test(code))) return "python";
  if (SHELL.test(code)) return "bash";
  const { language, relevance } = hljs.highlightAuto(code, LIKELY);
  return relevance >= MIN_RELEVANCE ? language : undefined;
}

/** Returns safe HTML, or nothing to show the code without colours. */
export function highlight(code: string, label: string): string {
  // Labels are also written as "Python 3", "{python}" or "python:main.py".
  const name = /[\w+#-]+/.exec(label)?.[0] ?? guessLanguage(code);
  return name && hljs.getLanguage(name) ? hljs.highlight(code, { language: name }).value : "";
}

/** Lines that are hardly ever code, but are common in markdown. */
const MARKDOWN = /^ {0,3}([-*+] |\d+[.)] |> |\||```|~~~|#{2,6} |\[.+\]\(|!\[)|\*\*\S|\]\(\w/;
const CODE_LINE =
  /[;{}]\s*$|^\s*[\])}]|^\s*(#|\/\/|@\w)|^\s*(import|from|export|def|class|return|const|let|var|function|async|await|public|private|package|func|try|else|raise|throw)\b.*[\w)\]"':;{]$|^\s*(if|elif|for|while|with|except|else|try)\b.*[:{]\s*$|^\s*[\w.[\]"']+(: [\w[\], ]+)? ?[-+*/|]?= ?\S|^\s*(await )?[\w.]+\(.*[\),:{]?\s*$/;

/**
 * Whether markdown is really only code that was pasted without ``` around it. Markdown
 * would join its lines and drop their indentation. It must be clear, so prose never matches.
 */
export function isBareCode(source: string): boolean {
  const lines = source.split("\n").filter((line) => line.trim() !== "");
  if (lines.length < 2 || lines.some((line) => MARKDOWN.test(line))) return false;
  // "# " also starts a heading, so comments alone say nothing.
  const code = lines.filter((line) => CODE_LINE.test(line));
  const sure = code.filter((line) => !/^\s*#/.test(line));
  return sure.length >= 2 && code.length >= lines.length * 0.8 && guessLanguage(source) !== undefined;
}
