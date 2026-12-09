const workflow = ".github/workflows/ci.yml";
const shaPattern = "[0-9a-f]{40}";

function actionsJobIds(link, repository) {
  const prefix = `https://github.com/${repository}/actions/runs/`;
  if (!link?.startsWith(prefix)) return undefined;
  const ids = /^([1-9]\d*)\/job\/([1-9]\d*)$/.exec(link.slice(prefix.length));
  return ids && { runId: Number(ids[1]), jobId: Number(ids[2]) };
}

function completed(candidate) {
  return candidate.status === "completed" && candidate.conclusion === "success";
}

export function readDeliveryCI({
  get,
  repository,
  pr,
  checks,
  checkName,
  base,
}) {
  const required = checks.filter(({ name }) => name === checkName);
  if (required.length !== 1 || required[0].state !== "SUCCESS")
    return undefined;
  const { link } = required[0];
  const ids = actionsJobIds(link, repository);
  if (!ids) return undefined;

  const job = get(`repos/${repository}/actions/jobs/${ids.jobId}`);
  const run = get(`repos/${repository}/actions/runs/${ids.runId}`);
  if (
    !completed(job) ||
    !completed(run) ||
    job.id !== ids.jobId ||
    job.run_id !== ids.runId ||
    run.id !== ids.runId ||
    job.name !== checkName ||
    job.run_attempt !== run.run_attempt ||
    job.head_sha !== pr.headRefOid ||
    run.head_sha !== pr.headRefOid ||
    run.event !== "pull_request" ||
    run.path !== workflow ||
    run.repository?.full_name !== repository ||
    run.head_repository?.full_name !== repository
  )
    return undefined;

  const { artifacts, total_count: total } = get(
    `repos/${repository}/actions/runs/${ids.runId}/artifacts?per_page=100`,
  );
  if (total !== artifacts?.length) return undefined;
  const name = new RegExp(
    `^agent-hub-pr-${pr.number}-attempt-${run.run_attempt}-candidate-(${shaPattern})$`,
  );
  const matches = artifacts.flatMap((artifact) => {
    const match = name.exec(artifact.name);
    return match && !artifact.expired ? [match[1]] : [];
  });
  if (matches.length !== 1) return undefined;

  const candidateSha = matches[0];
  const commit = get(`repos/${repository}/git/commits/${candidateSha}`);
  const [first, second, ...rest] = commit.parents ?? [];
  if (
    commit.sha !== candidateSha ||
    first?.sha !== base ||
    second?.sha !== pr.headRefOid ||
    rest.length
  )
    return undefined;

  return {
    candidateSha,
    baseSha: base,
    headSha: pr.headRefOid,
    treeSha: commit.tree.sha,
    link,
  };
}
