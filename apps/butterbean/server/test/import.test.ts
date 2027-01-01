import assert from "node:assert/strict";
import { test } from "node:test";
import type { FetchPublic } from "../../../../server/outside.ts";
import { Person, start } from "../../../../server/testing.ts";
import { app } from "../app.ts";
import { importPhoto, importRecipe } from "../import/fetch.ts";
import { minutes, readPage } from "../import/page.ts";

const address = new URL("https://www.example.se/recept/bullar");
const read = (page: string) => {
  const recipe = readPage(page, address);
  assert.ok(recipe, "no recipe found");
  return recipe;
};

test("a full recipe", () => {
  // The mistakes are on purpose: a line break in a string, double escaping.
  const got = read(`<html><head><meta property="og:site_name" content="Mat &amp; Gl&auml;dje">
<script type="application/ld+json">{"@type":"WebSite","name":"x"}</script>
<script async type='application/ld+json' data-x="1">
{"@context":"https://schema.org","@graph":[{"@type":"BreadcrumbList"},{"@type":["Recipe","NewsArticle"],
"name":"Kanelbullar &amp;amp; kaffe","description":"<p>Mjuka
 bullar.</p><p>Goda.</p>","image":[{"@type":"ImageObject","url":"/img/b.jpg"}],
"recipeYield":["20","20 bullar"],"prepTime":"PT1H","totalTime":"P0DT1H30M",
"recipeCategory":"Fika","recipeCuisine":["Svenskt"],"keywords":"bullar, fika,jäst",
"recipeIngredient":["2&nbsp;dl  mjölk","½ tsk salt",""," 5 dl vetemjöl"],
"recipeInstructions":[{"@type":"HowToSection","name":"Deg","itemListElement":[{"@type":"HowToStep","name":"Blanda","text":"Blanda allt."},{"@type":"HowToStep","text":"Jäs."}]},
{"@type":"HowToSection","name":"Bak","itemListElement":[{"@type":"HowToStep","text":"Grädda i 225&deg;."}]}],
"nutrition":{"@type":"NutritionInformation","calories":"210 kcal","fatContent":"7 g"}}]}
</script></head></html>`);
  assert.deepEqual(got, {
    title: "Kanelbullar & kaffe",
    description: "Mjuka bullar.\nGoda.",
    servings: "20 bullar",
    prepMinutes: 60,
    cookMinutes: 30,
    ingredients: ["2 dl mjölk", "½ tsk salt", "5 dl vetemjöl"],
    steps: [{ text: "Deg", heading: true }, { text: "Blanda allt.", heading: false }, { text: "Jäs.", heading: false }, { text: "Bak", heading: true }, { text: "Grädda i 225°.", heading: false }],
    tags: ["Fika", "Svenskt", "bullar", "jäst"],
    nutrition: "Energy: 210 kcal\nFat: 7 g",
    sourceName: "Mat & Glädje",
    sourceUrl: "https://www.example.se/recept/bullar",
    photoUrl: "https://www.example.se/img/b.jpg",
  });
});

const script = (s: string) => `<script type="application/ld+json">${s}</script>`;
const steps = (page: string) => read(page).steps.map((s) => s.text).join("|");

test("instructions as HTML, and as lines and lists", () => {
  assert.equal(steps(script(`{"@type":"Recipe","name":"A","recipeInstructions":"<ol><li>Chop.</li><li>Fry at &lt; 200.</li></ol>"}`)), "Chop.|Fry at < 200.");
  assert.equal(steps(script(`[{"@type":"http://schema.org/Recipe","name":"A","recipeInstructions":[["Chop.\\nFry."],"Eat.",{"@type":"ItemList","itemListElement":["Rest."]}]}]`)), "Chop.|Fry.|Eat.|Rest.");
});

test("the fullest of several recipes", () => {
  const r = read(script(`{"@type":"Recipe","name":"Teaser","recipeIngredient":["1 egg"]}`) + script(`{"@type":"WebPage","mainEntity":{"@type":"Recipe","name":"Main","recipeYield":4,"recipeIngredient":["1 egg","2 eggs"]}}`));
  assert.deepEqual([r.title, r.servings], ["Main", "4"]);
});

test("broken data next to good data, unsafe photos, and a name alone", () => {
  assert.equal(read(script(`{"@type":`) + script(`<!-- {"@type":"Recipe","name":"A","ingredients":"1 egg"}; -->`)).ingredients.length, 1);
  assert.equal(read(script(`{"@type":"Recipe","name":"A","image":"javascript:alert(1)","recipeIngredient":["x"]}`)).photoUrl, "");
  assert.equal(readPage(script(`{"@type":"Recipe","name":"A"}`), address), undefined);
});

test("microdata", () => {
  // Built like the pages of undertian.com: the JSON-LD has no recipe, the
  // attributes aren't always apart, and there are scripts in between.
  assert.deepEqual(read(`<html><head><title>A <b itemprop="name">title</title>
<script type="application/ld+json">{"@graph":[{"@type":"WebPage","name":"Gryta"}]}</script></head><body>
<!-- <div itemscope itemtype="http://schema.org/Recipe"> --><div itemscope itemtype="http://schema.org/WebPage">
<article class="recept" itemscope itemtype="http://schema.org/Recipe">
<svg><path d="M1 1"/></svg><img src="/img/g.jpg?a=1&amp;b=2" alt="Gryta > soppa"itemprop="image" >
<h1 itemprop="name">Gryta &amp; ris</h1>
<a href="/tag/1"><span itemprop="recipeCuisine">Vegetariskt</span></a><a href="/tag/2" itemprop="recipeCuisine">Veganskt</a>
<span itemprop="cookTime" content="PT30M"> 30 min </span><time itemprop=prepTime datetime=PT10M>10 min</time>
<meta itemprop="recipeYield" content="4 portioner">
<div itemprop="description"><p>En riktig
 storfavorit!<b><br />
</b></p><script>if (a < b) document.write("<p>no</p>")</script></div>
<div itemprop="recipeInstructions"><p>Koka riset.</p>
<p>Hacka lök<br>och vitlök.</div>
<div style="display: none"><span itemprop="recipeIngredient">4 port ris</span><span itemprop="recipeIngredient">  Salt</span>
<div itemprop="nutrition" itemscope itemtype="http://schema.org/NutritionInformation"><span itemprop="calories">400 kcal</span></div>
<div itemprop="author" itemscope itemtype="https://schema.org/Person"><span itemprop="name">Someone</span></div></div>
<div itemscope itemtype="http://schema.org/Recipe"><span itemprop="name">Another</span><span itemprop="recipeIngredient">1 ägg</span></div>
</article></div></body></html>`), {
    title: "Gryta & ris",
    description: "En riktig storfavorit!",
    servings: "4 portioner",
    prepMinutes: 10,
    cookMinutes: 30,
    ingredients: ["4 port ris", "Salt"],
    steps: [{ text: "Koka riset.", heading: false }, { text: "Hacka lök", heading: false }, { text: "och vitlök.", heading: false }],
    tags: ["Vegetariskt", "Veganskt"],
    nutrition: "Energy: 400 kcal",
    sourceName: "example.se",
    sourceUrl: "https://www.example.se/recept/bullar",
    photoUrl: "https://www.example.se/img/g.jpg?a=1&b=2",
  });
  assert.equal(steps(`<div itemscope itemtype="https://schema.org/Recipe"><p itemprop="name">A</p><ol>
<li itemprop="recipeInstructions" itemscope itemtype="https://schema.org/HowToStep"><span itemprop="text">Chop.</span></li>
<li itemprop="recipeInstructions" itemscope itemtype="https://schema.org/HowToStep">Fry.</li></ol>`), "Chop.|Fry.");
});

test("portions in a script", () => {
  const settings = `<script>
	window.recipeSettings = {
		ingredients: [{"part_name":"","part":[{"amount":"2","unit":"port","type":"ris","alternative":false}]}],
		multiplier: 4,
		unit: "portioner",
		unitSingle: "portion",
		steps: null                    }
	</script>`;
  const recipe = `<div itemscope itemtype="http://schema.org/Recipe"><b itemprop="name">A</b><b itemprop="recipeIngredient">2 port ris</b>`;
  assert.equal(read(recipe + settings).servings, "4 portioner");
  // What the recipe states goes first.
  assert.equal(read(`${recipe}<b itemprop="recipeYield">6 bitar</b>${settings}`).servings, "6 bitar");
});

// Each is as long as a page may be.
test("no page takes long", () => {
  const recipe = `<div itemscope itemtype="https://schema.org/Recipe">`;
  const json = (value: string) => script(`{"@type":"Recipe","name":"A","recipeIngredient":["x"],"description":${value}}`);
  const fill = (part: string, before = recipe) => before + part.repeat((5 << 20) / part.length);
  for (const [name, page] of Object.entries({
    deep: fill(`<b itemprop="name">x`),
    "many nested": fill(recipe + `<b itemprop="name">`.repeat(400) + "x".repeat(2000) + "</b>".repeat(400) + "</div>"),
    "many names for one thing": `<div itemscope itemtype="x" itemprop="a b c d e f g h i j k l m n o p q r s t">`.repeat(400),
    "unclosed comments": fill("<!--<b>"),
    "unclosed quotes": fill(`<a "<b>`),
    "unclosed values": fill(`<a b="`),
    "unclosed tags": fill("<a "),
    "unclosed scripts": fill("<script>"),
    "closed scripts": fill("<script></script>"),
    "nothing but starts": fill("<"),
    "closing what isn't open": fill("</z>", `${recipe}${"<b>".repeat(500)}`),
    "settings again and again": fill(" window.recipeSettings = multiplier: 1", `${recipe}<b itemprop="name">A</b><b itemprop="recipeIngredient">x</b>`),
    "breaks in a text": json(JSON.stringify(fill("<br", ""))),
    "spaces in a text": json(JSON.stringify(fill(" ", "<"))),
    "codes in a text": json(JSON.stringify(fill("&amp;", ""))),
    "lists in lists": json(fill("[", "") + fill("]", "")),
  })) {
    const before = performance.now();
    readPage(page, address);
    const ms = performance.now() - before;
    assert.ok(ms < 5000, `${name} took ${Math.round(ms)} ms`);
  }
});

test("durations", () => {
  for (const [text, want] of Object.entries({ PT45M: 45, PT1H30M: 90, P0DT0H20M0S: 20, PT90M: 90, P1D: 1440, "PT1.5H": 90, PT: 0, "45 min": 0, "": 0 })) assert.equal(minutes(text), want, text);
});

/** A website that answers by path. */
const site = (pages: Record<string, { status?: number; type?: string; to?: string; body?: BodyInit }>): FetchPublic => async (url) => {
  const { status = 200, type = "text/html", to, body = "" } = pages[url.pathname] ?? { status: 404 };
  return new Response(body, { status, headers: { "Content-Type": type, ...(to && { Location: to }) } });
};
const notAnAddress = "That isn’t a web address.";
const unreachable = "Couldn’t open that page. Check the address, or try again later.";

test("what isn't a web address is turned down", async () => {
  for (const text of ["", "file:///etc/passwd", "ftp://example.com/x", "gopher://example.com", "http://", "https://user:pw@example.com/", "http://a b/"]) {
    await assert.rejects(importRecipe(site({}), text), { message: notAnAddress, status: 422 }, text);
  }
});

test("recipes are found where an address leads", async () => {
  const web = site({
    "/ok": { type: "text/html; charset=utf-8", body: script(`{"@type":"Recipe","name":"Soup","recipeIngredient":["water"]}`) },
    "/plain": { body: "<h1>Hello</h1>" },
    "/pdf": { type: "application/pdf", body: "%PDF" },
    "/forbidden": { status: 403 },
    "/moved": { status: 301, to: "/ok" },
    "/loop": { status: 302, to: "/loop" },
    "/file": { status: 302, to: "file:///etc/passwd" },
  });
  const noRecipe = "There’s no recipe on that page that Butterbean can read. You can paste the page instead.";
  for (const [path, message] of Object.entries({ "/plain": noRecipe, "/pdf": noRecipe, "/forbidden": "That website doesn’t let Butterbean in. You can paste the page instead.", "/missing": unreachable, "/loop": unreachable, "/file": unreachable })) {
    await assert.rejects(importRecipe(web, `https://food.example${path}`), { message, status: 422 }, path);
  }
  for (const path of ["/ok", "/moved"]) {
    const { title, sourceUrl, sourceName } = await importRecipe(web, ` food.example${path} `);
    assert.deepEqual({ title, sourceUrl, sourceName }, { title: "Soup", sourceUrl: "https://food.example/ok", sourceName: "food.example" });
  }
});

test("photos are what they are, whatever the website says", async () => {
  const bytes = (text: string) => Buffer.from(text, "latin1");
  const files = { "/a.jpg": "\xff\xd8\xff\xe0 jpeg", "/a.webp": "RIFF\0\0\0\0WEBPVP8 ", "/a.avif": "\0\0\0 ftypavif", "/a.svg": "<svg xmlns='http://www.w3.org/2000/svg'><script/></svg>", "/page": "<html>", "/huge": `\xff\xd8\xff${"x".repeat(15 << 20)}` };
  const pages = site(Object.fromEntries(Object.entries(files).map(([path, text]) => [path, { type: "image/jpeg", body: bytes(text) }])));
  const web: FetchPublic = (url, headers, signal) => {
    assert.match(headers["Accept"]!, /\*\/\*/); // or undertian.com refuses
    return pages(url, headers, signal);
  };
  for (const [path, want] of Object.entries({ "/a.jpg": "image/jpeg", "/a.webp": "image/webp", "/a.avif": "image/avif" })) {
    const { data, type } = await importPhoto(web, `https://food.example${path}`);
    assert.equal(type, want);
    assert.deepEqual(Buffer.from(data), bytes(files[path as "/page"]));
  }
  for (const path of ["/a.svg", "/page", "/huge"]) await assert.rejects(importPhoto(web, `https://food.example${path}`), { message: "There’s no photo at that address." }, path);
});

test("only people who are signed in can import", async () => {
  const server = start(app, {}, { fetchPublic: site({ "/ok": { body: script(`{"@type":"Recipe","name":"Soup","recipeIngredient":["water"]}`) }, "/a.jpg": { body: Buffer.from([0xff, 0xd8, 0xff]) } }) });
  const [anna, anyone] = [new Person(app, server, "Anna"), new Person(app, server)];
  await anyone.call("POST", "/api/import", 401, { url: "https://food.example/ok" });
  assert.equal((await anna.call<{ title: string }>("POST", "/api/import", 200, { url: "https://food.example/ok" })).title, "Soup");
  assert.deepEqual(await anna.call("POST", "/api/import", 422, { url: "https://food.example/nope" }), { error: unreachable });
  const photo = await anna.request("POST", "/api/import/photo", JSON.stringify({ url: "https://food.example/a.jpg" }));
  assert.deepEqual([photo.headers.get("Content-Type"), (await photo.bytes()).length], ["image/jpeg", 3]);
  await anna.call("POST", "/api/import/photo", 422, { url: "https://food.example/x.png" });
});
