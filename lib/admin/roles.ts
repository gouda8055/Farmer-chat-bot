/** Admin = a Supabase Auth user whose app_metadata.role is "admin" (only settable with the service key). */
export function isAdminUser(user: { app_metadata?: Record<string, unknown> } | null | undefined): boolean {
  return user?.app_metadata?.role === "admin";
}
