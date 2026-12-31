// One live transcript per viewing room. Keep the same 250-message window as the client.
// A lease allows navigation, network interruptions and process restarts between visits.
import {randomBytes} from 'node:crypto';
import {transaction,query} from '../../db/pool.js';
import {HttpError} from '../../http/helpers.js';

const freshId=()=>randomBytes(16).toString('hex');
const lease="interval '12 hours'";

export async function openChat(room,guestId,{mediaId=room.mediaId,renew=false,client}={}){
  const fresh=freshId();
  const rotate=async db=>{
    const {rows:[previous]}=await db.query(`SELECT chat_id,media_id,expires_at
      FROM cinema_room_chats WHERE room_id=$1 FOR UPDATE`,[room.id]);
    const result=await db.query(`INSERT INTO cinema_room_chats AS old
      (room_id,chat_id,media_id,guest_id,expires_at)
      VALUES ($1,$2,$3,$4,now()+${lease})
      ON CONFLICT (room_id) DO UPDATE SET
        chat_id=CASE WHEN $5 OR old.expires_at<=now() OR old.media_id IS DISTINCT FROM EXCLUDED.media_id
          OR (old.guest_id IS NOT NULL AND old.guest_id IS DISTINCT FROM EXCLUDED.guest_id)
          THEN EXCLUDED.chat_id ELSE old.chat_id END,
        media_id=EXCLUDED.media_id,guest_id=EXCLUDED.guest_id,expires_at=EXCLUDED.expires_at
      RETURNING chat_id,messages`,[room.id,fresh,mediaId,guestId,renew]);
    const chat=result.rows[0];
    if(chat.chat_id===fresh && previous){
      // Never extend a previous session's lease or return its messages on join.
      await db.query(`INSERT INTO closed_room_chats(room_id,chat_id,media_id,messages,expires_at)
        SELECT room_id,$2,$3,messages,$4 FROM cinema_room_chats
        WHERE room_id=$1 AND messages <> '[]'::jsonb AND $4::timestamptz>now()
        ON CONFLICT DO NOTHING`,[room.id,previous.chat_id,previous.media_id,previous.expires_at]);
      await db.query("UPDATE cinema_room_chats SET messages='[]'::jsonb WHERE room_id=$1",[room.id]);
      chat.messages=[];
    }
    return chat;
  };
  const row=await (client?rotate(client):transaction(rotate));
  room.chatId=row.chat_id;
  room.messages=row.messages;
}
export async function changeChat(room,change,authorId=null){
  const next=await transaction(async db=>{
    const {rows:[row]}=await db.query('SELECT messages FROM cinema_room_chats WHERE room_id=$1 AND chat_id=$2 FOR UPDATE',[room.id,room.chatId]);
    if(!row)throw new HttpError(409,'Чат зала обновился. Открой комнату ещё раз.');
    const value=change(row.messages);
    if(value&&authorId&&room.mediaId){
      const inserted=await db.query(`INSERT INTO achievement_chat(user_id,client_id,room_id,playback_key,slot)
        VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING`,
        [authorId,value.clientId,room.id,room.playbackKey||room.mediaId,Math.floor(value.at/5000)]);
      if(inserted.rowCount)await db.query(`INSERT INTO achievement_jobs(user_id,due_at)
        VALUES($1,now()+interval '40 seconds') ON CONFLICT(user_id) DO NOTHING`,[authorId]);
    }
    const messages=row.messages.slice(-250);
    await db.query(`UPDATE cinema_room_chats SET messages=$2,expires_at=now()+${lease} WHERE room_id=$1`,[room.id,JSON.stringify(messages)]);
    return {messages,value};
  });
  room.messages=next.messages;
  return next.value;
}
export async function maintainChatLeases(activeRooms,onlineUsers){
  if(onlineUsers.length || activeRooms.length){
    // Social pages keep their account socket open while the cinema tab is away.
    await query(`UPDATE cinema_room_chats AS chat SET expires_at=now()+${lease}
      FROM cinema_rooms AS room WHERE room.id=chat.room_id
        AND (chat.room_id=ANY($1::text[]) OR (chat.expires_at>now()
          AND (room.owner_id=ANY($2::uuid[]) OR chat.guest_id=ANY($2::uuid[]))))`,
      [activeRooms,onlineUsers]);
  }
  await query('DELETE FROM closed_room_chats WHERE expires_at<=now()');
  await query('DELETE FROM cinema_room_chats WHERE expires_at<=now() AND NOT(room_id=ANY($1::text[]))',[activeRooms]);
}
