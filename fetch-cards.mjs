// Gets every active Continuity Partner's card from Supabase (filled from
// Notion by the daily sync), adds anyone in people.json who isn't a
// Continuity Partner (e.g. Sam), and writes cards.json for build.mjs.
// The key below is Supabase's public "publishable" key: it can only call
// public_cards(), which returns what is printed on the cards anyway.
import fs from "node:fs";

const URL = "https://krbglpzujzxyezwowwnn.supabase.co/rest/v1/rpc/public_cards";
const KEY = "sb_publishable_u2JyhP-jJtBaCrELPgkMjQ_AsUwULH9";

const res = await fetch(URL, {
  method: "POST",
  headers: { apikey: KEY, "Content-Type": "application/json" },
  body: "{}",
});
if (!res.ok) throw new Error(`Supabase ${res.status}: ${await res.text()}`);
const cards = await res.json();
// Never publish an empty site because of a hiccup upstream.
if (!Array.isArray(cards) || cards.length === 0) throw new Error("Supabase returned no cards; leaving the site as it is");

const extras = JSON.parse(fs.readFileSync("people.json", "utf8"));
const taken = new Set(cards.map((c) => c.slug));
const all = [...cards, ...extras.filter((e) => !taken.has(e.slug))];
fs.writeFileSync("cards.json", JSON.stringify(all, null, 1));
console.log(`${cards.length} card(s) from Notion, ${all.length - cards.length} from people.json`);
