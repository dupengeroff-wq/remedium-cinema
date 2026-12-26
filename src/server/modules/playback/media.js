// The browser and server share this pure parser. Never dereference input URLs.
// Compare the raw spelling before URL normalization can erase authority/path syntax.
export function parseMedia(input){
  if(typeof input!=='string'||input.length>2048)return null;
  const match=/^https:\/\/(?:m\.)?(?:vkvideo\.ru|vk\.com)\/video(-?[1-9]\d{0,15})_([1-9]\d{0,15})(?:\?([A-Za-z0-9_=&-]+))?$/.exec(input.trim());
  if(!match)return null;
  const [,owner,id,query]=match;
  const keys=new Set();
  if(query){
    for(const part of query.split('&')){
      const field=/^(search_track_code|video_track_code|from)=([A-Za-z0-9_-]{1,1024})$/.exec(part);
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
// No review field or iframe is accepted from the requesting client.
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
