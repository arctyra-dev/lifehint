import "server-only";
import { getDb,type Transaction } from "./db";
import { HttpError } from "./validation";

export async function reserveBudget(userId:string,requestId:string,amountUsd:number,now=new Date()) {
  return getDb().begin(tx=>reserveBudgetTx(tx,userId,requestId,amountUsd,now));
}
export async function reserveBudgetTx(tx:Transaction,userId:string,requestId:string,amountUsd:number,now=new Date()) {
  if(!Number.isFinite(amountUsd)||amountUsd<=0||amountUsd>10)throw new HttpError(400,"INVALID_RESERVATION","Ugyldig budsjettreservasjon.");
  const month=now.toISOString().slice(0,7)+"-01";
    await tx`select user_id from public.profiles where user_id=${userId} for update`;
    const [old]=await tx`select * from private.budget_reservations where user_id=${userId} and request_id=${requestId}`;
    if(old)return String(old.id);
    await tx`insert into private.budget_months(user_id,month) values(${userId},${month}) on conflict do nothing`;
    const [budget]=await tx`update private.budget_months set reserved_usd=reserved_usd+${amountUsd} where user_id=${userId} and month=${month} and spent_usd+reserved_usd+${amountUsd}<=limit_usd returning *`;
    if(!budget)throw new HttpError(409,"BUDGET_EXCEEDED","Månedsbudsjettet er brukt opp.");
    const [reservation]=await tx`insert into private.budget_reservations(user_id,month,request_id,amount_usd) values(${userId},${month},${requestId},${amountUsd}) returning id`;
    return String(reservation.id);
}
export async function settleBudget(userId:string,reservationId:string,actualUsd:number) {
  await getDb().begin(tx=>settleBudgetTx(tx,userId,reservationId,actualUsd));
}
export async function settleBudgetTx(tx:Transaction,userId:string,reservationId:string,actualUsd:number) {
  if(!Number.isFinite(actualUsd)||actualUsd<0)throw new Error("INVALID_USAGE");
    const [r]=await tx`select * from private.budget_reservations where user_id=${userId} and id=${reservationId} for update`;
    if(!r||r.status!=="reserved")return;
    await tx`update private.budget_months set reserved_usd=greatest(0,reserved_usd-${r.amount_usd}),spent_usd=spent_usd+${actualUsd} where user_id=${userId} and month=${r.month}`;
    await tx`update private.budget_reservations set actual_usd=${actualUsd},status='settled' where user_id=${userId} and id=${reservationId}`;
}
