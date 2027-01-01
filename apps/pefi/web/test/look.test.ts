// Pefi looks like its icon: the accent is the icon's teal, and its mint where
// the look is dark. The browser's bar around the app has the color of the
// page. And what is written or drawn in the accent can be read on every
// surface it is on, in both looks.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const read = (path: string): string => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const css = read("src/ui/base.css");

/** Both values of a color of the look: light and dark. */
function color(name: string): [string, string] {
  const found = new RegExp(`--${name}: light-dark\\((#[0-9a-f]{6}), (#[0-9a-f]{6})\\);`).exec(css);
  assert.ok(found, `--${name} is a light-dark() of two colors`);
  return [found[1]!, found[2]!];
}

const channels = (hex: string): number[] => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16));

/** WCAG's relative luminance, and the contrast of two colors by it. */
function luminance(hex: string): number {
  const [r, g, b] = channels(hex).map((value) => (value / 255 <= 0.03928 ? value / 255 / 12.92 : ((value / 255 + 0.055) / 1.055) ** 2.4)) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a: string, b: string): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (light + 0.05) / (dark + 0.05);
}

/** One color over another, as color-mix() draws a share of it. */
const over = (top: string, under: string, share: number): string =>
  `#${channels(top)
    .map((value, i) => Math.round(value * share + channels(under)[i]! * (1 - share)).toString(16).padStart(2, "0"))
    .join("")}`;

test("the accent is the icon's teal, and its mint in the dark look", () => {
  const icon = read("static/icon.svg");
  const fills = [...icon.matchAll(/fill="(#[0-9a-f]{6})"/g)].map((found) => found[1]);
  assert.deepEqual(color("accent"), [fills[0], fills[1]]);
});

test("the browser's bar and the installed app's start have the color of the page", () => {
  const [light, dark] = color("bg");
  const page = read("static/index.html");
  assert.ok(page.includes(`<meta name="theme-color" content="${light}" media="(prefers-color-scheme: light)" />`));
  assert.ok(page.includes(`<meta name="theme-color" content="${dark}" media="(prefers-color-scheme: dark)" />`));
  const manifest = JSON.parse(read("static/manifest.webmanifest")) as { theme_color: string; background_color: string };
  assert.deepEqual([manifest.theme_color, manifest.background_color], [light, light]);
});

test("the accent can be read on every surface it is on, in both looks", () => {
  const [accent, onAccent, bg, card, notice, track] = ["accent", "on-accent", "bg", "card", "notice", "track"].map(color) as [[string, string], [string, string], [string, string], [string, string], [string, string], [string, string]];
  for (const look of [0, 1] as const) {
    const name = look === 0 ? "light" : "dark";
    // Words and the focus ring, which is 3 px of it: on the page, a card, a note and the track of the tabs.
    for (const [surface, under] of [
      ["the page", bg[look]],
      ["a card", card[look]],
      ["a note", notice[look]],
      ["a track", track[look]],
      // The place that is open, and a row that is new, are a share of the accent itself.
      ["the open place", over(accent[look], bg[look], 0.14)],
      ["a new row", over(accent[look], card[look], 0.08)],
    ] as const) {
      assert.ok(contrast(accent[look], under) >= 4.5, `the accent on ${surface}, ${name}: ${contrast(accent[look], under).toFixed(2)}`);
    }
    // A filled button.
    assert.ok(contrast(onAccent[look], accent[look]) >= 4.5, `on the accent, ${name}`);
    // What explains is still read on the surfaces, which lean towards the accent.
    for (const under of [bg[look], card[look], track[look]]) assert.ok(contrast(color("muted")[look], under) >= 4.5, `muted on ${under}, ${name}`);
  }
});
