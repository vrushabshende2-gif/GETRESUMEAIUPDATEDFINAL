import { WorkspaceNav } from "@/components/workspace-nav";
import { currentSession } from "@/lib/auth/service";
import { redirect } from "next/navigation";
import "./workspace.css";
import "./hub.css";
import "./roles.css";
import "./template-recommendation.css";
import "./interview-feedback.css";
import "./career-timeline.css";
import "./admin-management.css";

export default async function WorkspaceLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const user = await currentSession();
  if (!user) redirect("/sign-in");
  return <div className="workspace-shell"><WorkspaceNav user={user} /><main className="workspace-main">{children}</main></div>;
}
