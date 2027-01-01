// Only same-origin assets. Keep decoded data in this short-lived worker.
// Send back geometry and comparison results, never the payload.
importScripts('/wallet-zxing.js');
ZXingWASM.prepareZXingModule({overrides:{locateFile:()=>'/wallet-reader.wasm'}});
let originals=[];
self.onmessage=async({data:{pixels,initial}})=>{
  try{
    const hits=(await ZXingWASM.readBarcodes(pixels,{tryHarder:true,tryRotate:true,maxNumberOfSymbols:8}))
      .filter(x=>x.isValid&&x.bytes.length);
    if(initial)originals=hits;
    const matches=hits.some(hit=>originals.some(old=>old.format===hit.format&&
      old.bytes.length===hit.bytes.length&&old.bytes.every((b,i)=>hit.bytes[i]===b)));
    self.postMessage({count:hits.length,matches,points:hits.length===1?Object.values(hits[0].position):null});
  }catch{self.postMessage({unavailable:true});}
};
