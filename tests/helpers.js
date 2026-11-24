// Test helpers. Key-shaped values are generated at run time by the seeded corpus PRNG so no
// credential-looking literal is committed (and push protection never trips on the test suite).
import { rng, fake } from '../src/corpus.js';
import { scanText } from '../src/scan.js';

export const r = rng(4242);
export { fake };
export const hits = (text, path = 'src/file.txt') => scanText(text, path).filter((f) => !f.example);
export const ids = (text, path) => hits(text, path).map((f) => f.detector);
