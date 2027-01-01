// Synthetic, non-financial fixtures. Neither generation nor reading uses a CDN.
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import sharp from 'sharp';
import {prepareZXingModule,writeBarcode,readBarcodes} from 'zxing-wasm';
const wasmBinary=await readFile(new URL(import.meta.resolve('zxing-wasm/full/zxing_full.wasm')));
prepareZXingModule({overrides:{wasmBinary}});
const dest=process.argv[2];
await mkdir(dest,{recursive:true});
for(const [i,format] of ['QRCode','Code128','DataMatrix','QRCode','QRCode'].entries()){
  const data='RC-DEMO-'+(i+1);
  const out=await writeBarcode(data,{format, options:i===2?'version=26':'',scale:[15,6,18,13,16][i]});
  const image=Buffer.from(await out.image.arrayBuffer());
  const {width,height}=await sharp(image).metadata();
  const file=join(dest,['qr.png','bars.jpeg','matrix.webp','next.png','last.png'][i]);
  await sharp({create:{width:1080,height:1920,channels:3,background:'#25324b'}})
    .composite([{input:image,top:650,left:Math.floor((1080-width)/2)}])
    .toFile(file);
  const pixels=await sharp(file).ensureAlpha().raw().toBuffer();
  const hits=await readBarcodes({data:new Uint8ClampedArray(pixels),width:1080,height:1920});
  const {text,position}=hits.find(x=>x.isValid) || {};
  if(text!==data)throw Error('Unreadable fixture');
  console.log(format,width,height,position);
}
await sharp({create:{width:720,height:800,channels:3,background:'white'}}).png().toFile(join(dest,'blank.png'));
if(process.argv[3]==='verify'){
  for(const [i,format] of ['QRCode','Code128','DataMatrix','QRCode','QRCode'].entries()){
    const data=new Uint8Array(await readFile(join(dest,'processed-'+i+'.png')));
    const {width,height}=await sharp(data).metadata();
    const [hit]=await readBarcodes(data);
    if(!hit?.isValid||hit.format!==format||hit.text!=='RC-DEMO-'+(i+1))throw Error('Incorrect crop for '+format);
    if((i===1||i===2)&&(width<2*height))throw Error('Rectangular code distorted');
    console.log('verified',format,width,height);
  }
}
