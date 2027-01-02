import {activePlaybackKeys} from '../watch/presence.js';
import {matchCache,savedFilms,visibleFilm,russian as isRussian,complete} from './catalog.js';
import crypto from 'node:crypto';
import {requireUser} from '../auth/index.js';
import {query} from '../../db/pool.js';
import {ensure,HttpError,limiter,text,uuid} from '../../http/helpers.js';
import {catalogPoster,knownMovieTitle,movieKey,posterUrl,providerVideoId,youtubePoster} from '../watch/media.js';
import {videoDetails} from '../watch/source-details.js';
import {historyStatusSql} from '../ratings/core.js';
import {parseMedia} from '../playback/media.js';

export function catalogSearchAvailable() { return true; }
const imdbId = value => typeof value==='string' && /^tt[0-9]{7,12}$/.test(value);
async function stream(path,params={}) {
  const url=new URL('https://api.streamx.qzz.io/'+path);
  url.search=new URLSearchParams(params);
  try {
    const response=await fetch(url,{headers:{Accept:'application/json'},redirect:'error',signal:AbortSignal.timeout(4200)});
    ensure(response.ok,502,'Каталог фильмов временно недоступен.');
    return await response.json();
  } catch(error) {
    if(error instanceof HttpError) throw error;
    throw new HttpError(502,'Каталог фильмов временно недоступен. Попробуй позже.');
  }
}
const genreRu={Horror:'Ужасы',Drama:'Драма',Comedy:'Комедия',Action:'Боевик',Thriller:'Триллер',Romance:'Мелодрама',Adventure:'Приключения','Sci-Fi':'Фантастика',Fantasy:'Фэнтези',Mystery:'Детектив',Animation:'Анимация',Crime:'Криминал',Documentary:'Документальный',Family:'Семейный',Western:'Вестерн',Music:'Музыка',Musical:'Мюзикл',History:'История',War:'Военный',Biography:'Биография',Sport:'Спорт','Science Fiction':'Фантастика'};
// Translate public catalog text only; never send account or viewing data.

const localDescriptions = new Map([
  ['tt36586020', 'Восьмилетняя Бела живёт в семье, где родители переживают трудности в отношениях. Однажды из её шкафа появляется зловещая сущность, которую девочка называет «Чужой мамой». Со временем она становится всё более опасной для Белы и её семьи.']
]);
async function russianOverview(value) {
  if (!value || isRussian(value)) return value;
  const url=new URL('https://translate.googleapis.com/translate_a/single');
  url.search=new URLSearchParams({client:'gtx',sl:'auto',tl:'ru',dt:'t',q:value.slice(0,4000)});
  try {
    const response=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(3600)});
    if(!response.ok) return '';
    const data=await response.json();
    const result=Array.isArray(data?.[0])?data[0].map(part=>Array.isArray(part)&&typeof part[0]==='string'?part[0]:'').join(''):'';
    return isRussian(result)?result.slice(0,4000):'';
  } catch { return ''; }
}
async function localizeFilm(film) {
  const original=film.overview_original||film.overview||'';
  const translated=(isRussian(film.overview)&&film.overview)||localDescriptions.get(film.id)||await russianOverview(original);
  return {...film,overview:translated||original,overview_original:original,overview_language:translated?'ru':null};
}
function catalogFilm(m) {
  const id=m?.imdb_id||m?.id;
  if(!imdbId(id))return null;
  const title=text(m.name,120), year=Number(m.year||m.releaseInfo);
  if(!title)return null;
  return {id,title,release_year:Number.isInteger(year)&&year>=1888&&year<=2200?year:null,
    poster_key:posterUrl(m.poster)||'https://api.streamx.qzz.io/img/poster/medium/'+id+'/img'};
}
export async function searchMovies(name){
  const result=await stream('search',{q:name,type:'movie'});
  return (Array.isArray(result?.metas)?result.metas:[]).map(catalogFilm).filter(Boolean).slice(0,8);
}
async function movieDetails(id){
  const result=await stream('meta/movie/'+id);
  const m=result?.meta, film=catalogFilm(m);
  ensure(film?.id===id,404,'Фильм не найден.');
  const runtime=Number(result?.facts?.runtimeMinutes||parseInt(m.runtime,10));
  return localizeFilm({...film,year:film.release_year,genres:(Array.isArray(m.genres)?m.genres:[]).filter(g=>typeof g==='string').map(g=>genreRu[g]||text(g,60)),runtime:Number.isInteger(runtime)&&runtime>0?runtime:null,overview:typeof m.description==='string'?m.description.slice(0,2500):''});
}

export async function withHistoryCovers(rows,canEdit=false) {
  const needsArchive=rows.filter(row=>!knownMovieTitle(row.movie_title) ||
    (!row.source_id && !posterUrl(row.poster_key)));
  const roomIds=[...new Set(needsArchive.map(row=>row.room_id))];
  const archive=new Map();
  if(roomIds.length){
    const {rows:rooms}=await query('SELECT id,state,history FROM cinema_rooms WHERE id=ANY($1::text[])',[roomIds]);
    for(const room of rooms){
      const entries=Array.isArray(room.history)?room.history:[];
      const matches=new Map();
      for(const item of [...entries,{url:room.state?.media?.url,title:room.state?.title,poster:room.state?.watchPoster}]){
        // Historical identity only. Never return this as a playable source.
        const old=typeof item?.url==='string'&&/^https:\/\/youtu\.be\/([\w-]{11})(?:\?|$)/.exec(item.url);
        const source=parseMedia(item?.url)||(old?{type:'youtube',id:old[1],url:item.url}:null);
        if(!source) continue;
        const key=movieKey(source);
        const previous=matches.get(key);
        matches.set(key,{sourceId:providerVideoId(source),
          title:knownMovieTitle(item.title)||previous?.title||'',
          poster:posterUrl(item.poster)||previous?.poster||null});
      }
      archive.set(room.id,matches);
    }
  }
  const watched=rows.map(row=>{
    const saved=archive.get(row.room_id)?.get(row.movie_id);
    const originalTitle=knownMovieTitle(row.movie_title)||saved?.title||'';
    const title=knownMovieTitle(row.selected_title)||originalTitle;
    const sourceId=row.source_id||saved?.sourceId;
    const sourcePreview=youtubePoster(row.media_type,sourceId);
    const savedPoster=posterUrl(row.poster_key)||saved?.poster;
    const customPoster=posterUrl(row.selected_poster);
    const poster=customPoster||(savedPoster!==sourcePreview&&savedPoster)||catalogPoster(originalTitle);
    return {row,title,originalTitle,sourceId,poster,customPoster};
  });
  const metadata=await videoDetails(watched);
  const cached=await savedFilms(query,watched.map(w=>w.title||metadata.get(w.row.media_type+':'+w.sourceId)?.title));
  return watched.map(({row,title,originalTitle,sourceId,poster,customPoster})=>{
    const {room_id,source_id,selected_title,selected_poster,poster_revision,...item}=row;
    const info=metadata.get(row.media_type+':'+sourceId);
    const movie_title=title||info?.title||null;
    const saved=matchCache(cached,movie_title,item.release_year);
    const film=saved?visibleFilm(saved.metadata):null;
    return {...item,movie_title:!isRussian(movie_title)&&isRussian(film?.title)?film.title:movie_title,
      ...(film?{film,release_year:film.year||item.release_year}:{}),
      poster_key:poster||posterUrl(film?.poster_key)||catalogPoster(originalTitle||info?.title)||info?.poster||youtubePoster(row.media_type,sourceId),
      ...(canEdit&&row.credited_seconds>0?{can_edit_cover:true,poster_revision,custom_poster_url:customPoster}:{}),
    };
  });
}

export function mountFilmCovers(app,io) {
  const rate=limiter(25,60000,req=>req.user.id);
  async function editableWatch(req) {
    rate(req);
    ensure(uuid(req.params.id),404,'Просмотр не найден.');
    const {rowCount}=await query(`SELECT 1 FROM watch_participants
      WHERE watch_session_id=$1 AND user_id=$2 AND credited_seconds>0 AND history_deleted_at IS NULL`,
    [req.params.id,req.user.id]);
    ensure(rowCount,404,'Просмотр не найден.');
  }
  // The local list has no authoritative viewing clock. Only return the
  // signed-in viewer's visible sessions, without sending their list to a provider.
  app.get('/api/film-watch',requireUser(async(req,res)=>{
    rate(req);
    const name=text(req.query.title,120);
    const year=String(req.query.year||'');
    ensure(name&&(!year||/^\d{4}$/.test(year)),400,'Проверь название и год.');
    const {rows}=await query(`SELECT ${historyStatusSql('$3')} AS status,p.credited_seconds,
      coalesce(w.history_release_year,r.release_year,d.release_year) AS year,w.movie_id
      FROM watch_participants p JOIN watch_sessions w ON w.id=p.watch_session_id
      LEFT JOIN watch_movie_details d ON d.movie_id=w.movie_id
      LEFT JOIN watch_room_movie_details r ON r.room_id=w.room_id AND r.movie_id=w.movie_id
      WHERE p.user_id=$1 AND p.history_deleted_at IS NULL AND (p.credited_seconds>0 OR w.status='completed')
        AND lower(coalesce(w.history_title,r.title,d.title,w.movie_title))=lower($2)
      ORDER BY w.started_at DESC`,[req.user.id,name,activePlaybackKeys()]);
    const saved=matchCache(await savedFilms(query,[name]),name,year);
    const matched=rows.filter(row=>!year||String(row.year)===year||
      (saved&&matchCache([saved],name,row.year)));
    if(!matched.length||saved===false||(!year&&new Set(matched.map(row=>row.year)).size>1))
      return res.json({watch:null});
    const latest=matched[0];
    const status=latest.status;
    res.json({watch:{status,seconds:matched.reduce((n,row)=>n+Number(row.credited_seconds),0)}});
  }));
  app.get('/api/film-details',requireUser(async (req,res)=>{
    rate(req);
    const name=text(req.query.title,120);
    ensure(name.length>=2,400,'Название фильма неизвестно.');
    const year=String(req.query.year||'');
    ensure(!year||/^\d{4}$/.test(year),400,'Проверь год выпуска.');
    const saved=matchCache(await savedFilms(query,[name]),name,year);
    if(saved===false)return res.json({film:null});
    let film=saved?.metadata;
    if(!complete(film)){
      try{
        if(!film){
          const matches=(await searchMovies(name)).filter(m=>!year||String(m.release_year)===year);
          if(matches.length!==1)return res.json({film:null});
          film=await movieDetails(matches[0].id);
          if(isRussian(name))film={...film,original_title:film.title,title:name};
          await query(`INSERT INTO film_metadata_cache(title,release_year,metadata) VALUES($1,$2,$3)
            ON CONFLICT(title,release_year) DO NOTHING`,[name,film.release_year||0,JSON.stringify(film)]);
        }else{
          if(imdbId(film.id)&&(!film.runtime||!film.genres?.length||!(film.overview||film.overview_original))){
            const fresh=await movieDetails(film.id);
            film={...fresh,...film,runtime:film.runtime||fresh.runtime,genres:film.genres?.length?film.genres:fresh.genres,
              overview:film.overview||fresh.overview,overview_original:film.overview_original||fresh.overview_original};
          }else if(!isRussian(film.overview))film=await localizeFilm(film);
          if(JSON.stringify(film)!==JSON.stringify(saved.metadata))
            await query(`UPDATE film_metadata_cache SET metadata=$3,updated_at=now()
              WHERE title=$1 AND release_year=$2 AND metadata=$4::jsonb`,
              [saved.title,saved.release_year,JSON.stringify(film),JSON.stringify(saved.metadata)]);
        }
      }catch(error){if(!film||!(error instanceof HttpError))throw error;}
    }
    res.json({film:visibleFilm(film)});
  }));
  app.get('/api/watch-history/:id/cover-search',requireUser(async (req,res)=>{
    await editableWatch(req);
    const name=text(req.query.title,120);
    ensure(name.length>=2,400,'Введи название фильма.');
    res.json({films:await searchMovies(name)});
  }));
  app.patch('/api/watch-history/:id/cover',requireUser(async (req,res)=>{
    await editableWatch(req);
    const body=req.body||{};
    const {revision,filmId}=body;
    ensure(revision===null||uuid(revision),400,'Открой историю заново.');
    const updateCover=filmId!==undefined||Object.hasOwn(body,'poster');
    let poster=null,title=null,year=null;
    if(filmId!==undefined){
      ensure(imdbId(filmId),400,'Выбери фильм из результатов поиска.');
      const film=await movieDetails(filmId);
      ensure(film?.id===filmId,404,'Достоверная обложка этого фильма недоступна.');
      ({poster_key:poster,title,release_year:year}=film);
      title=text(body.title,120)||title;
      await query(`INSERT INTO film_metadata_cache(title,release_year,metadata) VALUES($1,$2,$3) ON CONFLICT(title,release_year) DO UPDATE SET metadata=excluded.metadata,updated_at=now()`,[title,year||0,JSON.stringify(film)]);
    } else {
      if(updateCover){
        ensure(typeof body.poster==='string',400,'Укажи ссылку или очисти поле.');
        const address=body.poster.trim();
        poster=address?posterUrl(address):null;
        ensure(!address||poster,400,'Укажи корректную HTTPS-ссылку на обложку.');
      }
      title=text(body.title,120)||null;
    }
    ensure(updateCover||title,400,'Укажи название фильма или обложку.');
    const {rows:participants}=await query(`WITH changed AS (
      UPDATE watch_sessions w SET
        history_title=coalesce($3,history_title),
        history_release_year=CASE WHEN $3 IS NULL OR $3=history_title
          THEN coalesce($4,history_release_year) ELSE $4 END,
        history_poster_url=CASE WHEN $5 THEN $6 ELSE history_poster_url END,
        history_cover_set=history_cover_set OR $5,history_revision=$7
      WHERE w.id=$1 AND history_revision IS NOT DISTINCT FROM $8::uuid
        AND EXISTS (SELECT 1 FROM watch_participants p WHERE p.watch_session_id=w.id
          AND p.user_id=$2 AND p.credited_seconds>0 AND p.history_deleted_at IS NULL)
      RETURNING w.id
    )
    SELECT p.user_id,coalesce(s.settings->'history','true'::jsonb)='true'::jsonb
      AND s.settings->'hideProfile' IS DISTINCT FROM 'true'::jsonb AS public_history
    FROM changed JOIN watch_participants p ON p.watch_session_id=changed.id
    LEFT JOIN profile_privacy s ON s.user_id=p.user_id
    WHERE p.credited_seconds>0 AND p.history_deleted_at IS NULL`,
    [req.params.id,req.user.id,title,year,updateCover,poster,crypto.randomUUID(),revision]);
    ensure(participants.length,409,'История уже изменилась. Открой просмотр заново.');
    const rooms=participants.map(p=>'user:'+p.user_id);
    for(const p of participants) if(p.public_history) rooms.push('history-profile:'+p.user_id);
    io.to(rooms).emit('watch-history-updated',{id:req.params.id});
    res.json({ok:true});
  }));
  app.delete('/api/watch-history/:id',requireUser(async (req,res)=>{
    rate(req);
    ensure(uuid(req.params.id),404,'Просмотр не найден.');
    const {rowCount}=await query(`UPDATE watch_participants SET history_deleted_at=coalesce(history_deleted_at,now())
      WHERE watch_session_id=$1 AND user_id=$2`,[req.params.id,req.user.id]);
    ensure(rowCount,404,'Просмотр не найден.');
    res.json({ok:true});
  }));
}
