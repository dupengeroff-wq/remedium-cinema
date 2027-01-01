import test from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import {notificationFixture} from './notification-fixture.js';

test('private wallet with three pinned accounts and a persistent PostgreSQL fixture',{timeout:120000},async t=>{
  const f=await notificationFixture();
  t.after(f.close);
  const owner=await f.session(f.owner),member=await f.session(f.alice),third=await f.session(f.bob);
  const start=()=>f.start(undefined,undefined,{env:{REMEDIUM_PRIVATE_IDS:f.owner+','+f.alice,REMEDIUM_PRIVATE_MEMBER_ID:f.bob}});
  let app=await start();
  const png=await sharp({create:{width:240,height:110,channels:3,background:'white'}})
    .withMetadata({exif:{IFD0:{Artist:'demo-metadata'}}}).png().toBuffer();
  async function send(user,path='',method='GET',body,rev,extra={}){
    const headers={Cookie:user?.cookie||'',Origin:app.origin,'X-Wallet-Owner':user?.id||'',
      'X-Wallet-Name':encodeURIComponent('Магазин'),'X-Wallet-Revision':rev||'',
      'Content-Type':Buffer.isBuffer(body)?'image/png':'application/json',...extra};
    const res=await fetch(app.origin+'/api/wallet'+path,{method,headers,body:Buffer.isBuffer(body)?body:JSON.stringify(body)});
    assert.match(res.headers.get('cache-control'),/no-store/);
    const data=res.headers.get('content-type').includes('image/png')?Buffer.from(await res.arrayBuffer()):await res.json();
    return {status:res.status,data};
  }
  async function list(user){
    const result=await send(user);
    assert.equal(result.status,200);
    assert.equal(result.data.owner,user.id);
    return result.data.cards;
  }
  async function add(user){
    const result=await send(user,'','POST',png);
    assert.equal(result.status,200);
    return result.data;
  }
  await t.test('reject unauthenticated, unlisted, cross-origin and stale-account requests',async()=>{
    assert.equal((await send(null)).status,401);
    assert.equal((await send(await f.session(f.eve))).status,401);
    assert.equal((await send(member,'','POST',png,null,{Origin:'https://invalid.example'})).status,403);
    assert.equal((await send(member,'','POST',png,null,{'X-Wallet-Owner':owner.id})).status,409);
  });
  await t.test('reject non-raster, malformed, oversized and excessive-pixel uploads',async()=>{
    for(const bytes of [Buffer.from('other'),Buffer.from('<svg></svg>'),png.subarray(0,40),
      await sharp(png).jpeg().toBuffer(),await sharp(png).resize(3000,2100).png().toBuffer()]){
      assert.equal((await send(owner,'','POST',bytes)).status,400);
    }
    assert.equal((await send(owner,'','POST',Buffer.alloc(1572865))).status,413);
    assert.equal((await send(owner,'','POST',png,null,{'X-Wallet-Name':'%20'})).status,400);
    assert.deepEqual(await list(owner),[]);
  });
  const users=[owner,member,third];
  const cards=await Promise.all(users.map(add));
  await t.test('all three identities are isolated, including the owner, for reads and mutations',async()=>{
    for(const [i,user] of users.entries()){
      assert.deepEqual((await list(user)).map(c=>c.id),[cards[i].id]);
      for(const [j,{id,revision}] of cards.entries()){
        if(i===j)continue;
        assert.equal((await send(user,'/'+id+'/image')).status,404);
        for(const [method,body] of [['PUT',png],['PATCH',{name:'Другой'}],['PATCH',{move:1}],['DELETE']]){
          assert.equal((await send(user,'/'+id,method,body,revision)).status,404);
        }
      }
    }
    assert.equal((await send(null,'/'+cards[0].id+'/image')).status,401);
  });
  await t.test('first row contains only the authenticated owner’s small PNGs and never persists in the list',async()=>{
    assert.equal((await send(null,'?first=1')).status,401);
    for(const [i,user] of users.entries()){
      const {data}=await send(user,'?first=1');
      assert.equal(data.owner,user.id);
      assert.deepEqual(data.cards.map(c=>c.id),[cards[i].id]);
      assert.deepEqual(Buffer.from(data.cards[0].png,'base64'),(await send(user,'/'+cards[i].id+'/image')).data);
      assert.equal((await list(user))[0].png,undefined);
    }
    const large=await sharp({create:{width:512,height:512,channels:3,noise:{type:'gaussian',mean:120,sigma:25}}}).png().toBuffer();
    assert.ok(large.length>65536);
    const saved=await send(member,'','POST',large);
    assert.equal(saved.status,200);
    assert.equal((await send(member,'?first=1')).data.cards[1].png,undefined);
    assert.equal((await send(member,'/'+saved.data.id,'DELETE',undefined,saved.data.revision)).status,200);
  });
  await t.test('pixels retain dimensions, metadata removed and images survive a server restart',async()=>{
    const image='/'+cards[1].id+'/image';
    const snapshot=(await send(member,image)).data;
    const info=await sharp(snapshot).metadata();
    assert.equal(info.width,240);assert.equal(info.height,110);assert.equal(info.exif,undefined);
    await app.stop();app=await start();
    const another=await f.session(f.alice);
    assert.deepEqual((await send(another,image)).data,snapshot);
    assert.equal((await list(another)).length,1);
  });
  await t.test('fourth and fifth cards, swap, rename, stale version, replacement and deletion',async()=>{
    for(let i=0;i<4;i++)await add(third);
    const before=await list(third);
    assert.equal(before.length,5);
    assert.deepEqual((await send(third,'?first=1')).data.cards.map(c=>Boolean(c.png)),[true,true,true,false,false]);
    const path='/'+before[0].id;
    assert.equal((await send(third,path,'PATCH',{move:1},before[0].revision)).status,200);
    const next=await list(third);
    assert.equal(next[1].id,before[0].id);assert.equal(next[0].id,before[1].id);
    assert.equal((await send(third,path,'DELETE',undefined,before[0].revision)).status,409);
    assert.equal((await send(third,path,'PATCH',{name:'Демо'},next[1].revision)).status,200);
    const updated=(await list(third))[1];
    assert.equal(updated.name,'Демо');
    const changed=await send(third,path,'PUT',await sharp(png).resize(123,123).png().toBuffer(),updated.revision);
    assert.equal(changed.status,200);
    assert.equal((await sharp((await send(third,path+'/image')).data).metadata()).width,123);
    assert.equal((await send(third,path,'DELETE',undefined,changed.data.revision)).status,200);
    assert.equal((await send(third,path+'/image')).status,404);
    assert.equal((await list(third)).length,4);
  });
  await t.test('sign-out revokes the old cookie without removing cards on the next login',async()=>{
    const logout=await fetch(app.origin+'/api/auth/logout',{method:'POST',headers:{Origin:app.origin,Cookie:owner.cookie}});
    assert.equal(logout.status,200);
    assert.equal((await send(owner,'/'+cards[0].id+'/image')).status,401);
    const login=await fetch(app.origin+'/api/auth/login',{method:'POST',headers:{Origin:app.origin,'Content-Type':'application/json'},
      body:JSON.stringify({login:'qa_owner',password:f.password})});
    assert.equal(login.status,200);
    const cookie=login.headers.get('set-cookie').split(';')[0];
    assert.equal((await list({id:f.owner,cookie}))[0].id,cards[0].id);
  });
});
