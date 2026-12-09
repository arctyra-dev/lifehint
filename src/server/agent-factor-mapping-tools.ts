import "server-only";
import { DEFAULT_FACTORS } from "@/contracts";
import { factorMappingAgentTools, journalFactorSourceKey } from "@/contracts/agent-factor-mapping-tools";
import { getDb, type Transaction } from "./db";
import { HttpError } from "./validation";

interface StoredMapping {
  source_key: string;
  factor_code: string;
  factor_label: string;
  detail: string | null;
  revision: number;
}

function mappingView(sourceLabel: string, mapping?: StoredMapping) {
  return {
    sourceLabel,
    factor: mapping ? { code: mapping.factor_code, label: mapping.factor_label, value: mapping.detail ?? true } : null,
    revision: mapping?.revision ?? 0,
  };
}

export async function resolveJournalFactorMappings(userId: string, rawInput: unknown) {
  const { kind, sourceLabels } = factorMappingAgentTools.resolve_journal_factor_mappings.schema.parse(rawInput);
  const db = getDb();
  const keys = sourceLabels.map(journalFactorSourceKey);
  const rows = await db<StoredMapping[]>`select source_key,factor_code,factor_label,detail,revision
    from private.journal_factor_mappings
    where user_id=${userId} and kind=${kind} and source_key=any(${db.array(keys)}::text[])`;
  const byKey = new Map(rows.map(row => [row.source_key, row]));
  return { mappings: sourceLabels.map((label, index) => mappingView(label, byKey.get(keys[index]))) };
}

export async function rememberJournalFactorMapping(tx: Transaction, userId: string, rawInput: unknown) {
  const { kind, sourceLabel, factorCode, detail, expectedRevision } = factorMappingAgentTools.remember_journal_factor_mapping.schema.parse(rawInput);
  const sourceKey = journalFactorSourceKey(sourceLabel);
  const [existing] = await tx<StoredMapping[]>`select source_key,factor_code,factor_label,detail,revision
    from private.journal_factor_mappings where user_id=${userId} and kind=${kind} and source_key=${sourceKey}`;
  if (expectedRevision !== (existing?.revision ?? 0)) {
    throw new HttpError(409, "REVISION_CONFLICT", "Faktorkoblingen er endret. Hent den på nytt før du lagrer.");
  }
  let label = DEFAULT_FACTORS.find(factor => factor.code === factorCode)?.label;
  if (!label) {
    const [stored] = await tx<{ label: string }[]>`select log.data->>'label' as label
      from public.factor_logs log
      where log.user_id=${userId} and log.code=${factorCode} and nullif(btrim(log.data->>'label'),'') is not null
      order by log.created_at desc, log.id desc limit 1`;
    label = stored?.label ?? (existing?.factor_code === factorCode ? existing.factor_label : undefined);
  }
  if (!label) throw new HttpError(400, "UNKNOWN_FACTOR", "Velg en faktor som allerede finnes i LifeHint.");

  const [saved] = await tx<StoredMapping[]>`insert into private.journal_factor_mappings
    (user_id,kind,source_key,source_label,factor_code,factor_label,detail)
    values (${userId},${kind},${sourceKey},${sourceLabel},${factorCode},${label},${detail ?? null})
    on conflict (user_id,kind,source_key) do update
      set source_label=excluded.source_label,factor_code=excluded.factor_code,factor_label=excluded.factor_label,
        detail=excluded.detail,revision=journal_factor_mappings.revision+1,updated_at=now()
    returning source_key,factor_code,factor_label,detail,revision`;
  return { status: "completed" as const, data: mappingView(sourceLabel, saved) };
}
