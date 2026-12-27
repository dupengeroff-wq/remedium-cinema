const key=value=>String(value||'').trim().replace(/\s+/gu,' ').toLocaleLowerCase('ru');
export const russian=value=>typeof value==='string'&&/[а-яё]/i.test(value);
export const complete=film=>Boolean(film?.year && film.runtime>0 && film.genres?.length &&
  film.genres.every(russian) && russian(film.overview));

// A regional release year may differ from the original release year.
// Never resolve two distinct films by choosing the newest cache entry.
export function matchCache(rows,title,year){
  const name=key(title);
  if(!name)return null;
  const matches=rows.filter(row=>key(row.title)===name && (!year||
    [row.release_year,row.metadata.year].some(y=>Number(y)===Number(year))));
  if(!matches.length)return null;
  if(matches.length>1&&(!matches[0].metadata.id||
      matches.some(row=>row.metadata.id!==matches[0].metadata.id)))return false;
  return matches.find(row=>complete(row.metadata))||matches.find(row=>russian(row.metadata.overview))||matches[0];
}

export async function savedFilms(query,titles){
  const names=[...new Set(titles.map(key).filter(Boolean))];
  if(!names.length)return [];
  return (await query(`SELECT title,release_year,metadata FROM film_metadata_cache
    WHERE lower(regexp_replace(trim(title),'[[:space:]]+',' ','g'))=ANY($1::text[])
    ORDER BY updated_at DESC,title`,[names])).rows;
}

export function visibleFilm(film){
  const {id,title,year,release_year,runtime,poster_key,genres,overview}=film;
  return {id,title,year:year||release_year,runtime,poster_key,
    genres:Array.isArray(genres)?genres.filter(russian):[],overview:russian(overview)?overview:''};
}
