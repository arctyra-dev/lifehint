import {test,expect} from "@playwright/test";

test("place search and map previews require authentication and reject foreign-origin writes",async({request})=>{
  for(const [path,data] of [["places/search",{query:"Oslo, Norge"}],["places/preview",{latitude:59.91,longitude:10.75}]] as const){
    const anonymous=await request.post(`/api/${path}`,{data});
    expect(anonymous.status()).toBe(401);
    expect(anonymous.headers()["cache-control"]).toContain("no-store");
    expect((await anonymous.json()).error.code).toBe("UNAUTHENTICATED");
    const crossOrigin=await request.post(`/api/${path}`,{data,headers:{Origin:"https://untrusted.example.test"}});
    expect(crossOrigin.status()).toBe(403);
    expect((await crossOrigin.json()).error.code).toBe("ORIGIN_REJECTED");
  }
});
