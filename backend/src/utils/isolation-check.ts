// Imported first by index.ts, so it runs before any module resolves a folder: an isolated run
// that points at real FLUX data stops here with a message instead of touching it.
import { isolationProblem, surroundings } from './isolation.js';

const problem = isolationProblem(surroundings());
if (problem) {
  console.error('Refusing to start with FLUX_ISOLATED=1: ' + problem);
  process.exit(1);
}
