declare module "virtual:agent-hub-recommended-skills" {
  const skills: Array<
    Pick<
      import("./tauri").GitSkillPreview,
      "repo_path" | "name" | "description"
    >
  >;
  export default skills;
}
