import { getCurrentTenantTheme } from "@/lib/theme";
import { ProfilePageClient } from "./client";

export default async function ProfilePage() {
  const theme = await getCurrentTenantTheme();
  return <ProfilePageClient legal={theme.legal ?? null} />;
}
