// Preloaded only by the isolated integration server. No network for shares.
import https from 'node:https';
import {EventEmitter} from 'node:events';

if (process.env.NODE_ENV !== 'test') throw new Error('Test fixture only');
const get = https.get;
https.get = function (url, options, callback) {
  if (url?.hostname !== 'r2be.ru') return get.apply(this, arguments);
  const request = new EventEmitter();
  const slow = url.pathname === '/slow';
  const timer = setTimeout(() => {
    const location = slow ? 'https://rutube.ru/video/'+'a'.repeat(32)
      : 'https://rutube.ru/video/private/0123456789abcdef0123456789abcdef/?p=fixture-only';
    callback({statusCode:url.pathname === '/missing' ? 404 : 303, headers:{location}, destroy() {}});
  }, slow ? 1000 : 1);
  options.signal.addEventListener('abort', () => {
    clearTimeout(timer);
    request.emit('error', new Error('cancelled'));
  }, {once:true});
  return request;
};
