import { describe,expect,it } from 'vitest';
import { bindLocalDockerCreate } from '../scripts/docker-local';

function container(project='lifehint-local',port='55322'){
  return {Image:'synthetic-image',Env:['SYNTHETIC_SECRET=preserved-in-memory'],Labels:{'com.supabase.cli.project':project},HostConfig:{NetworkMode:project,Binds:['synthetic-volume:/data'],PortBindings:{'5432/tcp':[{HostIp:'',HostPort:port}]}},NetworkingConfig:{EndpointsConfig:{[project]:{Aliases:['db']}}}};
}
describe('LifeHint Docker publication guard',()=>{
  it('binds only the owned published ports while preserving configuration and mounts',()=>{
    const input=container();const before=structuredClone(input);
    const result=bindLocalDockerCreate(input,'lifehint-local');
    expect(result.HostConfig.PortBindings['5432/tcp']).toEqual([{HostIp:'127.0.0.1',HostPort:'55322'}]);
    expect(result.Env).toEqual(input.Env);expect(result.HostConfig.Binds).toEqual(input.HostConfig.Binds);
    expect(result.NetworkingConfig).toEqual(input.NetworkingConfig);expect(input).toEqual(before);
  });
  it('accepts the isolated test range and coalesces wildcard IPv4/IPv6 entries',()=>{
    const input=container('lifehint-test','55332');input.HostConfig.PortBindings['5432/tcp'].push({HostIp:'::',HostPort:'55332'});
    expect(bindLocalDockerCreate(input,'lifehint-test').HostConfig.PortBindings['5432/tcp']).toEqual([{HostIp:'127.0.0.1',HostPort:'55332'}]);
  });
  it('never publishes implicit exposed ports',()=>{
    const input={...container(),HostConfig:{...container().HostConfig,PortBindings:{}}};
    expect(bindLocalDockerCreate(input,'lifehint-local').HostConfig.PortBindings).toEqual({});
  });
  it.each(['voysa-pwa','lifehint-test'])('rejects foreign project %s',project=>{
    expect(()=>bindLocalDockerCreate(container(project),'lifehint-local')).toThrow(/ownership/);
  });
  it('rejects unexpected networks, port ranges and automatic publication',()=>{
    const input=container();input.HostConfig.NetworkMode='bridge';expect(()=>bindLocalDockerCreate(input,'lifehint-local')).toThrow(/network/);
    expect(()=>bindLocalDockerCreate(container('lifehint-local','54322'),'lifehint-local')).toThrow(/port/);
    expect(()=>bindLocalDockerCreate(container('lifehint-local','55332'),'lifehint-local')).toThrow(/port/);
    expect(()=>bindLocalDockerCreate({...container(),HostConfig:{...container().HostConfig,PublishAllPorts:true}},'lifehint-local')).toThrow(/publication/);
  });
});
