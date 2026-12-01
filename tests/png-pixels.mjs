import { inflateSync } from 'node:zlib';
// Browser PNG exports are non-interlaced, 8-bit RGBA. Compare pixels rather
// than PNG compression bytes (toBlob and toDataURL may encode differently).
export function pngPixels(png) {
  const w=png.readUInt32BE(16),h=png.readUInt32BE(20);
  if(png[24]!==8||png[25]!==6||png[28]!==0)throw new Error('Expected 8-bit RGBA PNG');
  const chunks=[];for(let at=8;at<png.length;){const size=png.readUInt32BE(at),type=png.toString('ascii',at+4,at+8);if(type==='IDAT')chunks.push(png.subarray(at+8,at+8+size));at+=size+12;}
  const input=inflateSync(Buffer.concat(chunks)),stride=w*4,out=Buffer.alloc(h*stride);
  let at=0;
  for(let y=0;y<h;y++) {
    const filter=input[at++];
    for(let x=0;x<stride;x++) {
      const i=y*stride+x,a=x>=4?out[i-4]:0,b=y?out[i-stride]:0,c=y&&x>=4?out[i-stride-4]:0;
      let prediction=0;
      if(filter===1)prediction=a;
      else if(filter===2)prediction=b;
      else if(filter===3)prediction=Math.floor((a+b)/2);
      else if(filter===4){const p=a+b-c,pa=Math.abs(p-a),pb=Math.abs(p-b),pc=Math.abs(p-c);prediction=pa<=pb&&pa<=pc?a:pb<=pc?b:c;}
      else if(filter!==0)throw new Error('Unknown PNG filter');
      out[i]=(input[at++]+prediction)&255;
    }
  }
  return out;
}
