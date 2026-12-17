import { requireUser, json, isEditor } from '../../lib/auth.js';

export async function onRequestGet(context) {
  const { user, error } = await requireUser(context);
  if (error) return error;
  return json({ email: user, editor: isEditor(user, context.env), teamDomain: context.env.ACCESS_TEAM_DOMAIN || '' });
}
