import { AdminAppDownloadsManager } from "@/components/admin-app-downloads-manager";
import { AdminShell } from "@/components/admin-shell";
import { getAdminAppDownloadLinks } from "@/lib/app-downloads";
import { getAdminReportedIssues } from "@/lib/channels";
import { requireAdminPage } from "@/lib/admin-auth";

export const dynamic = "force-dynamic";

export default async function AdminAppsPage() {
  const admin = await requireAdminPage();
  const [result, issues] = await Promise.all([
    getAdminAppDownloadLinks(admin.supabase),
    getAdminReportedIssues(),
  ]);
  const pendingIssues = issues.groups.reduce((total, group) => total + group.pendingCount, 0);

  return (
    <AdminShell pendingIssues={pendingIssues}>
      <section className="admin-list-panel">
        <header className="admin-list-panel__heading">
          <div>
            <p className="eyebrow">Página inicial</p>
            <h2>Aplicativos e downloads</h2>
          </div>
        </header>
        <p className="admin-app-downloads__intro">
          Cadastre links para Android, iOS e Android TV e TV Box. O primeiro link ativo de cada plataforma fica no botão principal; os outros aparecem em “Mais versões para baixar”. Novos cadastros ficam ativos por padrão.
        </p>
        {result.status === "ready" ? (
          <AdminAppDownloadsManager links={result.links} />
        ) : (
          <p className="setup-notice" role="status">
            Não foi possível carregar os links. Verifique se a migration de links de aplicativos foi aplicada ao Supabase.
          </p>
        )}
      </section>
    </AdminShell>
  );
}
