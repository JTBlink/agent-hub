import featureCatalog from "../../../products/features.json";
import standard from "../../../products/standard.json";

const features = featureCatalog.products.standard;
const hidden = new Set(
  Object.entries(featureCatalog.features).flatMap(([id, definition]) =>
    !features.includes(id) && "sidebar" in definition ? definition.sidebar : [],
  ),
);

/** Default developer entry. Product builds replace this with their generated config. */
export const productConfig = {
  id: "standard",
  productName: "AgentHub",
  features,
  hash: "development",
  version: "",
  baseCommit: "",
  sidebar: {
    primary: standard.sidebar.primary.filter((id) => !hidden.has(id)),
    bottom: standard.sidebar.bottom.filter((id) => !hidden.has(id)),
    defaultPanel: standard.sidebar.defaultPanel,
  },
} as const;
