// Rebuild the static entry after editing wake, styles, the artwork or animation.
// The same document is embedded in the installed app's service worker.
import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
const sharp=createRequire(import.meta.url)('sharp');
const path=name=>new URL('../public/opening/'+name,import.meta.url);
const read=name=>readFileSync(path(name),'utf8').replaceAll('\r\n','\n');
const mini=await sharp(readFileSync(path('moon.webp'))).resize(180).webp({quality:66}).toBuffer();
const wake=read('wake.js');
const scene=['scene.js','effects.js','layers.js','sky.js'].map(read).join('\n');
const policy=[wake,scene].map(s=>"'sha256-"+createHash('sha256').update(s).digest('base64')+"'").join(' ');
const html=`<!doctype html>
<html lang="ru"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src 'self' data:; script-src ${policy}; style-src 'unsafe-inline'; connect-src 'self' https://remedium-cinema-em75.onrender.com; base-uri 'none'; form-action 'none'">
<meta name="referrer" content="no-referrer">
<meta name="robots" content="noindex,nofollow,noarchive">
<meta name="theme-color" content="#090106">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
<meta name="apple-mobile-web-app-title" content="RC">
<title>REMEDIUM CINEMA</title>
<link data-rc-art rel="preload" as="image" href="moon.webp" fetchpriority="high">
<style>html,body{height:100%;margin:0;overflow:hidden;background:#090106;color-scheme:dark}</style>
<style id="rc-opening-style">${read('start.css')}</style>
</head><body>
<div id="rc-opening" role="status" aria-label="Открываем кинозал">
<button type="button" id="rc-again" hidden>Повторить</button>
<div id="rc-sky" aria-hidden="true"><img id="rc-mini" alt="" src="data:image/webp;base64,${mini.toString('base64')}"></div>
<h1 class="rc-brand" aria-label="REMEDIUM CINEMA"><svg aria-hidden="true" viewBox="0 0 100 36">
<path d="M50 0C52 14 54 16 66 18 54 20 52 22 50 36 48 22 46 20 34 18 46 16 48 14 50 0"/>
<path opacity=".8" d="M20 14l2 4-2 4-2-4zm60 0 2 4-2 4-2-4z"/></svg>REMEDIUM <small>CINEMA</small></h1>
<p class="rc-hello">Добро пожаловать во Вселенную <span>♡</span></p>
<div class="rc-beam" aria-hidden="true"></div>
</div><!-- end rc-opening -->
<script>${wake}</script>
<script id="rc-scene">${scene}</script>
</body></html>\n`;
writeFileSync(path('index.html'),html);
