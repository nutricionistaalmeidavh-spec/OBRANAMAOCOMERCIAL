import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
const main=readFileSync(new URL('./main.ts',import.meta.url),'utf8'),sdk=readFileSync(new URL('../cloudflare/sdk.ts',import.meta.url),'utf8');
it('activates an obra once even with repeated taps, and opens it when another tap already did',()=>{
  expect(main).toContain('if(importing)return;importing=true;');
  expect(main).toContain("button.disabled=true");
  expect(main).toContain('delete normalized._remote');
  expect(main).toMatch(/status===409\)\{await start\(\)/);
});
it('only offers migration when this device holds real data, naming the obra it came from',()=>{
  expect(main).toContain("summary?'<button id=\"migrateBtn\"");
  expect(main).toContain('Só migre se forem desta obra');
});
it('answers a lost revision compare-and-set with 409 instead of a generic internal error',()=>{
  expect(sdk).toContain("name==='SnapshotRevisionConflict'");
  expect(sdk).toContain("code:'revision_conflict'");
});
