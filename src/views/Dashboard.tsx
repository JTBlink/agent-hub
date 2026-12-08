import { useAgentPageContext } from "../hooks/useAgentSidebar";
import { enabledInstalledAgents } from "../lib/agentAvailability";
import { useMemo } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Plus, Download, CalendarClock } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useApp } from "../context/AppContext";
import { AgentControlSetupCard } from "../components/AgentControlSetupCard";
import { DashboardRecentSkills } from "../components/DashboardRecentSkills";
import "../styles/dashboard.css";
import { DashboardWorkspaces } from "../components/DashboardWorkspaces";
import { DashboardResume } from "../components/DashboardResume";
import { DashboardOverview } from "../components/DashboardOverview";
import { useOpenProject } from "../hooks/useOpenProject";

export function Dashboard() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { openProject, isOpening } = useOpenProject();
  const {
    tools,
    loading,
    projects,
    managedSkills,
    openSkillDetailById,
    setViewedSkillGroupId,
    closeSkillDetail,
  } = useApp();
  const enabledAgents = useMemo(() => enabledInstalledAgents(tools), [tools]);
  useAgentPageContext(() => ({
    id: "dashboard",
    title: t("sidebar.dashboard"),
    fields: [
      {
        label: t("sidebar.projects"),
        value: loading ? undefined : projects.length,
      },
      {
        label: t("sidebar.mySkills"),
        value: loading ? undefined : managedSkills.length,
      },
      {
        label: t("common.agents"),
        value: loading ? undefined : enabledAgents.length,
      },
    ],
  }));
  const recentSkills = useMemo(
    () =>
      [...managedSkills]
        .sort((a, b) => b.updated_at - a.updated_at)
        .slice(0, 5),
    [managedSkills],
  );

  return (
    <div className="app-page dashboard-page">
      <header className="dashboard-header">
        <div>
          <h1 className="text-primary">{t("dashboard.title")}</h1>
          <p className="text-tertiary">{t("dashboard.subtitle")}</p>
        </div>
        <div className="dashboard-header-actions">
          <Link
            to="/automation"
            className="app-button-secondary focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
          >
            <CalendarClock aria-hidden="true" className="h-4 w-4" />
            {t("automation.title")}
          </Link>
          <Link
            to="/install?tab=local"
            className="app-button-secondary focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
          >
            <Download aria-hidden="true" className="h-4 w-4" />
            {t("dashboard.scanImport")}
          </Link>
          <Link
            to="/install"
            className="app-button-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
          >
            <Plus aria-hidden="true" className="h-4 w-4" />
            {t("dashboard.installNew")}
          </Link>
        </div>
      </header>
      <AgentControlSetupCard />
      <div className="dashboard-launch">
        <DashboardResume
          projects={projects}
          agents={enabledAgents}
          loading={loading}
        />
        <DashboardOverview />
      </div>
      <div className="dashboard-content">
        <DashboardWorkspaces
          agents={enabledAgents}
          projects={projects}
          onOpenWorkspace={() => void openProject()}
          openingWorkspace={isOpening}
        />
        <DashboardRecentSkills
          skills={recentSkills}
          tools={tools}
          onOpenSkill={(id) => {
            setViewedSkillGroupId("");
            openSkillDetailById(id);
            navigate("/my-skills");
          }}
          onOpenLibrary={() => {
            closeSkillDetail();
            setViewedSkillGroupId("");
          }}
        />
      </div>
    </div>
  );
}
