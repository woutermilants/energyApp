import { useState, useEffect, useCallback } from "react";
import { generateClient } from "aws-amplify/api";
import { CostRecord } from "../types/energy";
import { YEARLY_RECORDS, MONTHLY_RECORDS, DAILY_RECORDS } from "../graphql/queries";

const client = generateClient();

// graphql() returns a union that includes GraphqlSubscriptionResult for
// subscriptions; casting to Promise<any> is safe for query/mutation calls.
function gql(query: string, variables?: Record<string, unknown>): Promise<any> {
  return client.graphql({ query, variables }) as Promise<any>;
}

// ── Yearly records (top-level, loaded once on mount) ─────────────────────────

export function useYearlyRecords() {
  const [data,    setData]    = useState<CostRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error,   setError]   = useState<Error | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    gql(YEARLY_RECORDS)
      .then((resp) => {
        if (!cancelled) {
          setData(resp.data?.yearlyRecords ?? []);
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

  return { data, loading, error };
}

// ── Monthly records — lazy-loaded when a year row is expanded ─────────────────

export function useMonthlyRecords(year: number | null) {
  const [data,    setData]    = useState<CostRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [error,   setError]   = useState<Error | null>(null);

  useEffect(() => {
    if (year === null) return;
    let cancelled = false;
    setLoading(true);
    gql(MONTHLY_RECORDS, { year })
      .then((resp) => {
        if (!cancelled) {
          setData(resp.data?.monthlyRecords ?? []);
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
  }, [year]);

  return { data, loading, error };
}

// ── Daily records — lazy-loaded when a month row is expanded ─────────────────

export function useDailyRecords(year: number | null, month: number | null) {
  const [data,    setData]    = useState<CostRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [error,   setError]   = useState<Error | null>(null);

  useEffect(() => {
    if (year === null || month === null) return;
    let cancelled = false;
    setLoading(true);
    gql(DAILY_RECORDS, { year, month })
      .then((resp) => {
        if (!cancelled) {
          setData(resp.data?.dailyRecords ?? []);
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
  }, [year, month]);

  return { data, loading, error };
}

// ── Lazy-loader hook used inside MRT sub-row expansion ────────────────────────

export function useLazyMonthlyRecords() {
  const [cache, setCache] = useState<Record<number, CostRecord[]>>({});
  const [loading, setLoading] = useState<Record<number, boolean>>({});

  const fetchYear = useCallback((year: number) => {
    if (cache[year] || loading[year]) return;
    setLoading((prev) => ({ ...prev, [year]: true }));
    gql(MONTHLY_RECORDS, { year })
      .then((resp) => {
        const records: CostRecord[] = resp.data?.monthlyRecords ?? [];
        setCache((prev) => ({ ...prev, [year]: records }));
        setLoading((prev) => ({ ...prev, [year]: false }));
      })
      .catch(() => {
        setLoading((prev) => ({ ...prev, [year]: false }));
      });
  }, [cache, loading]);

  return { cache, loading, fetchYear };
}

export function useLazyDailyRecords() {
  const [cache,   setCache]   = useState<Record<string, CostRecord[]>>({});
  const [loading, setLoading] = useState<Record<string, boolean>>({});

  const fetchMonth = useCallback((year: number, month: number) => {
    const key = `${year}-${month}`;
    if (cache[key] || loading[key]) return;
    setLoading((prev) => ({ ...prev, [key]: true }));
    gql(DAILY_RECORDS, { year, month })
      .then((resp) => {
        const records: CostRecord[] = resp.data?.dailyRecords ?? [];
        setCache((prev) => ({ ...prev, [key]: records }));
        setLoading((prev) => ({ ...prev, [key]: false }));
      })
      .catch(() => {
        setLoading((prev) => ({ ...prev, [key]: false }));
      });
  }, [cache, loading]);

  return { cache, loading, fetchMonth };
}
