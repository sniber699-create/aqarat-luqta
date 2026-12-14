export function resolveSiteUrlForSupabaseProject(supabaseUrl: string): string | null {
  try {
    const project = new URL(supabaseUrl);
    if (project.protocol !== "https:" || project.username || project.password || project.port || project.pathname !== "/" || project.search || project.hash) return null;
    const host = project.hostname.toLowerCase();
    if (host === "aapduimdllxsqgohmnad.supabase.co") return "https://aqarat-luqta-test-ui.pages.dev/";
    if (host === "lslcprusixcatigmaoza.supabase.co") return "https://aqarat-luqta.sniber699.workers.dev/";
    return null;
  } catch { return null; }
}
