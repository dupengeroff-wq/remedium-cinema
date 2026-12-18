import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {io} from 'socket.io-client';
import {notificationFixture} from './notification-fixture.js';

test('room letters stay sealed until opened by their recipient and survive rejoining', {timeout:60000}, async t=>{
  const fixture=await notificationFixture();
  const sockets=[];
  t.after(async()=>{
    for(const socket of sockets) socket.disconnect();
    await fixture.close();
  });
  const {origin}=await fixture.start();
  async function connect(id) {
    const {cookie}=await fixture.session(id);
    const socket=io(origin,{extraHeaders:{Cookie:cookie,Origin:origin},auth:{accountId:id},
      transports:['websocket'],reconnection:false,forceNew:true});
    sockets.push(socket);
    await once(socket,'connect',{signal:AbortSignal.timeout(8000)});
    return socket;
  }
  const host=await connect(fixture.alice), guest=await connect(fixture.bob);
  const send=(socket,event,data)=>socket.timeout(7000).emitWithAck(event,data);
  assert.equal((await send(host,'join',{})).ok,true);
  assert.equal((await send(host,'wish','Привет')).ok,false);
  const {room,invite}=await send(host,'invite',{});
  assert.equal((await send(guest,'join',{room,invite})).ok,true);
  const inbox=once(guest,'wish-inbox',{signal:AbortSignal.timeout(8000)});
  const line='Завтра в кино? 🍿';
  assert.equal((await send(host,'wish',line)).ok,true);
  const [{items}]=await inbox;
  assert.equal(items.length,1);
  const [letter]=items;
  assert.equal(letter.read,false);
  assert.equal(letter.text,null);
  assert.equal((await send(host,'wish-read',letter.id)).ok,false);
  for(let i=0;i<2;i++) assert.equal((await send(guest,'wish-read',letter.id)).text,line);
  guest.disconnect();
  const joined=await send(await connect(fixture.bob),'join',{room});
  assert.equal(joined.inbox.length,1);
  assert.equal(joined.inbox[0].read,true);
  assert.equal(joined.inbox[0].text,line);
});
