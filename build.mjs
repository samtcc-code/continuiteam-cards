// Builds the static card site: dist/<slug>/index.html + dist/<slug>/contact.vcf for every active person.
// Usage: node build.mjs [people.json] [docs]
import fs from "node:fs";
import path from "node:path";

const [peopleFile = "people.json", OUT = "docs"] = process.argv.slice(2);
const DOMAIN = "join.thecontinuity.co";
const RESERVED = new Set(["join", "team", "stats", "login", "admin", "assets", "api", "card", "apply"]);

const cleanSlug = (s) => String(s || "").toLowerCase().trim().replace(/[^a-z0-9_-]/g, "").slice(0, 60);
const cleanEmail = (s) => String(s || "").trim().toLowerCase();
const digits = (p) => { let d = String(p || "").replace(/\D/g, ""); if (d.length === 10) d = "1" + d; return d; };
function cardEmail(email, override) {
  return cleanEmail(override || email);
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

// ---- card page: the full card. Visits, taps, scans and clicks are counted in
// Supabase; "leave your email" becomes a lead in the partner portal and emails
// the team (Edge Function card-lead). The key is Supabase's public key: it can
// only call card_event(), which ignores anything but known cards and actions.
const SUPABASE = "https://krbglpzujzxyezwowwnn.supabase.co";
const PUBLIC_KEY = "sb_publishable_u2JyhP-jJtBaCrELPgkMjQ_AsUwULH9";
const LEAD_URL = `${SUPABASE}/functions/v1/card-lead`;
let tpl = fs.readFileSync("card.template.html", "utf8");
const must = (re, rep, what) => { if (!re.test(tpl)) throw new Error("template changed: " + what); tpl = tpl.replace(re, rep); };
must(/<!-- Netlify Forms[^>]*-->\s*/, "", "netlify comment");
must(/<form name="card-leads" method="POST" action="\/card.html" data-netlify="true" netlify-honeypot="company_url" id="leadForm">\s*<input type="hidden" name="form-name" value="card-leads" \/>/,
  '<form name="card-leads" id="leadForm">', "form tag");
must(/function track\(event\) \{[\s\S]*?\n  \}\n/, `function track(event) {
    if (!slug) return;
    try {
      fetch(${JSON.stringify(SUPABASE + "/rest/v1/rpc/card_event")}, {
        method: "POST", keepalive: true,
        headers: { apikey: ${JSON.stringify(PUBLIC_KEY)}, "Content-Type": "application/json" },
        body: JSON.stringify({ p_slug: slug, p_kind: event, p_tag: metAt || null })
      }).catch(() => {});
    } catch (e) {}
  }
`, "track()");
must(/\$\("saveLink"\)\.href = `[^`]*`;/, '$("saveLink").href = `/${p.slug}/contact.vcf`;', "saveLink");
must(/async function load\(\) \{[\s\S]*?\n  \}\n  load\(\);/,
  `function load() {
    if (window.PERSON) {
      render(window.PERSON);
      // One visit per browser session: QR codes add ?src=qr, tap cards ?src=nfc.
      const kind = source === "qr" ? "scan" : source === "nfc" ? "tap" : "visit";
      try {
        const k = "seen:" + slug;
        if (!sessionStorage.getItem(k)) { track(kind); sessionStorage.setItem(k, "1"); }
      } catch (e) { track(kind); }
    } else document.body.classList.add("notfound");
    document.body.classList.remove("loading");
  }
  load();`, "load()");
must(/const res = await fetch\("\/card\.html", \{[\s\S]*?\n      \}\);\n      if \(!res\.ok\) throw new Error\(res\.status\);/,
  `const d = Object.fromEntries(new FormData(form));
      const res = await fetch(${JSON.stringify(LEAD_URL)}, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ slug, email: d.email, met_at: metAt, source, company_url: d.company_url || "" })
      });
      if (!res.ok) throw new Error(res.status);`, "form submit");
must(/\s*\/\/ also lands on the member's dashboard[^\n]*\n\s*fetch\("\/\.netlify\/functions\/lead"[\s\S]*?\.catch\(\(\) => \{\}\);/, "", "dashboard lead call");
if (tpl.includes(".netlify")) throw new Error("netlify reference left in template");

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
