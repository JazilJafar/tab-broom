// Pure logic: no browser APIs, so it can be tested in Node.
export const HOUR = 3600e3, DAY = 24 * HOUR;

export const DEFAULTS = {
  auto: false,            // close old tabs automatically
  idleHours: 72,          // "old" means unused for this long
  maxTabs: 0,             // 0 = no limit
  autoDupes: false,
  sleepHours: 0,          // 0 = never sleep tabs automatically
  protectPinned: true,
  protectAudible: true,
  protectGrouped: false,
  protectForms: false,    // needs optional site access
  pauseAway: true,        // don't count days the browser was closed
  notify: true,
  badge: true,
  collapseGroups: true,
  retentionDays: 0,       // 0 = keep saved tabs forever
  theme: 'auto',
  rules: [                // hours: 0 = never close
    { site: 'mail.google.com', hours: 0 },
    { site: 'calendar.google.com', hours: 0 }
  ]
};

export function host(url) {
  try {
    const u = new URL(url);
    return /^https?:$/.test(u.protocol) ? u.hostname.replace(/^www\./, '') : u.protocol.replace(':', '');
  } catch { return ''; }
}

export const isBlank = url => /^(about:blank|(chrome|brave|edge):\/\/(newtab|new-tab-page)\/?.*)$/.test(url || '');
export const canOpen = url => /^(https?|file|ftp|chrome|brave|chrome-extension):/i.test(url || '');

// "https://www.Example.com/x" -> "example.com". Returns '' if it isn't a site.
export function cleanSite(text) {
  let s = String(text || '').trim().toLowerCase();
  if (!s) return '';
  try { s = new URL(/^[a-z]+:\/\//.test(s) ? s : 'https://' + s).hostname; } catch { return ''; }
  s = s.replace(/^www\./, '');
  return /^[a-z0-9.-]+$/.test(s) && (s.includes('.') || s === 'localhost') ? s : '';
}

// The most specific rule wins: docs.google.com beats google.com.
export function ruleFor(url, rules) {
  const h = host(url);
  return (rules || []).filter(r => h === r.site || h.endsWith('.' + r.site))
    .sort((a, b) => b.site.length - a.site.length)[0] || null;
}

const TRACK = /^(utm_.+|fbclid|gclid|msclkid|igshid|mc_eid|mc_cid)$/i;
// The #part is kept on purpose: in Gmail and many web apps it is a different page.
export function dupeKey(url) {
  if (isBlank(url)) return 'blank';
  try {
    const u = new URL(url);
    const drop = [...u.searchParams.keys()].filter(k => TRACK.test(k));
    drop.forEach(k => u.searchParams.delete(k));
    return u.href.replace(/[?#]$/, '');
  } catch { return url; }
}

// The browser may reset lastAccessed for every tab when it starts, so for tabs
// untouched since startup our own saved record is the better source.
export function lastUsed(tab, used, startedAt) {
  const rec = used[tab.url] || 0, seen = tab.lastAccessed || 0;
  if (rec && startedAt && seen < startedAt + 120e3) return rec;
  return Math.max(rec, seen);
}

// Why a tab must stay open, or '' when it may be closed.
export function protection(tab, s, kept = {}) {
  if (tab.active) return 'On screen';
  if (tab.pinned && s.protectPinned) return 'Pinned';
  if (tab.audible && s.protectAudible) return 'Playing sound';
  if (kept[tab.url]) return 'Kept by you';
  if (s.protectGrouped && tab.groupId > -1) return 'In a group';
  const r = ruleFor(tab.url, s.rules);
  return r && r.hours === 0 ? 'Site rule' : '';
}

export function limitFor(tab, s) {
  const r = ruleFor(tab.url, s.rules);
  return (r && r.hours ? r.hours : s.idleHours) * HOUR;
}

// Adds idle, why, old and dupe to each tab.
export function annotate(tabs, s, { used = {}, kept = {}, startedAt = 0, now = Date.now() } = {}) {
  const out = tabs.map(t => {
    const last = lastUsed(t, used, startedAt) || now;
    const idle = Math.max(0, now - last), why = protection(t, s, kept);
    return { ...t, idle, why, old: !why && idle >= limitFor(t, s), dupe: false, topic: topicOf(t.url) };
  });
  const seen = new Map();
  // Protected copies come first, then the most recently used one.
  for (const t of [...out].sort((a, b) => !!b.why - !!a.why || a.idle - b.idle)) {
    const k = dupeKey(t.url);
    if (seen.has(k)) { if (!t.why) t.dupe = true; } else seen.set(k, t);
  }
  return out;
}

// Which tabs the automatic clean closes right now.
export function pickAuto(tabs, s) {
  const pick = new Set();
  if (s.auto) {
    tabs.filter(t => t.old).forEach(t => pick.add(t.id));
    if (s.maxTabs > 0) {
      const rest = tabs.filter(t => !pick.has(t.id));
      rest.filter(t => !t.why && t.idle >= HOUR).sort((a, b) => b.idle - a.idle)
        .slice(0, Math.max(0, rest.length - s.maxTabs)).forEach(t => pick.add(t.id));
    }
  }
  return [...pick];
}

const TOPICS = {
  AI: 'claude.ai anthropic.com chatgpt.com openai.com gemini.google.com perplexity.ai huggingface.co midjourney.com heygen.com elevenlabs.io cursor.com poe.com',
  Code: 'github.com gitlab.com bitbucket.org stackoverflow.com npmjs.com vercel.com netlify.com codepen.io replit.com localhost developer.mozilla.org mongodb.com supabase.com render.com railway.app hackerrank.com leetcode.com pypi.org aws.amazon.com cloudflare.com hashnode.com dev.to',
  Mail: 'mail.google.com outlook.live.com outlook.office.com proton.me mail.yahoo.com slack.com discord.com web.whatsapp.com telegram.org teams.microsoft.com messages.google.com',
  Work: 'docs.google.com drive.google.com calendar.google.com meet.google.com notion.so notion.com trello.com asana.com linear.app atlassian.net airtable.com clickup.com office.com zoom.us',
  Design: 'figma.com canva.com dribbble.com behance.net framer.com unsplash.com adobe.com coolors.co fonts.google.com',
  Video: 'youtube.com netflix.com twitch.tv vimeo.com primevideo.com hotstar.com disneyplus.com soundcloud.com spotify.com',
  Social: 'x.com twitter.com facebook.com instagram.com linkedin.com reddit.com tiktok.com threads.net pinterest.com bsky.app quora.com',
  Shopping: 'amazon.com amazon.in ebay.com etsy.com flipkart.com aliexpress.com walmart.com myntra.com bestbuy.com',
  News: 'news.google.com news.ycombinator.com nytimes.com bbc.com bbc.co.uk cnn.com theguardian.com reuters.com medium.com techcrunch.com theverge.com substack.com',
  Learning: 'wikipedia.org coursera.org udemy.com khanacademy.org edx.org freecodecamp.org w3schools.com geeksforgeeks.org duolingo.com arxiv.org',
  Search: 'google.com bing.com duckduckgo.com search.brave.com'
};
const TOPIC_RULES = Object.entries(TOPICS).flatMap(([topic, l]) => l.split(' ').map(site => ({ site, topic })));
export const topicOf = url => ruleFor(url, TOPIC_RULES)?.topic || 'Other';

// Accepts a Tab Broom backup, or plain lines of "url | title" (OneTab's format).
export function parseImport(text) {
  let d = null;
  try { d = JSON.parse(text); } catch { /* not JSON, so read it as lines */ }
  const str = (v, max) => String(v ?? '').slice(0, max);
  const tab = e => e && canOpen(e.url) ? { url: str(e.url, 8000), title: str(e.title || e.url, 500), pinned: !!e.pinned } : null;
  const list = v => Array.isArray(v) ? v : [];
  if (d && typeof d === 'object') {
    const base = Array.isArray(d) ? { archive: d } : d;
    return {
      archive: list(base.archive).map(e => { const t = tab(e); return t && { ...t, at: +e.at || Date.now(), kind: 'import' }; }).filter(Boolean),
      sessions: list(base.sessions).map(x => ({ name: str(x?.name || 'Imported', 80), at: +x?.at || Date.now(), tabs: list(x?.tabs).map(tab).filter(Boolean) })).filter(x => x.tabs.length),
      settings: base.settings && typeof base.settings === 'object' ? checkSettings(base.settings) : null
    };
  }
  const archive = String(text).split('\n').map(l => {
    const m = l.trim().match(/^(\S+)(?:\s+\|\s+(.*))?$/), t = m && tab({ url: m[1], title: m[2] });
    return t && { ...t, at: Date.now(), kind: 'import' };
  }).filter(Boolean);
  return { archive, sessions: [], settings: null };
}

// Keeps only known settings, with sane values.
export function checkSettings(p) {
  const out = {};
  for (const [k, d] of Object.entries(DEFAULTS)) {
    const v = p[k];
    if (typeof d === 'boolean') { if (typeof v === 'boolean') out[k] = v; }
    else if (typeof d === 'number') { if (Number.isFinite(v) && v >= 0 && v <= 1e5) out[k] = v; }
  }
  if (out.idleHours !== undefined && out.idleHours < 1) delete out.idleHours;
  if (['auto', 'light', 'dark'].includes(p.theme)) out.theme = p.theme;
  if (Array.isArray(p.rules)) {
    const m = new Map();
    for (const r of p.rules) {
      const site = cleanSite(r?.site);
      if (site && Number.isFinite(r.hours) && r.hours >= 0) m.set(site, { site, hours: r.hours });
    }
    out.rules = [...m.values()];
  }
  return out;
}

export const dayKey = (t = Date.now()) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
export const plural = (n, w) => `${n.toLocaleString()} ${w}${n === 1 ? '' : 's'}`;
export function ago(ms) {
  if (ms < 60e3) return 'just now';
  if (ms < HOUR) return Math.floor(ms / 60e3) + ' min';
  if (ms < DAY) return plural(Math.floor(ms / HOUR), 'hour');
  return plural(Math.floor(ms / DAY), 'day');
}
