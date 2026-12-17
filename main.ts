// Pump.fun 6H paper sprint entrypoint (agent-fun/replay/v2), Dec 17
// reclaim edition: broad-breadth curves bought on a small dip below
// the tape high once fresh buys reclaim it, mechanical exits, pace
// trades for the 20-coin guardrail. The grader runs `node main.ts`;
// the vendored SDK shim speaks hello/batch/orders over stdio and the
// strategy that
// decides each batch of orders lives in strategy.ts.

import { runBot } from './vendor/makefun-bot.ts';
import { createStrategy, DEFAULT_PARAMS } from './strategy.ts';

await runBot(createStrategy(DEFAULT_PARAMS));
