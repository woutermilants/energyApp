import { useState, useEffect, useCallback } from "react";
import { generateClient } from "aws-amplify/api";
import type { CostConfigEntry } from "../types/costConfig";
import { RATES } from "../graphql/queries";
import { UPSERT_RATE, DELETE_RATE } from "../graphql/mutations";

const client = generateClient();

function gql(query: string, variables?: Record<string, unknown>): Promise<any> {
  return client.graphql({ query, variables }) as Promise<any>;
}

interface RateApiItem {
  rateId:      string;
  utility:     string;
  category:    string;
  subcost:     string;
  description: string;
  value:       number | null;
  unit:        string | null;
  validFrom:   string;
  validTo:     string | null;
}

function toEntry(r: RateApiItem): CostConfigEntry {
  return {
    id:          r.rateId,
    category:    r.utility.toLowerCase()  as CostConfigEntry["category"],
    subcategory: r.category.toLowerCase() as CostConfigEntry["subcategory"],
    key:         r.subcost,
    description: r.description,
    rate:        r.value,
    unit:        r.unit,
    validFrom:   r.validFrom,
    validTo:     r.validTo,
  };
}

function toRateInput(form: Omit<CostConfigEntry, "id">, rateId?: string) {
  return {
    ...(rateId ? { rateId } : {}),
    utility:     form.category.toUpperCase(),
    category:    form.subcategory.toUpperCase(),
    subcost:     form.key,
    description: form.description,
    value:       form.rate,
    unit:        form.unit,
    validFrom:   form.validFrom,
    validTo:     form.validTo,
  };
}

export function useRates() {
  const [entries, setEntries] = useState<CostConfigEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error,   setError]   = useState<Error | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    gql(RATES)
      .then((resp) => {
        if (!cancelled) {
          setEntries((resp.data?.rates ?? []).map(toEntry));
          setLoading(false);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(err instanceof Error ? err : new Error(String(err)));
          setLoading(false);
        }
      });
    return () => { cancelled = true; };
  }, []);

  const upsertEntry = useCallback(async (
    form: Omit<CostConfigEntry, "id">,
    existingId?: string,
  ): Promise<CostConfigEntry> => {
    const input = toRateInput(form, existingId);
    const resp  = await gql(UPSERT_RATE, { input });
    const saved = toEntry(resp.data.upsertRate as RateApiItem);
    setEntries((prev) =>
      existingId
        ? prev.map((e) => (e.id === existingId ? saved : e))
        : [...prev, saved],
    );
    return saved;
  }, []);

  const deleteEntry = useCallback(async (id: string): Promise<void> => {
    await gql(DELETE_RATE, { rateId: id });
    setEntries((prev) => prev.filter((e) => e.id !== id));
  }, []);

  return { entries, loading, error, upsertEntry, deleteEntry };
}
