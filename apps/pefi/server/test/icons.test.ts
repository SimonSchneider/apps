import assert from "node:assert/strict";
import { test } from "node:test";
import type { FetchPublic } from "../../../../server/outside.ts";
import { Person, start } from "../../../../server/testing.ts";
import { app } from "../app.ts";
import { findIcon, iconsOf } from "../icons.ts";

const PNG = "\x89PNG\r\n\x1a\n";
const ICO = "\0\0\x01\0\x01\0";
const SVG = `<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg"/>`;
const dataUrl = (type: string, text: string) => `data:${type};base64,${Buffer.from(text, "latin1").toString("base64")}`;

/** Websites that answer by address, and what they were asked. */
function web(pages: Record<string, string | { to: string } | { status: number }>): { fetchPublic: FetchPublic; asked: string[] } {
  const asked: string[] = [];
  const fetchPublic: FetchPublic = async (url) => {
    asked.push(url.href);
    const page = pages[url.href] ?? { status: 404 };
    if (typeof page === "string") return new Response(Buffer.from(page, "latin1"));
    return "to" in page ? new Response(null, { status: 302, headers: { Location: page.to } }) : new Response("no", { status: page.status });
  };
  return { fetchPublic, asked };
}

test("the icons that a page names, the most fitting first", () => {
  const page = `<!doctype html><head><!-- <link rel="icon" href="/comment.png"> --><script>'<link rel="icon" href="/script.png">'</script>
    <link rel="stylesheet" href="/style.css"><link rel="mask-icon" href="/mask.svg"><link rel="icon" href="data:,">
    <link rel="icon" href="/dark.png" sizes="96x96" media="(prefers-color-scheme: dark)">
    <link rel="shortcut icon" href="/small.ico"><link rel="icon" sizes="48x48" href="/48.png"><link rel="icon" sizes="512x512" href="/512.png">
    <LINK REL="apple-touch-icon" HREF="https://cdn.example.net/touch.png?a=1&amp;b=2"><link rel=icon href=drawn.svg></head><body><link rel="icon" href="/body.png">`;
  assert.deepEqual(
    iconsOf(page, new URL("https://example.com/start/")).map((url) => url.href),
    ["https://example.com/start/drawn.svg", "https://cdn.example.net/touch.png?a=1&b=2", "https://example.com/512.png", "https://example.com/48.png", "https://example.com/small.ico"],
  );
  assert.deepEqual(iconsOf(`<base href="/assets/"><link rel="icon" href="a.png">`, new URL("https://example.com/")).map((url) => url.href), ["https://example.com/assets/a.png"]);
});

test("an icon is what it is, whatever the website says", async () => {
  for (const [body, type] of [[PNG, "image/png"], [ICO, "image/x-icon"], [SVG, "image/svg+xml"]] as const) {
    assert.equal(await findIcon(web({ "https://example.com/": `<link rel="icon" href="/i">`, "https://example.com/i": body }).fetchPublic, "example.com"), dataUrl(type, body));
  }
  // A page in place of an icon, and one that is too large, are passed over.
  const { fetchPublic } = web({
    "https://example.com/": `<link rel="icon" href="/page.svg"><link rel="icon" href="/huge.png" sizes="99x99">`,
    "https://example.com/page.svg": "<!doctype html><html><svg></svg></html>",
    "https://example.com/huge.png": PNG + "x".repeat(100 << 10),
    "https://example.com/favicon.ico": ICO,
  });
  assert.equal(await findIcon(fetchPublic, "example.com"), dataUrl("image/x-icon", ICO));
});

test("a website that names no icon, or doesn't show its page, is asked where browsers look", async () => {
  for (const page of ["<h1>Hello</h1>", { status: 403 }]) {
    assert.equal(await findIcon(web({ "https://example.com/": page, "https://example.com/favicon.ico": ICO }).fetchPublic, "example.com"), dataUrl("image/x-icon", ICO));
  }
});

test("a part for customers has the icon of the website, and not of where it has people sign in", async () => {
  const { fetchPublic } = web({
    "https://my.example.com/": { to: "https://login.example.net/" },
    "https://login.example.net/": `<link rel="icon" href="/login.png">`,
    "https://login.example.net/login.png": PNG + "login",
    "https://example.com/": { to: "https://www.example.com/" },
    "https://www.example.com/": `<link rel="icon" href="/own.png">`,
    "https://www.example.com/own.png": PNG + "own",
  });
  assert.equal(await findIcon(fetchPublic, "my.example.com"), dataUrl("image/png", `${PNG}own`));
});

test("only people who are signed in get icons, of public websites", async () => {
  const { fetchPublic, asked } = web({ "https://example.com/favicon.ico": ICO });
  const server = start(app, {}, { fetchPublic });
  const [anna, anyone] = [new Person(app, server, "Anna"), new Person(app, server)];
  await anyone.call("GET", "/api/icons/example.com", 401);
  for (const host of ["localhost", "127.0.0.1", "[::1]", "example.com:8080", "example.com%2Fpath", "a@example.com", "Example.com"]) await anna.call("GET", `/api/icons/${host}`, 400);
  assert.deepEqual(asked, []);
  assert.deepEqual(await anna.call("GET", "/api/icons/example.com", 200), { icon: dataUrl("image/x-icon", ICO) });
  assert.deepEqual(await anna.call("GET", "/api/icons/none.example", 200), { icon: null });
});
