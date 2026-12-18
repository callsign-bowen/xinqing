/** Decode local GIF frames on demand. Unsupported browsers keep the static preview and native playback. */
export class AnimatedImages {
  private entries=new Map<string,{decoder:ImageDecoder;canvas:HTMLCanvasElement;index:number;count:number;next:number;busy:boolean}>()
  async add(id:string,blob:Blob){
    const Decoder=globalThis.ImageDecoder
    if(!Decoder||this.entries.has(id))return
    const decoder=new Decoder({data:await blob.arrayBuffer(),type:'image/gif'})
    try{
      await decoder.tracks.ready
      const count=decoder.tracks.selectedTrack?.frameCount||1
      if(count<2){decoder.close();return}
      this.entries.set(id,{decoder,canvas:document.createElement('canvas'),index:0,count,next:0,busy:false})
    }catch{decoder.close()}
  }
  tick(id:string,time:number,wake:()=>void){
    const entry=this.entries.get(id);if(!entry||entry.busy||time<entry.next)return
    entry.busy=true
    void entry.decoder.decode({frameIndex:entry.index}).then(({image})=>{
      try{
        if(!this.entries.has(id))return
        const c=entry.canvas;c.width=image.displayWidth;c.height=image.displayHeight
        c.getContext('2d')!.drawImage(image,0,0);entry.index=(entry.index+1)%entry.count
        entry.next=performance.now()+Math.max(40,(image.duration||100000)/1000);wake()
      }finally{image.close()}
    }).catch(()=>this.remove(id)).finally(()=>{entry.busy=false})
  }
  frame(id:string){const e=this.entries.get(id);return e?.canvas.width&&e.next?e.canvas:undefined}
  has(id:string){return this.entries.has(id)}
  remove(id:string){const e=this.entries.get(id);if(e){this.entries.delete(id);e.decoder.close()}}
  clear(){for(const id of this.entries.keys())this.remove(id)}
}
