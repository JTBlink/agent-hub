import i18next from "i18next";
import { initReactI18next } from "react-i18next";
import zh from "../../../src/i18n/zh.json";
import { createRoot } from "react-dom/client";
import { Demo } from "./Demo";
void i18next.use(initReactI18next).init({
  lng: "zh",
  resources: {
    zh: {
      translation: {
        agentTeam: zh.agentTeam,
        agentSidebar: zh.agentSidebar,
        common: zh.common,
        git: zh.git,
        herdr: zh.herdr,
        imagePreview: zh.imagePreview,
      },
    },
  },
});
createRoot(document.getElementById("root")!).render(<Demo />);
