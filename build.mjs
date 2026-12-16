// Builds the static card site: dist/<slug>/index.html + dist/<slug>/contact.vcf for every active person.
// Usage: node build.mjs [people.json] [docs]
import fs from "node:fs";
import path from "node:path";

const [peopleFile = "people.json", OUT = "docs"] = process.argv.slice(2);
const DOMAIN = "join.thecontinuity.co";
const RESERVED = new Set(["join", "team", "stats", "login", "admin", "assets", "api", "card", "apply"]);
const NO_PLUS = new Set(["yahoo.com", "ymail.com", "rocketmail.com", "aol.com"]);

const cleanSlug = (s) => String(s || "").toLowerCase().trim().replace(/[^a-z0-9_-]/g, "").slice(0, 60);
const cleanEmail = (s) => String(s || "").trim().toLowerCase();
const digits = (p) => { let d = String(p || "").replace(/\D/g, ""); if (d.length === 10) d = "1" + d; return d; };
function cardEmail(email, override) {
  if (override) return cleanEmail(override);
  const e = cleanEmail(email), [local, domain] = e.split("@");
  if (!local || !domain || local.includes("+") || NO_PLUS.has(domain)) return e;
  return `${local}+continuity@${domain}`;
}
function photoUrl(u) {
  const s = String(u || "").trim();
  const m = s.match(/drive\.google\.com\/(?:file\/d\/|open\?id=|uc\?(?:export=\w+&)?id=)([\w-]{20,})/);
  return m ? `https://drive.google.com/thumbnail?id=${m[1]}&sz=w800` : s;
}
function normalize(r) {
  const slug = cleanSlug(r.slug);
  const status = String(r.status || "active").toLowerCase();
  if (!r.name || !slug || status !== "active" || RESERVED.has(slug)) return null;
  const phone = digits(r.phone);
  return {
    slug, name: r.name.trim(), title: r.title || "", company: r.company || "The Continuity Co.",
    email: cardEmail(r.email, r.card_email), phone, whatsapp: digits(r.whatsapp) || phone,
    linkedin: r.linkedin || "", photo: photoUrl(r.photo_url),
  };
}

// ---- vCard ----
const esc = (s) => String(s || "").replace(/\\/g, "\\\\").replace(/,/g, "\\,").replace(/;/g, "\\;");
const fold = (l) => { if (l.length <= 75) return l; const p = [l.slice(0, 75)]; for (let i = 75; i < l.length; i += 74) p.push(" " + l.slice(i, i + 74)); return p.join("\r\n"); };
function photoLine(p) {
  for (const ext of ["jpg", "jpeg", "png"]) {
    const f = path.join("assets/people", `${p.slug}.${ext}`);
    if (fs.existsSync(f)) {
      const buf = fs.readFileSync(f);
      if (buf.length > 250_000) return null;
      return `PHOTO;ENCODING=b;TYPE=${ext === "png" ? "PNG" : "JPEG"}:${buf.toString("base64")}`;
    }
  }
  return null;
}
function vcard(p) {
  const [first, ...rest] = p.name.split(" ");
  return [
    "BEGIN:VCARD", "VERSION:3.0", `N:${esc(rest.join(" "))};${esc(first)};;;`, `FN:${esc(p.name)}`,
    `ORG:${esc(p.company)}`, p.title && `TITLE:${esc(p.title)}`, p.phone && `TEL;TYPE=CELL:+${p.phone}`,
    p.email && `EMAIL;TYPE=WORK:${p.email}`, `URL:https://${DOMAIN}/${p.slug}`,
    p.linkedin && `X-SOCIALPROFILE;TYPE=linkedin:${p.linkedin}`, photoLine(p), "END:VCARD",
  ].filter(Boolean).map(fold).join("\r\n") + "\r\n";
}

// ---- card page: the full card, minus the parts that need a server ----
let tpl = fs.readFileSync("card.template.html", "utf8");
const must = (re, rep, what) => { if (!re.test(tpl)) throw new Error("template changed: " + what); tpl = tpl.replace(re, rep); };
must(/(<div class="found">\s*)<section>[\s\S]*?<\/section>\s*(<section class="or">)/, "$1$2", "capture section");
must(/<h3>Want to keep the ball in[\s\S]*?<\/h3>/, "<h3>Here's how to reach me.</h3>", "or heading");
must(/function track\(event\) \{[\s\S]*?\n  \}\n/, "function track() {}\n", "track()");
must(/\s*\$\("firstName"\)\.textContent = first;\s*\$\("thanksName"\)\.textContent = first;/, "", "firstName lines");
must(/\s*\$\("fPerson"\)[\s\S]*?\$\("fSource"\)\.value = source;/, "", "form fields");
must(/\$\("saveLink"\)\.href = `[^`]*`;/, '$("saveLink").href = `/${p.slug}/contact.vcf`;', "saveLink");
must(/async function load\(\) \{[\s\S]*?\n  \}\n  load\(\);/,
  `function load() {
    if (window.PERSON) render(window.PERSON); else document.body.classList.add("notfound");
    document.body.classList.remove("loading");
  }
  load();`, "load()");
// drop the lead-form submit handler (the form no longer exists)
must(/\n  const form = \$\("leadForm"\);[\s\S]*?\n  \}\);\n/, "\n", "lead form handler");

const page = (p) => tpl.replace("<script>", `<script>window.PERSON = ${JSON.stringify(p).replace(/</g, "\\u003c")};</script>\n<script>`);

// ---- write ----
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
fs.cpSync("assets", path.join(OUT, "assets"), { recursive: true });
const rows = JSON.parse(fs.readFileSync(peopleFile, "utf8"));
const seen = new Set();
for (const p of rows.map(normalize).filter(Boolean)) {
  if (seen.has(p.slug)) { console.warn("duplicate slug skipped:", p.slug); continue; }
  seen.add(p.slug);
  const dir = path.join(OUT, p.slug);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "index.html"), page(p));
  fs.writeFileSync(path.join(dir, "contact.vcf"), vcard(p));
}
fs.writeFileSync(path.join(OUT, "404.html"), page(null));
fs.writeFileSync(path.join(OUT, "index.html"),
  `<!doctype html><meta charset="utf-8"><meta name="robots" content="noindex"><meta http-equiv="refresh" content="0;url=https://thecontinuity.co"><title>The Continuity Co.</title><a href="https://thecontinuity.co">thecontinuity.co</a>`);
fs.writeFileSync(path.join(OUT, "robots.txt"), "User-agent: *\nDisallow: /\n");
fs.writeFileSync(path.join(OUT, "CNAME"), DOMAIN + "\n");
fs.writeFileSync(path.join(OUT, ".nojekyll"), "");
console.log(`Built ${seen.size} card(s): ${[...seen].join(", ")}`);
