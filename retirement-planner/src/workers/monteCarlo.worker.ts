import { runMonteCarlo } from '../engine/monteCarlo';
import { Plan } from '../types/plan';

export interface MonteCarloWorkerRequest {
  requestId: number;
  plan: Plan;
  trials: number;
}

export interface MonteCarloWorkerResponse {
  requestId: number;
  result: ReturnType<typeof runMonteCarlo>;
}

self.onmessage = (event: MessageEvent<MonteCarloWorkerRequest>) => {
  const { requestId, plan, trials } = event.data;
  const result = runMonteCarlo(plan, trials);
  const response: MonteCarloWorkerResponse = { requestId, result };
  self.postMessage(response);
};
