// Click-through test of the cheat sheet gallery + members page against the local preview server (127.0.0.1:8765),
// using the localStorage mock backend (?mock=1). Run: node ui_test.mjs
import puppeteer from "puppeteer-core";
const BASE = process.env.BASE || "http://127.0.0.1:8765";
const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) process.exitCode = 1; };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const br = await puppeteer.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox"], headless: "new" });
const pg = await br.newPage(); await pg.setViewport({ width: 1280, height: 900 });
const errs = [], reqs = [];
pg.on("pageerror", (e) => errs.push(e.message)); pg.on("dialog", (d) => d.accept());
pg.on("request", (r) => reqs.push(r.url()));
const go = async (p) => { await pg.goto(BASE + p, { waitUntil: "networkidle0" }); await wait(300); };
const T = (sel) => pg.$eval(sel, (e) => e.textContent.trim());
const lib = (await (await fetch(BASE + "/library.json")).json()).sheets;
const guides = (await (await fetch(BASE + "/members/guides.json")).json()).guides;

// ---------- 1. gallery, signed-out (accounts enabled) ----------
await go("/cheatsheets.html");
ok((await pg.$$(".gtile")).length === lib.length && lib.length === 80, `gallery shows all ${lib.length} cheat sheets`);
ok(await T("#gallery-count") === "38 cheat sheets · newest first", "count line");
const order = await pg.$$eval(".ggroup", (gs) => gs.map((g) => [g.querySelector("h3").textContent.trim(), [...g.querySelectorAll(".gtile h3")].map((h) => h.textContent.trim())]));
ok(order.length === 2 && order.every(([, t]) => t.length === 3), "two quest series, 3 parts each");
ok(order.every(([, t]) => t[0].includes("Part 1") && t[1].includes("Part 2") && t[2].includes("Part 3")), "series parts are in order 1, 2, 3");
const firstTitles = await pg.$$eval("#gallery > *", (x) => x.slice(0, 2).map((e) => e.querySelector("h3").textContent));
ok(firstTitles[0].startsWith("Druthers State Bank"), "newest sheet (t53) is first");
ok(await pg.$$eval(".gtile img", (im) => im.every((i) => i.alt.length > 10 && i.width && i.getAttribute("height") && ["lazy", "eager"].includes(i.loading) && i.srcset.includes("200w"))), "every tile: alt text, width/height, lazy (first two eager for LCP), srcset");
await pg.click('[data-cat="safes"]'); await wait(100);
const safes = lib.filter((s) => s.category === "safes").length;
ok((await pg.$$(".gtile")).length === safes, `Safes filter shows ${safes}`);
await pg.click('[data-cat="all"]'); await pg.type("#q", "emerus"); await wait(150);
ok((await pg.$$(".gtile")).length === 2, "search 'emerus' finds 2");
await pg.$eval("#q", (e) => { e.value = ""; e.dispatchEvent(new Event("input")); });
await pg.click(".gtile__thumb"); await wait(300);
const lbSrc = await pg.$eval("#lightbox-img", (i) => i.getAttribute("src"));
ok(await pg.$eval("#lightbox", (d) => d.open) && /-540\.webp$/.test(lbSrc), "lightbox opens with the public 540px preview");
ok(await pg.$eval("#lightbox-dl", (b) => !b.disabled && /free download/i.test(b.textContent)), "signed out: lightbox offers Free download");
await pg.keyboard.press("ArrowRight"); await wait(100);
ok((await pg.$eval("#lightbox-title", (e) => e.textContent)) !== lib[0].title, "lightbox next arrow moves on");
ok(!reqs.some((u) => /\/assets\/cheatsheets\/|\.jpg(\?|$)/.test(u) && /sheet/.test(u)), "no full-size cheat sheet JPG is requested or shipped on the page");
ok(/log in|sign up/i.test(await pg.$eval("#acct", (e) => e.textContent)), "signed out: header shows Log in / Sign up");

// ---------- 2. home ----------
await go("/");
ok((await pg.$$(".sheet")).length === 4 && await pg.$eval(".sheet h3", (h, t) => h.textContent === t, lib[0].title), "home shows only the 4 newest sheets (newest first)");
ok((await pg.$$(".pin")).length === 4, "home map has 4 pins (same 4 sheets)");
ok(await pg.$eval("#sheets-more", (a) => a.getAttribute("href") === "/cheatsheets.html" && a.textContent.trim() === "See all 80 cheat sheets →") && await pg.$eval("#sheets-more", (a) => a.getBoundingClientRect().top > document.querySelector(".sheets").getBoundingClientRect().bottom), "home: 'See all 80 cheat sheets →' button sits below the 4 cards and goes to the gallery");
ok((await T("[data-count]")) === "80", "hero counter = 38");
await go("/?mock=1");
await pg.click(".sheet__thumb"); await wait(300);
ok(await pg.$eval("#lightbox-dl", (b) => /free download/i.test(b.textContent)), "home lightbox: Free download button");
const slugOnHome = await pg.$eval("#lightbox-dl", (b) => b.dataset.slug);
await pg.click("#lightbox-dl"); await wait(600);
ok(pg.url().includes("#mock-sheet-download-" + slugOnHome), "signed out: Free download on home downloads the full-size sheet (no account)");
ok(!(await pg.content()).match(/LunarGaming|Jonstyle|DPJ/), "no creator names in the page");

// ---------- 3. mock accounts: cheat sheet gate ----------
await go("/cheatsheets.html?mock=1"); await pg.evaluate(() => localStorage.clear()); await go("/cheatsheets.html?mock=1");
await pg.click(".gtile__thumb"); await wait(200);
ok(await pg.$eval("#lightbox-dl", (b) => /free download/i.test(b.textContent) && !b.disabled), "signed out: lightbox offers Free download");
await pg.click("#lightbox-dl"); await wait(300);
ok(pg.url().includes("#mock-sheet-download-") && !(await pg.$eval("#dlg-signup", (d) => d.open)), "signed out: cheat sheet downloads right away, no account asked");
await pg.evaluate(() => document.getElementById("lightbox").close()); await pg.click("#acct [data-action=signup]"); await wait(300);   // sign up from the header instead
await pg.type("[name=first_name]", "Test"); await pg.type("[name=last_name]", "Player");
await pg.type("#form-signup [name=email]", "t@example.com"); await pg.type("#form-signup [name=password]", "hunter22pw");
await pg.click("#form-signup [type=submit]"); await wait(200);
ok((await T("#form-signup .form-msg")).includes("Terms"), "terms box is required");
ok(await pg.$eval("[name=newsletter]", (e) => e.checked), "weekly-email box is checked by default");
await pg.click("[name=terms]"); await pg.click("#form-signup [type=submit]"); await wait(600);
await pg.evaluate(() => { history.replaceState(null, "", location.pathname + location.search); });
ok((await pg.evaluate(() => (JSON.parse(localStorage.getItem("owo-mock-db")).giftLog || []).length)) === 1, "sign-up: one random guide gift email is queued for the new member");
await go("/cheatsheets.html?mock=1");
ok((await pg.$eval("#acct", (e) => e.textContent)).includes("Signed in as"), "stays signed in");
await pg.click(".gtile__thumb"); await wait(200);
ok(await pg.$eval("#lightbox-dl", (b) => /free download/i.test(b.textContent)), "signed in: Free download");
await pg.click("#lightbox-dl"); await wait(500);
ok(pg.url().includes("#mock-sheet-download-"), "signed in free member can download full-size sheet");

// ---------- 4. mock: free member on members page ----------
await go("/members.html?mock=1");
ok((await T("#status")).includes("5 of 5</b> free guide downloads left") || (await T("#status")).includes("free guide downloads left this week"), "free: status shows the 5-a-week downloads left");
const label = await pg.$eval("[data-dl]", (b) => b.textContent);
ok(label === "Download", "free: guide button is 'Download'");
const g2 = guides.find((g) => g.slug.startsWith("t30-")) || guides[5];
for (let i = 0; i < 5; i++) { await pg.evaluate(() => { history.replaceState(null, "", location.pathname + location.search); }); await pg.click(`[data-dl="${guides[i].slug}"]`); await wait(400); }
ok(pg.url().includes("#mock-download-") && (await T("#status")).includes("0 of 5"), "free: 5 guide downloads this week work (sign-up gift not counted)");
await pg.click(`[data-dl="${g2.slug}"]`); await wait(400);
ok(await pg.$eval("#dlg-members", (d) => d.open), "free: 6th download this week opens the limit dialog");
await pg.keyboard.press("Escape"); await wait(200);
const direct = await pg.evaluate(() => OWOAuth.invoke("get-guide-url", { slug: "x" }));
ok(direct.code === "limit", "free: 6th site PDF download is refused (limit)");
await pg.click("#mock-tools [data-action=mock-weekly]"); await wait(300);
let n = await T("#notice"); ok(n.includes("MOCK EMAIL"), "weekly Monday job still sends a guide email");
const tok = n.match(/pdf=([0-9a-f-]{36})/)[1];
await pg.click("#mock-tools [data-action=mock-weekly]"); await wait(300);
n = await T("#notice"); const newest = [...guides].sort((a, b) => parseInt(b.slug.slice(1)) - parseInt(a.slug.slice(1)))[0];
ok(n.includes(newest.title), "next week with no pick: newest guide not yet sent");
await go(`/members.html?mock=1&pdf=${tok}`); await wait(500);
ok(pg.url().includes("#mock-weekly-download-"), "email link redeems to the PDF");
await go("/members.html?mock=1");
await pg.click("#weekly-toggle"); await wait(300);
ok((await T("#notice")).includes("off"), "unsubscribe toggle turns the weekly email off");
await pg.click("#mock-tools [data-action=mock-weekly]"); await wait(300);
ok((await T("#notice")).includes("unsubscribed"), "unsubscribed member gets no email");
await pg.click("#weekly-toggle"); await wait(300);
// "new PDF just dropped" email (free)
await pg.click("#mock-tools [data-action=mock-drop]"); await wait(300);
n = await T("#notice"); ok(n.includes("MOCK EMAIL (free)") && n.includes("pick="), "drop email (free): notice + make-it-my-weekly-pick link");
await pg.click("#mock-tools [data-action=mock-drop]"); await wait(300);
ok((await T("#notice")).includes("never twice"), "drop email: never sent twice for the same PDF");
const pickSlug = n.match(/pick=([a-z0-9-]+)#/)[1];
await go(`/members.html?mock=1&pick=${pickSlug}`); await wait(300);
ok((await T("#notice")).includes("Tap Download to grab it") && await pg.$eval(`#guide-${pickSlug}`, (e) => e.classList.contains("is-hit")), "pick link highlights the new guide for a free member");

// ---------- 5. mock: paid member ----------
await pg.click(".tier--hot [data-action=unlimited]"); await wait(800);
await go("/members.html?mock=1&upgraded=1"); await wait(500);
ok((await T("#status")).includes("Member"), "paid: Member badge after checkout");
ok(await pg.$eval("[data-dl]", (b) => b.textContent === "Download"), "paid: guide buttons say Download");
for (let i = 0; i < 4; i++) { await pg.evaluate((s) => { location.hash = ""; }, 0); await pg.click(`[data-dl="${guides[i].slug}"]`); await wait(300); }
ok(pg.url().includes("#mock-download-") && !(await pg.$eval("#dlg-members", (d) => d.open)), "paid: unlimited downloads, no limit dialog");
await pg.click("#mock-tools [data-action=mock-weekly]"); await wait(300);
ok((await T("#notice")).includes("Members aren't"), "paid: not in the free weekly email");
await pg.evaluate(() => { const d = JSON.parse(localStorage.getItem("owo-mock-db")); d.drops = []; localStorage.setItem("owo-mock-db", JSON.stringify(d)); });  // as if a newer PDF dropped
await pg.click("#mock-tools [data-action=mock-drop]"); await wait(300);
n = await T("#notice"); ok(n.includes("MOCK EMAIL (member)") && n.includes("pdf="), "drop email (paid): direct link to the PDF");
await go(`/members.html?mock=1&pdf=${n.match(/pdf=([0-9a-f-]{36})/)[1]}`); await wait(500);
ok(pg.url().includes("#mock-weekly-download-"), "paid drop link redeems to the PDF");
await go("/members.html?mock=1");
ok(await pg.$eval("#weekly-toggle", (c) => c.checked) && (await T("#status")).includes("Email me when a new PDF drops"), "paid: members-page toggle for new-PDF emails");
await pg.click("[data-action=manage]"); await wait(800);
await go("/members.html?mock=1");
ok((await T("#status")).includes("Free") && await pg.$eval("[data-dl]", (b) => b.textContent === "Download"), "after cancel: back to Free");

ok(errs.length === 0, "no page errors" + (errs.length ? ": " + errs.join(" | ") : ""));
await br.close();
