import { getCurrentTenantTheme } from "@/lib/theme";
import { DashboardHome } from "@/components/dashboard-home";

export default async function DashboardPage() {
  const theme = await getCurrentTenantTheme();
  return <DashboardHome features={theme.features} />;
}
