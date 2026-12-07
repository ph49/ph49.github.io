import { findMaxSpendForSuccess, GoalSeekResult } from '../engine/goalSeek';
import { Plan } from '../types/plan';

export interface GoalSeekWorkerRequest {
  requestId: number;
  plan: Plan;
  targetSuccessPct: number;
}

export interface GoalSeekWorkerResponse {
  requestId: number;
  result: GoalSeekResult;
}

self.onmessage = (event: MessageEvent<GoalSeekWorkerRequest>) => {
  const { requestId, plan, targetSuccessPct } = event.data;
  const result = findMaxSpendForSuccess(plan, targetSuccessPct);
  const response: GoalSeekWorkerResponse = { requestId, result };
  self.postMessage(response);
};
