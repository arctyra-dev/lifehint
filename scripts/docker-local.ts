import { execFileSync,spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { chmodSync,existsSync,unlinkSync } from 'node:fs';
import { createServer,request,type IncomingMessage,type ServerResponse } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createConnection,type Socket } from 'node:net';

export type LocalProject='lifehint-local'|'lifehint-test';
interface CreateBody {
  Labels?:Record<string,string>;
  HostConfig?:{NetworkMode?:string;PublishAllPorts?:boolean;PortBindings?:Record<string,{HostIp?:string;HostPort?:string}[]>;[key:string]:unknown};
  [key:string]:unknown;
}

/** Docker Desktop can ignore bridge defaults. Explicitly bind each owned port
 * at creation time, before any container can listen. All other settings remain
 * intact, including the CLI's later private file uploads and named volumes. */
export function bindLocalDockerCreate<T extends CreateBody>(input:T,project:LocalProject):T {
  if(input.Labels?.['com.supabase.cli.project']!==project)throw new Error('Docker container ownership mismatch.');
  if(input.HostConfig?.NetworkMode!==project)throw new Error('Docker container network mismatch.');
  if(input.HostConfig.PublishAllPorts)throw new Error('Implicit port publication is prohibited.');
  const first=project==='lifehint-local'?55320:55330;
  const result=structuredClone(input);
  for(const [port,bindings] of Object.entries(result.HostConfig!.PortBindings??{})){
    const seen=new Set<string>();
    result.HostConfig!.PortBindings![port]=bindings.map(binding=>{
      if(!/^\d+$/.test(binding.HostPort??''))throw new Error('Unexpected Docker host port.');
      const number=Number(binding.HostPort);
      if(number<first||number>first+9)throw new Error('Unexpected Docker host port.');
      return {...binding,HostIp:'127.0.0.1'};
    }).filter(binding=>{if(seen.has(binding.HostPort!))return false;seen.add(binding.HostPort!);return true;});
  }
  return result;
}

function engineSocket(){
  const context=JSON.parse(execFileSync('docker',['context','inspect','--format','{{json .Endpoints.docker.Host}}'],{encoding:'utf8',stdio:['ignore','pipe','pipe'],windowsHide:true})) as string;
  if(context.startsWith('npipe:'))return `\\\\.\\pipe\\${context.replace(/^npipe:\/+\.\/pipe\//,'')}`;
  if(context.startsWith('unix://'))return decodeURIComponent(new URL(context).pathname);
  throw new Error('LifeHint setup requires a local Docker socket, not a remote Docker endpoint.');
}

/** A private, short-lived OS socket changes DOCKER_HOST only in the CLI child.
 * It never opens a TCP Docker API or changes Docker's global configuration.
 * Credentials pass through memory only; request/response bodies are not logged. */
export async function startWithLoopback(binary:string,args:string[],project:LocalProject,cwd:string,upstream=engineSocket()):Promise<string>{
  const socket=process.platform==='win32'?`\\\\.\\pipe\\lifehint-docker-${randomUUID()}`:join(tmpdir(),`lifehint-docker-${randomUUID()}.sock`);
  const sockets=new Set<Socket>();
  const engineSockets=new Set<Socket>();
  function trackEngine(socket:Socket){if(engineSockets.has(socket))return;engineSockets.add(socket);socket.once('close',()=>engineSockets.delete(socket));}
  function forward(req:IncomingMessage,res:ServerResponse,body?:Buffer){
    const headers={...req.headers};
    if(body){delete headers['transfer-encoding'];headers['content-length']=String(body.length);}
    const remote=request({socketPath:upstream,path:req.url,method:req.method,headers},response=>{
      res.writeHead(response.statusCode??502,response.headers);response.pipe(res);
    });
    remote.once('socket',trackEngine);
    remote.on('error',()=>{if(!res.headersSent)res.writeHead(502);res.end('Local Docker request failed.');});
    req.on('aborted',()=>remote.destroy());
    res.on('close',()=>{if(!res.writableEnded)remote.destroy();});
    if(body)remote.end(body);else req.pipe(remote);
  }
  const server=createServer((req,res)=>{
    if(req.method!=='POST'||!/(?:^|\/)containers\/create(?:\?|$)/.test(req.url??'')){forward(req,res);return;}
    const chunks:Buffer[]=[];let size=0;
    req.on('data',(chunk:Buffer)=>{size+=chunk.length;if(size<=2*1024*1024)chunks.push(chunk);else req.destroy();});
    req.on('end',()=>{
      try{
        const name=new URL(req.url??'', 'http://docker.local').searchParams.get('name')??'';
        if(!name.startsWith('supabase_')||!name.endsWith(`_${project}`))throw new Error('Unexpected container name.');
        const body=bindLocalDockerCreate(JSON.parse(Buffer.concat(chunks).toString('utf8')) as CreateBody,project);
        forward(req,res,Buffer.from(JSON.stringify(body)));
      }
      catch{res.writeHead(403,{'content-type':'text/plain'});res.end('LifeHint Docker publication guard rejected container creation.');}
    });
  });
  server.on('connection',client=>{sockets.add(client);client.once('close',()=>sockets.delete(client));});
  // Docker attach/exec uses an HTTP connection upgrade during CLI bootstrap.
  server.on('upgrade',(req,client,head)=>{
    const engine=createConnection(upstream);trackEngine(engine);
    engine.once('connect',()=>{
      // Forward the original HTTP handshake AND already-read body before
      // waiting for the engine response. Exec start may include a JSON body.
      engine.write(`${req.method} ${req.url} HTTP/${req.httpVersion}\r\n${req.rawHeaders.reduce((lines,value,index)=>index%2===0?`${lines}${value}: `:`${lines}${value}\r\n`,'')}\r\n`);
      if(head.length)engine.write(head);
      engine.pipe(client);client.pipe(engine);
    });
    client.once('close',()=>engine.destroy());engine.once('error',()=>client.destroy());
  });
  await new Promise<void>((resolve,reject)=>{server.once('error',reject);server.listen(socket,()=>{server.removeListener('error',reject);resolve();});});
  if(process.platform!=='win32')chmodSync(socket,0o600);
  try{
    const env:NodeJS.ProcessEnv={...process.env,DOCKER_HOST:process.platform==='win32'?`npipe:////./pipe/${socket.split('\\').at(-1)}`:`unix://${socket}`};
    delete env.DOCKER_CONTEXT;delete env.DOCKER_TLS;delete env.DOCKER_TLS_VERIFY;delete env.DOCKER_CERT_PATH;
    return await new Promise<string>((resolve,reject)=>{
      const child=spawn(binary,args,{cwd,env,stdio:['ignore','pipe','pipe'],windowsHide:true});
      let stdout='',stderr='';
      child.stdout.on('data',chunk=>{stdout=(stdout+String(chunk)).slice(-20*1024*1024);});
      child.stderr.on('data',chunk=>{stderr=(stderr+String(chunk)).slice(-2*1024*1024);});
      child.once('error',()=>reject(new Error('Could not start the isolated Supabase CLI.')));
      child.once('exit',code=>{
        if(code===0){resolve(stdout);return;}
        const safe=stderr.split(/\r?\n/).filter(line=>!/eyJ|sb_secret_|sb_publishable_|sk-|password|service.role|anon.key|DATABASE_URL|API_KEY|postgresql:/i.test(line)).slice(-6).join('\n');
        reject(new Error(`Isolated Supabase startup failed (${code??'unknown'}). ${safe}`));
      });
    });
  }finally{
    for(const engine of engineSockets)engine.destroy();
    for(const client of sockets)client.destroy();
    await new Promise<void>(resolve=>server.close(()=>resolve()));
    if(process.platform!=='win32'&&existsSync(socket))unlinkSync(socket);
  }
}

export function assertLoopbackPublications(project:LocalProject){
  const names=execFileSync('docker',['ps','--filter',`label=com.supabase.cli.project=${project}`,'--format','{{.Names}}'],{encoding:'utf8',stdio:['ignore','pipe','pipe'],windowsHide:true}).trim().split(/\r?\n/).filter(Boolean);
  if(!names.length)throw new Error('No running LifeHint backend containers were found.');
  for(const name of names){
    if(!name.endsWith(`_${project}`))throw new Error('Unexpected LifeHint container identity.');
    const ports=JSON.parse(execFileSync('docker',['inspect',name,'--format','{{json .NetworkSettings.Ports}}'],{encoding:'utf8',stdio:['ignore','pipe','pipe'],windowsHide:true})) as Record<string,{HostIp:string;HostPort:string}[]|null>;
    if(Object.values(ports).some(bindings=>bindings?.some(binding=>binding.HostIp!=='127.0.0.1')))throw new Error('LifeHint backend is not bound exclusively to loopback. Stop only this LifeHint project and rerun local setup.');
  }
}
