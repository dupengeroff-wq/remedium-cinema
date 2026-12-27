import {event} from './diagnostics.js';
import {query} from '../../db/pool.js';

export function deployed(){
  const sha=process.env.RENDER_GIT_COMMIT;
  return /^[\da-f]{40}$/.test(sha||'')?sha:null;
}
export async function mainHead(request=fetch){
  try{
    const headers={Accept:'application/vnd.github.sha','User-Agent':'remedium-control'};
    const token=process.env.REMEDIUM_GITHUB_READ_TOKEN;
    // Server only. Keep the destination fixed and never forward credentials on redirects.
    if(token)headers.Authorization='Bearer '+token;
    const response=await request('https://api.github.com/repos/dupengeroff-wq/remedium-cinema/commits/main',{
      headers,
      redirect:'error',signal:AbortSignal.timeout(2500)
    });
    if(response.ok){
      const sha=(await response.text()).trim();
      if(/^[\da-f]{40}$/.test(sha))return sha;
    }
  }catch{}
  event('external');
  return null;
}
export async function releases(){
  const [main,{rows}]=await Promise.all([mainHead(),query('SELECT commit_sha,deployed_at,qa_run,checked_at FROM control_releases ORDER BY deployed_at DESC LIMIT 10')]);
  return {main,deployed:deployed(),history:rows};
}
