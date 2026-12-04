import {query,transaction} from '../../db/pool.js';

async function metadata(url,options={}){
  const response=await fetch(url,{...options,redirect:'error',signal:AbortSignal.timeout(4500)});
  return response.ok?response.json():null;
}

// Only an independently known runtime may corroborate a natural end.
async function runtime(row){
  const approved=JSON.parse(process.env.CINEMA_VERIFIED_DURATIONS||'{}');
  if(Object.hasOwn(approved,row.movie_id))return approved[row.movie_id];
  const id=row.source_id;
  if(row.media_type==='youtube'&&process.env.YOUTUBE_DATA_API_KEY&&/^[\w-]{11}$/.test(id)){
    const url=new URL('https://www.googleapis.com/youtube/v3/videos');
    url.search=new URLSearchParams({part:'contentDetails',id,key:process.env.YOUTUBE_DATA_API_KEY});
    const video=(await metadata(url))?.items?.find(item=>item.id===id);
    const parts=/^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(video?.contentDetails?.duration);
    if(parts)return Number(parts[1]||0)*3600+Number(parts[2]||0)*60+Number(parts[3]||0);
  }
  if(row.media_type==='vk'&&process.env.VK_VIDEO_READ_TOKEN&&/^-?\d+_\d+$/.test(id)){
    const body=new URLSearchParams({videos:id,access_token:process.env.VK_VIDEO_READ_TOKEN,v:'5.199'});
    const data=await metadata('https://api.vk.com/method/video.get',{method:'POST',body});
    return data?.response?.items?.find(item=>item.owner_id+'_'+item.id===id)?.duration;
  }
  return null;
}

export async function confirmEnding(db,id,seconds){
  if(!Number.isFinite(seconds)||seconds<=0||seconds>43200)throw Error('Invalid runtime');
  const saved=await db.query(`UPDATE achievement_endings SET verified_duration=$2,retry_at=NULL
    WHERE watch_session_id=$1 AND verified_duration IS NULL RETURNING reported_duration`,[id,seconds]);
  if(!saved.rowCount||Math.abs(saved.rows[0].reported_duration-seconds)>1.5)return;
  // A bucket is five seconds. Allow for partial boundary buckets and heartbeat
  // phase at starts, stops and reconnects. The union prevents replaying one
  // segment from supplying coverage of a missing part of the film.
  const result=await db.query(`WITH evidence AS (
    SELECT i.user_a_id AS a,i.user_b_id AS b,i.slot,e.observed_at,
      least(x.position_seconds,y.position_seconds) AS pos
    FROM shared_watch_intervals i JOIN achievement_endings e USING(watch_session_id)
    JOIN watch_credits x ON x.watch_session_id=i.watch_session_id AND x.user_id=i.user_a_id AND x.slot=i.slot
    JOIN watch_credits y ON y.watch_session_id=i.watch_session_id AND y.user_id=i.user_b_id AND y.slot=i.slot
    WHERE i.watch_session_id=$1 AND abs(x.position_seconds-y.position_seconds)<=5
      AND (i.slot+1)*5<=extract(epoch FROM e.observed_at)
  )
  INSERT INTO achievement_finishes(watch_session_id,a,b)
    SELECT $1,a,b FROM evidence GROUP BY a,b
    HAVING bool_or(extract(epoch FROM observed_at)-(slot+1)*5<=10 AND abs(pos-$2::float8)<=12)
      AND range_agg(int4range(floor(pos)::int-12,ceil(pos)::int+8,'[]'))
          @> int4range(0,ceil($2::float8)::int,'[]')
    ON CONFLICT DO NOTHING RETURNING a,b`,[id,seconds]);
  const ids=[...new Set(result.rows.flatMap(row=>[row.a,row.b]))].sort();
  if(ids.length)await db.query(`INSERT INTO achievement_jobs(user_id) SELECT unnest($1::uuid[])
    ON CONFLICT(user_id) DO UPDATE SET due_at=now()`,[ids]);
}

export async function verifyEndings(){
  const pending=await query(`SELECT e.watch_session_id,w.movie_id,w.source_id,w.media_type
    FROM achievement_endings e JOIN watch_sessions w ON w.id=e.watch_session_id
    WHERE retry_at<=now() ORDER BY retry_at LIMIT 8`);
  await Promise.all(pending.rows.map(async row=>{
    let seconds;
    try{seconds=await runtime(row);}catch{ /* Provider unavailable. Retry from durable evidence. */ }
    if(Number.isFinite(seconds)&&seconds>0&&seconds<=43200){
      await transaction(db=>confirmEnding(db,row.watch_session_id,seconds));
    }else{
      await query(`UPDATE achievement_endings SET retry_at=now()+interval '6 hours'
        WHERE watch_session_id=$1 AND verified_duration IS NULL`,[row.watch_session_id]);
    }
  }));
}
