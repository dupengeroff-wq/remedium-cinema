// Only forward documented player parameters. Tracking and share options stay on the original link.
function parseRutube(url) {
  if(url.protocol!=='https:'||url.port)return null;
  const match=url.pathname.match(/^\/((?:live\/)?video(?:\/private)?|shorts|play\/embed)\/([a-f0-9]{32})\/?$/i);
  if(!match)return null;
  const id=match[2].toLowerCase();
  const key=url.searchParams.get('p');
  if(/\/private$/i.test(match[1])&&!key)return null;
  if(key!==null&&(!key.trim()||url.searchParams.getAll('p').length!==1))return null;
  const embed=new URL('https://rutube.ru/play/embed/'+id+(key?'/':''));
  if(key)embed.searchParams.set('p',key);
  const t=url.searchParams.get('t');
  const start=/^\d+$/.test(t)&&Number(t)<=43200?Number(t):0;
  if(start)embed.searchParams.set('t',String(start));
  return {type:'rutube',id,url:url.href,embed:embed.href,start};
}

// Parse supported video links without dropping VK embed access hashes.
export function parseMedia(input){
  if(typeof input!=='string'||input.length>4000)return null;
  let url;
  try{url=new URL(input.trim())}catch{return null}
  if(!['https:','http:'].includes(url.protocol)||url.username||url.password)return null;
  if(url.hostname==='r2be.ru')return null; // Only the asynchronous share resolver accepts this host.
  const host=url.hostname.toLowerCase().replace(/^www\./,'');
  if(['rutube.ru','www.rutube.ru','m.rutube.ru'].includes(url.hostname))return parseRutube(url);
  if(['youtu.be','youtube.com','m.youtube.com','youtube-nocookie.com'].includes(host)){
    let id=host==='youtu.be'?url.pathname.split('/')[1]:url.searchParams.get('v');
    if(!id)id=url.pathname.match(/^\/(?:shorts|embed|live)\/([\w-]{11})(?:\/|$)/)?.[1];
    if(!/^[\w-]{11}$/.test(id||''))return null;
    return {type:'youtube',id,url:url.href};
  }
  if(['vk.com','m.vk.com','vkvideo.ru','m.vkvideo.ru','video.vk.com'].includes(host)){
    let oid=url.searchParams.get('oid'),id=url.searchParams.get('id');
    if(!/^-?\d+$/.test(oid||'')||!/^\d+$/.test(id||'')){
      const match=(url.pathname+' '+(url.searchParams.get('z')||'')).match(/(?:^|[\s/])video(-?\d+)_(\d+)(?=$|[/?\s])/);
      if(!match)return null;
      [,oid,id]=match;
    }
    const embed=new URL('https://vk.com/video_ext.php');
    embed.searchParams.set('oid',oid);embed.searchParams.set('id',id);
    embed.searchParams.set('hd','2');embed.searchParams.set('js_api','1');
    const hash=url.searchParams.get('hash');
    if(hash)embed.searchParams.set('hash',hash);
    return {type:'vk',embed:embed.href,url:url.href};
  }
  if(url.protocol==='https:'&&/\.(mp4|webm|ogg)$/i.test(url.pathname))return {type:'video',url:url.href};
  return null;
}
