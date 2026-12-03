"use client";
import { useRef } from "react";
import { api } from "@/lib/api-client";

/** Retry an unresolved mutation with the same key; drafts stay only in memory. */
export function useWorkoutRequest() {
  const attempt=useRef<{signature:string;requestId:string}|null>(null);
  return async function send<T>(path:string,method:string,body:object):Promise<T> {
    const signature=JSON.stringify({path,method,body});
    if(attempt.current?.signature!==signature)attempt.current={signature,requestId:crypto.randomUUID()};
    const result=await api<T>(path,{method,body:JSON.stringify({...body,requestId:attempt.current.requestId})});
    attempt.current=null;
    return result;
  };
}
