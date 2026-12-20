import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {io} from 'socket.io-client';
import {personalSymbols,personalValues} from '../src/server/config/personal-symbols.js';
import {symbolFor,saveSymbol} from '../src/server/realtime/personal-symbols.js';
import {notificationFixture} from './notification-fixture.js';

test('36 complete personal graphemes, retired badges remain readable',async()=>{
  const segments=new Intl.Segmenter('ru',{granularity:'grapheme'});
  assert.deepEqual(personalSymbols.map(([,items])=>items.length),[6,6,6,6,6,6]);
  assert.equal(personalValues.size,36);
  for(const symbol of personalValues)assert.equal([...segments.segment(symbol)].length,1);
  for(const legacy of ['🐈','🦊','💖','🐒','🎀']){
    assert.equal(symbolFor({badges:{a:legacy}},'a',false),legacy);
    assert.equal(symbolFor({},'a',false,legacy),legacy);
  }
  for(const symbol of [null,1,{},['🎀'],'🐈','🎀🎀','🐈‍','<b>','a'.repeat(5000)]){
    await assert.rejects(saveSymbol(assert.fail,{}, {revision:0,symbol}),{status:400});
  }
});

test('set-badge binds the session, serializes two views and survives restart',async t=>{
  const f=await notificationFixture();
  const sockets=[];
  t.after(async()=>{for(const socket of sockets)socket.disconnect();await f.close();});
  let app=await f.start();
  async function connect(account){
    const headers={Origin:app.origin};
    if(account)headers.Cookie=(await f.session(account)).cookie;
    const socket=io(app.origin,{extraHeaders:headers,transports:['websocket'],forceNew:true,reconnection:false});
    sockets.push(socket);
    await once(socket,account?'connect':'connect_error',{signal:AbortSignal.timeout(8000)});
    return socket;
  }
  assert.equal((await connect()).connected,false);
  const a=await connect(f.alice),b=await connect(f.alice);
  const call=(s,event,data)=>s.timeout(7000).emitWithAck(event,data);
  const write=(s,symbol,revision)=>call(s,'set-badge',{symbol,revision});
  assert.equal((await write(a,'🌙',0)).ok,false);
  const initial=await call(a,'join',{});
  assert.equal(initial.symbolRevision,0);
  assert.equal((await call(b,'join',{})).ok,true);
  assert.equal((await call(a,'set-badge',{symbol:'🪷',revision:0,userId:f.bob})).ok,false);
  const pair=await Promise.all([write(a,'🐈‍⬛',0),write(b,'🎞️',0)]);
  assert.equal(pair.filter(r=>r.ok).length,1);
  const symbol=pair[0].ok?'🐈‍⬛':'🎞️';
  const read=async id=>(await f.db.query('SELECT cinema_symbol FROM users WHERE id=$1',[id])).rows[0].cinema_symbol;
  assert.equal(await read(f.alice),symbol);
  assert.equal(await read(f.bob),null);
  a.disconnect();b.disconnect();await app.stop();
  app=await f.start();
  const c=await connect(f.alice);
  const joined=await call(c,'join',{});
  assert.equal(joined.state.users[0].badge,symbol);
  assert.equal(joined.symbolRevision,1);
  assert.equal((await write(c,symbol,0)).ok,false);
  assert.equal((await write(c,'',1)).ok,true);
  await f.db.query('UPDATE auth_sessions SET revoked_at=now() WHERE user_id=$1',[f.alice]);
  assert.equal((await write(c,'⭐',2)).ok,false);
  assert.equal(await read(f.alice),'');
});
