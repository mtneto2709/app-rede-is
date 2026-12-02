import { getCurrentTenantTheme } from "@/lib/theme";
import { FirstAccessClient } from "./client";

export default async function FirstAccessPage() {
  const theme = await getCurrentTenantTheme();
  return <FirstAccessClient legal={theme.legal ?? null} />;
}
