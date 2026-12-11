import {badgeKeys,canChooseBadge,visibleBadge} from './badges.js';
import {query,transaction} from '../../db/pool.js';
import {defaultPrivacy,requireUser,publicUser} from '../auth/index.js';
import {catalogSearchAvailable,withHistoryCovers} from '../covers/index.js';
import {historyStatusSql,historyFilters,personalRating,personalRatingSummary,pairedRatings} from '../ratings/core.js';
import {ensure,limiter,pair,text,uuid} from '../../http/helpers.js';

import {profileThemes,displayTheme,themePreference,profileCrown} from './appearance.js';

const friendshipWriteLimit=limiter(36,60000,req=>req.user.id);

export const person = row => ({
  id:row.id,publicId:row.public_id==null?null:String(row.public_id).padStart(3,'0'),login:row.login,nickname:row.nickname,avatar:row.avatar_key?'/api/avatars/'+row.id:null
});

export async function relationship(a,b,db={query},lock=false) {
  if(a===b) return null;
  const {rows:[row]}=await db.query('SELECT * FROM friendships WHERE user_a_id=$1 AND user_b_id=$2'+(lock?' FOR UPDATE':''),pair(a,b));
  return row||null;
}
const relationType=(row,id)=>!row?'none':row.status==='accepted'?'friend':row.requester_id===id?'outgoing':'incoming';


const personalSql=`
  WITH visible_slots AS (
    SELECT c.slot FROM watch_credits c JOIN watch_participants p USING (watch_session_id,user_id)
    WHERE c.user_id=$1 AND p.history_deleted_at IS NULL
    UNION
    SELECT s.slot FROM shared_watch_intervals s
      JOIN watch_participants p ON p.watch_session_id=s.watch_session_id AND p.user_id=$1
    WHERE $1 IN (s.user_a_id,s.user_b_id) AND p.history_deleted_at IS NULL
      AND NOT EXISTS (SELECT 1 FROM watch_credits c WHERE c.user_id=$1 AND c.watch_session_id=s.watch_session_id)
  ), visible_seconds AS (
    SELECT p.watch_session_id,
      CASE WHEN EXISTS (SELECT 1 FROM watch_credits c WHERE c.user_id=p.user_id AND c.watch_session_id=p.watch_session_id)
        THEN (SELECT count(*)::bigint*5 FROM watch_credits c WHERE c.user_id=p.user_id AND c.watch_session_id=p.watch_session_id)
        ELSE p.credited_seconds END AS seconds
    FROM watch_participants p WHERE p.user_id=$1 AND p.history_deleted_at IS NULL
  )
  SELECT (SELECT coalesce(sum(seconds),0)::bigint FROM visible_seconds) AS seconds,
    count(DISTINCT w.movie_id) AS films, count(*) AS sessions,
    (SELECT count(DISTINCT (to_timestamp(slot*5) AT TIME ZONE 'UTC')::date) FROM visible_slots) AS days,
    (SELECT to_timestamp((max(slot)+1)*5) FROM visible_slots) AS last,
    (SELECT count(DISTINCT s.watch_session_id) FROM profile_shared_watch_intervals s
      LEFT JOIN watch_participants own ON own.watch_session_id=s.watch_session_id AND own.user_id=s.profile_id
      WHERE s.profile_id=$1 AND own.history_deleted_at IS NULL) AS shared_count
  FROM watch_participants p JOIN watch_sessions w ON w.id=p.watch_session_id
  WHERE p.user_id=$1 AND p.history_deleted_at IS NULL AND (p.credited_seconds>0 OR EXISTS (SELECT 1 FROM watch_credits c WHERE c.user_id=p.user_id AND c.watch_session_id=p.watch_session_id))`;
const coverColumns=`
    coalesce(w.history_title,r.title,d.title) AS selected_title,
    CASE WHEN w.history_cover_set THEN w.history_poster_url ELSE coalesce(r.poster_url,d.poster_url) END AS selected_poster,
    CASE WHEN w.history_title IS NOT NULL THEN w.history_release_year
      WHEN r.title IS NOT NULL THEN r.release_year ELSE coalesce(r.release_year,d.release_year) END AS release_year`;
const coverJoins=`
  LEFT JOIN watch_movie_details d ON d.movie_id=w.movie_id
  LEFT JOIN watch_room_movie_details r ON r.room_id=w.room_id AND r.movie_id=w.movie_id`;
const historySql=`
  SELECT w.id,w.room_id,w.movie_id,w.movie_title,w.media_type,w.source_id,w.poster_key,w.started_at,
    ${coverColumns},w.history_revision AS poster_revision,
    CASE WHEN w.status='running' AND w.updated_at<now()-interval '25 seconds' THEN w.updated_at ELSE w.ended_at END AS ended_at,
    ${historyStatusSql} AS status,
    CASE WHEN EXISTS (SELECT 1 FROM watch_credits c WHERE c.user_id=p.user_id AND c.watch_session_id=p.watch_session_id)
      THEN (SELECT count(*)::bigint*5 FROM watch_credits c WHERE c.user_id=p.user_id AND c.watch_session_id=p.watch_session_id)
      ELSE p.credited_seconds END::integer AS credited_seconds,
    fr.score AS rating_score,fr.share_with_partners AS rating_share
  FROM watch_participants p JOIN watch_sessions w ON w.id=p.watch_session_id
  ${coverJoins}
  LEFT JOIN film_ratings fr ON fr.user_id=$3::uuid AND fr.movie_id=w.movie_id AND fr.user_id=p.user_id
  WHERE p.user_id=$1 AND p.history_deleted_at IS NULL AND (p.credited_seconds>0 OR EXISTS (SELECT 1 FROM watch_credits c WHERE c.user_id=p.user_id AND c.watch_session_id=p.watch_session_id))
    AND ($4='' OR strpos(lower(coalesce(w.history_title,r.title,d.title,w.movie_title,'')),lower($4))>0)
    AND ($5='all' OR (${historyStatusSql})=$5)
    AND ($6='all' OR ($6='rated' AND fr.score IS NOT NULL) OR ($6='unrated' AND fr.score IS NULL))
  ORDER BY w.started_at DESC,w.id DESC`;

async function historyRows(id,viewer,offset,filters=historyFilters({},false)) {
  const own=viewer===id;
  const {rows}=await query(historySql+' LIMIT 50 OFFSET $2',[id,offset,own?viewer:null,filters.q,filters.status,own?filters.rated:'all']);
  const history=await withHistoryCovers(rows.map(({rating_score,rating_share,...row})=>own?
    {...row,rating:personalRating({score:rating_score,share_with_partners:rating_share}),canRate:row.status!=='running'}:row),own);
  if(!history.length || viewer!==id) return history;
  const {rows:participants}=await query(`
    SELECT DISTINCT s.watch_session_id,u.id,u.nickname
    FROM shared_watch_intervals s
    JOIN users u ON u.id=CASE WHEN s.user_a_id=$2 THEN s.user_b_id ELSE s.user_a_id END
    JOIN watch_participants p ON p.watch_session_id=s.watch_session_id AND p.user_id=u.id AND (p.credited_seconds>0 OR EXISTS (SELECT 1 FROM watch_credits c WHERE c.user_id=p.user_id AND c.watch_session_id=p.watch_session_id))
    LEFT JOIN profile_privacy privacy ON privacy.user_id=u.id
    WHERE s.watch_session_id=ANY($1::uuid[]) AND $2 IN (s.user_a_id,s.user_b_id)
      AND privacy.settings->'hideProfile' IS DISTINCT FROM 'true'::jsonb
      AND privacy.settings->'hideStats' IS DISTINCT FROM 'true'::jsonb
      AND privacy.settings->'shared' IS DISTINCT FROM 'false'::jsonb
      AND privacy.settings->'history' IS DISTINCT FROM 'false'::jsonb
    ORDER BY u.nickname,u.id`,[history.map(row=>row.id),id]);
  const byWatch=new Map();
  for(const {watch_session_id,...participant} of participants){
    if(!byWatch.has(watch_session_id)) byWatch.set(watch_session_id,[]);
    byWatch.get(watch_session_id).push(participant);
  }
  return history.map(row=>({...row,participants:byWatch.get(row.id)||[]}));
}

const jointStatsSql=`count(DISTINCT s.slot)*5 AS seconds,count(DISTINCT s.watch_session_id) AS sessions,
  count(DISTINCT w.movie_id) AS films,count(DISTINCT (to_timestamp(s.slot*5) AT TIME ZONE 'UTC')::date) AS days,
  to_timestamp(min(s.slot)*5) AS first,to_timestamp((max(s.slot)+1)*5) AS last`;
const visibleSharedHistory=`
  FROM profile_shared_watch_intervals s JOIN watch_sessions w ON w.id=s.watch_session_id
  LEFT JOIN watch_participants p ON p.watch_session_id=s.watch_session_id AND p.user_id=s.profile_id`;
const jointStats=row=>({seconds:Number(row.seconds),films:Number(row.films),sessions:Number(row.sessions),
  days:Number(row.days),first:row.first,last:row.last});

async function jointRows(id,other) {
  const {rows}=await query(`
    SELECT u.id,u.login,u.nickname,u.role,u.avatar_key,${jointStatsSql}
    ${visibleSharedHistory}
      JOIN users u ON u.id=s.partner_id
    WHERE s.profile_id=$1 AND p.history_deleted_at IS NULL AND ($2::uuid IS NULL OR s.partner_id=$2)
    GROUP BY u.id ORDER BY last DESC`,[id,other]);
  return rows.map(row=>({person:person(row),...jointStats(row)}));
}

async function jointTotals(id) {
  const {rows:[row]}=await query(`SELECT ${jointStatsSql}
    ${visibleSharedHistory}
    WHERE s.profile_id=$1 AND p.history_deleted_at IS NULL`,[id]);
  return jointStats(row);
}

async function sharedHistoryRows(a,b,limit=50) {
  const {rows}=await query(`
    SELECT w.id,w.room_id,w.movie_id,w.movie_title,w.media_type,w.source_id,w.poster_key,${coverColumns},
      to_timestamp(min(s.slot)*5) AS started_at,to_timestamp((max(s.slot)+1)*5) AS ended_at,
      count(*)*5 AS credited_seconds,
      CASE WHEN w.status='running' AND w.updated_at<now()-interval '25 seconds' THEN 'interrupted' ELSE w.status END AS status
    ${visibleSharedHistory}
    ${coverJoins}
    WHERE s.profile_id=$1 AND p.history_deleted_at IS NULL AND s.partner_id=$2
    GROUP BY w.id,p.watch_session_id,p.user_id,d.movie_id,r.room_id,r.movie_id ORDER BY max(s.slot) DESC LIMIT $3`,[a,b,limit]);
  return withHistoryCovers(rows);
}

async function profileInfo(id) {
  const {rows:[row]}=await query(`SELECT u.id,u.public_id,u.login,u.nickname,u.role,u.avatar_key,u.bio,u.created_at,
    u.friend_code,u.profile_theme,u.profile_badge,u.profile_badges_enabled,p.settings FROM users u LEFT JOIN profile_privacy p ON p.user_id=u.id WHERE u.id=$1`,[id]);
  ensure(row,404,'Профиль не найден.');
  return {row,privacy:{...defaultPrivacy,...row.settings}};
}

async function friendsList(id, mutualWith=null) {
  return (await query(`SELECT u.id,u.login,u.nickname,u.role,u.avatar_key FROM friendships f
    JOIN users u ON u.id=CASE WHEN f.user_a_id=$1 THEN f.user_b_id ELSE f.user_a_id END
    WHERE (f.user_a_id=$1 OR f.user_b_id=$1) AND f.status='accepted'
      AND ($2::uuid IS NULL OR EXISTS (
        SELECT 1 FROM friendships m WHERE m.status='accepted'
          AND m.user_a_id=least($2::uuid,u.id) AND m.user_b_id=greatest($2::uuid,u.id)
      ))
    ORDER BY lower(u.nickname),u.id LIMIT 500`,[id,mutualWith])).rows.map(person);
}

export function mountProfiles(app,io) {
  const online=id=>io.sockets.adapter.rooms.get('user:'+id)?.size>0;
  app.patch('/api/profile/badge',requireUser(async (req,res)=>{
    const badge=req.body?.badge;
    ensure(badge===null||badgeKeys.includes(badge),400,'Недопустимый значок.');
    const {rows}=await query(`UPDATE users SET profile_badge=$2 WHERE id=$1 AND ($2::text IS NULL OR profile_badges_enabled=true) RETURNING profile_badge`,[req.user.id,badge]);
    ensure(rows.length,403,'Коллекция недоступна.');
    res.json({badge:rows[0].profile_badge});
  }));
  app.get('/api/profiles/:id',requireUser(async (req,res)=>{
    const id=req.params.id;
    ensure(uuid(id),404,'Профиль не найден.');
    const {row,privacy}=await profileInfo(id);
    const own=req.user.id===id;
    const preview=own && req.query.view==='friend';
    const self=own&&!preview;
    const relation=own?null:await relationship(req.user.id,id);
    const friend=preview?req.query.friend:undefined;
    if(friend!==undefined) {
      ensure(uuid(friend) && (await relationship(id,friend))?.status==='accepted',404,'Друг не найден.');
    }
    const identity=person(row);
    identity.badge=visibleBadge(row);
    const crown=profileCrown(row);
    if(crown) identity.crown=crown;
    const presence=self || privacy.presence===true ? {online:online(id),lastSeenAt:(await query('SELECT max(last_seen_at) AS last_seen_at FROM auth_sessions WHERE user_id=$1',[id])).rows[0].last_seen_at} : {};
    const relationshipStatus=relationType(relation,req.user.id);
    if(!self && privacy.hideProfile===true){
      return res.json({person:{...identity,...presence},self,preview,
        previewFriend:friend??null,relationship:relationshipStatus,profileHidden:true,theme:displayTheme(row.profile_theme)});
    }
    const canSeeFriends=self || privacy.friends===true;
    const canSeeHistory=self || privacy.history===true;
    const offset=Math.min(10000,Math.max(0,Number.parseInt(req.query.offset,10)||0));
    const filters=historyFilters(req.query,self);
    // A page/filter refresh needs history, not the complete profile aggregate.
    // All existing owner, preview, hidden-profile and history gates precede this.
    if(req.query.historyOnly==='1'){
      const summaryRequested=self&&offset===0&&!filters.q&&filters.status==='all'&&filters.rated==='all';
      const [history,ratingSummary]=await Promise.all([
        canSeeHistory?historyRows(id,self?req.user.id:null,offset,filters):null,
        summaryRequested?personalRatingSummary({query},id):null
      ]);
      return res.json({self,historyHidden:!canSeeHistory,history,...(summaryRequested?{ratingSummary}:{})});
    }
    const visible={
      seconds:self || privacy.watchTime===true, films:self || privacy.films===true,
      sessions:self || privacy.sessions===true, days:self || privacy.watchTime===true,
      last:self || privacy.watchTime===true, shared_count:self || privacy.shared===true
    };
    const personal={};
    if((self || privacy.hideStats!==true) && Object.values(visible).some(Boolean)) {
      const {rows:[stats]}=await query(personalSql,[id]);
      for(const [key,enabled] of Object.entries(visible)) {
        if(enabled) personal[key]=key==='last'?stats.last:Number(stats[key]);
      }
    }
    const personalHidden=!self && (privacy.hideStats===true || !Object.keys(personal).length);
    const jointViewer=preview?friend:req.user.id;
    const sharedAllowed=self || (privacy.shared===true && privacy.hideStats!==true);
    const [shared,sharedTotal,history,{rows:[friends]},mutualFriends,ratingSummary]=await Promise.all([
      sharedAllowed?(self||jointViewer?jointRows(id,self?null:jointViewer):[]):null,
      !self && sharedAllowed?jointTotals(id):null,
      canSeeHistory?historyRows(id,self?req.user.id:null,offset,filters):null,
      canSeeFriends?query(`SELECT count(*) AS count FROM friendships
        WHERE status='accepted' AND (user_a_id=$1 OR user_b_id=$1)`,[id]):{rows:[{}]},
      !self && canSeeFriends && jointViewer ? friendsList(id,jointViewer) : [],
      self?personalRatingSummary({query},id):null
    ]);
    const result={
      person:{...identity,role:row.role,bio:row.bio,...(self||privacy.registration===true?{registeredAt:row.created_at}:{}),...presence},
      self,preview,previewFriend:friend??null,relationship:relationshipStatus,profileHidden:false,theme:displayTheme(row.profile_theme),
      canSeeFriends,...(canSeeFriends?{friendCount:Number(friends.count)}:{}),personal,personalHidden,shared,sharedTotal,
      historyHidden:!canSeeHistory,history,mutualFriends
    };
    if(self){result.badges={enabled:canChooseBadge(row),selected:row.profile_badge,creator:false};result.privacy=privacy;result.friendCode=row.friend_code;result.themeKey=themePreference(row.profile_theme).themeKey}
    if(self){result.coverEditor={searchAvailable:catalogSearchAvailable()};result.ratingSummary=ratingSummary;}
    res.json(result);
  }));

  app.get('/api/profiles/:id/friends',requireUser(async (req,res)=>{
    ensure(uuid(req.params.id),404,'Профиль не найден.');
    const {privacy}=await profileInfo(req.params.id);
    const id=req.params.id;
    const own=req.user.id===id;
    const preview=own && req.query.view==='friend';
    ensure((own && !preview) || (!privacy.hideProfile && privacy.friends===true),404,'Список друзей недоступен.');
    if(own && !preview) return res.json({friends:await friendsList(id)});
    const visitor=preview?req.query.friend:req.user.id;
    if(preview && visitor===undefined) return res.json({friends:[]});
    if(preview) ensure(uuid(visitor) && (await relationship(id,visitor))?.status==='accepted',404,'Друг не найден.');
    res.json({friends:await friendsList(id,visitor)});
  }));

  app.get('/api/profile/friend-preview',requireUser(async (req,res)=>{
    res.json({friends:await friendsList(req.user.id)});
  }));

  app.get(['/api/shared/:id','/api/profile/shared/:id'],requireUser(async (req,res)=>{
    ensure(uuid(req.params.id) && req.params.id!==req.user.id,404,'Профиль не найден.');
    const {row,privacy}=await profileInfo(req.params.id);
    if(req.path.startsWith('/api/shared/')){
      ensure(!privacy.hideProfile && privacy.shared===true && !privacy.hideStats,404,'Совместные сеансы недоступны.');
    }
    const history=await sharedHistoryRows(req.user.id,req.params.id);
    const ratings=req.query.view==='friend'?{history}:await pairedRatings({query},req.user.id,req.params.id,history);
    res.json({person:person(row),...ratings});
  }));

  app.patch('/api/profile',requireUser(async (req,res)=>{
    const nickname=text(req.body?.nickname,40),bio=text(req.body?.bio,240);
    ensure(nickname,400,'Укажи ник.');
    const {rows:[row]}=await query('UPDATE users SET nickname=$2,bio=$3,updated_at=now() WHERE id=$1 RETURNING *',[req.user.id,nickname,bio]);
    io.to('user:'+req.user.id).emit('profile-updated',{nickname});
    res.json({user:publicUser(row)});
  }));

  // This personal offer is not a general theme API. It is scoped to the
  // authenticated recipient, and its answer is persisted as a namespaced
  // preference alongside existing account preferences (no schema migration).
  const invitationKey='remediumThemeInvitation20261208';
  const invitationLogin='tvoya_lubimaya';
  app.get('/api/profile/theme-invitation',requireUser(async(req,res)=>{
    const accountId=req.user.id;
    if(req.user.login!==invitationLogin)return res.json({accountId,eligible:false});
    const {rows:[row]}=await query(`SELECT u.profile_theme,p.settings
      FROM users u LEFT JOIN profile_privacy p ON p.user_id=u.id WHERE u.id=$1 AND u.login=$2`,[accountId,invitationLogin]);
    res.json({accountId,eligible:Boolean(row&&displayTheme(row.profile_theme)==='none'&&!row.settings?.[invitationKey])});
  }));
  app.post('/api/profile/theme-invitation',requireUser(async(req,res)=>{
    const accountId=req.user.id,choice=req.body?.choice;
    ensure(req.user.login===invitationLogin,403,'Это предложение недоступно.');
    ensure(req.body?.accountId===accountId,409,'Аккаунт изменился. Обнови страницу.');
    ensure(choice==='accept'||choice==='keep',400,'Некорректный выбор.');
    const result=await transaction(async db=>{
      // Serialize answers across devices; a stale accept never replaces a
      // preference the recipient changed in the meantime.
      const {rows:[row]}=await db.query('SELECT profile_theme FROM users WHERE id=$1 AND login=$2 FOR UPDATE',[accountId,invitationLogin]);
      ensure(row,404,'Профиль не найден.');
      const {rows:[prefs]}=await db.query('SELECT settings FROM profile_privacy WHERE user_id=$1 FOR UPDATE',[accountId]);
      if(prefs?.settings?.[invitationKey])return {changed:false,...themePreference(row.profile_theme)};
      const eligible=displayTheme(row.profile_theme)==='none';
      const changed=eligible&&choice==='accept';
      if(changed)await db.query('UPDATE users SET profile_theme=$2 WHERE id=$1',[accountId,'zero-two']);
      const savedChoice=eligible?choice:'keep';
      await db.query(`INSERT INTO profile_privacy(user_id,settings) VALUES($1,$2::jsonb)
        ON CONFLICT(user_id) DO UPDATE SET settings=profile_privacy.settings || $3::jsonb,updated_at=now()`,
        [accountId,JSON.stringify({...defaultPrivacy,[invitationKey]:savedChoice}),JSON.stringify({[invitationKey]:savedChoice})]);
      return {changed,...themePreference(changed?'zero-two':row.profile_theme)};
    });
    if(result.changed)io.to('user:'+accountId).emit('appearance-changed');
    res.json({accountId,...result});
  }));
  app.patch('/api/profile/theme',requireUser(async (req,res)=>{
    const theme=req.body?.theme;
    ensure(req.body?.userId===undefined || req.body.userId===req.user.id,409,'Аккаунт изменился. Обнови страницу.');
    ensure(profileThemes.has(theme),400,'Такой темы профиля нет.');
    const {rows:[user]}=await query('UPDATE users SET profile_theme=$2 WHERE id=$1 RETURNING profile_theme',[req.user.id,theme]);
    ensure(user,404,'Профиль не найден.');
    io.to('user:'+req.user.id).emit('appearance-changed');
    res.json(themePreference(user.profile_theme));
  }));

  app.patch('/api/profile/privacy',requireUser(async (req,res)=>{
    const settings={};
    for(const key of Object.keys(defaultPrivacy)){
      if(key==='hideProfile' && req.body?.[key]===undefined) continue;
      ensure(typeof req.body?.[key]==='boolean',400,'Некорректные настройки приватности.');
      settings[key]=req.body[key];
    }
    const {rows:[saved]}=await query(`INSERT INTO profile_privacy(user_id,settings) VALUES($1,$2)
      ON CONFLICT(user_id) DO UPDATE SET settings=profile_privacy.settings || EXCLUDED.settings,updated_at=now()
      RETURNING settings`,[req.user.id,JSON.stringify(settings)]);
    res.json({privacy:{...defaultPrivacy,...saved.settings}});
  }));

  app.get('/api/people',requireUser(async (req,res)=>{
    const q=text(req.query.q,80).normalize('NFKC').toLowerCase();
    ensure(q.length>=2||/^\d$/.test(q),400,'Введи хотя бы два символа.');
    const {rows}=await query(`SELECT u.id,u.public_id,u.login,u.nickname,u.role,u.avatar_key,f.status,f.requester_id FROM users u
      LEFT JOIN friendships f ON f.user_a_id=least($1::uuid,u.id) AND f.user_b_id=greatest($1::uuid,u.id)
      WHERE u.id<>$1 AND (left(u.login,char_length($2))=$2 OR u.friend_code=$2 OR u.public_id::text=regexp_replace($2,'^0+',''))
      ORDER BY (u.login=$2 OR u.friend_code=$2 OR u.public_id::text=regexp_replace($2,'^0+','')) DESC,u.login LIMIT 20`,[req.user.id,q]);
    res.json({people:rows.map(row=>({...person(row),relationship:relationType(row.status?row:null,req.user.id)}))});
  }));

  app.get('/api/friends',requireUser(async (req,res)=>{
    const {rows}=await query(`SELECT u.id,u.login,u.nickname,u.role,u.avatar_key,f.requester_id,f.status
      FROM friendships f JOIN users u ON u.id=CASE WHEN f.user_a_id=$1 THEN f.user_b_id ELSE f.user_a_id END
      WHERE f.user_a_id=$1 OR f.user_b_id=$1 ORDER BY f.created_at DESC LIMIT 500`,[req.user.id]);
    res.json({people:rows.map(row=>({...person(row),relationship:relationType(row,req.user.id)}))});
  }));

  app.post('/api/friends/:id',requireUser(async (req,res)=>{
    friendshipWriteLimit(req);
    const id=req.params.id;
    ensure(uuid(id)&&id!==req.user.id,400,'Выбери другого пользователя.');
    ensure((await query('SELECT 1 FROM users WHERE id=$1',[id])).rowCount,404,'Профиль не найден.');
    await query(`INSERT INTO friendships(user_a_id,user_b_id,requester_id,status)
      VALUES($1,$2,$3,'pending') ON CONFLICT DO NOTHING`,[...pair(id,req.user.id),req.user.id]);
    io.to('user:'+id).emit('friends-update');
    res.json({relationship:relationType(await relationship(id,req.user.id),req.user.id)});
  }));

  app.patch('/api/friends/:id',requireUser(async (req,res)=>{
    friendshipWriteLimit(req);
    const id=req.params.id;
    ensure(uuid(id)&&id!==req.user.id,404,'Заявка не найдена.');
    ensure(req.body?.action==='accept'||req.body?.action==='decline',400,'Неизвестное действие.');
    const args=[...pair(id,req.user.id),req.user.id];
    const result=req.body.action==='accept'
      ? await query(`UPDATE friendships SET status='accepted',accepted_at=now()
        WHERE user_a_id=$1 AND user_b_id=$2 AND status='pending' AND requester_id<>$3`,args)
      : await query(`DELETE FROM friendships WHERE user_a_id=$1 AND user_b_id=$2 AND status='pending' AND requester_id<>$3`,args);
    ensure(result.rowCount,404,'Заявка не найдена.');
    io.to('user:'+id).emit('friends-update');
    io.to('user:'+req.user.id).emit('notifications-changed');
    res.json({ok:true});
  }));

  app.delete('/api/friends/:id',requireUser(async (req,res)=>{
    friendshipWriteLimit(req);
    const id=req.params.id;
    ensure(uuid(id)&&id!==req.user.id,404,'Профиль не найден.');
    await query('DELETE FROM friendships WHERE user_a_id=$1 AND user_b_id=$2',pair(id,req.user.id));
    io.to('user:'+id).emit('friends-update');
    io.to('user:'+req.user.id).emit('notifications-changed');
    res.json({ok:true});
  }));
}
