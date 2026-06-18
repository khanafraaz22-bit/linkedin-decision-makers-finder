import http from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";

const rootDir = fileURLToPath(new URL(".", import.meta.url));
const publicDir = join(rootDir, "public");

// ── Load .env ────────────────────────────────────────────────────────────────
async function loadEnv() {
  try {
    const text = await readFile(join(rootDir, ".env"), "utf8");
    for (const line of text.split(/\r?\n/)) {
      const match = line.match(/^\s*([\w.-]+)\s*=\s*(.*)\s*$/);
      if (!match || match[1].startsWith("#")) continue;
      const [, key, raw] = match;
      if (!process.env[key]) process.env[key] = raw.replace(/^["']|["']$/g, "");
    }
  } catch { /* .env is optional in production */ }
}

await loadEnv();

const PORT = Number(process.env.PORT || 3000);

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css":  "text/css; charset=utf-8",
  ".js":   "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg":  "image/svg+xml"
};

// ── Helpers ───────────────────────────────────────────────────────────────────
function sendJson(res, status, body) {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(body));
}

function clean(str = "") {
  return str.replace(/\s+/g, " ").replace(/\s+-\s+LinkedIn.*$/i, "").trim();
}

function normalizeProfileUrl(raw = "") {
  try {
    const u = new URL(raw);
    if (!u.hostname.toLowerCase().endsWith("linkedin.com")) return null;
    if (!u.pathname.toLowerCase().startsWith("/in/")) return null;
    u.search = "";
    u.hash = "";
    return u.toString();
  } catch { return null; }
}

function parseTitleAndName(rawTitle = "") {
  const parts = clean(rawTitle).split(/\s[-|]\s/).map(clean).filter(Boolean);
  return { name: parts[0] || "LinkedIn Profile", role: parts.slice(1).join(" – ") };
}

const ROLE_REGEX = /\b(ceo|chief executive officer|founder|co[-\s]?founder|owner|president|cfo|chief financial officer|coo|chief operating officer|cto|chief technology officer|cio|chief information officer|cmo|chief marketing officer|chief revenue officer|cro|vp|vice president|managing director|director|partner)\b[^.|,\n]*/i;

function inferRole(item) {
  const { role } = parseTitleAndName(item.title);
  if (role) return role;
  const m = clean(item.snippet || "").match(ROLE_REGEX);
  return m ? clean(m[0]) : "Senior Leader";
}

const EXEC_TERMS = ["ceo","chief executive officer","founder","co-founder","cofounder","owner","president","cfo","chief financial officer","coo","chief operating officer","cto","chief technology officer","cmo","chief marketing officer","vp","vice president","managing director","director","partner"];

function scoreResult(item, company) {
  const hay = `${item.name} ${item.role} ${item.snippet}`.toLowerCase();
  const companyTokens = company.toLowerCase().split(/\W+/).filter(t => t.length > 2);

  // Must mention the company name in snippet or title to be valid
  const mentionsCompany = companyTokens.some(token => hay.includes(token));
  if (!mentionsCompany) return -1; // disqualify if company not mentioned at all

  return EXEC_TERMS.reduce((s, t) => s + (hay.includes(t) ? 10 : 0), 0)
       + companyTokens.reduce((s, t) => s + (hay.includes(t) ? 5 : 0), 0);
}

function mapItem(item, company) {
  const profileUrl = normalizeProfileUrl(item.link);
  if (!profileUrl) return null;
  const { name } = parseTitleAndName(item.title);
  const role = inferRole(item);
  const snippet = clean(item.snippet || "");
  const _score = scoreResult({ name, role, snippet }, company);
  if (_score < 0) return null; // drop results that don't mention the company
  return { name, role, profileUrl, snippet, _score };
}

// ── Company Info ──────────────────────────────────────────────────────────────
async function fetchCompanyInfo(company, apiKey) {
  const params = new URLSearchParams({
    api_key: apiKey,
    engine: "google",
    q: `${company} company`,
    num: "3"
  });

  const res = await fetch(`https://serpapi.com/search.json?${params}`);
  const payload = await res.json().catch(() => ({}));
  if (!res.ok || payload.error) return null;

  const kg = payload.knowledge_graph;

  // Pull every useful field from the knowledge graph
  if (kg) {
    // Extract all key-value attributes SerpApi returns
    const attrs = {};
    if (Array.isArray(kg.profiles)) {
      kg.profiles.forEach(p => { if (p.name && p.link) attrs[p.name] = p.link; });
    }

    return {
      name:           kg.title || company,
      description:    kg.description || null,
      type:           kg.type || null,
      founded:        kg.founded || kg["founded"] || null,
      headquarters:   kg.headquarters || null,
      ceo:            kg.ceo || null,
      revenue:        kg.revenue || null,
      employees:      kg.number_of_employees || kg.employees || null,
      parent:         kg.parent_organization || null,
      subsidiaries:   Array.isArray(kg.subsidiaries)
                        ? kg.subsidiaries.map(s => s.name || s).slice(0, 5).join(", ")
                        : null,
      founders:       Array.isArray(kg.founders)
                        ? kg.founders.map(f => f.name || f).join(", ")
                        : kg.founders || null,
      stock:          kg.stock || null,
      industry:       kg.industry || null,
      products:       Array.isArray(kg.products)
                        ? kg.products.map(p => p.name || p).slice(0, 5).join(", ")
                        : null,
      website:        kg.website || null,
      logo:           kg.header_images?.[0]?.image || null,
    };
  }

  // Fallback: stitch together snippets from top organic results
  const snippets = (payload.organic_results || [])
    .slice(0, 3)
    .map(r => clean(r.snippet || ""))
    .filter(Boolean)
    .join(" ");

  if (snippets) {
    return {
      name: company,
      description: snippets,
      type: null, founded: null, headquarters: null, ceo: null,
      revenue: null, employees: null, parent: null, subsidiaries: null,
      founders: null, stock: null, industry: null, products: null,
      website: null, logo: null,
    };
  }

  return null;
}

// ── Main Search ───────────────────────────────────────────────────────────────
async function findDecisionMakers(company) {
  const apiKey = process.env.SERPAPI_KEY;
  if (!apiKey) throw Object.assign(new Error("Missing SERPAPI_KEY in .env"), { status: 500 });

  // Tighter query — forces company name AND executive title in the same profile
  const query = `site:linkedin.com/in "${company}" (CEO OR CFO OR Founder OR COO OR CTO OR President OR "Managing Director" OR "Chief Executive" OR "Chief Financial" OR "Chief Operating" OR "Chief Technology")`;

  const [companyInfo, peoplePayload] = await Promise.all([
    fetchCompanyInfo(company, apiKey),
    (async () => {
      const params = new URLSearchParams({ api_key: apiKey, engine: "google", q: query, num: "10" });
      const res = await fetch(`https://serpapi.com/search.json?${params}`);
      return res.json().catch(() => ({}));
    })()
  ]);

  if (peoplePayload.error) {
    throw Object.assign(new Error(peoplePayload.error || "SerpApi request failed."), { status: 500 });
  }

  const seen = new Set();
  const results = (peoplePayload.organic_results || [])
    .map(item => mapItem(item, company))
    .filter(Boolean)
    .filter(item => seen.has(item.profileUrl) ? false : (seen.add(item.profileUrl), true))
    .sort((a, b) => b._score - a._score)
    .slice(0, 8)
    .map(({ _score, ...rest }) => rest);

  return { company, companyInfo, total: results.length, results };
}

// ── API Handler ───────────────────────────────────────────────────────────────
async function handleApi(req, res, url) {
  if (url.pathname !== "/api/decision-makers") return sendJson(res, 404, { error: "Not found" });

  const company = clean(url.searchParams.get("company") || "");
  if (company.length < 2) return sendJson(res, 400, { error: "Please enter a company name." });

  try {
    sendJson(res, 200, await findDecisionMakers(company));
  } catch (err) {
    sendJson(res, err.status || 500, { error: err.message, details: err.details });
  }
}

// ── Static File Server ────────────────────────────────────────────────────────
async function serveStatic(req, res, url) {
  const pathname = url.pathname === "/" ? "/index.html" : decodeURIComponent(url.pathname);
  const safePath = normalize(pathname).replace(/^([/\\])+/, "").replace(/^(\.\.[/\\])+/, "");
  const filePath = join(publicDir, safePath);

  if (!filePath.startsWith(publicDir)) { res.writeHead(403); res.end("Forbidden"); return; }

  try {
    const content = await readFile(filePath);
    res.writeHead(200, { "content-type": MIME[extname(filePath)] || "application/octet-stream" });
    res.end(content);
  } catch {
    res.writeHead(404, { "content-type": "text/plain" });
    res.end("Not found");
  }
}

// ── Server ────────────────────────────────────────────────────────────────────
http.createServer(async (req, res) => {
  const url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
  if (url.pathname.startsWith("/api/")) return handleApi(req, res, url);
  return serveStatic(req, res, url);
}).listen(PORT, () => {
  console.log(`✅ Server running → http://localhost:${PORT}`);
});