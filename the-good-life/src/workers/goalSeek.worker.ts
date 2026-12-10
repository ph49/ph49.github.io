import { findMaxSpendForSuccess } from '../engine/goalSeek';
import type { GoalSeekResult, Plan } from '../types/plan';

export interface GoalSeekWorkerRequest {
  requestId: number;
  plan: Plan;
  targetSuccessPct?: number;
}

export interface GoalSeekWorkerResponse {
  requestId: number;
  result?: GoalSeekResult;
  error?: string;
}

self.onmessage = (event: MessageEvent<GoalSeekWorkerRequest>) => {
  const { requestId, plan, targetSuccessPct = 95 } = event.data;
  try {
    const result = findMaxSpendForSuccess(plan, targetSuccessPct);
    const response: GoalSeekWorkerResponse = { requestId, result };
    self.postMessage(response);
  } catch (err) {
    const response: GoalSeekWorkerResponse = {
      requestId,
      error: err instanceof Error ? err.message : 'Goal-Seek calculation failed.',
    };
    self.postMessage(response);
  }
};
