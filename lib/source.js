import { lookup as dnsLookup } from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import { BlockList, isIP } from 'node:net';

// Keep the parts of a long document that match the request, in their original order.
export function pickRelevant(text, query, limit) {
  text = text.replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
  if (text.length <= limit) return text;
  const size = 1000;
  const chunks = [];
  for (let i = 0; i < text.length; i += size) chunks.push(text.slice(i, i + size));
  const keep = Math.max(1, Math.floor(limit / (size + 7)));
  const words = [...new Set(query.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? [])];
  const step = chunks.length / keep;
  const spread = new Set(Array.from({ length: keep }, (_, i) => Math.floor(i * step)));
  return chunks
    .map((c, i) => {
      const lower = c.toLowerCase();
      return { c, i, score: words.reduce((n, w) => n + Math.min(3, lower.split(w).length - 1), 0) + (spread.has(i) ? 0.5 : 0) };
    })
    .sort((a, b) => b.score - a.score || a.i - b.i).slice(0, keep)
    .sort((a, b) => a.i - b.i).map(x => x.c).join('\n[...]\n').slice(0, limit);
}

const blocked = new BlockList();
for (const [net, bits] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16],
  ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 4], ['240.0.0.0', 4]]) blocked.addSubnet(net, bits);
const globalV6 = new BlockList();
globalV6.addSubnet('2000::', 3, 'ipv6');
const v6Tunnels = new BlockList();
v6Tunnels.addSubnet('2002::', 16, 'ipv6');
v6Tunnels.addSubnet('2001::', 32, 'ipv6');

export function isPrivate(ip) {
  const v = isIP(ip);
  if (v === 4) return blocked.check(ip);
  if (v === 6) return !globalV6.check(ip, 'ipv6') || v6Tunnels.check(ip, 'ipv6');
  return true;
}

// The address is checked at connect time, so a DNS answer cannot change between the check and the request.
function safeLookup(host, opts, cb) {
  dnsLookup(host, { ...opts, all: true }, (err, addrs) => {
    if (err) return cb(err);
    if (addrs.some(a => isPrivate(a.address))) return cb(new Error('That address is on a private network.'));
    opts.all ? cb(null, addrs) : cb(null, addrs[0].address, addrs[0].family);
  });
}

const MAX = 15 * 1024 * 1024;

export async function fetchUrl(raw, { signal, hops = 0 } = {}) {
  let url;
  try { url = new URL(raw); } catch { throw new Error('That is not a valid link.'); }
  if (!['http:', 'https:'].includes(url.protocol)) throw new Error('Only http and https links work.');
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (isIP(host) && isPrivate(host)) throw new Error('That address is on a private network.');
  if (hops > 5) throw new Error('Too many redirects.');

  const res = await new Promise((resolve, reject) => {
    const req = (url.protocol === 'https:' ? https : http).get(url, {
      lookup: safeLookup, signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(20000)]) : AbortSignal.timeout(20000), headers: { 'user-agent': 'PersonalTutorAI/0.1', accept: '*/*' },
    }, resolve);
    req.on('error', reject);
  });
  if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
    res.destroy();
    return fetchUrl(new URL(res.headers.location, url).href, { signal, hops: hops + 1 });
  }
  if (res.statusCode !== 200) { res.destroy(); throw new Error(`That page answered with ${res.statusCode}.`); }
  const parts = [];
  let size = 0;
  for await (const c of res) {
    size += c.length;
    if (size > MAX) { res.destroy(); throw new Error('That file is over 15 MB.'); }
    parts.push(c);
  }
  return { body: Buffer.concat(parts), type: (res.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase(), charset: /charset\s*=\s*["']?([\w-]+)/i.exec(res.headers['content-type'] ?? '')?.[1], url: url.href };
}

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

// Text in the character set the page says it uses.
export function decodeText(body, charset) {
  const name = charset ?? /<meta[^<>]{0,200}charset\s*=\s*["']?([\w-]+)/i.exec(body.subarray(0, 2048).toString('latin1'))?.[1] ?? 'utf-8';
  try { return new TextDecoder(name).decode(body); } catch { return body.toString('utf8'); }
}

// Leaves out comments and the blocks that hold no lesson text, in one pass however broken the page is.
function withoutBlocks(html) {
  const open = /<!--|<(script|style|nav|footer|header|svg|noscript|head)\b/gi, unclosed = new Set();
  let out = '', at = 0;
  for (let m; (m = open.exec(html));) {
    const tag = m[1]?.toLowerCase() ?? '', close = tag ? new RegExp(`</${tag}\\s*>`, 'gi') : /-->/g;
    if (unclosed.has(tag)) continue;
    close.lastIndex = open.lastIndex;
    if (!close.exec(html)) { unclosed.add(tag); continue; }
    out += `${html.slice(at, m.index)} `;
    at = open.lastIndex = close.lastIndex;
  }
  return out + html.slice(at);
}
// The text from the first opening tag to the last closing one.
function within(html, tag) {
  const from = new RegExp(`<${tag}\\b[^<>]*>`, 'i').exec(html), to = from ? html.toLowerCase().lastIndexOf(`</${tag}`) : -1;
  return to > from?.index ? html.slice(from.index, to) : null;
}

export function htmlToText(html) {
  html = html.slice(0, 4_000_000);
  const open = /<title[^<>]*>/i.exec(html), rest = open ? html.slice(open.index + open[0].length) : '', title = rest.slice(0, Math.max(0, rest.search(/<\/title/i))).slice(0, 500);
  const main = within(html, 'main') ?? within(html, 'article') ?? html;
  const text = withoutBlocks(main)
    .replace(/<\/?(p|div|br|li|h[1-6]|tr|section)\b[^<>]*>/gi, '\n')
    .replace(/<[^<>]+>/g, ' ');
  const decode = s => s.replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (m, e) => {
    if (e[0] !== '#') return ENT[e.toLowerCase()] ?? m;
    const n = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : Number(e.slice(1));
    return n <= 0x10ffff ? String.fromCodePoint(n) : '';
  });
  return { title: decode(title).trim(), text: decode(text).replace(/[^\S\n]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim() };
}
