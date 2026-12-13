import catalog from './catalog.json' with {type:'json'};

const basic=catalog.filter(item=>item.metric!=='otherAwards');

export function evaluate(metrics,owned){
  const grants=new Set(owned);
  for(const item of basic){
    if(Number(metrics[item.metric])>=item.target)grants.add(item.id);
  }
  const otherAwards=basic.filter(item=>grants.has(item.id)).length;
  return catalog.map(item=>{
    const current=item.metric==='otherAwards'?otherAwards:Number(metrics[item.metric]??0);
    if(!Number.isSafeInteger(current)||current<0)throw Error('Invalid achievement metric');
    const earned=grants.has(item.id)||current>=item.target;
    return {...item,current,earned,progress:earned?item.target:current};
  });
}
