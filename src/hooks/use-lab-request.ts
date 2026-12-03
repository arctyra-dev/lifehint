"use client";
import {useRef} from 'react';
import {api} from '@/lib/api-client';
/** Keep an uncertain mutation's idempotency key until its result is acknowledged. */
export function useLabRequest(){
 const attempt=useRef<{signature:string;requestId:string}|null>(null);
 return async function send<T>(path:string,method:string,body:object):Promise<T>{
  const signature=JSON.stringify({path,method,body});
  if(attempt.current?.signature!==signature)attempt.current={signature,requestId:crypto.randomUUID()};
  const result=await api<T>(path,{method,body:JSON.stringify({...body,requestId:attempt.current.requestId})});attempt.current=null;return result;
 };
}
