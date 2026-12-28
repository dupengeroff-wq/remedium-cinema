import {requireUser} from '../auth/index.js';
import {query} from '../../db/pool.js';
import {ensure,limiter} from '../../http/helpers.js';
import {configuredSource,parseMedia,playerAddress,reviewSource,sourceReviews,unavailable,unsupported} from './media.js';

export function mountReviews(app){
  const limit=limiter(40,60000,req=>req.user.id);
  app.post('/api/media/check',requireUser(async(req,res)=>{
    const batch=Array.isArray(req.body?.urls);
    const urls=batch?req.body.urls:[req.body?.url];
    ensure(urls.length<=100,413,unsupported);
    const reviews=await sourceReviews(query,urls);
    const results=urls.map(url=>{
      const {media,error}=reviewSource(url,reviews);
      return media?{url:media.url}:{error};
    });
    if(batch)return res.json({results});
    res.status(results[0].error?422:200).json(results[0]);
  }));

  app.post('/api/media/player',requireUser(async(req,res)=>{
    ensure(req.user.can_control===true,403,'Код плеера может изменить только владелец сайта.');
    limit(req);
    const media=parseMedia(req.body?.url);
    ensure(media,422,unsupported);
    ensure(!configuredSource(media.key),422,unavailable);
    const player=req.body.player;
    const embed=typeof player==='string'&&player.trim()&&playerAddress(media.key,player);
    ensure(embed,422,'Проверьте адрес официального плеера VK. Он должен относиться к этому видео.');
    await query(`INSERT INTO vk_source_reviews(video_key,embed) VALUES($1,$2)
      ON CONFLICT(video_key) DO UPDATE SET embed=excluded.embed,approved_at=now()
      WHERE vk_source_reviews.embed<>excluded.embed`,[media.key,embed]);
    res.json({url:media.url});
  }));
}
