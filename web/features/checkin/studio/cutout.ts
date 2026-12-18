/** Remove contiguous background pixels matching the corners; keep enclosed colors in the artwork. */
export async function cutout(image:HTMLImageElement,stamp?:string):Promise<Blob>{
  const c=document.createElement('canvas'),scale=Math.min(1,2048/Math.max(image.naturalWidth,image.naturalHeight))
  c.width=Math.max(1,Math.round(image.naturalWidth*scale));c.height=Math.max(1,Math.round(image.naturalHeight*scale))
  const ctx=c.getContext('2d',{willReadFrequently:true})!
  ctx.drawImage(image,0,0,c.width,c.height)
  const pixels=ctx.getImageData(0,0,c.width,c.height),{data}=pixels,w=c.width,h=c.height
  const visited=new Uint8Array(w*h),queue=new Int32Array(w*h)
  for(const start of [0,w-1,w*(h-1),w*h-1]){
    if(visited[start])continue
    const offset=start*4,background=[data[offset],data[offset+1],data[offset+2]],originalAlpha=data[offset+3]
    let read=0,end=1;queue[0]=start;visited[start]=1
    function offer(n:number){
      if(visited[n])return
      const i=n*4
      if(data[i+3]>10&&(originalAlpha<10||Math.max(...background.map((v,k)=>Math.abs(data[i+k]-v)))>28))return
      visited[n]=1;queue[end++]=n
    }
    while(read<end){const n=queue[read++];data[n*4+3]=0
      if(n%w)offer(n-1);if(n%w<w-1)offer(n+1);if(n>=w)offer(n-w);if(n<(h-1)*w)offer(n+w)}
  }
  if(stamp){const n=parseInt(stamp.slice(1),16)
    for(let i=0;i<data.length;i+=4){data[i+3]*=(1-(data[i]*.299+data[i+1]*.587+data[i+2]*.114)/255);data[i]=n>>16;data[i+1]=(n>>8)&255;data[i+2]=n&255}}
  ctx.putImageData(pixels,0,0)
  return new Promise((resolve,reject)=>c.toBlob(blob=>blob?resolve(blob):reject(Error('图片处理失败')),'image/png'))
}
