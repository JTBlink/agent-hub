import { ArrowLeft } from "lucide-react";
import { useId, useState } from "react";
import { AppDialog } from "../../../src/components/AppDialog";
import { AuthorAvatar, LineValues, type Detail } from "./ContributionTable";
import { PlatformIcon } from "./DashboardPanels";
import {
  coverageLabels,
  dateLabel,
  number,
  requestLabel,
  summarize,
  type Commit,
  type Platform,
  type RequestEvent,
} from "./demo";

export function ContributionDetails({
  platform,
  detail,
  records,
  requests,
  close,
  retry,
}: {
  platform: Platform;
  detail: Detail;
  records: Commit[];
  requests: RequestEvent[];
  close: () => void;
  retry: () => void;
}) {
  const titleId = useId();
  const author = "author" in detail ? detail.author : undefined;
  const repo = "repo" in detail ? detail.repo : undefined;
  const entries = records.filter((commit) =>
    author ? commit.author === author : commit.repo === repo,
  );
  const events = requests.filter((event) =>
    author ? event.author === author : event.repo === repo,
  );
  const totals = summarize(entries, events);
  const involved = [
    ...new Set([...entries, ...events].map((entry) => entry.repo)),
  ];
  const byRepo = involved
    .map((repository) => ({
      repo: repository,
      ...summarize(entries.filter((commit) => commit.repo === repository)),
    }))
    .sort((left, right) => right.count - left.count);
  return (
    <aside
      aria-labelledby={titleId}
      className="contribution-details app-panel"
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        event.preventDefault();
        close();
      }}
    >
      <header className="flex items-center gap-1 border-b border-border-subtle p-2">
        <button
          type="button"
          className="app-button-ghost"
          aria-label="返回贡献明细"
          autoFocus
          onClick={close}
        >
          <ArrowLeft size={15} />
        </button>
        <h2 id={titleId} className="min-w-0 truncate text-sm font-semibold">
          {author ? `${author.name}的贡献` : repo?.name}
        </h2>
      </header>
      <div className="min-h-0 flex-1 overflow-auto p-3">
        <div className="detail-id">
          {author && (
            <>
              <AuthorAvatar author={author} />@{author.account}
            </>
          )}
          {repo && (
            <>
              {repo.platform} / {repo.branch}
              <span className={`repo-status ${repo.coverage}`}>
                <i />
                {coverageLabels[repo.coverage]}
              </span>
            </>
          )}
        </div>
        {repo?.coverage === "denied" ? (
          <>
            <p className="detail-note">
              当前账号可以看到此仓库，但缺少读取提交历史的权限。请联系仓库管理员开通代码读取权限。
            </p>
            <button
              className="app-button-secondary"
              type="button"
              onClick={retry}
            >
              重新检查权限
            </button>
          </>
        ) : (
          <>
            <p className="detail-note">
              {number(totals.count)} 条提交
              {author && `，涉及 ${involved.length} 个仓库`}
              {totals.measured < totals.count &&
                `，${number(totals.count - totals.measured)} 条提交缺少行数`}
              。
            </p>
            {author && byRepo.length > 0 && (
              <div
                className="table-scroll"
                tabIndex={0}
                aria-label="作者涉及的仓库"
              >
                <table>
                  <thead>
                    <tr>
                      <th scope="col">仓库</th>
                      <th scope="col" className="numeric">
                        提交数
                      </th>
                      <th scope="col" className="numeric">
                        新增
                      </th>
                      <th scope="col" className="numeric">
                        删除
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {byRepo.map((row) => (
                      <tr key={row.repo.name}>
                        <td>{row.repo.name}</td>
                        <td className="numeric">{number(row.count)}</td>
                        <LineValues totals={row} />
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <h3>
              最近提交{" "}
              <small>
                {Math.min(8, entries.length)} / {entries.length}
              </small>
            </h3>
            {entries.length ? (
              <ul className="recent-commits">
                {entries.slice(0, 8).map((commit) => (
                  <li key={commit.sha}>
                    <code>{commit.sha}</code>
                    <div>
                      <strong>{commit.title}</strong>
                      <small>
                        {author ? commit.repo.name : commit.author.name}
                      </small>
                    </div>
                    <time>{dateLabel(commit.day)}</time>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="detail-note">当前时间范围暂无提交。</p>
            )}
            <h3>近期 {requestLabel(platform)} 活动</h3>
            {events.length ? (
              <ul className="recent-commits">
                {events
                  .slice()
                  .sort((left, right) => right.day - left.day)
                  .slice(0, 6)
                  .map((event) => (
                    <li key={`${event.repo.name}:${event.id}:${event.kind}`}>
                      <code>
                        {event.repo.platform === "GitLab" ? "!" : "#"}
                        {event.id}
                      </code>
                      <div>
                        <strong>{event.title}</strong>
                        <small>
                          {event.kind === "opened" ? "发起" : "合并"} ·{" "}
                          {author ? event.repo.name : event.author.name}
                        </small>
                      </div>
                      <time>{dateLabel(event.day)}</time>
                    </li>
                  ))}
              </ul>
            ) : (
              <p className="detail-note">
                当前时间范围暂无 {requestLabel(platform)} 活动。
              </p>
            )}
          </>
        )}
      </div>
    </aside>
  );
}

export function AccountsDialog({
  platform,
  connected,
  close,
  connect,
}: {
  platform: Platform;
  connected: boolean;
  close: () => void;
  connect: (provider: Platform) => void;
}) {
  const [pending, setPending] = useState<Platform>();
  return (
    <AppDialog title="登录账号" closeLabel="关闭账号设置" onClose={close}>
      {pending ? (
        <>
          <p className="detail-note">
            完成 {pending}{" "}
            授权后，应用会自动读取仓库清单并开始统计。此处模拟平台授权回执。
          </p>
          <div className="dialog-actions">
            <button
              type="button"
              className="app-button-secondary"
              onClick={() => setPending(undefined)}
            >
              返回
            </button>
            <button
              type="button"
              className="app-button-primary"
              onClick={() => connect(pending)}
            >
              模拟授权成功
            </button>
          </div>
        </>
      ) : (
        <ul className="account-list">
          {[platform].map((provider) => (
            <li key={provider}>
              <PlatformIcon platform={provider} />
              <div>
                <strong>{provider}</strong>
                <small>
                  {provider === "GitHub" ? "github.com" : "gitlab.com"}
                </small>
              </div>
              {connected ? (
                <span className="text-success">@demo · 已登录</span>
              ) : (
                <button
                  type="button"
                  className="app-button-secondary"
                  onClick={() => setPending(provider)}
                >
                  登录 {provider}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </AppDialog>
  );
}

export type Frequency = "每 6 小时" | "每天" | "已暂停";
const frequencies: Frequency[] = ["每 6 小时", "每天", "已暂停"];

export function SyncDialog({
  frequency,
  save,
  close,
}: {
  frequency: Frequency;
  save: (frequency: Frequency) => void;
  close: () => void;
}) {
  const [selection, setSelection] = useState(frequency);
  return (
    <AppDialog
      className="dashboard-dialog settings-dialog"
      title="自动同步"
      onClose={close}
      closeLabel="关闭同步设置"
    >
      <p className="detail-note">
        每次刷新都重新发现已登录账号可读取的仓库，再增量统计新提交。当前为演示。
      </p>
      <fieldset className="frequency-options">
        <legend>同步频率</legend>
        {frequencies.map((option) => (
          <label key={option}>
            <input
              type="radio"
              name="sync-frequency"
              checked={selection === option}
              onChange={() => setSelection(option)}
            />
            {option}
          </label>
        ))}
      </fieldset>
      <div className="dialog-actions">
        <button type="button" className="app-button-secondary" onClick={close}>
          取消
        </button>
        <button
          type="button"
          className="app-button-primary"
          onClick={() => save(selection)}
        >
          保存设置
        </button>
      </div>
    </AppDialog>
  );
}
