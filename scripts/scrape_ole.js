import { writeFile } from "node:fs/promises";

const SOURCE_URL = "https://www.ole.com.ar/";
const DEFAULT_LIMIT = 20;
const DEFAULT_INTERVAL_MINUTES = 15;

function parseArgs(argv) {
  const args = {
    watch: false,
    interval: DEFAULT_INTERVAL_MINUTES,
    limit: DEFAULT_LIMIT,
    outputPrefix: "ole_headlines",
    sections: [],
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];

    if (arg === "--watch") {
      args.watch = true;
      continue;
    }

    if (arg === "--interval") {
      const raw = argv[i + 1];
      const value = Number(raw);
      if (!Number.isFinite(value) || value <= 0) {
        throw new Error("--interval must be a positive number of minutes");
      }
      args.interval = value;
      i += 1;
      continue;
    }

    if (arg === "--limit") {
      const raw = argv[i + 1];
      const value = Number(raw);
      if (!Number.isInteger(value) || value <= 0) {
        throw new Error("--limit must be a positive integer");
      }
      args.limit = value;
      i += 1;
      continue;
    }

    if (arg === "--output") {
      const raw = argv[i + 1];
      if (!raw) {
        throw new Error("--output requires a prefix value");
      }
      args.outputPrefix = raw;
      i += 1;
      continue;
    }

    if (arg === "--section") {
      const raw = argv[i + 1];
      if (!raw) {
        throw new Error("--section requires a comma-separated value");
      }
      args.sections = raw
        .split(",")
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean);
      i += 1;
      continue;
    }
  }

  return args;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function normalizeText(value) {
  return (value || "").replace(/\s+/g, " ").trim();
}

function extractSection(urlValue) {
  try {
    const parsed = new URL(urlValue);
    const parts = parsed.pathname.split("/").filter(Boolean);
    if (parts.length === 0) {
      return "home";
    }

    // Most Ole article links map well to first path segment.
    return parts[0].toLowerCase();
  } catch {
    return "unknown";
  }
}

function toCsv(rows) {
  const escape = (value) => {
    const text = String(value ?? "");
    const escaped = text.replaceAll('"', '""');
    return `"${escaped}"`;
  };

  const header = ["title", "url", "section", "source"];
  const body = rows.map((row) => [row.title, row.url, row.section, row.source].map(escape).join(","));
  return [header.join(","), ...body].join("\n") + "\n";
}

function toMarkdown(report) {
  const lines = [];

  lines.push("# Ole Headlines");
  lines.push("");
  lines.push(`- Source: ${report.source}`);
  lines.push(`- Scraped at (UTC): ${report.scrapedAt}`);
  lines.push(`- Total headlines: ${report.count}`);
  lines.push("");
  lines.push("## Section ranking");
  lines.push("");

  for (const item of report.sectionRanking) {
    lines.push(`- ${item.section}: ${item.count}`);
  }

  lines.push("");
  lines.push("## Headlines");
  lines.push("");

  report.headlines.forEach((item, index) => {
    lines.push(`${index + 1}. [${item.title}](${item.url}) (${item.section})`);
  });

  lines.push("");

  return lines.join("\n");
}

async function fetchHomeHtml() {
  const response = await fetch(SOURCE_URL, {
    headers: {
      "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36",
      accept: "text/html,application/xhtml+xml",
    },
  });

  if (!response.ok) {
    throw new Error(`Failed to download ${SOURCE_URL}: HTTP ${response.status}`);
  }

  return response.text();
}

function extractFromHtml(html, limit, allowedSections) {
  const linkRegex = /<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  const textStripRegex = /<[^>]+>/g;

  const items = [];
  const seenUrls = new Set();

  for (const match of html.matchAll(linkRegex)) {
    const hrefRaw = match[1] || "";
    const contentRaw = match[2] || "";

    let absoluteUrl = "";
    try {
      absoluteUrl = new URL(hrefRaw, SOURCE_URL).toString();
    } catch {
      continue;
    }

    if (!/https:\/\/www\.ole\.com\.ar\/.*\.html(\?|$)/i.test(absoluteUrl)) {
      continue;
    }

    if (seenUrls.has(absoluteUrl)) {
      continue;
    }

    const title = normalizeText(contentRaw.replace(textStripRegex, " "));
    if (title.length < 18) {
      continue;
    }

    if (/suscribirme|newsletter|facebook|twitter|instagram|youtube|tiktok|twitch|spotify/i.test(title)) {
      continue;
    }

    seenUrls.add(absoluteUrl);
    const section = extractSection(absoluteUrl);
    if (allowedSections.length > 0 && !allowedSections.includes(section)) {
      continue;
    }

    items.push({
      title,
      url: absoluteUrl,
      section,
      source: SOURCE_URL,
    });

    if (items.length >= limit) {
      break;
    }
  }

  return items;
}

function buildSectionRanking(headlines) {
  const bySection = new Map();

  for (const item of headlines) {
    bySection.set(item.section, (bySection.get(item.section) || 0) + 1);
  }

  return [...bySection.entries()]
    .map(([section, count]) => ({ section, count }))
    .sort((a, b) => b.count - a.count || a.section.localeCompare(b.section));
}

async function scrapeOnce(args) {
  const html = await fetchHomeHtml();
  const headlines = extractFromHtml(html, args.limit, args.sections);

  if (headlines.length === 0) {
    throw new Error("No headlines found. The page structure may have changed.");
  }

  const scrapedAt = new Date().toISOString();
  const report = {
    source: SOURCE_URL,
    scrapedAt,
    count: headlines.length,
    sectionRanking: buildSectionRanking(headlines),
    headlines,
  };

  const jsonPath = `${args.outputPrefix}.json`;
  const csvPath = `${args.outputPrefix}.csv`;
  const mdPath = `${args.outputPrefix}.md`;

  await writeFile(jsonPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
  await writeFile(csvPath, toCsv(headlines), "utf8");
  await writeFile(mdPath, toMarkdown(report), "utf8");

  return {
    report,
    files: [jsonPath, csvPath, mdPath],
  };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));

  do {
    try {
      const { report, files } = await scrapeOnce(args);
      const top = report.sectionRanking[0];
      console.log(`[ok] ${report.count} headlines -> ${files.join(", ")}`);
      if (args.sections.length > 0) {
        console.log(`[filter] sections: ${args.sections.join(", ")}`);
      }
      if (top) {
        console.log(`[rank] top section: ${top.section} (${top.count})`);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.error(`[error] ${message}`);
    }

    if (!args.watch) {
      break;
    }

    const waitMs = args.interval * 60_000;
    console.log(`[wait] sleeping ${args.interval} minutes...`);
    await sleep(waitMs);
  } while (true);
}

main();
