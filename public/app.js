const input          = document.getElementById("companyInput");
const searchBtn      = document.getElementById("searchBtn");
const btnText        = document.getElementById("btnText");
const btnSpinner     = document.getElementById("btnSpinner");
const errorMsg       = document.getElementById("errorMsg");
const companySection = document.getElementById("companySection");
const companyCard    = document.getElementById("companyCard");
const resultsSection = document.getElementById("resultsSection");
const resultsList    = document.getElementById("resultsList");
const resultsCount   = document.getElementById("resultsCount");
const emptyState     = document.getElementById("emptyState");

// ── Events ────────────────────────────────────────────────────────────────────
input.addEventListener("keydown", (e) => { if (e.key === "Enter") search(); });
searchBtn.addEventListener("click", search);

// ── Search ────────────────────────────────────────────────────────────────────
async function search() {
  const company = input.value.trim();
  if (!company) { showError("Please enter a company name."); return; }

  setLoading(true);
  clearAll();
  hideError();

  try {
    const res  = await fetch(`/api/decision-makers?company=${encodeURIComponent(company)}`);
    const data = await res.json();

    if (!res.ok) { showError(data.error || "Something went wrong. Please try again."); return; }

    if (data.companyInfo) renderCompanyInfo(data.companyInfo);

    if (!data.results || data.results.length === 0) {
      emptyState.classList.remove("hidden");
      return;
    }

    renderResults(data);

  } catch {
    showError("Network error. Make sure the server is running.");
  } finally {
    setLoading(false);
  }
}

// ── Company Info ──────────────────────────────────────────────────────────────
function renderCompanyInfo(info) {
  const metaFields = [
    { label: "Industry",      value: info.industry },
    { label: "Type",          value: info.type },
    { label: "Founded",       value: info.founded },
    { label: "Headquarters",  value: info.headquarters },
    { label: "CEO",           value: info.ceo },
    { label: "Founders",      value: info.founders },
    { label: "Employees",     value: info.employees },
    { label: "Revenue",       value: info.revenue },
    { label: "Stock",         value: info.stock },
    { label: "Parent Org",    value: info.parent },
    { label: "Subsidiaries",  value: info.subsidiaries },
    { label: "Products",      value: info.products },
  ].filter(f => f.value);

  companyCard.innerHTML = `
    <div class="company-header">
      ${info.logo
        ? `<img class="company-logo" src="${escHtml(info.logo)}" alt="${escHtml(info.name)} logo" onerror="this.style.display='none'" />`
        : `<div class="company-avatar">${escHtml(info.name.slice(0, 2).toUpperCase())}</div>`
      }
      <div class="company-header-text">
        <div class="company-name">${escHtml(info.name)}</div>
        ${info.type     ? `<div class="company-type">${escHtml(info.type)}</div>` : ""}
        ${info.industry ? `<div class="company-industry">${escHtml(info.industry)}</div>` : ""}
      </div>
      ${info.website ? `<a class="company-website" href="${escHtml(info.website)}" target="_blank" rel="noopener">↗ Website</a>` : ""}
    </div>

    ${info.description ? `<p class="company-description">${escHtml(info.description)}</p>` : ""}

    ${metaFields.length ? `
      <div class="company-meta">
        ${metaFields.map(f => `
          <div class="meta-item">
            <span class="meta-label">${escHtml(f.label)}</span>
            <span class="meta-value">${escHtml(String(f.value))}</span>
          </div>
        `).join("")}
      </div>` : ""}
  `;

  companySection.classList.remove("hidden");
}

// ── People Results ────────────────────────────────────────────────────────────
function renderResults(data) {
  resultsCount.textContent = `${data.total} profile${data.total !== 1 ? "s" : ""} found for "${data.company}"`;
  resultsSection.classList.remove("hidden");
  resultsList.innerHTML = "";

  data.results.forEach((person) => {
    const card = document.createElement("div");
    card.className = "card";
    card.innerHTML = `
      <div class="card-avatar">${escHtml(getInitials(person.name))}</div>
      <div class="card-body">
        <div class="card-name">${escHtml(person.name)}</div>
        <div class="card-role">${escHtml(person.role)}</div>
        ${person.snippet ? `<div class="card-snippet">${escHtml(person.snippet)}</div>` : ""}
        <a class="card-link" href="${escHtml(person.profileUrl)}" target="_blank" rel="noopener noreferrer">
          <svg viewBox="0 0 24 24" fill="currentColor"><path d="M19 0H5C2.24 0 0 2.24 0 5v14c0 2.76 2.24 5 5 5h14c2.76 0 5-2.24 5-5V5c0-2.76-2.24-5-5-5zM8 19H5V8h3v11zM6.5 6.73a1.77 1.77 0 110-3.54 1.77 1.77 0 010 3.54zM20 19h-3v-5.6c0-1.34-.03-3.07-1.87-3.07-1.87 0-2.16 1.46-2.16 2.97V19h-3V8h2.88v1.5h.04c.4-.76 1.38-1.56 2.84-1.56 3.04 0 3.6 2 3.6 4.59V19z"/></svg>
          View on LinkedIn
        </a>
      </div>
    `;
    resultsList.appendChild(card);
  });
}

// ── Helpers ───────────────────────────────────────────────────────────────────
function getInitials(name = "") {
  return name.split(" ").slice(0, 2).map(w => w[0] || "").join("").toUpperCase() || "?";
}

function escHtml(str = "") {
  return String(str).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;");
}

function setLoading(on) {
  searchBtn.disabled = on;
  btnText.textContent = on ? "Searching…" : "Search";
  btnSpinner.classList.toggle("hidden", !on);
}

function clearAll() {
  companySection.classList.add("hidden");
  companyCard.innerHTML = "";
  resultsSection.classList.add("hidden");
  emptyState.classList.add("hidden");
  resultsList.innerHTML = "";
  resultsCount.textContent = "";
}

function showError(msg) {
  errorMsg.textContent = msg;
  errorMsg.classList.remove("hidden");
}

function hideError() {
  errorMsg.classList.add("hidden");
  errorMsg.textContent = "";
}