// Prints every narration line with its clip key, for scripts/record_narration.py.
import { allLines, lineKey } from '../src/narration/lines';

console.log(JSON.stringify(allLines().map((text) => ({ key: lineKey(text), text })), null, 1));
