import {query} from '../../db/pool.js';
import {releases,releaseKey} from './releases.js';

// Use the existing per-recipient lock and uniqueness constraint. No schema change,
// new permission, reset of read state or external push subscription is needed.
// Only releases bundled into the running deployment can become notifications.
export async function syncReleaseNotifications(userId) {
  // Existing isolated test fixtures have an intentionally empty notification inbox.
  // The release integration suite explicitly enables the production delivery path.
  if(process.env.NODE_ENV==='test' && process.env.REMEDIUM_TEST_RELEASE_NOTICES!=='1')return;
  for(const release of [...releases].reverse()) {
    const key=releaseKey(release.version);
    const metadata={title:'Что нового · '+release.version,description:release.summary,
      releaseVersion:release.version,push:false};
    await query(`SELECT record_notification($1::uuid,NULL,'system','updates',$2,
      statement_timestamp(),NULL,NULL,$3::jsonb)
      WHERE NOT EXISTS (SELECT 1 FROM notifications
        WHERE recipient_id=$1 AND kind='system' AND source_key=$2)`,
      [userId,key,JSON.stringify(metadata)]);
  }
}
