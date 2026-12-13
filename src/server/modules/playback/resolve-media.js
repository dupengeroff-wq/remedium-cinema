import {lookup} from 'node:dns';
import https from 'node:https';
import {BlockList, isIPv4} from 'node:net';
import {parseMedia} from './media.js';

const shareOrigin = 'https://r2be.ru';
const redirects = new Set([301, 302, 303, 307, 308]);
const excluded = new BlockList();
for (const subnet of [
  '0.0.0.0/8', '10.0.0.0/8', '100.64.0.0/10', '127.0.0.0/8', '169.254.0.0/16',
  '172.16.0.0/12', '192.0.0.0/24', '192.0.2.0/24', '192.88.99.0/24', '192.168.0.0/16',
  '198.18.0.0/15', '198.51.100.0/24', '203.0.113.0/24', '224.0.0.0/3'
]) {
  const [address, bits] = subnet.split('/');
  excluded.addSubnet(address, Number(bits));
}

// Validate the address used by the socket itself. Never re-resolve after checking.
export function publicShareAddress(address) {
  return isIPv4(address) && !excluded.check(address);
}

function lookupShare(host, options, done) {
  if (host !== 'r2be.ru') return done(new Error('Invalid share host'));
  lookup(host, {family:4, all:true}, (error, records) => {
    if (error) return done(error);
    const record = records.find(item => publicShareAddress(item.address));
    if (!record) return done(new Error('No public address'));
    done(null, record.address, 4);
  });
}

// Read only redirect headers. No cookies, incoming headers or response body are forwarded.
function readRedirect(url, signal) {
  return new Promise((resolve, reject) => {
    https.get(url, {signal, family:4, lookup:lookupShare, maxHeaderSize:16384}, response => {
      const {statusCode, headers} = response;
      response.destroy();
      resolve({status:statusCode, location:headers.location});
    }).on('error', reject);
  });
}

function parseUrl(input, base) {
  try { return new URL(input, base); } catch { return null; }
}

function shareUrl(input) {
  if (typeof input !== 'string' || input.length > 4000) return null;
  const url = parseUrl(input.trim());
  if (!url || url.origin !== shareOrigin || url.username || url.password ||
      !/^\/[A-Za-z0-9_-]{1,128}\/?$/.test(url.pathname)) return null;
  url.hash = '';
  return url;
}

export class ShareError extends Error {}

export async function resolveMedia(input, {signal, request = readRedirect, timeoutMs = 4500} = {}) {
  let url = shareUrl(input);
  if (!url) return parseMedia(input);
  const timeout = AbortSignal.timeout(timeoutMs);
  const deadline = signal ? AbortSignal.any([timeout, signal]) : timeout;
  const visited = new Set();
  const params = new URLSearchParams();
  const invalid = 'Не удалось раскрыть короткую ссылку RuTube. Проверь ссылку из меню «Поделиться».';
  for (let hop = 0; hop < 3; hop++) {
    if (visited.has(url.href)) break;
    visited.add(url.href);
    for (const name of ['p', 't']) {
      const values = url.searchParams.getAll(name);
      if (values.length > 1) throw new ShareError(invalid);
      if (values.length) params.set(name, values[0]);
    }
    let result;
    try {
      deadline.throwIfAborted();
      result = await request(url, deadline);
    } catch {
      if (signal?.aborted) throw new ShareError('Выбор фильма отменён.');
      throw new ShareError(timeout.aborted ? 'RuTube не ответил вовремя. Попробуй ещё раз.'
        : 'Не удалось связаться с RuTube. Попробуй ещё раз позже.');
    }
    if (result.status >= 500 || result.status === 429) throw new ShareError('RuTube временно недоступен. Попробуй позже.');
    if (!redirects.has(result.status) || !result.location || result.location.length > 4000) break;
    const target = parseUrl(result.location, url);
    if (!target || target.href.length > 4000 || target.username || target.password) break;
    if (target.origin === shareOrigin) {
      url = shareUrl(target.href);
      if (!url) break;
      continue;
    }
    // Never fetch the destination. The same strict parser is used on room reload.
    for (const [name, value] of params) {
      if (!target.searchParams.has(name)) target.searchParams.set(name, value);
    }
    const media = parseMedia(target.href);
    if (media?.type === 'rutube') return media;
    break;
  }
  throw new ShareError(invalid);
}
