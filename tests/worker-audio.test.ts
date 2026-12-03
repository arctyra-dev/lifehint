import { describe,expect,it } from "vitest";
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { measureAudio } from "../src/worker/audio";

function wav(seconds:number){const bytes=Buffer.alloc(44+seconds*32000);bytes.write("RIFF",0);bytes.writeUInt32LE(bytes.length-8,4);bytes.write("WAVEfmt ",8);bytes.writeUInt32LE(16,16);bytes.writeUInt16LE(1,20);bytes.writeUInt16LE(1,22);bytes.writeUInt32LE(16000,24);bytes.writeUInt32LE(32000,28);bytes.writeUInt16LE(2,32);bytes.writeUInt16LE(16,34);bytes.write("data",36);bytes.writeUInt32LE(seconds*32000,40);return bytes;}
describe("server-side recording verification",()=>{
  it("measures PCM bytes rather than accepting a client duration",async()=>{expect(await measureAudio(wav(90),"audio/wav")).toBe(90);});
  it("rejects actual recordings longer than ninety seconds",async()=>{await expect(measureAudio(wav(91),"audio/wav")).rejects.toThrow("AUDIO_TOO_LONG");});
  it("rejects truncated PCM data instead of trusting RIFF metadata",async()=>{await expect(measureAudio(wav(5).subarray(0,100),"audio/wav")).rejects.toThrow("INVALID_AUDIO");});
  it("decodes actual browser WebM audio even without finite container duration",async()=>{
    const binary=createRequire(import.meta.url)("ffmpeg-static") as string;
    const webm=execFileSync(binary,["-hide_banner","-loglevel","error","-i","pipe:0","-c:a","libopus","-f","webm","pipe:1"],{input:wav(1),timeout:10000,windowsHide:true,maxBuffer:1024*1024});
    expect(await measureAudio(webm,"audio/webm;codecs=opus")).toBeCloseTo(1,1);
  });
  it("rejects long compressed audio based on decoded samples",async()=>{
    const binary=createRequire(import.meta.url)("ffmpeg-static") as string;
    const webm=execFileSync(binary,["-hide_banner","-loglevel","error","-i","pipe:0","-c:a","libopus","-f","webm","pipe:1"],{input:wav(91),timeout:10000,windowsHide:true,maxBuffer:1024*1024});
    await expect(measureAudio(webm,"audio/webm")).rejects.toThrow("AUDIO_TOO_LONG");
  });
});
