import { createInstance } from "i18next";
import { createRoot } from "react-dom/client";
import { I18nextProvider } from "react-i18next";
import { Dashboard } from "./Dashboard";
import "../../../src/index.css";
import "./dashboard.css";

const root = document.getElementById("root");
if (root) {
  const i18n = createInstance();
  void i18n.init({
    lng: "zh",
    resources: {
      zh: {
        translation: {
          sidebar: {
            resize: "调整{{name}}侧栏宽度",
            resizeHint: "拖动调整侧栏宽度",
          },
        },
      },
    },
  });
  createRoot(root).render(
    <I18nextProvider i18n={i18n}>
      <Dashboard />
    </I18nextProvider>,
  );
}
