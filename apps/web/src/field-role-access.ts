/**
 * What the field app (Obra360) lets each profile touch. It mirrors the server:
 * `PUT /api/project/state` accepts from an encarregado with `operation:edit`
 * the day/RDO, pavimentos, checklists, pendências and frente of each person
 * (see backend/field-snapshot-rules.ts), and keeps settings, cadastro and
 * attendance compensation for the administrator.
 */
export type FieldRole = 'admin' | 'foreman' | 'employee';
export type FieldAccess = { canEdit: boolean; hidden: string; blocked: string };

const ADMIN_ONLY = '[data-screen="settings"],[data-screen="management"],#governancePermissionsBtn,#compensate';
const EDIT_ACTIONS = '[data-screen="more"],[data-screen="issues"],#newPlan,#newSession,[data-field-action],#saveDayNote,.plan-delete,.plan-start,.session-actions';

export function foremanCanEdit(permissions: unknown): boolean {
  // No custom matrix means the foreman template, which includes operation:edit.
  if (!permissions || typeof permissions !== 'object') return true;
  const operation = (permissions as { operation?: unknown }).operation;
  return Array.isArray(operation) ? operation.includes('edit') : true;
}

export function fieldAccess(role: FieldRole, permissions?: unknown): FieldAccess {
  if (role === 'admin') return { canEdit: true, hidden: '', blocked: '' };
  if (role === 'foreman' && foremanCanEdit(permissions)) return { canEdit: true, hidden: ADMIN_ONLY, blocked: ADMIN_ONLY };
  // View-only profiles do not see buttons that would only answer "acesso não permitido".
  const all = `${ADMIN_ONLY},${EDIT_ACTIONS}`;
  return { canEdit: false, hidden: all, blocked: all };
}
