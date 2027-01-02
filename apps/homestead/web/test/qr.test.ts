import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { drawing, qrCode } from "../src/qr.ts";

const rows = (text: string) => qrCode(text).map((row) => row.map((dark) => (dark ? "#" : ".")).join(""));

// These are what the package qrcode makes of the same texts.
test("a QR code is as others make it", () => {
  assert.deepEqual(rows("Homestead"), [
    "#######.##....#######",
    "#.....#..###..#.....#",
    "#.###.#..##...#.###.#",
    "#.###.#.##.##.#.###.#",
    "#.###.#.##..#.#.###.#",
    "#.....#.#.##..#.....#",
    "#######.#.#.#.#######",
    "........#####........",
    "#...#.######.#####..#",
    "#.###..##..####.##.#.",
    "###.#.##...#.#..#.##.",
    "#.##....###..#..#....",
    ".#...##..#..##.#...#.",
    "........#.#.#.#.##.##",
    "#######.#...#...#..#.",
    "#.....#...###..##..#.",
    "#.###.#.#.##.###...#.",
    "#.###.#..####..######",
    "#.###.#...##..#.#....",
    "#.....#..##..##......",
    "#######.##..###..#..#",
  ]);
});

const larger: [text: string, size: number, sha256: string][] = [
  ["https://homestead.example.com/guest/ABCDEFGHIJKLMNOPQRSTUVWXYZ", 33, "b98936af79007abd3a4fdcfdfdc4a101ed88b83c5997a7b12f3827f3565ad931"],
  ["x".repeat(213), 57, "5b61c982b56d25234b982f4f8af846b0eceec99e4b8110731fd50415460174a5"],
];
for (const [text, size, sha256] of larger) {
  test(`so is one with ${text.length} letters`, () => {
    const code = rows(text);
    assert.equal(code.length, size);
    assert.equal(createHash("sha256").update(code.join("\n")).digest("hex"), sha256);
  });
}

test("a text that's too long is refused", () => {
  assert.throws(() => qrCode("x".repeat(214)), /too long/);
});

test("the drawing has each row's dark parts", () => {
  assert.equal(drawing([[true, true, false, true], [false, false, true, false]]), "M0 0h2v1h-2zM3 0h1v1h-1zM2 1h1v1h-1z");
});
