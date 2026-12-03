"use client";
import { Suspense, useEffect } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Loading } from "@/components/common";
import { useSession } from "@/components/providers";
import { isValidLocalDate, localDate } from "@/hooks/use-resource";
function RegisterRedirect() {
  const router = useRouter(); const search = useSearchParams(); const { session } = useSession();
  useEffect(() => {
    if (!session?.profile) return;
    const today = localDate(session.profile.timeZone); const candidate = search.get("date");
    const date = candidate && isValidLocalDate(candidate) && candidate <= today ? candidate : today;
    const kind = search.get("kind") === "night" ? "night" : "day"; const query = new URLSearchParams();
    for (const key of ["from", "to", "source", "focus"]) { const value = search.get(key); if (value) query.set(key, value); }
    query.set("kind", kind); router.replace(`${date === today ? "/today" : `/history/${date}`}?${query}#${kind}`);
  }, [router, search, session]); return <Loading/>;
}
export default function Register() { return <Suspense fallback={<Loading/>}><RegisterRedirect/></Suspense>; }
