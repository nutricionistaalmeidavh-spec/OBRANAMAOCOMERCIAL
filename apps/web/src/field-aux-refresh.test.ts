import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
const read=(path:string)=>readFileSync(new URL(path,import.meta.url),'utf8');
it('delivers the optional-data signal (RDO receipts, summary, conflicts) to the target field.js listens on',()=>{
  const main=read('./main.ts'),field=read('../public/field.js');
  expect(field).toContain("window.addEventListener('field:aux-data-ready'");
  expect(main).toContain("window.dispatchEvent(new CustomEvent('field:aux-data-ready'");
  expect(main).not.toContain("document.dispatchEvent(new CustomEvent('field:aux-data-ready'");
});
