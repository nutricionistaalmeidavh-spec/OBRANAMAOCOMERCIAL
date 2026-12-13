import { expect, it } from 'vitest';
import { fieldAccess, foremanCanEdit } from './field-role-access';

it('lets the encarregado run the RDO the server already accepts from him',()=>{
  const access=fieldAccess('foreman',null);
  expect(access.canEdit).toBe(true);
  for(const allowed of ['#newSession','#newPlan','[data-field-action]','#saveDayNote','[data-screen="issues"]','.session-actions'])expect(access.blocked).not.toContain(allowed);
  for(const adminOnly of ['[data-screen="settings"]','[data-screen="management"]','#compensate'])expect(access.blocked).toContain(adminOnly);
});
it('keeps an encarregado without operation:edit and employees read-only, with forbidden buttons hidden',()=>{
  expect(foremanCanEdit({operation:['view']})).toBe(false);
  for(const access of [fieldAccess('foreman',{operation:['view']}),fieldAccess('employee')]){
    expect(access.canEdit).toBe(false);
    expect(access.hidden).toBe(access.blocked);
    expect(access.blocked).toContain('#newSession');expect(access.blocked).toContain('[data-screen="issues"]');
  }
});
it('never restricts the administrator',()=>{expect(fieldAccess('admin')).toEqual({canEdit:true,hidden:'',blocked:''})});
