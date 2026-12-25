const STORAGE_RESULTS = "cek-indeks-google:results";
const STORAGE_LOGS = "cek-indeks-google:logs";
const STORAGE_DOMAIN = "cek-indeks-google:domain";

const domainForm = document.getElementById("domain-form");
const domainInput = document.getElementById("domain-input");
const queryBox = document.getElementById("query-box");
const queryText = document.getElementById("query-text");
const openGoogle = document.getElementById("open-google");
const copyQuery = document.getElementById("copy-query");
const pageLinks = document.getElementById("page-links");
const pasteInput = document.getElementById("paste-input");
const collectBtn = document.getElementById("collect-btn");
const clearPaste = document.getElementById("clear-paste");
const statusEl = document.getElementById("status");
const countLabel = document.getElementById("count-label");
const resultBody = document.getElementById("result-body");
const copyUrls = document.getElementById("copy-urls");
const exportCsv = document.getElementById("export-csv");
const clearResults = document.getElementById("clear-results");
const logList = document.getElementById("log-list");
const clearLogs = document.getElementById("clear-logs");

let currentDomain = "";
let results = loadJson(STORAGE_RESULTS, []);
let logs = loadJson(STORAGE_LOGS, []);

function loadJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function saveState() {
  localStorage.setItem(STORAGE_RESULTS, JSON.stringify(results));
  localStorage.setItem(STORAGE_LOGS, JSON.stringify(logs));
  localStorage.setItem(STORAGE_DOMAIN, currentDomain);
}

function setStatus(message, isError) {
  statusEl.textContent = message;
  statusEl.classList.toggle("error", Boolean(isError));
}

function addLog(message) {
  logs.unshift({
    time: new Date().toISOString(),
    message,
  });
  logs = logs.slice(0, 80);
  saveState();
  renderLogs();
}

function normalizeDomain(value) {
  let text = String(value || "").trim();
  if (!text) return "";
  text = text.replace(/^site:/i, "").trim();
  if (!/^https?:\/\//i.test(text)) text = "https://" + text;
  try {
    const url = new URL(text);
    return url.hostname.replace(/^www\./i, "").toLowerCase();
  } catch {
    return "";
  }
}

function googleQuery(domain) {
  return "site:https://" + domain + "/";
}

function googleSearchUrl(domain, start) {
  const params = new URLSearchParams({
    q: googleQuery(domain),
    hl: "id",
    filter: "0",
  });
  if (start) params.set("start", String(start));
  return "https://www.google.com/search?" + params.toString();
}

function hostMatches(hostname, domain) {
  const host = hostname.replace(/^www\./i, "").toLowerCase();
  return host === domain || host.endsWith("." + domain);
}

function cleanUrl(raw) {
  try {
    const url = new URL(raw);
    if (url.protocol !== "http:" && url.protocol !== "https:") return "";
    if (url.pathname.includes("http:") || url.pathname.includes("https:")) return "";
    url.hash = "";
    url.search = "";
    return url.toString();
  } catch {
    return "";
  }
}

function extractUrls(text, domain) {
  const found = new Map();

  const add = (candidate, source) => {
    const cleaned = cleanUrl(candidate);
    if (!cleaned) return;
    try {
      const url = new URL(cleaned);
      if (!hostMatches(url.hostname, domain)) return;
      if (!found.has(cleaned)) found.set(cleaned, source);
    } catch {
      return;
    }
  };

  const googleRedirects = text.matchAll(/https?:\/\/(?:www\.)?google\.[^/\s]+\/url\?[^ \n"'<>]+/gi);
  for (const match of googleRedirects) {
    try {
      const redirected = new URL(match[0]).searchParams.get("q") || new URL(match[0]).searchParams.get("url");
      if (redirected) add(redirected, "tautan Google");
    } catch {
      // Abaikan tautan Google yang rusak.
    }
  }

  const directUrls = text.matchAll(/https?:\/\/[^\s"'<>]+/gi);
  for (const match of directUrls) {
    add(match[0].replace(/[),.;]+$/, ""), "URL langsung");
  }

  const breadcrumbs = text.matchAll(/(?:https?:\/\/)?(?:www\.)?([a-z0-9.-]+\.[a-z]{2,})((?:[ \t]*[›>][ \t]*[^\s›>]+)+)/gi);
  for (const match of breadcrumbs) {
    const host = match[1].replace(/^www\./i, "").toLowerCase();
    if (!hostMatches(host, domain)) continue;
    const parts = match[2]
      .split(/[ \t]*[›>][ \t]*/)
      .map((part) => part.trim())
      .filter(Boolean);
    add("https://" + host + "/" + parts.join("/") + "/", "breadcrumb Google");
  }

  const bareHost = text.matchAll(new RegExp("(?:https?:\\/\\/)?(?:www\\.)?" + domain.replace(/\./g, "\\.") + "(?:\\/[^\\s\"'<>&?]*)?", "gi"));
  for (const match of bareHost) {
    const value = match[0].startsWith("http") ? match[0] : "https://" + match[0];
    add(value.replace(/[),.;]+$/, ""), "teks domain");
  }

  return [...found.entries()].map(([url, source]) => ({ url, source }));
}

function renderQuery() {
  if (!currentDomain) {
    queryBox.classList.add("hidden");
    return;
  }
  queryBox.classList.remove("hidden");
  queryText.textContent = googleQuery(currentDomain);
  openGoogle.href = googleSearchUrl(currentDomain, 0);
  pageLinks.innerHTML = "";
  for (let page = 1; page <= 6; page += 1) {
    const link = document.createElement("a");
    link.href = googleSearchUrl(currentDomain, (page - 1) * 10);
    link.target = "_blank";
    link.rel = "noopener";
    link.textContent = "Halaman " + page;
    pageLinks.appendChild(link);
  }
}

function renderResults() {
  const hasResults = results.length > 0;
  countLabel.textContent = hasResults ? results.length + " URL unik" : "Belum ada hasil";
  copyUrls.disabled = !hasResults;
  exportCsv.disabled = !hasResults;
  clearResults.disabled = !hasResults;

  if (!hasResults) {
    resultBody.innerHTML = '<tr class="empty-row"><td colspan="3">URL yang terkumpul akan muncul di sini.</td></tr>';
    return;
  }

  resultBody.innerHTML = results
    .map((item, index) => {
      return (
        "<tr>" +
        "<td>" + (index + 1) + "</td>" +
        '<td><a href="' + item.url + '" target="_blank" rel="noopener">' + item.url + "</a></td>" +
        "<td>" + item.source + "</td>" +
        "</tr>"
      );
    })
    .join("");
}

function renderLogs() {
  if (!logs.length) {
    logList.innerHTML = '<li class="muted">Belum ada aktivitas.</li>';
    return;
  }
  logList.innerHTML = logs
    .map((item) => {
      const time = new Date(item.time).toLocaleString("id-ID");
      return "<li><strong>" + time + "</strong> — " + item.message + "</li>";
    })
    .join("");
}

function setupDomain(value) {
  const domain = normalizeDomain(value);
  if (!domain) {
    setStatus("Domain tidak valid. Contoh yang benar: https://enefluidtek.com/", true);
    return false;
  }
  currentDomain = domain;
  domainInput.value = "https://" + domain + "/";
  renderQuery();
  saveState();
  addLog("Menyiapkan cek untuk " + domain + " dengan query " + googleQuery(domain));
  setStatus("Query siap. Buka Google, salin hasilnya, lalu tempel di langkah 2.");
  return true;
}

domainForm.addEventListener("submit", (event) => {
  event.preventDefault();
  setupDomain(domainInput.value);
});

document.querySelectorAll(".chip").forEach((chip) => {
  chip.addEventListener("click", () => {
    domainInput.value = chip.dataset.domain;
    setupDomain(chip.dataset.domain);
  });
});

copyQuery.addEventListener("click", async () => {
  if (!currentDomain) return;
  await navigator.clipboard.writeText(googleQuery(currentDomain));
  setStatus("Query Google sudah disalin.");
});

collectBtn.addEventListener("click", () => {
  if (!currentDomain && !setupDomain(domainInput.value)) return;
  const text = pasteInput.value.trim();
  if (!text) {
    setStatus("Tempel dulu hasil Google sebelum mengumpulkan URL.", true);
    return;
  }

  const extracted = extractUrls(text, currentDomain);
  if (!extracted.length) {
    setStatus("Tidak ada URL domain ini yang ditemukan di tempelan.", true);
    addLog("Tempelan untuk " + currentDomain + " tidak menghasilkan URL.");
    return;
  }

  let added = 0;
  for (const item of extracted) {
    if (!results.some((row) => row.url === item.url)) {
      results.push(item);
      added += 1;
    }
  }

  saveState();
  renderResults();
  addLog("Mengumpulkan " + extracted.length + " URL dari tempelan, " + added + " URL baru untuk " + currentDomain + ".");
  setStatus(added + " URL baru ditambahkan. Total sekarang " + results.length + " URL.");
});

clearPaste.addEventListener("click", () => {
  pasteInput.value = "";
  setStatus("Kotak tempelan dikosongkan.");
});

copyUrls.addEventListener("click", async () => {
  await navigator.clipboard.writeText(results.map((item) => item.url).join("\n"));
  setStatus("Semua URL sudah disalin.");
});

exportCsv.addEventListener("click", () => {
  const rows = [["no", "url", "sumber"], ...results.map((item, index) => [index + 1, item.url, item.source])];
  const csv = rows.map((row) => row.map((cell) => '"' + String(cell).replace(/"/g, '""') + '"').join(",")).join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = (currentDomain || "hasil") + "-indeks-google.csv";
  link.click();
  URL.revokeObjectURL(link.href);
  addLog("Mengunduh CSV berisi " + results.length + " URL.");
});

clearResults.addEventListener("click", () => {
  results = [];
  saveState();
  renderResults();
  addLog("Hasil URL dihapus. Log tetap disimpan.");
  setStatus("Hasil URL dihapus. Log tidak ikut terhapus.");
});

clearLogs.addEventListener("click", () => {
  logs = [];
  saveState();
  renderLogs();
});

const savedDomain = localStorage.getItem(STORAGE_DOMAIN) || "";
if (savedDomain) {
  currentDomain = savedDomain;
  domainInput.value = "https://" + savedDomain + "/";
}
renderQuery();
renderResults();
renderLogs();
