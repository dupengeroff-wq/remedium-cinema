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

  app.post('/api/media/approve',requireUser(async(req,res)=>{
    ensure(req.user.can_control===true,403,'Подтвердить источник может только владелец сайта.');
    limit(req);
    const media=parseMedia(req.body?.url);
    ensure(media,422,unsupported);
    ensure(req.body.confirmed===true,422,'Сначала проверьте публикацию и разрешение на встраивание.');
    if(configuredSource(media.key)){
      ensure(reviewSource(media.url).media,422,unavailable);
      return res.json({url:media.url});
    }
    const embed=playerAddress(media.key,req.body.player);
    ensure(embed,422,'Проверьте адрес официального плеера VK. Он должен относиться к этому видео.');
    // Repeat submissions must not overwrite an existing player with a default.
    await query(`INSERT INTO vk_source_reviews(video_key,embed) VALUES($1,$2)
      ON CONFLICT(video_key) DO UPDATE SET embed=excluded.embed,approved_at=now()
      WHERE $3::boolean AND vk_source_reviews.embed<>excluded.embed`,
      [media.key,embed,Boolean(req.body.player)]);
    res.json({url:media.url});
  }));
}
