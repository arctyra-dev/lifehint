import { spawn } from "node:child_process";
import { createRequire } from "node:module";

function pcmDuration(bytes:Buffer):number|null {
  if(bytes.subarray(0,4).toString()!=="RIFF" || bytes.subarray(8,12).toString()!=="WAVE")return null;
  if(bytes.length<44 || bytes.readUInt32LE(4)+8!==bytes.length)throw new Error("INVALID_AUDIO");
  let position=12;let rate=0;let blockAlign=0;let dataBytes=0;
  while(position+8<=bytes.length){
    const kind=bytes.toString("ascii",position,position+4),size=bytes.readUInt32LE(position+4); position+=8;
    if(position+size>bytes.length)throw new Error("INVALID_AUDIO");
    if(kind==="fmt "){
      if(size<16 || bytes.readUInt16LE(position)!==1)return null;
      const channels=bytes.readUInt16LE(position+2),sampleRate=bytes.readUInt32LE(position+4),bits=bytes.readUInt16LE(position+14);
      rate=bytes.readUInt32LE(position+8);blockAlign=bytes.readUInt16LE(position+12);
      if(channels<1 || channels>8 || sampleRate<8000 || sampleRate>192000 || ![8,16,24,32].includes(bits) || blockAlign!==channels*bits/8 || rate!==sampleRate*blockAlign)throw new Error("INVALID_AUDIO");
    }
    if(kind==="data")dataBytes+=size;
    position+=size+(size%2);
  }
  if(!rate || !dataBytes || dataBytes%blockAlign)throw new Error("INVALID_AUDIO");
  return dataBytes/rate;
}
function decoderPath():string {
  if(process.env.LIFEHINT_FFMPEG_PATH)return process.env.LIFEHINT_FFMPEG_PATH;
  try { const binary:unknown=createRequire(import.meta.url)("ffmpeg-static");if(typeof binary==="string")return binary; } catch { /* Explicit failure below; never trust UI duration instead. */ }
  throw new Error("AUDIO_DECODER_UNAVAILABLE");
}
/** Decode into counted PCM on pipes: no temporary health files, no container-duration trust. */
export async function measureAudio(input:Uint8Array,mimeType:string,signal?:AbortSignal):Promise<number> {
  const bytes=Buffer.from(input);if(!bytes.length || bytes.length>12*1024*1024)throw new Error("INVALID_AUDIO");
  if(!["audio/webm","audio/mp4","audio/mpeg","audio/wav","audio/ogg"].includes(mimeType.split(";")[0]))throw new Error("INVALID_AUDIO");
  let duration=pcmDuration(bytes);
  if(duration===null){
    const binary=decoderPath();
    duration=await new Promise<number>((resolve,reject)=>{
      const child=spawn(binary,["-nostdin","-hide_banner","-loglevel","error","-protocol_whitelist","pipe","-i","pipe:0","-map","0:a:0","-vn","-sn","-dn","-t","91","-ac","1","-ar","16000","-f","s16le","pipe:1"],{stdio:["pipe","pipe","ignore"],windowsHide:true});
      let size=0;let settled=false;
      const finish=(error?:Error)=>{if(settled)return;settled=true;clearTimeout(timeout);signal?.removeEventListener("abort",abort);child.kill();if(error)reject(error);else resolve(size/32000);};
      const abort=()=>finish(new Error("AUDIO_VERIFICATION_ABORTED"));
      const timeout=setTimeout(()=>finish(new Error("AUDIO_VERIFICATION_TIMEOUT")),20_000);
      signal?.addEventListener("abort",abort,{once:true});
      child.stdout.on("data",(chunk:Buffer)=>{size+=chunk.length;if(size>90*32000)finish(new Error("AUDIO_TOO_LONG"));});
      child.on("error",()=>finish(new Error("AUDIO_DECODER_UNAVAILABLE")));
      child.on("close",code=>finish(code!==0 || size===0?new Error("INVALID_AUDIO"):undefined));
      child.stdin.on("error",()=>{});child.stdin.end(bytes);
      if(signal?.aborted)abort();
    });
  }
  if(duration<=0 || !Number.isFinite(duration))throw new Error("INVALID_AUDIO");
  if(duration>90)throw new Error("AUDIO_TOO_LONG");
  return duration;
}
