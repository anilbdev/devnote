import { expect, test } from "vitest";
import manifest from "../package.json";
import { findTheme, THEMES } from "../src/themes";

test("the setting offers exactly the themes there are", () => {
  const setting = manifest.contributes.configuration.properties["kurukkanNotes.theme"];
  expect(setting.enum).toEqual(THEMES.map(({ id }) => id));
  expect(setting.enumDescriptions).toEqual(THEMES.map(({ detail }) => detail));
  expect(setting.default).toBe(THEMES[0].id);
});

test("an unknown theme is the default", () => {
  expect(findTheme("zen").id).toBe("zen");
  expect(findTheme("later").id).toBe("default");
  expect(findTheme(undefined).id).toBe("default");
});
