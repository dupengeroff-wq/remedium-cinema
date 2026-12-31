// Live Socket.IO rooms on this server. The persisted playback key only
// authorizes resuming the same film. A saved position is not a viewer.
const sessions=new Map();
const graceMs=25000;

export function playbackPresence(room,now=Date.now()){
  const key=room.playbackKey||room.mediaId;
  const previous=sessions.get(room.id);
  if(!room.media || !key || (!room.playing &&
    (previous?.key!==key || previous.until<=now))){
    sessions.delete(room.id);
    return;
  }
  sessions.set(room.id,{key,until:room.users.size?Infinity:now+graceMs});
}

export function activePlaybackKeys(now=Date.now()){
  const keys=[];
  for(const [id,entry] of sessions){
    if(entry.until>now)keys.push(entry.key);
    else sessions.delete(id);
  }
  return keys;
}
