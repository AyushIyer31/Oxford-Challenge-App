import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, SITE_ID } from '../api/client';
import type {
  ApproveResponse,
  ApiBatch,
  EvidenceResponse,
  LedgerResponse,
  ShiftPulseResponse,
  SystemResponse,
} from '../api/types';

/** Shift Pulse drives the home screen; polling advances any running replay. */
export function useShiftPulse() {
  return useQuery({
    queryKey: ['shift-pulse', SITE_ID],
    queryFn: async () => {
      const res = await api.get<ShiftPulseResponse>(`/api/sites/${SITE_ID}/shift-pulse`);
      return { ...res.data, roundTripMs: res.roundTripMs };
    },
    refetchInterval: 15_000,
    staleTime: 5_000,
  });
}

export function useBatch(batchId: string | undefined) {
  return useQuery({
    queryKey: ['batch', batchId],
    enabled: Boolean(batchId),
    queryFn: async () => {
      const res = await api.get<{ batch: ApiBatch; sourceRecord: Record<string, unknown> | null }>(
        `/api/sites/${SITE_ID}/batches/${batchId}`,
      );
      return res.data;
    },
  });
}

export function useEvidence(calcId: string | undefined) {
  return useQuery({
    queryKey: ['evidence', calcId],
    enabled: Boolean(calcId),
    queryFn: async () => (await api.get<EvidenceResponse>(`/api/sites/${SITE_ID}/evidence/${calcId}`)).data,
  });
}

export function useLedger() {
  return useQuery({
    queryKey: ['ledger', SITE_ID],
    queryFn: async () => (await api.get<LedgerResponse>(`/api/sites/${SITE_ID}/ledger?limit=100`)).data,
    refetchInterval: 20_000,
  });
}

export function useSystem() {
  return useQuery({
    queryKey: ['system', SITE_ID],
    queryFn: async () => (await api.get<SystemResponse>(`/api/sites/${SITE_ID}/system`)).data,
    refetchInterval: 20_000,
  });
}

function useInvalidateAll() {
  const qc = useQueryClient();
  return () => {
    qc.invalidateQueries({ queryKey: ['shift-pulse'] });
    qc.invalidateQueries({ queryKey: ['ledger'] });
    qc.invalidateQueries({ queryKey: ['system'] });
    qc.invalidateQueries({ queryKey: ['batch'] });
  };
}

/** The core action: approve → real optimizer → applied schedule → fresh risk. */
export function useApproveRecommendation() {
  const invalidate = useInvalidateAll();
  return useMutation({
    mutationFn: async (recId: string) => {
      const res = await api.post<ApproveResponse>(
        `/api/sites/${SITE_ID}/recommendations/${recId}/approve`,
      );
      return { ...res.data, roundTripMs: res.roundTripMs };
    },
    onSettled: invalidate,
  });
}

export function useDismissRecommendation() {
  const invalidate = useInvalidateAll();
  return useMutation({
    mutationFn: async (args: { recId: string; reason?: string }) =>
      (await api.post(`/api/sites/${SITE_ID}/recommendations/${args.recId}/dismiss`, { reason: args.reason })).data,
    onSettled: invalidate,
  });
}

export function useReplayControl() {
  const invalidate = useInvalidateAll();
  const start = useMutation({
    mutationFn: async (args: { datasetId: string; speed?: number }) =>
      (await api.post(`/api/sites/${SITE_ID}/replay/start`, args)).data,
    onSettled: invalidate,
  });
  const pause = useMutation({
    mutationFn: async () => (await api.post(`/api/sites/${SITE_ID}/replay/pause`)).data,
    onSettled: invalidate,
  });
  const stop = useMutation({
    mutationFn: async () => (await api.post(`/api/sites/${SITE_ID}/replay/stop`)).data,
    onSettled: invalidate,
  });
  return { start, pause, stop };
}

export function useLabReview() {
  const invalidate = useInvalidateAll();
  return useMutation({
    mutationFn: async (args: { labId: string; decision: 'approved' | 'rejected'; reason?: string }) =>
      (
        await api.post(`/api/sites/${SITE_ID}/labs/${args.labId}/review`, {
          decision: args.decision,
          reason: args.reason,
        })
      ).data,
    onSettled: invalidate,
  });
}
