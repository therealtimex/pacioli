// For testLoadOrder.spec.ts: the export that tool.ts needs while it loads.
import { tool } from './tool';

export const inputs = { month: 'YYYY-MM' };
export const names = () => [tool.name];
