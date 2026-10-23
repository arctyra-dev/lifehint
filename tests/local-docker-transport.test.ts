import { randomUUID } from 'node:crypto';
import { chmodSync,existsSync,unlinkSync } from 'node:fs';
import { createServer,type RequestListener } from 'node:http';
import type { Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { describe,expect,it,vi } from 'vitest';
import { startWithLoopback } from '../scripts/docker-local';

// Every start supplies this synthetic engine explicitly: these tests never
// inspect Docker's context, start containers, or contact the actual engine.
async function fakeEngine(handler:RequestListener){
  const socket=process.platform==='win32'
    ?`\\\\.\\pipe\\lifehint-transport-test-${randomUUID()}`
    :join(tmpdir(),`lh-test-${randomUUID()}.sock`);
  const server=createServer(handler);
  const connections=new Set<Socket>();
  server.on('connection',client=>{
    connections.add(client);
    client.on('error',()=>{});
    client.once('close',()=>connections.delete(client));
  });
  await new Promise<void>((resolve,reject)=>{
    server.once('error',reject);server.listen(socket,resolve);
  });
  if(process.platform!=='win32')chmodSync(socket,0o600);
  return {server,socket,connections,async close(){
    for(const connection of connections)connection.destroy();
    await new Promise<void>(resolve=>server.close(()=>resolve()));
    if(process.platform!=='win32'&&existsSync(socket))unlinkSync(socket);
  }};
}

const clientPrelude=String.raw`
import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
const endpoint=process.env.DOCKER_HOST;
assert.ok(endpoint);
const socketPath=endpoint.startsWith('npipe:')
  ?'\\\\.\\pipe\\'+endpoint.split('/').at(-1)
  :decodeURIComponent(new URL(endpoint).pathname);
for(const name of ['DOCKER_CONTEXT','DOCKER_TLS','DOCKER_TLS_VERIFY','DOCKER_CERT_PATH']){
  assert.equal(process.env[name],undefined);
}
// A broken stream/upgrade must fail promptly instead of hanging the test suite.
setTimeout(()=>{process.stderr.write('Synthetic client timed out');process.exit(7);},4000).unref();
`;

function runClient(socket:string,script:string){
  return startWithLoopback(process.execPath,['--input-type=module','-e',clientPrelude+script],
    'lifehint-local',process.cwd(),socket);
}

function ownedCreate(){
  return {Image:'synthetic-image',Env:['SYNTHETIC_PRIVATE_KEY=synthetic-memory-only'],
    Labels:{'com.supabase.cli.project':'lifehint-local'},
    HostConfig:{NetworkMode:'lifehint-local',Binds:['synthetic-volume:/data'],
      PortBindings:{'5432/tcp':[{HostIp:'',HostPort:'55322'},{HostIp:'::',HostPort:'55322'}]}},
    NetworkingConfig:{EndpointsConfig:{'lifehint-local':{Aliases:['synthetic-db']}}}};
}

describe('isolated Docker transport',()=>{
  it('rewrites chunked owned create requests and preserves private configuration in memory',async()=>{
    const received:{body:ReturnType<typeof ownedCreate>;transferEncoding:string|undefined;length:string|undefined}[]=[];
    const engine=await fakeEngine((req,res)=>{
      const chunks:Buffer[]=[];
      req.on('data',(chunk:Buffer)=>chunks.push(chunk));
      req.on('end',()=>{
        received.push({body:JSON.parse(Buffer.concat(chunks).toString()),
          transferEncoding:req.headers['transfer-encoding'],length:req.headers['content-length']});
        res.writeHead(201,{'content-type':'application/json'});res.end('{"Id":"synthetic-id"}');
      });
    });
    const stdout=vi.spyOn(process.stdout,'write');
    try{
      for(const name of ['DOCKER_CONTEXT','DOCKER_TLS','DOCKER_TLS_VERIFY','DOCKER_CERT_PATH']){
        vi.stubEnv(name,'synthetic-parent-setting');
      }
      const output=await runClient(engine.socket,`
const body=JSON.stringify(${JSON.stringify(ownedCreate())});
const result=await new Promise((resolve,reject)=>{
  const req=http.request({socketPath,method:'POST',path:'/v1.51/containers/create?name=supabase_db_lifehint-local',
    headers:{'content-type':'application/json','transfer-encoding':'chunked'}},res=>{
    let text='';res.on('data',chunk=>text+=chunk);res.on('end',()=>resolve({status:res.statusCode,text}));
  });
  req.on('error',reject);req.write(body.slice(0,17));req.end(body.slice(17));
});
assert.deepEqual(result,{status:201,text:'{"Id":"synthetic-id"}'});
process.stdout.write('created');
`);
      expect(output).toBe('created');
      expect(output).not.toContain('synthetic-memory-only');
      expect(stdout.mock.calls.map(([chunk])=>String(chunk)).join('')).not.toContain('synthetic-memory-only');
      expect(received).toHaveLength(1);
      expect(received[0].transferEncoding).toBeUndefined();
      expect(Number(received[0].length)).toBeGreaterThan(0);
      expect(received[0].body).toEqual({...ownedCreate(),HostConfig:{...ownedCreate().HostConfig,
        PortBindings:{'5432/tcp':[{HostIp:'127.0.0.1',HostPort:'55322'}]}}});
    }finally{stdout.mockRestore();vi.unstubAllEnvs();await engine.close();}
  });

  it('rejects foreign names, ownership, networks and ports before forwarding',async()=>{
    let forwarded=0;
    const engine=await fakeEngine((_req,res)=>{forwarded++;res.end('unexpected');});
    const cases=[
      {name:'supabase_db_foreign',body:ownedCreate()},
      {name:'supabase_db_lifehint-local',body:{...ownedCreate(),Labels:{'com.supabase.cli.project':'foreign'}}},
      {name:'supabase_db_lifehint-local',body:{...ownedCreate(),HostConfig:{...ownedCreate().HostConfig,NetworkMode:'foreign'}}},
      {name:'supabase_db_lifehint-local',body:{...ownedCreate(),HostConfig:{...ownedCreate().HostConfig,
        PortBindings:{'5432/tcp':[{HostIp:'',HostPort:'54322'}]}}}},
    ];
    try{
      const output=await runClient(engine.socket,`
for(const item of ${JSON.stringify(cases)}){
  const status=await new Promise((resolve,reject)=>{
    const req=http.request({socketPath,method:'POST',path:'/v1.51/containers/create?name='+item.name},res=>{
      res.resume();res.on('end',()=>resolve(res.statusCode));
    });req.on('error',reject);req.end(JSON.stringify(item.body));
  });assert.equal(status,403);
}
process.stdout.write('rejected');
`);
      expect(output).toBe('rejected');expect(forwarded).toBe(0);
    }finally{await engine.close();}
  });

  it('streams archive upload bytes before the request ends',async()=>{
    const first=[0,255,17,128],last=[99,0,13,10,254];
    const chunks:Buffer[]=[];let path:string|undefined;let method:string|undefined;
    const engine=await fakeEngine((req,res)=>{
      path=req.url;method=req.method;
      req.on('data',(chunk:Buffer)=>{
        chunks.push(chunk);
        if(chunks.length===1){res.writeHead(200);res.write('ready');}
      });
      req.on('end',()=>res.end('done'));
    });
    try{
      expect(await runClient(engine.socket,`
await new Promise((resolve,reject)=>{
  let sentTail=false,text='';
  const req=http.request({socketPath,method:'PUT',path:'/v1.51/containers/synthetic/archive?path=%2Fhome%2Fkong',
    headers:{'content-type':'application/x-tar'}},res=>{
    res.on('data',chunk=>{
      text+=chunk;
      if(text.includes('ready')&&!sentTail){sentTail=true;req.end(Buffer.from(${JSON.stringify(last)}));}
    });res.on('end',()=>{assert.equal(text,'readydone');resolve();});
  });req.on('error',reject);req.write(Buffer.from(${JSON.stringify(first)}));
});process.stdout.write('uploaded');
`)).toBe('uploaded');
      expect(method).toBe('PUT');expect(path).toBe('/v1.51/containers/synthetic/archive?path=%2Fhome%2Fkong');
      expect(Buffer.concat(chunks)).toEqual(Buffer.from([...first,...last]));
    }finally{await engine.close();}
  });

  it('closes an unfinished events upstream when the child exits',async()=>{
    const engine=await fakeEngine((_req,res)=>{
      res.writeHead(200,{'content-type':'application/json'});res.write('{"synthetic":true}\n');
    });
    try{
      expect(await runClient(engine.socket,`
http.get({socketPath,path:'/v1.51/events'},res=>{
  res.once('data',()=>{process.stdout.write('event');process.exit(0);});
}).on('error',()=>process.exit(8));
`)).toBe('event');
      await delay(50);expect(engine.connections.size).toBe(0);
    }finally{await engine.close();}
  });

  it('forwards upgrade body and both buffered heads exactly, then closes the upstream',async()=>{
    const engine=await fakeEngine((_req,res)=>{res.writeHead(404);res.end();});
    const body=Buffer.from('{"Detach":false,"Tty":false}');
    const clientHead=Buffer.from([0,1,254,255]);const clientTail=Buffer.from([99,0,127]);
    const serverHead=Buffer.from([0,2,13,10,255]);const serverTail=Buffer.from([128,88,0]);
    const received:Buffer[]=[];let requestPath:string|undefined;let contentLength:string|undefined;let upstreamEnded=false;
    engine.server.on('upgrade',(req,socket,head)=>{
      requestPath=req.url;contentLength=req.headers['content-length'];
      // Node's upgraded HTTP sockets allow half-open connections. Complete
      // the fake engine's writable half only after the proxy closes its side.
      socket.once('end',()=>{upstreamEnded=true;socket.end();});
      let replied=false,completed=false;
      function accept(chunk:Buffer){
        received.push(chunk);const size=Buffer.concat(received).length;
        if(!replied&&size>=body.length+clientHead.length){
          replied=true;
          socket.write(Buffer.concat([Buffer.from('HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: tcp\r\n\r\n'),serverHead]));
        }
        if(!completed&&size>=body.length+clientHead.length+clientTail.length){completed=true;socket.write(serverTail);}
      }
      socket.on('data',accept);if(head.length)accept(head);
    });
    try{
      expect(await runClient(engine.socket,`
const body=Buffer.from(${JSON.stringify([...body])});
const expected=Buffer.from(${JSON.stringify([...serverHead,...serverTail])});
const client=net.createConnection(socketPath);let data=Buffer.alloc(0),sentTail=false;
client.on('error',()=>process.exit(9));
client.on('connect',()=>client.write(Buffer.concat([
  Buffer.from('POST /v1.51/exec/synthetic/start HTTP/1.1\\r\\nHost: docker.local\\r\\nConnection: Upgrade\\r\\nUpgrade: tcp\\r\\nContent-Length: '+body.length+'\\r\\n\\r\\n'),
  body,Buffer.from(${JSON.stringify([...clientHead])})
])));
client.on('data',chunk=>{
  data=Buffer.concat([data,chunk]);const boundary=data.indexOf('\\r\\n\\r\\n');
  if(boundary<0)return;
  assert.ok(data.subarray(0,boundary).toString().startsWith('HTTP/1.1 101'));
  const payload=data.subarray(boundary+4);
  if(payload.length>=${serverHead.length}&&!sentTail){sentTail=true;client.write(Buffer.from(${JSON.stringify([...clientTail])}));}
  if(payload.length>=expected.length){assert.deepEqual(payload,expected);process.stdout.write('upgraded');process.exit(0);}
});
`)).toBe('upgraded');
      expect(requestPath).toBe('/v1.51/exec/synthetic/start');expect(Number(contentLength)).toBe(body.length);
      expect(Buffer.concat(received)).toEqual(Buffer.concat([body,clientHead,clientTail]));
      await delay(50);
      expect(upstreamEnded).toBe(true);expect(engine.connections.size).toBe(0);
    }finally{await engine.close();}
  });
});
