import { runMonteCarlo } from '../engine/monteCarlo';
import type { MonteCarloResult, Plan } from '../types/plan';

export interface MonteCarloWorkerRequest {
  requestId: number;
  plan: Plan;
  trials?: number;
}

export interface MonteCarloWorkerResponse {
  requestId: number;
  result?: MonteCarloResult;
  error?: string;
}

self.onmessage = (event: MessageEvent<MonteCarloWorkerRequest>) => {
  const { requestId, plan, trials = 1000 } = event.data;
  try {
    const result = runMonteCarlo(plan, trials);
    const response: MonteCarloWorkerResponse = { requestId, result };
    self.postMessage(response);
  } catch (err) {
    const response: MonteCarloWorkerResponse = {
      requestId,
      error: err instanceof Error ? err.message : 'Monte Carlo simulation failed.',
    };
    self.postMessage(response);
  }
};
