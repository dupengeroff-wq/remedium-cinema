import test from 'node:test';
import assert from 'node:assert/strict';
import {matchCache,visibleFilm,savedFilms,complete} from '../src/server/modules/covers/catalog.js';
const row={title:'Пример',release_year:2025,metadata:{id:'tt1234567',title:'Пример',year:2024,genres:['Драма'],overview:'Сюжет фильма.',runtime:90}};
const other={...row,release_year:2000,metadata:{...row.metadata,id:'tt9876543',year:2000}};
test('prefer a complete translation of the same film across spelling and release years',()=>{
  const partial={...row,title:'пример',metadata:{...row.metadata,overview:'English'}};
  for(const year of [null,2024,'2025'])assert.equal(matchCache([partial,row],' ПРИМЕР ',year),row);
  assert(complete(row.metadata));
  assert.equal(visibleFilm(partial.metadata).overview,'');
  assert.equal(matchCache([row],'Пример',2023),null);
});
test('never merge remakes or choose a conflicting identity',()=>{
  assert.equal(matchCache([row,other],'Пример'),false);
  assert.equal(matchCache([row,other],'Пример',2000),other);
  assert.equal(matchCache([row,{...row,metadata:{...other.metadata,year:2024}}],'Пример',2024),false);
});
test('one cache read per history page, no read for missing titles',async()=>{
  let reads=0;
  const query=async(sql,[names])=>{reads++;assert.deepEqual(names,['пример']);return {rows:[row]};};
  assert.deepEqual(await savedFilms(query,['Пример',' пример ',null]),[row]);
  assert.deepEqual(await savedFilms(query,[null]),[]);
  assert.equal(reads,1);
});
