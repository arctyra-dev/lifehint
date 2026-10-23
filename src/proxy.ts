import { createServerClient } from "@supabase/ssr";
import { NextResponse,type NextRequest } from "next/server";
export async function proxy(request:NextRequest) {
  let response=NextResponse.next({request});
  const url=process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key=process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY??process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if(url&&key){const client=createServerClient(url,key,{cookies:{getAll:()=>request.cookies.getAll(),setAll:values=>{for(const {name,value} of values)request.cookies.set(name,value);response=NextResponse.next({request});for(const {name,value,options} of values)response.cookies.set(name,value,{...options,httpOnly:true,sameSite:"lax",secure:request.nextUrl.protocol==="https:"||process.env.NODE_ENV==="production"});}}});await client.auth.getUser();}
  response.headers.set("Cache-Control","private, no-store, max-age=0");
  return response;
}
export const config={matcher:["/((?!_next/static|_next/image|favicon.ico|icons/|sw.js|manifest.webmanifest).*)"]};
