import { supabase, isSupabaseConfigured } from './supabase'
import { clearOrderDraft } from './orderDraft'

export const ROLES = {
  admin: 'admin',
  reseller: 'reseller'
}

export async function getCurrentSession() {
  if (!isSupabaseConfigured) return null
  const { data, error } = await supabase.auth.getSession()
  if (error) throw error
  return data.session
}

export async function getCurrentProfile() {
  if (!isSupabaseConfigured) return null
  const { data: userData, error: userError } = await supabase.auth.getUser()
  if (userError) throw userError
  const userId = userData.user?.id
  if (!userId) return null

  const { data, error } = await supabase
    .from('profiles')
    .select('id,reseller_code,role,email,full_name,phone,city,is_active,created_at')
    .eq('id', userId)
    .maybeSingle()

  if (error) throw error
  return data
}

export function hasActiveRole(profile, role) {
  return Boolean(profile?.is_active && profile?.role === role)
}

export function isActiveAdmin(profile) {
  return hasActiveRole(profile, ROLES.admin)
}

export function isActiveReseller(profile) {
  return hasActiveRole(profile, ROLES.reseller)
}

export async function signOut() {
  clearOrderDraft()
  if (isSupabaseConfigured) await supabase.auth.signOut()
}

export async function updateCurrentPassword(password) {
  if (!isSupabaseConfigured) throw new Error('Supabase no esta configurado.')
  const { error } = await supabase.auth.updateUser({ password })
  if (error) throw error
}

export async function requestPasswordRecovery(email) {
  if (!isSupabaseConfigured) throw new Error('Supabase no esta configurado.')
  const redirectTo = `${window.location.origin}/actualizar-contrasena`
  const { error } = await supabase.auth.resetPasswordForEmail(email.trim().toLowerCase(), { redirectTo })
  if (error) throw error
}
