// The browser and server share this pure parser. Never dereference input URLs.
// Compare the raw spelling before URL normalization can erase authority/path syntax.
export function parseMedia(input){
  if(typeof input!=='string'||input.length>2048)return null;
  const match=/^https:\/\/(?:(?:m|www)\.)?(?:vkvideo\.ru|vk\.com)\/video(-?[1-9]\d{0,15})_([1-9]\d{0,15})\/?(?:\?([A-Za-z0-9_=&-]+))?$/.exec(input.trim());
  if(!match)return null;
  const [,owner,id,query]=match;
  const keys=new Set();
  if(query){
    for(const part of query.split('&')){
      const field=/^(search_track_code|video_track_code|from|list|ref|t|share|trackcode)=([A-Za-z0-9_-]{1,1024})$/.exec(part);
      if(!field||keys.has(field[1]))return null;
      keys.add(field[1]);
    }
  }
  const key=owner+'_'+id;
  return {type:'vk',url:'https://vkvideo.ru/video'+key,key};
}

export const unsupported='Этот источник не поддерживается. Используйте ссылку VK Видео';
export const unavailable='Видео недоступно для воспроизведения через официальный плеер VK Видео';
export const unreviewed='Правомерность публикации не подтверждена. Просмотр закрыт до проверки владельцем.';

// A human review binds one video to a specific embed supplied by VK.
// Normal playback requests may never supply their own review or player.
function loadReviews(){
  try{
    const value=JSON.parse(process.env.REMEDIUM_VK_REVIEWS||'{}');
    if(value&&typeof value==='object'&&!Array.isArray(value))return value;
  }catch{}
  return {};
}
const registry=loadReviews();
export function reviewSource(input,reviews=registry){
  const media=parseMedia(input);
  if(!media)return {error:unsupported};
  const entry=Object.hasOwn(reviews,media.key)?reviews[media.key]:null;
  if(entry?.available===false)return {error:unavailable};
  if(entry?.rights!==true)return {error:unreviewed};
  const embed=entry.available===true&&validatedEmbed(entry.embed,media.key);
  return embed?{media:{...media,embed}}:{error:unavailable};
}

// Shared with the browser. Reject duplicate fields before resolving the URL.
export function validatedEmbed(input,videoKey){
  if(typeof input!=='string')return null;
  const match=/^https:\/\/vkvideo\.ru\/video_ext\.php\?([a-z0-9_=&A-Z-]+)$/.exec(input);
  if(!match)return null;
  const formats={oid:/^-?[1-9]\d{0,15}$/,id:/^[1-9]\d{0,15}$/,hash:/^[a-zA-Z0-9_-]{1,128}$/,hd:/^[0-4]$/,js_api:/^1$/};
  const fields=new URLSearchParams();
  for(const pair of match[1].split('&')){
    const [key,value,...more]=pair.split('=');
    if(!value||more.length||fields.has(key)||!Object.hasOwn(formats,key)||!formats[key].test(value))return null;
    fields.set(key,value);
  }
  if(fields.get('oid')+'_'+fields.get('id')!==videoKey)return null;
  fields.set('js_api','1');
  return 'https://vkvideo.ru/video_ext.php?'+fields;
}

// A deployment rule (including a negative decision) takes priority.
// A single indexed lookup covers a collection, roulette or room restore.
export async function sourceReviews(query,inputs){
  const keys=[...new Set(inputs.map(url=>parseMedia(url)?.key).filter(key=>key&&!Object.hasOwn(registry,key)))];
  if(!keys.length)return registry;
  const {rows}=await query('SELECT video_key,embed FROM vk_source_reviews WHERE video_key=ANY($1::text[])',[keys]);
  const reviews={...registry};
  for(const {video_key,embed} of rows){
    if(validatedEmbed(embed,video_key))reviews[video_key]={rights:true,available:true,embed};
  }
  return reviews;
}

export function configuredSource(key){return Object.hasOwn(registry,key);}

// Only the VK player can grant playback. Never forward a user-supplied host,
// HTML, access token or unrelated player parameters.
export function playerAddress(key,provided){
  const [owner,id]=key.split('_');
  if(provided===undefined||provided==='')return validatedEmbed('https://vkvideo.ru/video_ext.php?oid='+owner+'&id='+id,key);
  if(typeof provided!=='string'||provided.length>512)return null;
  const url=provided.trim().replace(/^https:\/\/vk\.com\/video_ext\.php\?/,'https://vkvideo.ru/video_ext.php?');
  return validatedEmbed(url,key);
}
