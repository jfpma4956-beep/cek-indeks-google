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
const pasteClipboardBtn = document.getElementById("paste-clipboard");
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
let resultsByDomain = migrateResults(loadJson(STORAGE_RESULTS, {}));
let logs = loadJson(STORAGE_LOGS, []);
let lastPasteHtml = "";
let lastPasteText = "";

function loadJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function urlBelongsToDomain(raw, domain) {
  try {
    return hostMatches(new URL(raw).hostname, domain);
  } catch {
    return false;
  }
}

function migrateResults(raw) {
  const grouped = {};
  const pushItem = (domain, item) => {
    if (!domain || !item || !item.url || !urlBelongsToDomain(item.url, domain)) return;
    if (!grouped[domain]) grouped[domain] = [];
    if (!grouped[domain].some((row) => row.url === item.url)) grouped[domain].push(item);
  };

  if (Array.isArray(raw)) {
    const saved = localStorage.getItem(STORAGE_DOMAIN) || "";
    for (const item of raw) {
      if (!item || !item.url) continue;
      try {
        const host = new URL(item.url).hostname.replace(/^www\./i, "").toLowerCase();
        const key = saved && hostMatches(host, saved) ? saved : host;
        pushItem(key, item);
      } catch {
        // Abaikan URL lama yang rusak.
      }
    }
    return grouped;
  }

  if (raw && typeof raw === "object") {
    for (const [domain, items] of Object.entries(raw)) {
      if (!Array.isArray(items)) continue;
      for (const item of items) pushItem(domain, item);
    }
    return grouped;
  }
  return {};
}

function currentResults() {
  if (!currentDomain) return [];
  const rows = Array.isArray(resultsByDomain[currentDomain]) ? resultsByDomain[currentDomain] : [];
  const filtered = rows.filter((item) => item && item.url && urlBelongsToDomain(item.url, currentDomain));
  resultsByDomain[currentDomain] = filtered;
  return filtered;
}

function saveState() {
  localStorage.setItem(STORAGE_RESULTS, JSON.stringify(resultsByDomain));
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
  const host = String(hostname || "").replace(/^www\./i, "").toLowerCase();
  return host === domain || host.endsWith("." + domain);
}

function isGoogleHost(hostname) {
  const host = String(hostname || "").replace(/^www\./i, "").toLowerCase();
  return host === "google.com" || host.endsWith(".google.com") || /(^|\.)google\.[a-z.]+$/.test(host);
}

function isTruncated(value) {
  return /\.\.\.|…/.test(String(value || ""));
}

function decodeHtml(value) {
  const textarea = document.createElement("textarea");
  textarea.innerHTML = String(value || "");
  return textarea.value;
}

function unwrapCandidate(raw) {
  let value = decodeHtml(String(raw || "").trim());
  if (!value) return "";
  value = value.replace(/^['"]+|['"]+$/g, "");

  try {
    const absolute = value.startsWith("//") ? "https:" + value : value;
    const url = new URL(absolute, "https://www.google.com");
    if (isGoogleHost(url.hostname)) {
      if (url.hostname.replace(/^www\./i, "").toLowerCase() === "translate.google.com") return "";
      const redirected = url.searchParams.get("q") || url.searchParams.get("url") || url.searchParams.get("u");
      if (redirected && /^https?:\/\//i.test(redirected)) return redirected;
      return "";
    }
    return url.toString();
  } catch {
    if (/^https?:\/\//i.test(value)) return value;
    return "";
  }
}

function cleanUrl(raw) {
  const unwrapped = unwrapCandidate(raw);
  if (!unwrapped || isTruncated(unwrapped)) return "";
  try {
    const url = new URL(unwrapped);
    if (url.protocol !== "http:" && url.protocol !== "https:") return "";
    if (isGoogleHost(url.hostname)) return "";
    if (url.pathname.includes("http:") || url.pathname.includes("https:")) return "";
    if (isTruncated(url.pathname) || isTruncated(url.href)) return "";
    url.hash = "";
    url.search = "";
    return url.toString();
  } catch {
    return "";
  }
}

function createCollector(domain) {
  const found = new Map();

  const add = (candidate, source) => {
    const cleaned = cleanUrl(candidate);
    if (!cleaned) return false;
    try {
      const url = new URL(cleaned);
      if (!hostMatches(url.hostname, domain)) return false;
      if (!found.has(cleaned)) found.set(cleaned, source);
      return true;
    } catch {
      return false;
    }
  };

  return {
    add,
    list() {
      return [...found.entries()].map(([url, source]) => ({ url, source }));
    },
  };
}

function extractFromHtml(html, domain, collector) {
  if (!html) return 0;
  let added = 0;
  const parser = new DOMParser();
  const doc = parser.parseFromString(html, "text/html");

  const consider = (raw, source) => {
    if (collector.add(raw, source)) added += 1;
  };

  doc.querySelectorAll("a[href], a[ping], [data-href], [data-url]").forEach((node) => {
    consider(node.getAttribute("href"), "tautan Google");
    consider(node.getAttribute("ping"), "tautan Google");
    consider(node.getAttribute("data-href"), "tautan Google");
    consider(node.getAttribute("data-url"), "tautan Google");
  });

  const hrefMatches = html.matchAll(/\b(?:href|ping|data-href|data-url)\s*=\s*["']([^"']+)["']/gi);
  for (const match of hrefMatches) consider(match[1], "tautan Google");

  const googleRedirects = html.matchAll(/(?:https?:\/\/(?:www\.)?google\.[^/"'\s]+)?\/url\?[^"'\\\s<>]+/gi);
  for (const match of googleRedirects) consider(match[0], "tautan Google");

  return added;
}

function extractFromText(text, domain, collector) {
  if (!text) return { truncated: false };
  const sourceText = String(text);
  const truncated = /(?:›|>)[^\n]{0,40}(?:\.\.\.|…)/.test(sourceText) || /https?:\/\/[^\s]+(?:\.\.\.|…)/.test(sourceText);

  const googleRedirects = sourceText.matchAll(/https?:\/\/(?:www\.)?google\.[^/\s]+\/url\?[^ \n"'<>]+/gi);
  for (const match of googleRedirects) collector.add(match[0], "tautan Google");

  const directUrls = sourceText.matchAll(/https?:\/\/[^\s"'<>]+/gi);
  for (const match of directUrls) {
    const raw = match[0].replace(/[),.;]+$/, "");
    if (isTruncated(raw)) continue;
    collector.add(raw, "URL lengkap");
  }

  const breadcrumbs = sourceText.matchAll(/(?:https?:\/\/)?(?:www\.)?([a-z0-9.-]+\.[a-z]{2,})((?:[ \t]*[›>][ \t]*[^\s›>]+)+)/gi);
  for (const match of breadcrumbs) {
    const host = match[1].replace(/^www\./i, "").toLowerCase();
    if (!hostMatches(host, domain)) continue;
    if (isTruncated(match[0]) || isTruncated(match[2])) continue;
    const parts = match[2]
      .split(/[ \t]*[›>][ \t]*/)
      .map((part) => part.trim())
      .filter(Boolean);
    if (!parts.length || parts.some((part) => isTruncated(part) || /[^\w./%-]/.test(part))) continue;
    collector.add("https://" + host + "/" + parts.join("/") + "/", "breadcrumb lengkap");
  }

  const escapedDomain = domain.replace(/\./g, "\\.");
  const bareHost = sourceText.matchAll(new RegExp("(?:https?:\\/\\/)?(?:www\\.)?" + escapedDomain + "(?:\\/[^\\s\"'<>&?]*)?", "gi"));
  for (const match of bareHost) {
    const raw = match[0].replace(/[),.;]+$/, "");
    if (isTruncated(raw)) continue;
    const value = raw.startsWith("http") ? raw : "https://" + raw;
    collector.add(value, "URL lengkap");
  }

  return { truncated };
}

function extractUrls(text, html, domain) {
  const collector = createCollector(domain);
  extractFromHtml(html, domain, collector);
  const textInfo = extractFromText(text, domain, collector);
  return {
    items: collector.list(),
    truncated: textInfo.truncated,
    usedHtml: Boolean(html && html.trim()),
  };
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
  const results = currentResults();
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
  const changed = currentDomain && currentDomain !== domain;
  currentDomain = domain;
  domainInput.value = "https://" + domain + "/";
  if (changed) {
    pasteInput.value = "";
    lastPasteHtml = "";
    lastPasteText = "";
  }
  renderQuery();
  renderResults();
  saveState();
  addLog("Menyiapkan cek untuk " + domain + " dengan query " + googleQuery(domain));
  if (changed) {
    setStatus("Domain diganti ke " + domain + ". Hasil domain sebelumnya tidak dicampur.");
  } else {
    setStatus("Query siap. Buka Google, salin hasilnya beserta tautan, lalu tempel di langkah 2.");
  }
  return true;
}

function usablePasteHtml() {
  if (!lastPasteHtml) return "";
  if (!lastPasteText) return lastPasteHtml;
  const current = pasteInput.value.trim();
  if (!current) return lastPasteHtml;
  if (current === lastPasteText.trim()) return lastPasteHtml;
  if (current.includes(lastPasteText.trim().slice(0, 80))) return lastPasteHtml;
  return "";
}

function collectFromPaste(text, html) {
  if (!currentDomain && !setupDomain(domainInput.value)) return;
  const plain = String(text || "").trim();
  const markup = String(html || "");
  if (!plain && !markup.trim()) {
    setStatus("Tempel dulu hasil Google sebelum mengumpulkan URL.", true);
    return;
  }

  const extracted = extractUrls(plain, markup, currentDomain);
  if (!extracted.items.length) {
    const message = extracted.truncated
      ? "URL di tempelan terpotong seperti yang ditampilkan Google, jadi tidak dipakai. Salin ulang hasil Google dengan tautannya, atau salin setiap URL hasil satu per satu."
      : "Tidak ada URL lengkap domain ini di tempelan. Salin hasil Google lagi, lebih baik beserta tautannya, atau salin setiap URL hasil.";
    setStatus(message, true);
    addLog("Tempelan untuk " + currentDomain + " tidak menghasilkan URL lengkap.");
    return;
  }

  const results = currentResults();
  let added = 0;
  for (const item of extracted.items) {
    if (!results.some((row) => row.url === item.url)) {
      results.push(item);
      added += 1;
    }
  }

  saveState();
  renderResults();
  addLog("Mengumpulkan " + extracted.items.length + " URL dari tempelan Google, " + added + " URL baru untuk " + currentDomain + ".");

  if (extracted.truncated && extracted.items.length <= 1 && !extracted.usedHtml) {
    setStatus(added + " URL baru ditambahkan, tetapi sebagian hasil Google terpotong. Salin ulang dengan tautan agar URL halaman lain ikut terkumpul.", true);
    return;
  }

  setStatus(added + " URL baru ditambahkan. Total sekarang " + results.length + " URL.");
}

async function readClipboardPayload() {
  if (navigator.clipboard && navigator.clipboard.read) {
    const items = await navigator.clipboard.read();
    let html = "";
    let text = "";
    for (const item of items) {
      if (!html && item.types.includes("text/html")) {
        html = await (await item.getType("text/html")).text();
      }
      if (!text && item.types.includes("text/plain")) {
        text = await (await item.getType("text/plain")).text();
      }
    }
    return { html, text };
  }
  const text = await navigator.clipboard.readText();
  return { html: "", text };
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

pasteInput.addEventListener("paste", (event) => {
  const clipboard = event.clipboardData;
  lastPasteHtml = clipboard ? clipboard.getData("text/html") || "" : "";
  lastPasteText = clipboard ? clipboard.getData("text/plain") || "" : "";
});

pasteInput.addEventListener("input", (event) => {
  if (event.inputType && event.inputType !== "insertFromPaste") {
    lastPasteHtml = "";
    lastPasteText = "";
  }
});

collectBtn.addEventListener("click", () => {
  collectFromPaste(pasteInput.value, usablePasteHtml());
});

pasteClipboardBtn.addEventListener("click", async () => {
  try {
    const payload = await readClipboardPayload();
    lastPasteHtml = payload.html || "";
    lastPasteText = payload.text || "";
    pasteInput.value = payload.text || payload.html || "";
    collectFromPaste(pasteInput.value, lastPasteHtml);
  } catch {
    setStatus("Browser menolak akses clipboard. Tempel manual dengan Ctrl+V di kotak, lalu klik Kumpulkan URL.", true);
  }
});

clearPaste.addEventListener("click", () => {
  pasteInput.value = "";
  lastPasteHtml = "";
  lastPasteText = "";
  setStatus("Kotak tempelan dikosongkan.");
});

copyUrls.addEventListener("click", async () => {
  const results = currentResults();
  await navigator.clipboard.writeText(results.map((item) => item.url).join("\n"));
  setStatus("Semua URL sudah disalin.");
});

exportCsv.addEventListener("click", () => {
  const results = currentResults();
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
  if (currentDomain) resultsByDomain[currentDomain] = [];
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
